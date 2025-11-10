/**
 * API Server - REST API backed by Raft consensus
 * Each node exposes HTTP endpoints and uses Raft for consistency
 */

import express, { Request, Response } from 'express';
import { RaftClusterManager } from './raft-cluster-manager.js';
import { InMemoryTransport } from '../src/index.js';

// Map of shared transports per cluster (for test isolation)
const transports = new Map<string, InMemoryTransport>();

function getOrCreateTransport(clusterId: string): InMemoryTransport {
  if (!transports.has(clusterId)) {
    transports.set(clusterId, new InMemoryTransport({ networkDelay: 10, dropRate: 0 }));
  }
  return transports.get(clusterId)!;
}

export class APIServer {
  private app: express.Application;
  private raft: RaftClusterManager;
  private port: number;
  private nodeId: string;
  private server: any;

  constructor(nodeId: string, port: number, allNodeIds: string[], clusterId: string = 'default') {
    this.nodeId = nodeId;
    this.port = port;
    this.app = express();
    this.app.use(express.json());

    // Get shared transport for this cluster
    const sharedTransport = getOrCreateTransport(clusterId);

    // Initialize Raft cluster manager
    this.raft = new RaftClusterManager(
      {
        nodeId,
        allNodeIds,
        electionTimeoutMin: 150,
        electionTimeoutMax: 300,
        heartbeatInterval: 50,
      },
      sharedTransport
    );

    this.setupRoutes();
  }

  private setupRoutes() {
    // Health check
    this.app.get('/health', (_req: Request, res: Response) => {
      res.json({
        status: 'ok',
        nodeId: this.nodeId,
        cluster: this.raft.getClusterInfo(),
      });
    });

    // Get cluster status
    this.app.get('/cluster/status', (_req: Request, res: Response) => {
      res.json(this.raft.getClusterInfo());
    });

    // Get a value (read - works on any node)
    this.app.get('/data/:key', (req: Request, res: Response) => {
      const { key } = req.params;
      const value = this.raft.read(key);
      
      if (value === undefined) {
        res.status(404).json({ error: 'Key not found' });
      } else {
        res.json({ key, value });
      }
    });

    // Get all data (for debugging)
    this.app.get('/data', (_req: Request, res: Response) => {
      const state = this.raft.getState();
      res.json({ data: state, cluster: this.raft.getClusterInfo() });
    });

    // Set a value (write - must go through leader)
    this.app.post('/data/:key', async (req: Request, res: Response) => {
      const { key } = req.params;
      const { value } = req.body;

      if (value === undefined) {
        res.status(400).json({ error: 'Value is required' });
        return;
      }

      const result = await this.raft.submitCommand({
        type: 'set',
        key,
        value,
      });

      if (result.success) {
        res.json({ success: true, key, value });
      } else {
        res.status(503).json({
          error: result.error,
          leaderId: result.leaderId,
          message: result.leaderId 
            ? `Please retry on leader node: ${result.leaderId}` 
            : 'No leader elected yet',
        });
      }
    });

    // Delete a value (write - must go through leader)
    this.app.delete('/data/:key', async (req: Request, res: Response) => {
      const { key } = req.params;

      const result = await this.raft.submitCommand({
        type: 'delete',
        key,
      });

      if (result.success) {
        res.json({ success: true, key });
      } else {
        res.status(503).json({
          error: result.error,
          leaderId: result.leaderId,
          message: result.leaderId 
            ? `Please retry on leader node: ${result.leaderId}` 
            : 'No leader elected yet',
        });
      }
    });
  }

  async start(): Promise<void> {
    // Check if already running
    if (this.server && this.server.listening) {
      return; // Already started
    }

    // Start Raft consensus
    this.raft.start();

    // Wait a bit for potential leader election
    await new Promise(resolve => setTimeout(resolve, 100));

    // Start HTTP server
    return new Promise((resolve, reject) => {
      this.server = this.app.listen(this.port, () => {
        console.log(`
╔════════════════════════════════════════════════════════════════╗
║  API Server Started                                            ║
╠════════════════════════════════════════════════════════════════╣
║  Node ID:      ${this.nodeId.padEnd(48)} ║
║  Port:         ${String(this.port).padEnd(48)} ║
║  Role:         ${this.raft.getRole().padEnd(48)} ║
║  Leader:       ${(this.raft.getLeaderId() || 'unknown').padEnd(48)} ║
╠════════════════════════════════════════════════════════════════╣
║  Endpoints:                                                    ║
║    GET    /health                                              ║
║    GET    /cluster/status                                      ║
║    GET    /data                                                ║
║    GET    /data/:key                                           ║
║    POST   /data/:key  (body: { "value": ... })                ║
║    DELETE /data/:key                                           ║
╚════════════════════════════════════════════════════════════════╝
        `);
        resolve();
      });

      this.server.on('error', (err: any) => {
        if (err.code === 'EADDRINUSE') {
          // Port already in use - might be already started
          resolve();
        } else {
          reject(err);
        }
      });
    });
  }

  async stop(): Promise<void> {
    this.raft.stop();
    
    if (this.server && this.server.listening) {
      return new Promise((resolve) => {
        this.server!.close(() => {
          resolve();
        });
      });
    }
  }

  isRunning(): boolean {
    return this.server !== undefined && this.server.listening;
  }
}

// CLI usage: node api-server.ts <nodeId> <port>
if (import.meta.url === `file://${process.argv[1]}`) {
  const nodeId = process.argv[2] || 'node1';
  const port = parseInt(process.argv[3] || '3001', 10);
  const allNodeIds = ['node1', 'node2', 'node3'];

  const server = new APIServer(nodeId, port, allNodeIds);
  server.start().catch(console.error);

  // Graceful shutdown
  process.on('SIGINT', () => {
    console.log('\nShutting down...');
    server.stop();
    process.exit(0);
  });
}
