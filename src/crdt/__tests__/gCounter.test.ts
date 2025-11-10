/**
 * Tests for G-Counter CRDT
 */

import { describe, it, expect } from 'vitest';
import { GCounter } from '../gCounter.js';

describe('GCounter', () => {
  it('should start with value 0', () => {
    const counter = new GCounter();
    expect(counter.getValue()).toBe(0);
  });

  it('should increment for a node', () => {
    const counter = new GCounter();
    counter.increment('node1', 5);
    expect(counter.getValue()).toBe(5);
  });

  it('should sum increments from multiple nodes', () => {
    const counter = new GCounter();
    counter.increment('node1', 5);
    counter.increment('node2', 3);
    counter.increment('node3', 7);
    expect(counter.getValue()).toBe(15);
  });

  it('should handle multiple increments from same node', () => {
    const counter = new GCounter();
    counter.increment('node1', 2);
    counter.increment('node1', 3);
    counter.increment('node1', 5);
    expect(counter.getValue()).toBe(10);
  });

  it('should merge two counters taking max per node', () => {
    const counter1 = new GCounter();
    counter1.increment('node1', 10);
    counter1.increment('node2', 5);

    const counter2 = new GCounter();
    counter2.increment('node1', 8);  // Lower than counter1
    counter2.increment('node2', 12); // Higher than counter1
    counter2.increment('node3', 3);  // New node

    counter1.merge(counter2);

    // Should take max: node1=10, node2=12, node3=3
    expect(counter1.getValue()).toBe(25);
  });

  it('should be idempotent - merging same state twice has no effect', () => {
    const counter1 = new GCounter();
    counter1.increment('node1', 5);

    const counter2 = new GCounter();
    counter2.increment('node1', 5);

    counter1.merge(counter2);
    const firstValue = counter1.getValue();

    counter1.merge(counter2);
    const secondValue = counter1.getValue();

    expect(firstValue).toBe(secondValue);
    expect(firstValue).toBe(5);
  });

  it('should be commutative - merge order does not matter', () => {
    const counter1a = new GCounter();
    counter1a.increment('node1', 5);
    counter1a.increment('node2', 3);

    const counter1b = new GCounter();
    counter1b.increment('node1', 5);
    counter1b.increment('node2', 3);

    const counter2 = new GCounter();
    counter2.increment('node1', 8);
    counter2.increment('node3', 4);

    const counter3 = new GCounter();
    counter3.increment('node2', 7);
    counter3.increment('node3', 2);

    // Merge in order: 1 <- 2 <- 3
    counter1a.merge(counter2);
    counter1a.merge(counter3);

    // Merge in order: 1 <- 3 <- 2
    counter1b.merge(counter3);
    counter1b.merge(counter2);

    expect(counter1a.getValue()).toBe(counter1b.getValue());
  });

  it('should support getting state snapshot', () => {
    const counter = new GCounter();
    counter.increment('node1', 5);
    counter.increment('node2', 3);

    const state = counter.getState();
    expect(state.get('node1')).toBe(5);
    expect(state.get('node2')).toBe(3);
  });

  it('should handle concurrent increments correctly', () => {
    // Simulate two nodes incrementing concurrently
    const counter1 = new GCounter();
    const counter2 = new GCounter();

    // Node1 increments on both replicas
    counter1.increment('node1', 5);
    counter2.increment('node1', 5);

    // Node2 increments only on counter2
    counter2.increment('node2', 3);

    // After gossip, both should converge
    counter1.merge(counter2);
    counter2.merge(counter1);

    expect(counter1.getValue()).toBe(8);
    expect(counter2.getValue()).toBe(8);
  });
});
