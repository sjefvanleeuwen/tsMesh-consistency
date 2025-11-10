/**
 * LWW-Register: Last-Write-Wins Register CRDT
 * 
 * A state-based CRDT that stores a single value.
 * Uses timestamps to resolve conflicts - the most recent write wins.
 * In case of timestamp ties, uses node ID for deterministic ordering.
 */

import type { NodeId } from '../common/index.js';

export class LWWRegister<T> {
  private value: T | null = null;
  private timestamp: number = 0;
  private nodeId: NodeId | null = null;

  set(value: T, nodeId: NodeId, timestamp: number = Date.now()): void {
    if (timestamp > this.timestamp || 
        (timestamp === this.timestamp && nodeId > this.nodeId!)) {
      this.value = value;
      this.timestamp = timestamp;
      this.nodeId = nodeId;
    }
  }

  get(): T | null {
    return this.value;
  }

  merge(other: LWWRegister<T>): void {
    if (other.timestamp > this.timestamp ||
        (other.timestamp === this.timestamp && other.nodeId! > this.nodeId!)) {
      this.value = other.value;
      this.timestamp = other.timestamp;
      this.nodeId = other.nodeId;
    }
  }

  getState() {
    return { value: this.value, timestamp: this.timestamp, nodeId: this.nodeId };
  }
}
