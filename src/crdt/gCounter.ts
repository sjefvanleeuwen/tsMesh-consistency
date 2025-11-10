/**
 * G-Counter: Grow-only Counter CRDT
 * 
 * A state-based CRDT that implements a counter that can only increase.
 * Each node maintains its own increment count.
 * Merge operation takes the maximum of each node's count.
 */

import type { NodeId } from '../common/index.js';

export class GCounter {
  private counts: Map<NodeId, number> = new Map();

  increment(nodeId: NodeId, amount: number = 1): void {
    const current = this.counts.get(nodeId) || 0;
    this.counts.set(nodeId, current + amount);
  }

  getValue(): number {
    let sum = 0;
    for (const count of this.counts.values()) {
      sum += count;
    }
    return sum;
  }

  merge(other: GCounter): void {
    for (const [nodeId, count] of other.counts.entries()) {
      const current = this.counts.get(nodeId) || 0;
      this.counts.set(nodeId, Math.max(current, count));
    }
  }

  getState(): Map<NodeId, number> {
    return new Map(this.counts);
  }
}
