/**
 * Run 3-node API cluster in a single process
 * Demonstrates Raft consensus across multiple API servers
 */

import { APIServer } from './api-server.js';

async function main() {
  console.log(`
╔══════════════════════════════════════════════════════════════════╗
║                                                                  ║
║         Starting 3-Node Raft API Cluster                        ║
║                                                                  ║
║  This demonstrates distributed consensus at the API layer.      ║
║  All 3 nodes will stay in sync using Raft.                      ║
║                                                                  ║
╚══════════════════════════════════════════════════════════════════╝
  `);

  const allNodeIds = ['node1', 'node2', 'node3'];

  // Create 3 API servers
  const node1 = new APIServer('node1', 3001, allNodeIds);
  const node2 = new APIServer('node2', 3002, allNodeIds);
  const node3 = new APIServer('node3', 3003, allNodeIds);

  // Start all nodes
  await Promise.all([
    node1.start(),
    node2.start(),
    node3.start(),
  ]);

  console.log(`
╔══════════════════════════════════════════════════════════════════╗
║  All nodes are running!                                          ║
╠══════════════════════════════════════════════════════════════════╣
║                                                                  ║
║  Try these commands in another terminal:                        ║
║                                                                  ║
║  # Check cluster status                                          ║
║  curl http://localhost:3001/cluster/status                       ║
║                                                                  ║
║  # Set a value (will auto-redirect to leader)                   ║
║  curl -X POST http://localhost:3001/data/user                    ║
║       -H "Content-Type: application/json"                        ║
║       -d '{"value": {"name": "Alice", "age": 30}}'               ║
║                                                                  ║
║  # Get value from any node (reads work everywhere)              ║
║  curl http://localhost:3002/data/user                            ║
║  curl http://localhost:3003/data/user                            ║
║                                                                  ║
║  # See all data                                                  ║
║  curl http://localhost:3001/data                                 ║
║                                                                  ║
║  Press Ctrl+C to stop all nodes                                  ║
║                                                                  ║
╚══════════════════════════════════════════════════════════════════╝
  `);

  // Graceful shutdown
  process.on('SIGINT', () => {
    console.log('\n\nShutting down cluster...');
    node1.stop();
    node2.stop();
    node3.stop();
    console.log('✓ All nodes stopped');
    process.exit(0);
  });
}

main().catch(console.error);
