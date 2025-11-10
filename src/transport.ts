/**
 * Transport layer for RPC communication between Raft nodes
 */

import { NodeId, RaftRPCRequest, RaftRPCResponse } from './types.js';

// Node.js timers
declare global {
  function setTimeout(callback: () => void, ms: number): any;
}

/**
 * Transport interface for sending RPCs between nodes
 */
export interface Transport<T = any> {
  send(to: NodeId, message: RaftRPCRequest<T>): Promise<RaftRPCResponse>;
  broadcast(peers: NodeId[], message: RaftRPCRequest<T>): Promise<RaftRPCResponse[]>;
}

/**
 * In-memory transport for testing (simulates network)
 */
export class InMemoryTransport<T = any> implements Transport<T> {
  private handlers: Map<NodeId, (message: RaftRPCRequest<T>) => Promise<RaftRPCResponse>>;
  private networkDelay: number;
  private dropRate: number;

  constructor(options: { networkDelay?: number; dropRate?: number } = {}) {
    this.handlers = new Map();
    this.networkDelay = options.networkDelay ?? 0;
    this.dropRate = options.dropRate ?? 0;
  }

  /**
   * Register a message handler for a node
   */
  registerHandler(
    nodeId: NodeId,
    handler: (message: RaftRPCRequest<T>) => Promise<RaftRPCResponse>
  ): void {
    this.handlers.set(nodeId, handler);
  }

  /**
   * Unregister handler
   */
  unregisterHandler(nodeId: NodeId): void {
    this.handlers.delete(nodeId);
  }

  /**
   * Send RPC to a specific node
   */
  async send(to: NodeId, message: RaftRPCRequest<T>): Promise<RaftRPCResponse> {
    // Simulate packet loss
    if (Math.random() < this.dropRate) {
      throw new Error('Network error: packet dropped');
    }

    // Simulate network delay
    if (this.networkDelay > 0) {
      await this.delay(this.networkDelay);
    }

    const handler = this.handlers.get(to);
    if (!handler) {
      throw new Error(`No handler registered for node ${to}`);
    }

    return handler(message);
  }

  /**
   * Broadcast RPC to multiple nodes
   */
  async broadcast(peers: NodeId[], message: RaftRPCRequest<T>): Promise<RaftRPCResponse[]> {
    const promises = peers.map((peer) =>
      this.send(peer, message).catch(() => {
        // Return error response for failed sends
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

  /**
   * Set network delay (for testing)
   */
  setNetworkDelay(delay: number): void {
    this.networkDelay = delay;
  }

  /**
   * Set packet drop rate (for testing)
   */
  setDropRate(rate: number): void {
    this.dropRate = rate;
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
