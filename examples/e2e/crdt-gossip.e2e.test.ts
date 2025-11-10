/**
 * CRDT Gossip E2E Tests
 * 
 * End-to-end tests for CRDT eventual consistency with gossip protocol.
 * Tests convergence, conflict resolution, and partition tolerance.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { CRDTNode, InMemoryCRDTTransport } from '../../src/index.js';

describe('CRDT Gossip - E2E Tests', () => {
  let transport: InMemoryCRDTTransport;
  let nodes: CRDTNode[] = [];

  beforeEach(() => {
    transport = new InMemoryCRDTTransport();
    nodes = [];
  });

  afterEach(() => {
    // Stop all nodes
    nodes.forEach(node => node.stop());
    nodes = [];
  });

  async function waitForConvergence(delayMs = 1500): Promise<void> {
    await new Promise(resolve => setTimeout(resolve, delayMs));
  }

  function createNodes(count: number, gossipIntervalMs = 500): CRDTNode[] {
    const nodeIds = Array.from({ length: count }, (_, i) => `node${i + 1}`);
    
    const createdNodes = nodeIds.map(nodeId => {
      const peers = nodeIds.filter(id => id !== nodeId);
      const node = new CRDTNode(nodeId, peers, transport);
      node.start(gossipIntervalMs);
      return node;
    });

    nodes.push(...createdNodes);
    return createdNodes;
  }

  describe('G-Counter Convergence', () => {
    it('should converge counter values across 3 nodes', async () => {
      const [node1, node2, node3] = createNodes(3);

      // Each node increments concurrently
      node1.incrementCounter('likes', 5);
      node2.incrementCounter('likes', 3);
      node3.incrementCounter('likes', 7);

      // Before gossip - each node only knows its own increment
      expect(node1.getCounter('likes')).toBe(5);
      expect(node2.getCounter('likes')).toBe(3);
      expect(node3.getCounter('likes')).toBe(7);

      // Wait for gossip convergence
      await waitForConvergence();

      // After gossip - all nodes converge to sum
      expect(node1.getCounter('likes')).toBe(15);
      expect(node2.getCounter('likes')).toBe(15);
      expect(node3.getCounter('likes')).toBe(15);
    });

    it('should handle multiple counters independently', async () => {
      const [node1, node2, node3] = createNodes(3);

      // Different counters
      node1.incrementCounter('likes', 10);
      node2.incrementCounter('shares', 5);
      node3.incrementCounter('comments', 3);

      await waitForConvergence();

      // All nodes should have all counters
      for (const node of [node1, node2, node3]) {
        expect(node.getCounter('likes')).toBe(10);
        expect(node.getCounter('shares')).toBe(5);
        expect(node.getCounter('comments')).toBe(3);
      }
    });

    it('should converge with 5 nodes', async () => {
      const nodes = createNodes(5);

      // Each node increments different amounts
      nodes.forEach((node, i) => {
        node.incrementCounter('total', i + 1);
      });

      await waitForConvergence(2000); // More nodes need more time

      // All should converge to 1+2+3+4+5 = 15
      nodes.forEach(node => {
        expect(node.getCounter('total')).toBe(15);
      });
    });

    it('should handle rapid increments', async () => {
      const [node1, node2] = createNodes(2);

      // Rapid increments
      for (let i = 0; i < 10; i++) {
        node1.incrementCounter('rapid', 1);
        node2.incrementCounter('rapid', 1);
      }

      await waitForConvergence();

      // Should converge to 20 (10 from each)
      expect(node1.getCounter('rapid')).toBe(20);
      expect(node2.getCounter('rapid')).toBe(20);
    });
  });

  describe('LWW-Register Convergence', () => {
    it('should converge to last write', async () => {
      const [node1, node2, node3] = createNodes(3);

      // Sequential writes with delays
      node1.setRegister('status', 'online');
      await new Promise(resolve => setTimeout(resolve, 100));
      
      node2.setRegister('status', 'busy');
      await new Promise(resolve => setTimeout(resolve, 100));
      
      node3.setRegister('status', 'offline');

      await waitForConvergence();

      // All should converge to latest write
      expect(node1.getRegister('status')).toBe('offline');
      expect(node2.getRegister('status')).toBe('offline');
      expect(node3.getRegister('status')).toBe('offline');
    });

    it('should handle concurrent writes with timestamp resolution', async () => {
      const [node1, node2, node3] = createNodes(3);

      // Truly concurrent writes (no delay)
      node1.setRegister('color', 'red');
      node2.setRegister('color', 'blue');
      node3.setRegister('color', 'green');

      await waitForConvergence();

      // All should converge to same value (latest timestamp wins)
      const value1 = node1.getRegister('color');
      const value2 = node2.getRegister('color');
      const value3 = node3.getRegister('color');

      expect(value1).toBe(value2);
      expect(value2).toBe(value3);
      expect(['red', 'blue', 'green']).toContain(value1);
    });

    it('should handle multiple registers independently', async () => {
      const [node1, node2] = createNodes(2);

      node1.setRegister('name', 'Alice');
      node2.setRegister('age', '30');

      await waitForConvergence();

      expect(node1.getRegister('name')).toBe('Alice');
      expect(node1.getRegister('age')).toBe('30');
      expect(node2.getRegister('name')).toBe('Alice');
      expect(node2.getRegister('age')).toBe('30');
    });

    it('should overwrite with newer updates after convergence', async () => {
      const [node1, node2] = createNodes(2);

      node1.setRegister('version', 'v1.0');
      await waitForConvergence();

      // Both should have v1.0
      expect(node1.getRegister('version')).toBe('v1.0');
      expect(node2.getRegister('version')).toBe('v1.0');

      // Update to v2.0
      node2.setRegister('version', 'v2.0');
      await waitForConvergence();

      // Both should have v2.0
      expect(node1.getRegister('version')).toBe('v2.0');
      expect(node2.getRegister('version')).toBe('v2.0');
    });
  });

  describe('OR-Set Convergence', () => {
    it('should converge set additions across nodes', async () => {
      const [node1, node2, node3] = createNodes(3);

      node1.addToSet('tags', 'typescript');
      node2.addToSet('tags', 'distributed');
      node3.addToSet('tags', 'consensus');

      await waitForConvergence();

      // All nodes should have all tags
      for (const node of [node1, node2, node3]) {
        const tags = node.getSet('tags');
        expect(tags).toContain('typescript');
        expect(tags).toContain('distributed');
        expect(tags).toContain('consensus');
        expect(tags).toHaveLength(3);
      }
    });

    it('should handle add-wins semantics for concurrent add/remove', async () => {
      const [node1, node2] = createNodes(2);

      // First converge on having 'item'
      node1.addToSet('items', 'item');
      await waitForConvergence();

      // Concurrent: node1 adds again, node2 removes
      node1.addToSet('items', 'item');
      node2.removeFromSet('items', 'item');

      await waitForConvergence();

      // Add-wins: item should still be present
      expect(node1.getSet('items')).toContain('item');
      expect(node2.getSet('items')).toContain('item');
    });

    it('should handle remove after convergence', async () => {
      const [node1, node2] = createNodes(2);

      node1.addToSet('fruits', 'apple');
      node1.addToSet('fruits', 'banana');
      await waitForConvergence();

      // Both should have both fruits
      expect(node1.getSet('fruits')).toHaveLength(2);
      expect(node2.getSet('fruits')).toHaveLength(2);

      // Remove one
      node1.removeFromSet('fruits', 'banana');
      await waitForConvergence();

      // Both should only have apple
      expect(node1.getSet('fruits')).toEqual(['apple']);
      expect(node2.getSet('fruits')).toEqual(['apple']);
    });

    it('should handle multiple sets independently', async () => {
      const [node1, node2] = createNodes(2);

      node1.addToSet('colors', 'red');
      node2.addToSet('colors', 'blue');
      node1.addToSet('sizes', 'small');
      node2.addToSet('sizes', 'large');

      await waitForConvergence();

      for (const node of [node1, node2]) {
        expect(node.getSet('colors')).toContain('red');
        expect(node.getSet('colors')).toContain('blue');
        expect(node.getSet('sizes')).toContain('small');
        expect(node.getSet('sizes')).toContain('large');
      }
    });

    it('should handle complex concurrent operations', async () => {
      const [node1, node2, node3] = createNodes(3);

      // Setup initial state
      node1.addToSet('team', 'Alice');
      node1.addToSet('team', 'Bob');
      await waitForConvergence();

      // Concurrent operations
      node1.addToSet('team', 'Charlie');
      node2.removeFromSet('team', 'Bob');
      node3.addToSet('team', 'Dave');

      await waitForConvergence();

      // All nodes should converge
      const team1 = node1.getSet('team').sort();
      const team2 = node2.getSet('team').sort();
      const team3 = node3.getSet('team').sort();

      expect(team1).toEqual(team2);
      expect(team2).toEqual(team3);
      
      // Should have Alice (kept), Charlie (added), Dave (added)
      // Bob removed (no concurrent add)
      expect(team1).toContain('Alice');
      expect(team1).toContain('Charlie');
      expect(team1).toContain('Dave');
      expect(team1).not.toContain('Bob');
    });
  });

  describe('Mixed CRDT Operations', () => {
    it('should handle all CRDT types simultaneously', async () => {
      const [node1, node2, node3] = createNodes(3);

      // Mix of operations
      node1.incrementCounter('views', 100);
      node2.setRegister('title', 'CRDT Demo');
      node3.addToSet('authors', 'Alice');
      
      node1.setRegister('status', 'published');
      node2.addToSet('authors', 'Bob');
      node3.incrementCounter('views', 50);

      await waitForConvergence();

      // All CRDTs should converge independently
      for (const node of [node1, node2, node3]) {
        expect(node.getCounter('views')).toBe(150);
        expect(node.getRegister('title')).toBe('CRDT Demo');
        expect(node.getRegister('status')).toBe('published');
        const authors = node.getSet('authors');
        expect(authors).toContain('Alice');
        expect(authors).toContain('Bob');
      }
    });

    it('should maintain consistency across multiple update rounds', async () => {
      const [node1, node2] = createNodes(2);

      // Round 1
      node1.incrementCounter('score', 10);
      node2.setRegister('player', 'Player1');
      await waitForConvergence();

      // Round 2
      node1.addToSet('achievements', 'speedrun');
      node2.incrementCounter('score', 5);
      await waitForConvergence();

      // Round 3
      node1.setRegister('player', 'Player2');
      node2.addToSet('achievements', 'perfectionist');
      await waitForConvergence();

      // Final state should be consistent
      expect(node1.getCounter('score')).toBe(15);
      expect(node2.getCounter('score')).toBe(15);
      expect(node1.getRegister('player')).toBe('Player2');
      expect(node2.getRegister('player')).toBe('Player2');
      
      const ach1 = node1.getSet('achievements');
      const ach2 = node2.getSet('achievements');
      expect(ach1).toEqual(ach2);
      expect(ach1).toContain('speedrun');
      expect(ach1).toContain('perfectionist');
    });
  });

  describe('Network Partition Tolerance', () => {
    it('should converge after simulated partition', async () => {
      const [node1, node2, node3] = createNodes(3);

      // Initial state
      node1.incrementCounter('total', 1);
      await waitForConvergence();

      // Simulate partition: stop node3
      node3.stop();
      await new Promise(resolve => setTimeout(resolve, 200)); // Let stop take effect

      // Operations during partition
      node1.incrementCounter('total', 2);
      node2.incrementCounter('total', 3);
      await waitForConvergence();

      // Node1 and Node2 should have converged
      expect(node1.getCounter('total')).toBe(6); // 1+2+3
      expect(node2.getCounter('total')).toBe(6);
      // Node3 might have received updates before stopping, so check it's <= 6
      expect(node3.getCounter('total')).toBeGreaterThanOrEqual(1);
      expect(node3.getCounter('total')).toBeLessThanOrEqual(6);

      // Heal partition: restart node3
      node3.start(500);
      await waitForConvergence();

      // All should converge
      expect(node1.getCounter('total')).toBe(6);
      expect(node2.getCounter('total')).toBe(6);
      expect(node3.getCounter('total')).toBe(6);
    });

    it('should handle split-brain scenario gracefully', async () => {
      const [node1, node2, node3, node4] = createNodes(4);

      await waitForConvergence(500);

      // Simulate split: [node1, node2] and [node3, node4]
      node1.stop();
      node2.stop();

      // Recreate with limited peers
      const partition1Node1 = new CRDTNode('node1', ['node2'], transport);
      const partition1Node2 = new CRDTNode('node2', ['node1'], transport);
      partition1Node1.start(500);
      partition1Node2.start(500);
      nodes.push(partition1Node1, partition1Node2);

      node3.stop();
      node4.stop();
      
      const partition2Node3 = new CRDTNode('node3', ['node4'], transport);
      const partition2Node4 = new CRDTNode('node4', ['node3'], transport);
      partition2Node3.start(500);
      partition2Node4.start(500);
      nodes.push(partition2Node3, partition2Node4);

      // Both partitions operate independently
      partition1Node1.setRegister('leader', 'partition1');
      partition2Node3.setRegister('leader', 'partition2');
      
      partition1Node1.incrementCounter('ops', 5);
      partition2Node3.incrementCounter('ops', 7);

      await waitForConvergence();

      // Each partition converges internally
      expect(partition1Node1.getCounter('ops')).toBe(5);
      expect(partition1Node2.getCounter('ops')).toBe(5);
      expect(partition2Node3.getCounter('ops')).toBe(7);
      expect(partition2Node4.getCounter('ops')).toBe(7);

      // Heal: recreate with full connectivity
      partition1Node1.stop();
      partition1Node2.stop();
      partition2Node3.stop();
      partition2Node4.stop();

      const healedNodes = createNodes(4, 500);
      
      // Manually restore state (simulating persistence)
      healedNodes[0].incrementCounter('ops', 5);
      healedNodes[2].incrementCounter('ops', 7);

      await waitForConvergence(2000);

      // All should converge to combined state
      healedNodes.forEach(node => {
        expect(node.getCounter('ops')).toBe(12); // 5 + 7
      });
    });
  });

  describe('Performance and Scalability', () => {
    it('should handle fast gossip intervals', async () => {
      const [node1, node2] = createNodes(2);
      
      // Stop and restart with faster gossip
      node1.stop();
      node2.stop();
      
      const fast1 = new CRDTNode('node1', ['node2'], transport);
      const fast2 = new CRDTNode('node2', ['node1'], transport);
      fast1.start(100); // 100ms gossip
      fast2.start(100);
      nodes.push(fast1, fast2);

      fast1.incrementCounter('fast', 5);
      fast2.incrementCounter('fast', 10);

      // Should converge quickly
      await new Promise(resolve => setTimeout(resolve, 500));

      expect(fast1.getCounter('fast')).toBe(15);
      expect(fast2.getCounter('fast')).toBe(15);
    });

    it('should converge with many CRDT instances', async () => {
      const [node1, node2] = createNodes(2);

      // Create many counters
      for (let i = 0; i < 20; i++) {
        node1.incrementCounter(`counter${i}`, i);
        node2.incrementCounter(`counter${i}`, i * 2);
      }

      await waitForConvergence(2000);

      // All should converge
      for (let i = 0; i < 20; i++) {
        const expected = i + (i * 2); // i + 2i = 3i
        expect(node1.getCounter(`counter${i}`)).toBe(expected);
        expect(node2.getCounter(`counter${i}`)).toBe(expected);
      }
    });

    it('should handle node join after operations', async () => {
      const [node1, node2] = createNodes(2);

      // Operations before node3 joins
      node1.incrementCounter('early', 10);
      node2.setRegister('init', 'true');
      await waitForConvergence();

      // New node joins
      const node3 = new CRDTNode('node3', ['node1', 'node2'], transport);
      node3.start(500);
      nodes.push(node3);

      // Update existing nodes to know about node3
      node1.stop();
      node2.stop();
      
      const updated1 = new CRDTNode('node1', ['node2', 'node3'], transport);
      const updated2 = new CRDTNode('node2', ['node1', 'node3'], transport);
      updated1.start(500);
      updated2.start(500);
      
      // Restore state
      updated1.incrementCounter('early', 10);
      updated2.setRegister('init', 'true');
      nodes.push(updated1, updated2);

      await waitForConvergence(2000);

      // New node should catch up
      expect(node3.getCounter('early')).toBe(10);
      expect(node3.getRegister('init')).toBe('true');
    });
  });
});
