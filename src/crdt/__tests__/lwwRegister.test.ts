/**
 * Tests for LWW-Register CRDT
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { LWWRegister } from '../lwwRegister.js';

describe('LWWRegister', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('should start with null value', () => {
    const register = new LWWRegister();
    expect(register.get()).toBeNull();
  });

  it('should set and get a value', () => {
    const register = new LWWRegister<string>();
    register.set('hello', 'node1', 1000);
    expect(register.get()).toBe('hello');
  });

  it('should update to latest timestamp', () => {
    const register = new LWWRegister<string>();
    register.set('first', 'node1', 1000);
    register.set('second', 'node1', 2000);
    register.set('third', 'node1', 3000);
    
    expect(register.get()).toBe('third');
  });

  it('should ignore older timestamps', () => {
    const register = new LWWRegister<string>();
    register.set('latest', 'node1', 3000);
    register.set('older', 'node1', 1000);
    
    expect(register.get()).toBe('latest');
  });

  it('should merge and keep latest timestamp', () => {
    const register1 = new LWWRegister<string>();
    register1.set('old', 'node1', 1000);

    const register2 = new LWWRegister<string>();
    register2.set('new', 'node2', 2000);

    register1.merge(register2);
    expect(register1.get()).toBe('new');
  });

  it('should use node ID as tie-breaker when timestamps equal', () => {
    const register1 = new LWWRegister<string>();
    register1.set('valueA', 'node1', 1000);

    const register2 = new LWWRegister<string>();
    register2.set('valueB', 'node2', 1000);

    // node2 > node1 alphabetically
    register1.merge(register2);
    expect(register1.get()).toBe('valueB');
  });

  it('should be idempotent - merging same state twice has no effect', () => {
    const register1 = new LWWRegister<number>();
    register1.set(42, 'node1', 1000);

    const register2 = new LWWRegister<number>();
    register2.set(42, 'node1', 1000);

    register1.merge(register2);
    const firstValue = register1.get();

    register1.merge(register2);
    const secondValue = register1.get();

    expect(firstValue).toBe(secondValue);
    expect(firstValue).toBe(42);
  });

  it('should be commutative - merge order does not matter', () => {
    const register1a = new LWWRegister<string>();
    register1a.set('value1', 'node1', 1000);

    const register1b = new LWWRegister<string>();
    register1b.set('value1', 'node1', 1000);

    const register2 = new LWWRegister<string>();
    register2.set('value2', 'node2', 2000);

    const register3 = new LWWRegister<string>();
    register3.set('value3', 'node3', 3000);

    // Merge in order: 1 <- 2 <- 3
    register1a.merge(register2);
    register1a.merge(register3);

    // Merge in order: 1 <- 3 <- 2
    register1b.merge(register3);
    register1b.merge(register2);

    expect(register1a.get()).toBe(register1b.get());
    expect(register1a.get()).toBe('value3');
  });

  it('should handle concurrent writes with different timestamps', () => {
    const register1 = new LWWRegister<string>();
    const register2 = new LWWRegister<string>();

    // Concurrent writes
    register1.set('node1-value', 'node1', 1500);
    register2.set('node2-value', 'node2', 2000);

    // After gossip, both should converge to latest
    register1.merge(register2);
    register2.merge(register1);

    expect(register1.get()).toBe('node2-value');
    expect(register2.get()).toBe('node2-value');
  });

  it('should get state snapshot', () => {
    const register = new LWWRegister<string>();
    register.set('test', 'node1', 12345);

    const state = register.getState();
    expect(state.value).toBe('test');
    expect(state.timestamp).toBe(12345);
    expect(state.nodeId).toBe('node1');
  });

  it('should handle objects as values', () => {
    const register = new LWWRegister<{ name: string; age: number }>();
    register.set({ name: 'Alice', age: 30 }, 'node1', 1000);
    
    const value = register.get();
    expect(value).toEqual({ name: 'Alice', age: 30 });
  });

  it('should converge after multiple concurrent updates', () => {
    const registers = [
      new LWWRegister<string>(),
      new LWWRegister<string>(),
      new LWWRegister<string>(),
    ];

    // Each node writes at different times
    registers[0].set('val0', 'node0', 1000);
    registers[1].set('val1', 'node1', 2000);
    registers[2].set('val2', 'node2', 3000);

    // Gossip protocol - everyone merges with everyone
    for (let i = 0; i < registers.length; i++) {
      for (let j = 0; j < registers.length; j++) {
        if (i !== j) {
          registers[i].merge(registers[j]);
        }
      }
    }

    // All should converge to the latest write
    expect(registers[0].get()).toBe('val2');
    expect(registers[1].get()).toBe('val2');
    expect(registers[2].get()).toBe('val2');
  });
});
