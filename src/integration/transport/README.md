# Integration Guide

This folder contains the transport interfaces needed to integrate **tsMesh-consistency** with your own communication layer.

## Overview

The library provides in-memory implementations for testing, but for production use, you'll want to integrate with your own transport layer (HTTP, WebSocket, gRPC, message queues, etc.).

## Transport Interfaces

### RaftTransport (Strong Consistency)

Raft uses a **request-response RPC pattern** for consensus operations.

```typescript
interface RaftTransport<T = any> {
  send(to: NodeId, message: RaftRPCRequest<T>): Promise<RaftRPCResponse>;
  broadcast(peers: NodeId[], message: RaftRPCRequest<T>): Promise<RaftRPCResponse[]>;
}
```

**Key Characteristics:**
- Request-response pattern (must wait for response)
- Requires reliable delivery
- Typically uses TCP-based protocols
- Used for: Leader election, log replication

### CRDTTransport (Eventual Consistency)

CRDT uses a **fire-and-forget gossip pattern** for eventual consistency.

```typescript
interface CRDTTransport {
  send(to: NodeId, message: any): void;
  broadcast(peers: NodeId[], message: any): void;
  registerHandler(nodeId: NodeId, handler: (msg: any) => void): void;
}
```

**Key Characteristics:**
- One-way messaging (no response needed)
- Tolerates message loss
- Can use UDP, multicast, or pub/sub
- Used for: Gossip protocol, state synchronization

## Integration Examples

### Example 1: HTTP Transport for Raft

```typescript
import axios from 'axios';
import { RaftTransport, RaftRPCRequest, RaftRPCResponse, NodeId } from 'tsmesh-consistency/integration';

export class HttpRaftTransport implements RaftTransport {
  private nodeUrls: Map<NodeId, string>;

  constructor(nodeUrls: Map<NodeId, string>) {
    this.nodeUrls = nodeUrls;
  }

  async send(to: NodeId, message: RaftRPCRequest): Promise<RaftRPCResponse> {
    const url = this.nodeUrls.get(to);
    if (!url) {
      throw new Error(`Unknown node: ${to}`);
    }

    try {
      const response = await axios.post(`${url}/raft/rpc`, message, {
        timeout: 5000,
        headers: { 'Content-Type': 'application/json' }
      });
      return response.data;
    } catch (error) {
      throw new Error(`Failed to send to ${to}: ${error.message}`);
    }
  }

  async broadcast(peers: NodeId[], message: RaftRPCRequest): Promise<RaftRPCResponse[]> {
    const promises = peers.map(peer =>
      this.send(peer, message).catch(error => {
        // Return error response instead of throwing
        return {
          type: message.type === 'RequestVote' ? 'RequestVoteResponse' : 'AppendEntriesResponse',
          term: 0,
          voteGranted: false,
          success: false,
        } as RaftRPCResponse;
      })
    );
    return Promise.all(promises);
  }
}

// Usage
const transport = new HttpRaftTransport(new Map([
  ['node1', 'http://localhost:3001'],
  ['node2', 'http://localhost:3002'],
  ['node3', 'http://localhost:3003'],
]));

const raftNode = new RaftNode(config, transport, stateMachine);
```

### Example 2: WebSocket Transport for CRDT

```typescript
import { WebSocket } from 'ws';
import { CRDTTransport, NodeId } from 'tsmesh-consistency/integration';

export class WebSocketCRDTTransport implements CRDTTransport {
  private connections: Map<NodeId, WebSocket> = new Map();
  private handlers: Map<NodeId, (msg: any) => void> = new Map();

  constructor(private wsServer: any) {
    // Accept incoming connections
    wsServer.on('connection', (ws: WebSocket, nodeId: NodeId) => {
      ws.on('message', (data: string) => {
        const message = JSON.parse(data);
        const handler = this.handlers.get(nodeId);
        if (handler) {
          handler(message);
        }
      });
    });
  }

  connectToPeer(nodeId: NodeId, url: string): void {
    const ws = new WebSocket(url);
    ws.on('open', () => {
      this.connections.set(nodeId, ws);
    });
  }

  send(to: NodeId, message: any): void {
    const ws = this.connections.get(to);
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(message));
    }
  }

  broadcast(peers: NodeId[], message: any): void {
    peers.forEach(peer => this.send(peer, message));
  }

  registerHandler(nodeId: NodeId, handler: (msg: any) => void): void {
    this.handlers.set(nodeId, handler);
  }
}

// Usage
const transport = new WebSocketCRDTTransport(wsServer);
transport.connectToPeer('node2', 'ws://localhost:4002');
transport.connectToPeer('node3', 'ws://localhost:4003');

const crdtNode = new CRDTNode('node1', ['node2', 'node3'], transport);
```

### Example 3: gRPC Transport for Raft

```typescript
import * as grpc from '@grpc/grpc-js';
import { RaftTransport, RaftRPCRequest, RaftRPCResponse, NodeId } from 'tsmesh-consistency/integration';

export class GrpcRaftTransport implements RaftTransport {
  private clients: Map<NodeId, any>;

  constructor(protoPath: string, nodeAddresses: Map<NodeId, string>) {
    // Load protobuf definition
    const packageDefinition = grpc.loadPackageDefinition(protoPath);
    const raftProto = packageDefinition.raft as any;

    // Create clients for each peer
    this.clients = new Map();
    nodeAddresses.forEach((address, nodeId) => {
      this.clients.set(
        nodeId,
        new raftProto.RaftService(address, grpc.credentials.createInsecure())
      );
    });
  }

  async send(to: NodeId, message: RaftRPCRequest): Promise<RaftRPCResponse> {
    const client = this.clients.get(to);
    if (!client) {
      throw new Error(`No client for node: ${to}`);
    }

    return new Promise((resolve, reject) => {
      const method = message.type === 'RequestVote' ? 'requestVote' : 'appendEntries';
      client[method](message, (error: any, response: RaftRPCResponse) => {
        if (error) {
          reject(error);
        } else {
          resolve(response);
        }
      });
    });
  }

  async broadcast(peers: NodeId[], message: RaftRPCRequest): Promise<RaftRPCResponse[]> {
    return Promise.all(
      peers.map(peer => this.send(peer, message).catch(() => ({
        type: 'AppendEntriesResponse',
        term: 0,
        success: false,
      } as RaftRPCResponse)))
    );
  }
}
```

### Example 4: Redis Pub/Sub Transport for CRDT

```typescript
import Redis from 'ioredis';
import { CRDTTransport, NodeId } from 'tsmesh-consistency/integration';

export class RedisCRDTTransport implements CRDTTransport {
  private publisher: Redis;
  private subscriber: Redis;
  private handlers: Map<NodeId, (msg: any) => void> = new Map();

  constructor(redisUrl: string) {
    this.publisher = new Redis(redisUrl);
    this.subscriber = new Redis(redisUrl);

    // Subscribe to CRDT gossip channel
    this.subscriber.subscribe('crdt-gossip');
    this.subscriber.on('message', (channel, message) => {
      if (channel === 'crdt-gossip') {
        const parsed = JSON.parse(message);
        // Route to registered handler based on target node
        const handler = this.handlers.get(parsed.to);
        if (handler) {
          handler(parsed.data);
        }
      }
    });
  }

  send(to: NodeId, message: any): void {
    this.publisher.publish('crdt-gossip', JSON.stringify({
      to,
      data: message
    }));
  }

  broadcast(peers: NodeId[], message: any): void {
    peers.forEach(peer => this.send(peer, message));
  }

  registerHandler(nodeId: NodeId, handler: (msg: any) => void): void {
    this.handlers.set(nodeId, handler);
  }

  async close(): Promise<void> {
    await this.publisher.quit();
    await this.subscriber.quit();
  }
}
```

### Example 5: NATS Message Queue for CRDT

```typescript
import { connect, NatsConnection, Subscription } from 'nats';
import { CRDTTransport, NodeId } from 'tsmesh-consistency/integration';

export class NatsCRDTTransport implements CRDTTransport {
  private nc: NatsConnection | null = null;
  private subscriptions: Map<NodeId, Subscription> = new Map();

  async connect(natsUrl: string): Promise<void> {
    this.nc = await connect({ servers: natsUrl });
  }

  send(to: NodeId, message: any): void {
    if (!this.nc) throw new Error('Not connected');
    
    // Send to specific node's subject
    this.nc.publish(`crdt.${to}`, JSON.stringify(message));
  }

  broadcast(peers: NodeId[], message: any): void {
    if (!this.nc) throw new Error('Not connected');
    
    // Publish to broadcast subject
    this.nc.publish('crdt.broadcast', JSON.stringify({
      peers,
      message
    }));
  }

  registerHandler(nodeId: NodeId, handler: (msg: any) => void): void {
    if (!this.nc) throw new Error('Not connected');

    // Subscribe to this node's subject
    const sub = this.nc.subscribe(`crdt.${nodeId}`);
    this.subscriptions.set(nodeId, sub);

    (async () => {
      for await (const m of sub) {
        const message = JSON.parse(m.string());
        handler(message);
      }
    })();

    // Also subscribe to broadcast
    const broadcastSub = this.nc.subscribe('crdt.broadcast');
    (async () => {
      for await (const m of broadcastSub) {
        const { peers, message } = JSON.parse(m.string());
        if (peers.includes(nodeId)) {
          handler(message);
        }
      }
    })();
  }

  async close(): Promise<void> {
    if (this.nc) {
      await this.nc.drain();
    }
  }
}
```

## Transport Comparison

| Feature | Raft Transport | CRDT Transport |
|---------|---------------|----------------|
| Pattern | Request-Response | Fire-and-Forget |
| Reliability | Must be reliable | Tolerates loss |
| Latency | Blocking (waits for response) | Non-blocking |
| Protocol | TCP-based (HTTP, gRPC, WebSocket) | UDP, Multicast, Pub/Sub |
| Use Case | Strong consistency, consensus | Eventual consistency, gossip |

## Best Practices

### For Raft Transport

1. **Use reliable protocols** - TCP, HTTP/2, WebSocket with acknowledgment
2. **Implement timeouts** - Raft needs to detect failed nodes (typically 150-300ms)
3. **Handle failures gracefully** - Return error responses instead of throwing
4. **Consider TLS** - Encrypt RPC messages for security
5. **Monitor latency** - High latency affects consensus performance

### For CRDT Transport

1. **Embrace unreliability** - CRDTs converge even with message loss
2. **Use lightweight protocols** - UDP multicast, message queues, pub/sub
3. **Batch updates** - Reduce network overhead by batching gossip messages
4. **Implement backpressure** - Prevent overwhelming slow peers
5. **Consider multicast** - Efficient for broadcasting to many nodes

## Testing Your Transport

```typescript
// Test Raft transport
describe('CustomRaftTransport', () => {
  it('should send and receive RPC messages', async () => {
    const transport = new CustomRaftTransport(config);
    
    const request: RaftRPCRequest = {
      type: 'RequestVote',
      term: 1,
      candidateId: 'node1',
      lastLogIndex: 0,
      lastLogTerm: 0,
    };
    
    const response = await transport.send('node2', request);
    expect(response.type).toBe('RequestVoteResponse');
  });
});

// Test CRDT transport
describe('CustomCRDTTransport', () => {
  it('should broadcast gossip messages', (done) => {
    const transport = new CustomCRDTTransport(config);
    
    transport.registerHandler('node2', (msg) => {
      expect(msg.type).toBe('counter-update');
      done();
    });
    
    transport.send('node2', {
      type: 'counter-update',
      from: 'node1',
      name: 'likes',
      state: [['node1', 5]]
    });
  });
});
```

## Integration Checklist

- [ ] Implement transport interface for your protocol
- [ ] Handle network failures appropriately
- [ ] Add logging for debugging
- [ ] Implement connection pooling/management
- [ ] Add metrics (latency, message count, failures)
- [ ] Test with network delays and packet loss
- [ ] Configure timeouts appropriately
- [ ] Add authentication/authorization if needed
- [ ] Document your transport configuration
- [ ] Write integration tests

## Getting Help

- Check the examples in `/examples` folder
- Review the in-memory implementations: `InMemoryTransport` and `InMemoryCRDTTransport`
- See the API documentation in `/docs`
- Open an issue on GitHub for integration questions

## Production Considerations

### Raft (Strong Consistency)
- Use persistent connections (HTTP/2, WebSocket, gRPC)
- Configure appropriate timeouts (election: 150-300ms, heartbeat: 50ms)
- Implement circuit breakers for failed nodes
- Monitor election frequency and log replication lag
- Consider running in same datacenter for low latency

### CRDT (Eventual Consistency)
- Use efficient broadcast (UDP multicast, pub/sub)
- Configure gossip interval (typically 1000-5000ms)
- Implement message deduplication
- Monitor convergence time
- Works well across WAN with high latency
