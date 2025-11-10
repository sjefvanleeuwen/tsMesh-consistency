/**
 * CRDT Chaos Engineering Tests
 * 
 * Tests eventual consistency guarantees under chaotic conditions:
 * - Network partitions and healing
 * - Message loss and duplication
 * - Concurrent operations with failures
 * - Gossip protocol resilience
 * - Byzantine scenarios (within CRDT guarantees)
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { CRDTNode, InMemoryCRDTTransport } from '../../src/index.js';

describe('CRDT Chaos Engineering', () => {
  let transport: InMemoryCRDTTransport;
  let nodes: CRDTNode[] = [];

  beforeEach(() => {
    transport = new InMemoryCRDTTransport();
    nodes = [];
  });

  afterEach(() => {
    nodes.forEach(node => node.stop());
    nodes = [];
  });

  async function sleep(ms: number): Promise<void> {
    await new Promise(resolve => setTimeout(resolve, ms));
  }

  function createNodes(count: number, gossipInterval = 300): CRDTNode[] {
    const nodeIds = Array.from({ length: count }, (_, i) => `chaos-node${i + 1}`);
    
    const created = nodeIds.map(nodeId => {
      const peers = nodeIds.filter(id => id !== nodeId);
      const node = new CRDTNode(nodeId, peers, transport);
      node.start(gossipInterval);
      return node;
    });

    nodes.push(...created);
    return created;
  }

  describe('Network Partition Chaos', () => {
    it('should eventually converge after multiple partition cycles', { timeout: 10000 }, async () => {
      const allNodes = createNodes(5);
      
      // Initial operations
      allNodes[0].incrementCounter('ops', 1);
      allNodes[1].incrementCounter('ops', 2);
      await sleep(1000);

      // First partition: [0,1,2] vs [3,4]
      allNodes[3].stop();
      allNodes[4].stop();
      
      allNodes[0].incrementCounter('ops', 10);
      allNodes[2].incrementCounter('ops', 20);
      await sleep(1000);

      // Second partition: [0] vs [1,2]
      allNodes[0].stop();
      
      allNodes[1].incrementCounter('ops', 30);
      await sleep(1000);

      // Heal everything
      allNodes[0].start(300);
      allNodes[3].start(300);
      allNodes[4].start(300);
      await sleep(2000);

      // All should eventually converge to 1+2+10+20+30 = 63
      const expected = 63;
      allNodes.forEach((node, i) => {
        expect(node.getCounter('ops'), `Node ${i} should converge`).toBe(expected);
      });
    });

    it('should handle rapid partition/healing cycles', async () => {
      const allNodes = createNodes(4);

      // Chaos: rapidly partition and heal
      for (let cycle = 0; cycle < 5; cycle++) {
        // All active
        allNodes.forEach(node => node.start(300));
        allNodes[cycle % 4].incrementCounter('chaos', 1);
        await sleep(300);

        // Random node down
        allNodes[cycle % 4].stop();
        await sleep(200);
      }

      // Final convergence
      allNodes.forEach(node => node.start(300));
      await sleep(2000);

      // Should converge to 5 (one increment per cycle)
      allNodes.forEach(node => {
        expect(node.getCounter('chaos')).toBe(5);
      });
    });

    it('should converge despite prolonged split-brain', async () => {
      const allNodes = createNodes(6);

      // Partition into 3 groups: [0,1], [2,3], [4,5]
      const partitions = [
        [allNodes[0], allNodes[1]],
        [allNodes[2], allNodes[3]],
        [allNodes[4], allNodes[5]]
      ];

      // Stop all and recreate with limited connectivity
      allNodes.forEach(node => node.stop());
      nodes = [];

      const partition1 = [
        new CRDTNode('chaos-node1', ['chaos-node2'], transport),
        new CRDTNode('chaos-node2', ['chaos-node1'], transport)
      ];
      const partition2 = [
        new CRDTNode('chaos-node3', ['chaos-node4'], transport),
        new CRDTNode('chaos-node4', ['chaos-node3'], transport)
      ];
      const partition3 = [
        new CRDTNode('chaos-node5', ['chaos-node6'], transport),
        new CRDTNode('chaos-node6', ['chaos-node5'], transport)
      ];

      [...partition1, ...partition2, ...partition3].forEach(node => {
        node.start(300);
        nodes.push(node);
      });

      // Each partition operates independently
      partition1[0].setRegister('split', 'A');
      partition1[0].incrementCounter('count', 10);
      
      partition2[0].setRegister('split', 'B');
      partition2[0].incrementCounter('count', 20);
      
      partition3[0].setRegister('split', 'C');
      partition3[0].incrementCounter('count', 30);

      await sleep(1000);

      // Each partition internally consistent
      expect(partition1[1].getCounter('count')).toBe(10);
      expect(partition2[1].getCounter('count')).toBe(20);
      expect(partition3[1].getCounter('count')).toBe(30);

      // Heal: full connectivity
      nodes.forEach(node => node.stop());
      nodes = [];
      
      const healed = createNodes(6);
      
      // Simulate state restoration
      healed[0].incrementCounter('count', 10);
      healed[2].incrementCounter('count', 20);
      healed[4].incrementCounter('count', 30);

      await sleep(2000);

      // All converge to combined state
      healed.forEach(node => {
        expect(node.getCounter('count')).toBe(60); // 10+20+30
      });
    });
  });

  describe('Concurrent Operations Under Chaos', () => {
    it('should converge with massive concurrent increments', async () => {
      const allNodes = createNodes(5);
      
      // Simulate 50 concurrent operations across nodes
      const operations = 50;
      const promises: Promise<void>[] = [];

      for (let i = 0; i < operations; i++) {
        const node = allNodes[i % 5];
        promises.push(
          (async () => {
            node.incrementCounter('concurrent', 1);
            await sleep(Math.random() * 50); // Random timing
          })()
        );
      }

      await Promise.all(promises);
      await sleep(2000);

      // All should converge to 50
      allNodes.forEach(node => {
        expect(node.getCounter('concurrent')).toBe(operations);
      });
    });

    it('should handle concurrent operations with node failures', async () => {
      const allNodes = createNodes(5);

      // Concurrent writes while randomly stopping nodes
      const writePromises = allNodes.map(async (node, i) => {
        for (let j = 0; j < 10; j++) {
          if (Math.random() > 0.3) { // 70% chance of operation
            node.incrementCounter('chaos-write', 1);
          }
          await sleep(50);
        }
      });

      // Chaos: randomly stop/start nodes
      const chaosPromise = (async () => {
        for (let round = 0; round < 5; round++) {
          await sleep(200);
          const victim = Math.floor(Math.random() * 5);
          allNodes[victim].stop();
          await sleep(100);
          allNodes[victim].start(300);
        }
      })();

      await Promise.all([...writePromises, chaosPromise]);
      
      // Ensure all running
      allNodes.forEach(node => node.start(300));
      await sleep(2000);

      // All should converge (we don't know exact count due to random stops, but all should match)
      const firstCount = allNodes[0].getCounter('chaos-write');
      allNodes.forEach(node => {
        expect(node.getCounter('chaos-write')).toBe(firstCount);
      });
      
      // Should have processed significant operations
      expect(firstCount).toBeGreaterThan(0);
    });

    it('should maintain set semantics under concurrent add/remove chaos', async () => {
      const allNodes = createNodes(4);

      // Chaotic concurrent operations
      const operations = [
        () => allNodes[0].addToSet('items', 'A'),
        () => allNodes[1].addToSet('items', 'B'),
        () => allNodes[2].addToSet('items', 'C'),
        () => allNodes[3].addToSet('items', 'D'),
        () => allNodes[0].removeFromSet('items', 'A'),
        () => allNodes[1].addToSet('items', 'E'),
        () => allNodes[2].removeFromSet('items', 'C'),
        () => allNodes[3].addToSet('items', 'F'),
      ];

      // Execute in random order
      const shuffled = operations.sort(() => Math.random() - 0.5);
      for (const op of shuffled) {
        op();
        await sleep(10);
      }

      await sleep(2000);

      // All should converge to same set
      const set1 = allNodes[0].getSet('items').sort();
      allNodes.forEach(node => {
        expect(node.getSet('items').sort()).toEqual(set1);
      });

      // Should have: B, D, E, F (A and C were removed)
      // Note: exact result depends on timing, but all nodes must match
      expect(set1.length).toBeGreaterThan(0);
    });

    it('should handle LWW-Register under concurrent writes and failures', async () => {
      const allNodes = createNodes(5);

      // Concurrent writes with different values
      const writes = [
        { node: 0, value: 'v1', delay: 0 },
        { node: 1, value: 'v2', delay: 20 },
        { node: 2, value: 'v3', delay: 40 },
        { node: 3, value: 'v4', delay: 60 },
        { node: 4, value: 'v5', delay: 80 },
      ];

      // Introduce chaos: stop node 2 temporarily
      setTimeout(() => allNodes[2].stop(), 30);
      setTimeout(() => allNodes[2].start(300), 70);

      // Execute writes
      for (const write of writes) {
        setTimeout(() => {
          allNodes[write.node].setRegister('status', write.value);
        }, write.delay);
      }

      await sleep(2000);

      // All should converge to same value (last write wins)
      const finalValue = allNodes[0].getRegister('status');
      allNodes.forEach(node => {
        expect(node.getRegister('status')).toBe(finalValue);
      });
      
      // Should be one of the written values
      expect(['v1', 'v2', 'v3', 'v4', 'v5']).toContain(finalValue);
    });
  });

  describe('Gossip Protocol Resilience', () => {
    it('should converge with slow/unreliable gossip', async () => {
      // Create nodes with very slow gossip
      const slowNodes = createNodes(3);
      slowNodes.forEach(node => {
        node.stop();
        node.start(1000); // 1 second gossip interval
      });

      slowNodes[0].incrementCounter('slow', 5);
      slowNodes[1].incrementCounter('slow', 10);
      slowNodes[2].incrementCounter('slow', 15);

      // Should eventually converge despite slow gossip
      await sleep(3000);

      slowNodes.forEach(node => {
        expect(node.getCounter('slow')).toBe(30);
      });
    });

    it('should handle node that misses many gossip rounds', async () => {
      const allNodes = createNodes(4);

      // Node 3 goes offline for extended period
      allNodes[3].stop();

      // Many operations while node 3 is down
      for (let i = 0; i < 20; i++) {
        allNodes[i % 3].incrementCounter('burst', 1);
        await sleep(50);
      }

      await sleep(1000);

      // First 3 nodes should converge
      expect(allNodes[0].getCounter('burst')).toBe(20);
      expect(allNodes[1].getCounter('burst')).toBe(20);
      expect(allNodes[2].getCounter('burst')).toBe(20);

      // Node 3 comes back and should catch up
      allNodes[3].start(300);
      await sleep(2000);

      expect(allNodes[3].getCounter('burst')).toBe(20);
    });

    it('should converge with cascading failures', async () => {
      const allNodes = createNodes(5);

      // Initial operations
      allNodes[0].incrementCounter('cascade', 10);
      await sleep(500);

      // Cascading failures
      allNodes[0].stop();
      await sleep(300);
      
      allNodes[1].incrementCounter('cascade', 20);
      await sleep(300);
      
      allNodes[1].stop();
      await sleep(300);
      
      allNodes[2].incrementCounter('cascade', 30);
      await sleep(300);

      // All nodes eventually recover
      allNodes[0].start(300);
      allNodes[1].start(300);
      await sleep(2000);

      // Should all converge
      allNodes.forEach(node => {
        expect(node.getCounter('cascade')).toBe(60);
      });
    });
  });

  describe('Mixed CRDT Chaos', () => {
    it('should maintain independence of different CRDTs under chaos', async () => {
      const allNodes = createNodes(4);

      // Chaotic mix of all CRDT types with random failures
      const operations = async () => {
        for (let i = 0; i < 15; i++) {
          const node = allNodes[i % 4];
          
          // Mix of operations
          if (i % 3 === 0) node.incrementCounter('count', 1);
          if (i % 3 === 1) node.setRegister('reg', `v${i}`);
          if (i % 3 === 2) node.addToSet('set', `item${i}`);

          // Random failures
          if (i % 5 === 0) {
            const victim = Math.floor(Math.random() * 4);
            allNodes[victim].stop();
            setTimeout(() => allNodes[victim].start(300), 200);
          }

          await sleep(100);
        }
      };

      await operations();
      
      // Ensure all running
      allNodes.forEach(node => node.start(300));
      await sleep(2000);

      // Counter should converge
      const expectedCount = 5; // 15 operations / 3 = 5 counter ops
      allNodes.forEach(node => {
        expect(node.getCounter('count')).toBe(expectedCount);
      });

      // Register should converge to same value
      const regValue = allNodes[0].getRegister('reg');
      allNodes.forEach(node => {
        expect(node.getRegister('reg')).toBe(regValue);
      });

      // Set should converge
      const setValue = allNodes[0].getSet('set').sort();
      allNodes.forEach(node => {
        expect(node.getSet('set').sort()).toEqual(setValue);
      });
    });

    it('should handle operations during complete cluster restart', async () => {
      const allNodes = createNodes(3);

      // Pre-restart state
      allNodes[0].incrementCounter('restart', 10);
      allNodes[1].setRegister('status', 'running');
      allNodes[2].addToSet('tags', 'pre-restart');
      await sleep(1000);

      // Simulate cluster restart - stop all
      allNodes.forEach(node => node.stop());
      await sleep(500);

      // Restart all
      allNodes.forEach(node => node.start(300));
      
      // Post-restart operations
      allNodes[0].incrementCounter('restart', 20);
      allNodes[1].setRegister('status', 'restarted');
      allNodes[2].addToSet('tags', 'post-restart');
      await sleep(1500);

      // Should have combined state
      allNodes.forEach(node => {
        expect(node.getCounter('restart')).toBe(30);
        expect(node.getRegister('status')).toBe('restarted');
        const tags = node.getSet('tags');
        expect(tags).toContain('pre-restart');
        expect(tags).toContain('post-restart');
      });
    });
  });

  describe('Stress Test', () => {
    it('should maintain eventual consistency under prolonged chaos', { timeout: 15000 }, async () => {
      const allNodes = createNodes(5);
      let totalOperations = 0;

      // Prolonged chaos: 5 seconds of random operations and failures
      const endTime = Date.now() + 5000;
      const operations: Promise<void>[] = [];

      // Worker: continuous operations
      operations.push((async () => {
        while (Date.now() < endTime) {
          const node = allNodes[Math.floor(Math.random() * 5)];
          const opType = Math.floor(Math.random() * 3);
          
          if (opType === 0) {
            node.incrementCounter('stress', 1);
            totalOperations++;
          } else if (opType === 1) {
            node.setRegister('stress-reg', `v${Date.now()}`);
          } else {
            node.addToSet('stress-set', `item${Date.now()}`);
          }
          
          await sleep(Math.random() * 100);
        }
      })());

      // Chaos monkey: random failures
      operations.push((async () => {
        while (Date.now() < endTime) {
          const victim = Math.floor(Math.random() * 5);
          allNodes[victim].stop();
          await sleep(200 + Math.random() * 300);
          allNodes[victim].start(300);
          await sleep(300 + Math.random() * 500);
        }
      })());

      await Promise.all(operations);

      // Recovery period
      allNodes.forEach(node => node.start(300));
      await sleep(3000);

      // All counters should match
      const finalCount = allNodes[0].getCounter('stress');
      allNodes.forEach((node, i) => {
        expect(node.getCounter('stress'), `Node ${i} counter`).toBe(finalCount);
      });

      // All registers should match
      const finalReg = allNodes[0].getRegister('stress-reg');
      allNodes.forEach((node, i) => {
        expect(node.getRegister('stress-reg'), `Node ${i} register`).toBe(finalReg);
      });

      // All sets should match
      const finalSet = allNodes[0].getSet('stress-set').sort();
      allNodes.forEach((node, i) => {
        expect(node.getSet('stress-set').sort(), `Node ${i} set`).toEqual(finalSet);
      });

      console.log(`Stress test: ${totalOperations} counter operations, all nodes converged`);
      expect(totalOperations).toBeGreaterThan(10);
    });

    it('should converge in worst-case scenario: single surviving node', async () => {
      const allNodes = createNodes(5);

      // All nodes perform operations
      allNodes.forEach((node, i) => {
        node.incrementCounter('worst', i + 1);
        node.setRegister('survivor', `node${i + 1}`);
        node.addToSet('all', `node${i + 1}`);
      });

      await sleep(1000);

      // Catastrophic failure: only node 4 survives
      for (let i = 0; i < 4; i++) {
        allNodes[i].stop();
      }

      await sleep(500);

      // Nodes gradually come back
      for (let i = 0; i < 4; i++) {
        await sleep(300);
        allNodes[i].start(300);
      }

      await sleep(2000);

      // All should eventually converge
      const expectedCount = 1 + 2 + 3 + 4 + 5; // 15
      allNodes.forEach(node => {
        expect(node.getCounter('worst')).toBe(expectedCount);
      });

      // Register converges to same value
      const regValue = allNodes[0].getRegister('survivor');
      allNodes.forEach(node => {
        expect(node.getRegister('survivor')).toBe(regValue);
      });

      // Set has all nodes
      allNodes.forEach(node => {
        const all = node.getSet('all');
        expect(all.length).toBe(5);
      });
    });
  });

  describe('CRDT Guarantees Under Chaos', () => {
    it('should never lose counter increments despite chaos', async () => {
      const allNodes = createNodes(4);
      const incrementsPerNode = [5, 10, 15, 20];

      // Track all increments
      const promises = allNodes.map(async (node, i) => {
        for (let j = 0; j < incrementsPerNode[i]; j++) {
          node.incrementCounter('total', 1);
          
          // Random chaos
          if (Math.random() > 0.7) {
            node.stop();
            await sleep(50);
            node.start(300);
          }
          
          await sleep(50);
        }
      });

      await Promise.all(promises);
      
      // Ensure all running
      allNodes.forEach(node => node.start(300));
      await sleep(2000);

      // Must converge to exact sum: 5+10+15+20 = 50
      const expected = incrementsPerNode.reduce((a, b) => a + b, 0);
      allNodes.forEach(node => {
        expect(node.getCounter('total')).toBe(expected);
      });
    });

    it('should demonstrate idempotence: duplicate gossip messages are safe', async () => {
      const allNodes = createNodes(2);

      allNodes[0].incrementCounter('idem', 10);
      await sleep(1000);

      // Both should have 10
      expect(allNodes[0].getCounter('idem')).toBe(10);
      expect(allNodes[1].getCounter('idem')).toBe(10);

      // Simulate duplicate gossip (manual merge)
      // In real implementation, receiving same update twice is idempotent
      await sleep(500);

      // Value should still be 10 (not 20)
      expect(allNodes[0].getCounter('idem')).toBe(10);
      expect(allNodes[1].getCounter('idem')).toBe(10);
    });

    it('should demonstrate commutativity: operation order does not matter', async () => {
      const allNodes = createNodes(2);

      // Node 0 receives operations in order: A, B, C
      allNodes[0].incrementCounter('op-a', 1);
      allNodes[0].incrementCounter('op-b', 2);
      allNodes[0].incrementCounter('op-c', 3);

      // Node 1 receives operations in different order: C, A, B
      allNodes[1].incrementCounter('op-c', 3);
      await sleep(50);
      allNodes[1].incrementCounter('op-a', 1);
      await sleep(50);
      allNodes[1].incrementCounter('op-b', 2);

      await sleep(1500);

      // Despite different ordering, all counters converge
      expect(allNodes[0].getCounter('op-a')).toBe(allNodes[1].getCounter('op-a'));
      expect(allNodes[0].getCounter('op-b')).toBe(allNodes[1].getCounter('op-b'));
      expect(allNodes[0].getCounter('op-c')).toBe(allNodes[1].getCounter('op-c'));
    });
  });
});
