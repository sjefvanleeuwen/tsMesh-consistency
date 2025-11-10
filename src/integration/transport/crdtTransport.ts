/**
 * CRDT Transport Interface
 * 
 * Implement this interface to integrate CRDT with your own transport layer.
 * The transport handles gossip-based message propagation between CRDT nodes.
 */

import type { NodeId } from '../../common/index.js';

/**
 * Transport Interface for CRDT Gossip Protocol
 * 
 * Implement this interface to provide your own transport layer.
 * Examples: HTTP, WebSocket, UDP multicast, Message Queue, PubSub
 * 
 * Unlike Raft's request-response pattern, CRDT uses one-way message broadcast
 * for eventual consistency through gossip.
 */
export interface CRDTTransport {
  /**
   * Send a message to a specific node (fire-and-forget)
   * 
   * @param to - Target node identifier
   * @param message - Gossip message (counter/register/set update)
   * 
   * Note: This is fire-and-forget. No response expected.
   */
  send(to: NodeId, message: any): void;

  /**
   * Broadcast a message to multiple nodes
   * 
   * @param peers - Array of target node identifiers
   * @param message - Gossip message to broadcast
   * 
   * Note: Fire-and-forget broadcast. Messages may be lost.
   */
  broadcast(peers: NodeId[], message: any): void;

  /**
   * Register a message handler for incoming messages
   * 
   * @param nodeId - This node's identifier
   * @param handler - Function to call when messages arrive
   */
  registerHandler(nodeId: NodeId, handler: (msg: any) => void): void;
}

/**
 * CRDT Message Types
 * 
 * These are the message formats used by CRDTNode for gossip.
 * Your transport implementation should handle these message types.
 */

export interface CounterUpdateMessage {
  type: 'counter-update';
  from: NodeId;
  name: string;
  state: [NodeId, number][]; // Array of [nodeId, count] pairs
}

export interface RegisterUpdateMessage {
  type: 'register-update';
  from: NodeId;
  name: string;
  state: {
    value: any;
    timestamp: number;
    nodeId: NodeId | null;
  };
}

export interface SetUpdateMessage {
  type: 'set-update';
  from: NodeId;
  name: string;
  state: {
    elements: [any, string[]][]; // [value, tags[]]
    removed: string[];
  };
}

export type CRDTMessage = CounterUpdateMessage | RegisterUpdateMessage | SetUpdateMessage;
