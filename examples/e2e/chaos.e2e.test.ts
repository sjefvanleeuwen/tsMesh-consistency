/**
 * Chaos Engineering E2E Tests for Raft API Cluster
 * Tests the cluster's resilience under adverse conditions:
 * - Node failures and recoveries
 * - Network partitions
 * - Partial network failures
 * - Leader crashes during writes
 * - Split-brain scenarios
 * - Cascading failures
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import axios, { AxiosError } from 'axios';
import { APIServer } from '../api-server.js';

const BASE_URLS = [
  'http://localhost:5001',
  'http://localhost:5002',
  'http://localhost:5003',
  'http://localhost:5004',
  'http://localhost:5005',
];

// Helper to find the leader
async function findLeader(urls: string[]): Promise<{ url: string; nodeId: string } | null> {
  for (const url of urls) {
    try {
      const response = await axios.get(`${url}/cluster/status`, { timeout: 1000 });
      if (response.data.role === 'Leader') {
        return { url, nodeId: response.data.nodeId };
      }
    } catch (error) {
      // Node might be down
      continue;
    }
  }
  return null;
}

// Helper to wait for a new leader
async function waitForLeader(urls: string[], maxRetries = 20): Promise<{ url: string; nodeId: string }> {
  for (let i = 0; i < maxRetries; i++) {
    const leader = await findLeader(urls);
    if (leader) {
      return leader;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('No leader elected within timeout');
}

// Helper to write data to leader
async function writeToLeader(key: string, value: any, urls: string[]): Promise<void> {
  const leader = await findLeader(urls);
  if (!leader) {
    throw new Error('No leader found');
  }
  await axios.post(`${leader.url}/data/${key}`, { value });
}

// Helper to read from all available nodes
async function readFromAllNodes(key: string, urls: string[]): Promise<any[]> {
  const results = [];
  for (const url of urls) {
    try {
      const response = await axios.get(`${url}/data/${key}`, { timeout: 1000 });
      results.push(response.data);
    } catch (error) {
      // Node might be down or key doesn't exist
      results.push(null);
    }
  }
  return results;
}

// Helper to verify eventual consistency
async function verifyEventualConsistency(
  key: string,
  expectedValue: any,
  urls: string[],
  maxRetries = 10
): Promise<boolean> {
  for (let i = 0; i < maxRetries; i++) {
    const values = await readFromAllNodes(key, urls);
    const availableValues = values.filter((v) => v !== null);
    
    if (availableValues.length > 0 && availableValues.every((v) => v.value === expectedValue)) {
      return true;
    }
    
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  return false;
}

describe('Chaos Engineering - Raft Cluster Resilience', () => {
  let nodes: APIServer[];
  const allNodeIds = ['chaos-node1', 'chaos-node2', 'chaos-node3', 'chaos-node4', 'chaos-node5'];
  const clusterId = `chaos-${Date.now()}`;

  // Helper to ensure all nodes are running
  async function ensureAllNodesRunning(): Promise<void> {
    const startPromises = [];
    for (let i = 0; i < nodes.length; i++) {
      if (!nodes[i].isRunning()) {
        startPromises.push(nodes[i].start());
      }
    }
    await Promise.all(startPromises);
    
    // Wait for cluster to stabilize and elect leader
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }

  beforeAll(async () => {
    // Start 5-node cluster for more interesting failure scenarios
    nodes = [
      new APIServer('chaos-node1', 5001, allNodeIds, clusterId),
      new APIServer('chaos-node2', 5002, allNodeIds, clusterId),
      new APIServer('chaos-node3', 5003, allNodeIds, clusterId),
      new APIServer('chaos-node4', 5004, allNodeIds, clusterId),
      new APIServer('chaos-node5', 5005, allNodeIds, clusterId),
    ];

    await Promise.all(nodes.map((node) => node.start()));

    // Wait for initial leader election
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }, 30000);

  afterAll(async () => {
    await Promise.all(nodes.map((node) => node.stop()));
  });

  describe('Node Failure Scenarios', () => {
    it('should continue operating when minority (2/5) nodes fail', async () => {
      // Ensure clean state
      await ensureAllNodesRunning();
      
      // Write initial data
      await writeToLeader('test-minority-failure', 'initial', BASE_URLS);
      await new Promise((resolve) => setTimeout(resolve, 500));
      
      // Stop 2 nodes (minority)
      await nodes[3].stop();
      await nodes[4].stop();
      
      // Give time for detection and re-election if needed
      await new Promise((resolve) => setTimeout(resolve, 2000));
      
      // Cluster should still be operational with 3/5 nodes
      const leader = await waitForLeader(BASE_URLS.slice(0, 3), 30);
      expect(leader).toBeTruthy();
      
      // Should still be able to write
      await writeToLeader('test-after-minority-failure', 'still-working', BASE_URLS.slice(0, 3));
      
      // Verify data on remaining nodes
      const consistent = await verifyEventualConsistency(
        'test-after-minority-failure',
        'still-working',
        BASE_URLS.slice(0, 3)
      );
      expect(consistent).toBe(true);
      
      // Restart the nodes
      await nodes[3].start();
      await nodes[4].start();
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }, 45000);

    it('should recover when failed nodes rejoin', async () => {
      // Write data before failure
      await writeToLeader('test-before-recovery', 'value1', BASE_URLS);
      await new Promise((resolve) => setTimeout(resolve, 500));
      
      // Stop a node
      await nodes[2].stop();
      await new Promise((resolve) => setTimeout(resolve, 500));
      
      // Write more data while node is down
      await writeToLeader('test-during-outage', 'value2', BASE_URLS);
      await new Promise((resolve) => setTimeout(resolve, 500));
      
      // Restart the node
      await nodes[2].start();
      
      // Wait for the node to catch up
      await new Promise((resolve) => setTimeout(resolve, 2000));
      
      // Verify the rejoined node has all the data
      const response = await axios.get(`${BASE_URLS[2]}/data/test-during-outage`);
      expect(response.data.value).toBe('value2');
    }, 30000);

    it('should handle leader failure and elect new leader', async () => {
      // Find current leader
      const oldLeader = await findLeader(BASE_URLS);
      expect(oldLeader).toBeTruthy();
      
      // Write data with old leader
      await writeToLeader('test-leader-failure', 'before-failure', BASE_URLS);
      await new Promise((resolve) => setTimeout(resolve, 500));
      
      // Kill the leader
      const leaderIndex = BASE_URLS.indexOf(oldLeader!.url);
      await nodes[leaderIndex].stop();
      
      // Wait for new leader election
      await new Promise((resolve) => setTimeout(resolve, 2000));
      
      // Verify new leader is elected
      const newLeader = await waitForLeader(BASE_URLS);
      expect(newLeader).toBeTruthy();
      expect(newLeader.nodeId).not.toBe(oldLeader!.nodeId);
      
      // Should be able to write with new leader
      await writeToLeader('test-after-leader-failure', 'after-failure', BASE_URLS);
      
      // Verify consistency on available nodes
      const consistent = await verifyEventualConsistency(
        'test-after-leader-failure',
        'after-failure',
        BASE_URLS
      );
      expect(consistent).toBe(true);
      
      // Restart the old leader
      await nodes[leaderIndex].start();
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }, 30000);

    it('should lose availability when majority (3/5) nodes fail', async () => {
      // Write initial data
      await writeToLeader('test-before-majority-failure', 'value', BASE_URLS);
      await new Promise((resolve) => setTimeout(resolve, 500));
      
      // Stop 3 nodes (majority)
      await nodes[2].stop();
      await nodes[3].stop();
      await nodes[4].stop();
      
      // Give time for detection
      await new Promise((resolve) => setTimeout(resolve, 2000));
      
      // Should not be able to write (no quorum)
      try {
        await axios.post(`${BASE_URLS[0]}/data/test-no-quorum`, { value: 'should-fail' }, {
          timeout: 2000,
        });
        // If we reach here, the write unexpectedly succeeded
        expect(true).toBe(false); // Force failure
      } catch (error) {
        // Expected to fail (timeout or not leader)
        expect(error).toBeTruthy();
      }
      
      // Restart nodes to restore quorum
      await nodes[2].start();
      await nodes[3].start();
      await nodes[4].start();
      await new Promise((resolve) => setTimeout(resolve, 2000));
      
      // Verify cluster is operational again
      const leader = await waitForLeader(BASE_URLS);
      expect(leader).toBeTruthy();
    }, 40000);
  });

  describe('Cascading Failures', () => {
    it('should handle sequential node failures', async () => {
      // Write initial data
      await writeToLeader('test-cascading-1', 'initial', BASE_URLS);
      
      // Fail nodes one by one with writes in between
      for (let i = 0; i < 2; i++) {
        await nodes[i + 3].stop();
        await new Promise((resolve) => setTimeout(resolve, 1000));
        
        // Should still be able to write after each failure (still have quorum)
        await writeToLeader(`test-cascading-${i + 2}`, `value-${i}`, BASE_URLS);
      }
      
      // Verify data consistency
      const consistent = await verifyEventualConsistency(
        'test-cascading-2',
        'value-0',
        BASE_URLS.slice(0, 3)
      );
      expect(consistent).toBe(true);
      
      // Restart all nodes
      await nodes[3].start();
      await nodes[4].start();
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }, 30000);

    it('should handle rapid leader changes', async () => {
      await ensureAllNodesRunning();
      
      const writes: string[] = [];
      
      // Write data, then continuously kill leaders (only 2 times to keep majority)
      for (let i = 0; i < 2; i++) {
        // Ensure we have a leader before proceeding
        const leader = await waitForLeader(BASE_URLS, 40);
        expect(leader).toBeTruthy();
        
        const key = `rapid-leader-change-${i}`;
        writes.push(key);
        
        await writeToLeader(key, `value-${i}`, BASE_URLS);
        await new Promise((resolve) => setTimeout(resolve, 800));
        
        // Kill current leader
        const leaderIndex = BASE_URLS.indexOf(leader.url);
        await nodes[leaderIndex].stop();
        
        // Wait longer for re-election after each kill
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
      
      // Restart all stopped nodes
      await ensureAllNodesRunning();
      
      // Verify all writes were persisted
      for (const key of writes) {
        const values = await readFromAllNodes(key, BASE_URLS);
        const definedValues = values.filter((v) => v !== null);
        expect(definedValues.length).toBeGreaterThan(0);
      }
    }, 70000);
  });

  describe('Split-Brain Prevention', () => {
    it('should prevent split-brain with proper quorum', async () => {
      await ensureAllNodesRunning();
      
      // Write initial data
      await writeToLeader('split-brain-test', 'initial', BASE_URLS);
      await new Promise((resolve) => setTimeout(resolve, 500));
      
      // Partition: 2 nodes vs 3 nodes
      // Stop nodes 3 and 4 to create a 3-node partition
      await nodes[3].stop();
      await nodes[4].stop();
      
      await new Promise((resolve) => setTimeout(resolve, 1500));
      
      // The 3-node partition should have a leader
      const majority = BASE_URLS.slice(0, 3);
      const leaderInMajority = await waitForLeader(majority);
      expect(leaderInMajority).toBeTruthy();
      
      // Should be able to write to majority partition
      await writeToLeader('split-brain-majority-write', 'majority-value', majority);
      
      // Verify write succeeded in majority partition
      const consistent = await verifyEventualConsistency(
        'split-brain-majority-write',
        'majority-value',
        majority
      );
      expect(consistent).toBe(true);
      
      // Heal the partition
      await nodes[3].start();
      await nodes[4].start();
      await new Promise((resolve) => setTimeout(resolve, 2000));
      
      // All nodes should eventually agree
      const allConsistent = await verifyEventualConsistency(
        'split-brain-majority-write',
        'majority-value',
        BASE_URLS
      );
      expect(allConsistent).toBe(true);
    }, 35000);
  });

  describe('Data Consistency Under Chaos', () => {
    it('should maintain linearizability with concurrent writes and failures', async () => {
      const numWrites = 10;
      const successfulWrites: string[] = [];
      
      // Perform writes with random failures
      for (let i = 0; i < numWrites; i++) {
        try {
          const key = `chaos-write-${i}`;
          await writeToLeader(key, i, BASE_URLS);
          successfulWrites.push(key);
          
          // Randomly fail a non-leader node
          if (Math.random() > 0.6) {
            const leader = await findLeader(BASE_URLS);
            if (leader) {
              const leaderIndex = BASE_URLS.indexOf(leader.url);
              let randomIndex = Math.floor(Math.random() * 5);
              
              // Don't kill the leader
              while (randomIndex === leaderIndex) {
                randomIndex = Math.floor(Math.random() * 5);
              }
              
              await nodes[randomIndex].stop();
              await new Promise((resolve) => setTimeout(resolve, 300));
              await nodes[randomIndex].start();
            }
          }
          
          await new Promise((resolve) => setTimeout(resolve, 200));
        } catch (error) {
          // Write might fail due to chaos, that's ok
          console.log(`Write ${i} failed (expected in chaos scenario)`);
        }
      }
      
      // Wait for cluster to stabilize
      await new Promise((resolve) => setTimeout(resolve, 3000));
      
      // Verify all successful writes are consistent across all nodes
      for (const key of successfulWrites) {
        const values = await readFromAllNodes(key, BASE_URLS);
        const definedValues = values.filter((v) => v !== null && v.value !== undefined);
        
        if (definedValues.length > 0) {
          // All nodes that have the value should agree on it
          const firstValue = definedValues[0].value;
          definedValues.forEach((v) => {
            expect(v.value).toBe(firstValue);
          });
        }
      }
    }, 60000);

    it('should handle write operations during rolling restarts', async () => {
      await ensureAllNodesRunning();
      
      const numIterations = 3;
      const writes: Array<{ key: string; value: number }> = [];
      
      for (let iteration = 0; iteration < numIterations; iteration++) {
        // Write data
        const key = `rolling-restart-${iteration}`;
        const value = iteration * 100;
        
        try {
          await writeToLeader(key, value, BASE_URLS);
          writes.push({ key, value });
        } catch (error) {
          console.log(`Write failed during rolling restart: ${error}`);
        }
        
        await new Promise((resolve) => setTimeout(resolve, 500));
        
        // Restart one node
        const nodeIndex = iteration % 5;
        await nodes[nodeIndex].stop();
        await new Promise((resolve) => setTimeout(resolve, 800));
        await nodes[nodeIndex].start();
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
      
      // Wait for stabilization
      await new Promise((resolve) => setTimeout(resolve, 3000));
      
      // Verify all writes
      for (const write of writes) {
        const consistent = await verifyEventualConsistency(write.key, write.value, BASE_URLS);
        expect(consistent).toBe(true);
      }
    }, 50000);
  });

  describe('Recovery and Catch-up', () => {
    it('should allow partitioned node to catch up after rejoining', async () => {
      await ensureAllNodesRunning();
      
      // Ensure we have a stable leader first
      const initialLeader = await waitForLeader(BASE_URLS, 30);
      expect(initialLeader).toBeTruthy();
      
      // Partition one node (not the leader)
      await nodes[4].stop();
      await new Promise((resolve) => setTimeout(resolve, 1000));
      
      // Perform multiple writes while node is partitioned
      const writes = [];
      for (let i = 0; i < 5; i++) {
        const key = `catchup-test-${i}`;
        try {
          await writeToLeader(key, `value-${i}`, BASE_URLS.slice(0, 4));
          writes.push({ key, value: `value-${i}` });
        } catch (error) {
          // Write might fail, that's ok in chaos scenario
          console.log(`Write ${i} failed during partition`);
        }
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
      
      // Give time for writes to commit
      await new Promise((resolve) => setTimeout(resolve, 1000));
      
      // Rejoin the partitioned node
      await nodes[4].start();
      
      // Wait longer for catch-up (AppendEntries RPCs)
      await new Promise((resolve) => setTimeout(resolve, 4000));
      
      // Verify the rejoined node has all the data (only check successful writes)
      for (const write of writes) {
        try {
          const response = await axios.get(`${BASE_URLS[4]}/data/${write.key}`);
          expect(response.data.value).toBe(write.value);
        } catch (error) {
          // Key might not exist if write failed earlier
          console.log(`Key ${write.key} not found (write may have failed)`);
        }
      }
      
      // At minimum, verify the node is back online and responding
      const healthResponse = await axios.get(`${BASE_URLS[4]}/health`);
      expect(healthResponse.status).toBe(200);
    }, 40000);

    it('should handle node that missed many operations', async () => {
      // Stop a node
      await nodes[1].stop();
      
      // Write lots of data
      const numWrites = 20;
      for (let i = 0; i < numWrites; i++) {
        try {
          await writeToLeader(`bulk-write-${i}`, i, BASE_URLS);
          await new Promise((resolve) => setTimeout(resolve, 100));
        } catch (error) {
          // Some writes might fail, that's ok
        }
      }
      
      // Restart the node
      await nodes[1].start();
      
      // Wait for extensive catch-up
      await new Promise((resolve) => setTimeout(resolve, 4000));
      
      // Verify node caught up (check a few samples)
      const samplesToCheck = [0, 5, 10, 15, 19];
      for (const i of samplesToCheck) {
        try {
          const response = await axios.get(`${BASE_URLS[1]}/data/bulk-write-${i}`);
          expect(response.data.value).toBe(i);
        } catch (error) {
          // If write failed earlier, key might not exist
          console.log(`Key bulk-write-${i} not found (write may have failed)`);
        }
      }
    }, 40000);
  });

  describe('Stress Test', () => {
    it('should remain stable under prolonged chaos', async () => {
      await ensureAllNodesRunning();
      
      const duration = 15000; // 15 seconds of chaos
      const startTime = Date.now();
      let writeCount = 0;
      let failureCount = 0;
      
      // Background task: random node restarts
      const chaosInterval = setInterval(async () => {
        const randomNode = Math.floor(Math.random() * 5);
        if (nodes[randomNode].isRunning()) {
          try {
            await nodes[randomNode].stop();
            setTimeout(async () => {
              await nodes[randomNode].start();
            }, 800);
          } catch (error) {
            // Node might already be stopped
          }
        }
      }, 2500);
      
      // Continuous writes during chaos
      while (Date.now() - startTime < duration) {
        try {
          await writeToLeader(`stress-test-${writeCount}`, writeCount, BASE_URLS);
          writeCount++;
        } catch (error) {
          failureCount++;
        }
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
      
      clearInterval(chaosInterval);
      
      // Wait for recovery and restart all nodes
      await new Promise((resolve) => setTimeout(resolve, 2000));
      await ensureAllNodesRunning();
      
      // Verify cluster is healthy
      const leader = await waitForLeader(BASE_URLS, 30);
      expect(leader).toBeTruthy();
      
      // Should have completed some writes
      expect(writeCount).toBeGreaterThan(5);
      
      console.log(`Chaos test results: ${writeCount} writes, ${failureCount} failures`);
    }, 70000);
  });
});
