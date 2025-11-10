/**
 * Common types shared between Raft and CRDT implementations
 */

/**
 * Node identifier in the distributed system
 */
export type NodeId = string;

/**
 * Generic state machine interface
 * Can be implemented by different consensus algorithms
 */
export interface StateMachine<T = any> {
  /**
   * Apply a command to the state machine
   */
  apply(command: T): any;

  /**
   * Get current state snapshot
   */
  getState(): any;

  /**
   * Reset state machine
   */
  reset(): void;
}
