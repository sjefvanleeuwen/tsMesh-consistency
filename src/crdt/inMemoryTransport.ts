/**
 * In-Memory CRDT Transport Implementation
 * 
 * Provides in-memory message passing for CRDT gossip protocol.
 * Useful for testing and local examples.
 */

import type { NodeId } from '../common/index.js';
import type { CRDTTransport } from '../integration/transport/crdtTransport.js';

export class InMemoryCRDTTransport implements CRDTTransport {
  private handlers: Map<NodeId, (msg: any) => void> = new Map();

  registerHandler(nodeId: NodeId, handler: (msg: any) => void): void {
    this.handlers.set(nodeId, handler);
  }

  send(to: NodeId, message: any): void {
    const handler = this.handlers.get(to);
    if (handler) {
      // Simulate async delivery
      setTimeout(() => handler(message), 0);
    }
  }

  broadcast(peers: NodeId[], message: any): void {
    peers.forEach(peer => this.send(peer, message));
  }
}
