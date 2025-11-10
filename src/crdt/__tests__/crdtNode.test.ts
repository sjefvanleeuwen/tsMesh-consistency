/**
 * Tests for CRDTNode - gossip protocol and integration
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CRDTNode } from '../crdtNode.js';
import { InMemoryCRDTTransport } from '../inMemoryTransport.js';

describe('CRDTNode', () => {
  let transport: InMemoryCRDTTransport;
  let node1: CRDTNode;
  let node2: CRDTNode;
  let node3: CRDTNode;

  beforeEach(() => {
    transport = new InMemoryCRDTTransport();
    node1 = new CRDTNode('node1', ['node2', 'node3'], transport);
    node2 = new CRDTNode('node2', ['node1', 'node3'], transport);
    node3 = new CRDTNode('node3', ['node1', 'node2'], transport);
  });

  afterEach(() => {
    node1.stop();
    node2.stop();
    node3.stop();
  });

  describe('Counter Operations', () => {
    it('should increment counter locally', () => {
      node1.incrementCounter('likes', 5);
      expect(node1.getCounter('likes')).toBe(5);
    });

    it('should return 0 for non-existent counter', () => {
      expect(node1.getCounter('nonexistent')).toBe(0);
    });

    it('should propagate counter updates via gossip', async () => {
      node1.incrementCounter('likes', 5);
      
      // Wait for gossip
      await new Promise(resolve => setTimeout(resolve, 50));
      
      expect(node2.getCounter('likes')).toBe(5);
      expect(node3.getCounter('likes')).toBe(5);
    });

    it('should merge concurrent counter increments', async () => {
      node1.incrementCounter('likes', 5);
      node2.incrementCounter('likes', 3);
      node3.incrementCounter('likes', 7);
      
      // Wait for gossip convergence
      await new Promise(resolve => setTimeout(resolve, 100));
      
      expect(node1.getCounter('likes')).toBe(15);
      expect(node2.getCounter('likes')).toBe(15);
      expect(node3.getCounter('likes')).toBe(15);
    });
  });

  describe('Register Operations', () => {
    it('should set register value locally', () => {
      node1.setRegister('status', 'online');
      expect(node1.getRegister('status')).toBe('online');
    });

    it('should return null for non-existent register', () => {
      expect(node1.getRegister('nonexistent')).toBeNull();
    });

    it('should propagate register updates via gossip', async () => {
      node1.setRegister('status', 'online');
      
      // Wait for gossip
      await new Promise(resolve => setTimeout(resolve, 50));
      
      expect(node2.getRegister('status')).toBe('online');
      expect(node3.getRegister('status')).toBe('online');
    });

    it('should resolve concurrent register writes with LWW', async () => {
      // Write at different times
      node1.setRegister('status', 'online');
      await new Promise(resolve => setTimeout(resolve, 10));
      node2.setRegister('status', 'busy');
      await new Promise(resolve => setTimeout(resolve, 10));
      node3.setRegister('status', 'offline');
      
      // Wait for gossip convergence
      await new Promise(resolve => setTimeout(resolve, 100));
      
      // All should converge to the latest write
      const finalValue = node1.getRegister('status');
      expect(node2.getRegister('status')).toBe(finalValue);
      expect(node3.getRegister('status')).toBe(finalValue);
      expect(finalValue).toBe('offline');
    });
  });

  describe('Set Operations', () => {
    it('should add to set locally', () => {
      node1.addToSet('tags', 'typescript');
      expect(node1.getSet('tags')).toContain('typescript');
    });

    it('should remove from set locally', () => {
      node1.addToSet('tags', 'typescript');
      node1.removeFromSet('tags', 'typescript');
      expect(node1.getSet('tags')).not.toContain('typescript');
    });

    it('should return empty array for non-existent set', () => {
      expect(node1.getSet('nonexistent')).toEqual([]);
    });

    it('should propagate set additions via gossip', async () => {
      node1.addToSet('tags', 'typescript');
      
      // Wait for gossip
      await new Promise(resolve => setTimeout(resolve, 50));
      
      expect(node2.getSet('tags')).toContain('typescript');
      expect(node3.getSet('tags')).toContain('typescript');
    });

    it('should merge concurrent set operations', async () => {
      node1.addToSet('tags', 'typescript');
      node2.addToSet('tags', 'distributed');
      node3.addToSet('tags', 'consensus');
      
      // Wait for gossip convergence
      await new Promise(resolve => setTimeout(resolve, 100));
      
      const tags1 = node1.getSet('tags').sort();
      const tags2 = node2.getSet('tags').sort();
      const tags3 = node3.getSet('tags').sort();
      
      expect(tags1).toEqual(['consensus', 'distributed', 'typescript']);
      expect(tags2).toEqual(tags1);
      expect(tags3).toEqual(tags1);
    });

    it('should implement add-wins semantics', async () => {
      // Initial state
      node1.addToSet('tags', 'test');
      await new Promise(resolve => setTimeout(resolve, 50));
      
      // Concurrent operations: one removes, one adds
      node2.removeFromSet('tags', 'test');
      node1.addToSet('tags', 'test'); // Re-add concurrently
      
      // Wait for gossip convergence
      await new Promise(resolve => setTimeout(resolve, 100));
      
      // Add should win - all nodes should have 'test'
      expect(node1.getSet('tags')).toContain('test');
      expect(node2.getSet('tags')).toContain('test');
      expect(node3.getSet('tags')).toContain('test');
    });
  });

  describe('Gossip Protocol', () => {
    it('should start and stop gossip', () => {
      expect(() => node1.start(100)).not.toThrow();
      expect(() => node1.stop()).not.toThrow();
    });

    it('should gossip at regular intervals', async () => {
      node1.start(50); // Gossip every 50ms
      node1.incrementCounter('test', 1);
      
      // Wait for multiple gossip rounds
      await new Promise(resolve => setTimeout(resolve, 150));
      
      expect(node2.getCounter('test')).toBe(1);
      expect(node3.getCounter('test')).toBe(1);
    });

    it('should handle gossip to offline nodes gracefully', async () => {
      // Node2 is not part of the network
      const isolatedTransport = new InMemoryCRDTTransport();
      const isolatedNode = new CRDTNode('node2', ['node1', 'node3'], isolatedTransport);
      
      node1.incrementCounter('test', 5);
      
      // Wait for gossip
      await new Promise(resolve => setTimeout(resolve, 50));
      
      // Node1 and Node3 should have the update, isolated node should not
      expect(node1.getCounter('test')).toBe(5);
      expect(node3.getCounter('test')).toBe(5);
      expect(isolatedNode.getCounter('test')).toBe(0);
      
      isolatedNode.stop();
    });
  });

  describe('Node Info', () => {
    it('should return node ID', () => {
      expect(node1.getNodeId()).toBe('node1');
      expect(node2.getNodeId()).toBe('node2');
      expect(node3.getNodeId()).toBe('node3');
    });

    it('should return all state', () => {
      node1.incrementCounter('likes', 5);
      node1.setRegister('status', 'online');
      node1.addToSet('tags', 'typescript');
      
      const state = node1.getAllState();
      
      expect(state.nodeId).toBe('node1');
      expect(state.counters).toEqual([['likes', 5]]);
      expect(state.registers).toEqual([['status', 'online']]);
      expect(state.sets[0][1]).toContain('typescript');
    });
  });

  describe('Multiple CRDT Types', () => {
    it('should handle multiple counters independently', async () => {
      node1.incrementCounter('likes', 5);
      node1.incrementCounter('views', 10);
      
      await new Promise(resolve => setTimeout(resolve, 50));
      
      expect(node2.getCounter('likes')).toBe(5);
      expect(node2.getCounter('views')).toBe(10);
    });

    it('should handle multiple registers independently', async () => {
      node1.setRegister('name', 'Alice');
      node1.setRegister('status', 'online');
      
      await new Promise(resolve => setTimeout(resolve, 50));
      
      expect(node2.getRegister('name')).toBe('Alice');
      expect(node2.getRegister('status')).toBe('online');
    });

    it('should handle multiple sets independently', async () => {
      node1.addToSet('users', 'alice');
      node1.addToSet('admins', 'bob');
      
      await new Promise(resolve => setTimeout(resolve, 50));
      
      expect(node2.getSet('users')).toContain('alice');
      expect(node2.getSet('admins')).toContain('bob');
    });
  });

  describe('Convergence', () => {
    it('should converge after complex operations', async () => {
      // Complex scenario with all CRDT types
      node1.incrementCounter('score', 10);
      node2.incrementCounter('score', 15);
      node3.incrementCounter('score', 5);
      
      node1.setRegister('winner', 'node1');
      await new Promise(resolve => setTimeout(resolve, 10));
      node2.setRegister('winner', 'node2');
      
      node1.addToSet('players', 'alice');
      node2.addToSet('players', 'bob');
      node3.addToSet('players', 'charlie');
      
      // Wait for full convergence
      await new Promise(resolve => setTimeout(resolve, 200));
      
      // All nodes should have same counter value
      expect(node1.getCounter('score')).toBe(30);
      expect(node2.getCounter('score')).toBe(30);
      expect(node3.getCounter('score')).toBe(30);
      
      // All nodes should converge to latest register write
      const winner = node1.getRegister('winner');
      expect(node2.getRegister('winner')).toBe(winner);
      expect(node3.getRegister('winner')).toBe(winner);
      
      // All nodes should have all players
      const players1 = node1.getSet('players').sort();
      const players2 = node2.getSet('players').sort();
      const players3 = node3.getSet('players').sort();
      
      expect(players1).toEqual(['alice', 'bob', 'charlie']);
      expect(players2).toEqual(players1);
      expect(players3).toEqual(players1);
    });
  });
});
