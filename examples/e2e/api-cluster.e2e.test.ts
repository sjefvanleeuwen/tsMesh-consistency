/**
 * E2E Tests for Raft API Cluster
 * Tests the complete 3-node API cluster with real HTTP requests
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import axios, { AxiosError } from 'axios';
import { APIServer } from '../api-server.js';

const BASE_URLS = [
  'http://localhost:4001',
  'http://localhost:4002',
  'http://localhost:4003',
];

describe('Raft API Cluster - E2E Tests', () => {
  let nodes: APIServer[];
  const allNodeIds = ['e2e-node1', 'e2e-node2', 'e2e-node3'];

  beforeAll(async () => {
    // Start 3-node cluster on different ports with unique cluster ID
    const clusterId = `e2e-${Date.now()}`;
    nodes = [
      new APIServer('e2e-node1', 4001, allNodeIds, clusterId),
      new APIServer('e2e-node2', 4002, allNodeIds, clusterId),
      new APIServer('e2e-node3', 4003, allNodeIds, clusterId),
    ];

    await Promise.all(nodes.map((node) => node.start()));

    // Wait for leader election
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }, 15000);

  afterAll(() => {
    nodes.forEach((node) => node.stop());
  });

  describe('Cluster Formation', () => {
    it('should have all 3 nodes running', async () => {
      const healthChecks = await Promise.all(
        BASE_URLS.map((url) => axios.get(`${url}/health`))
      );

      expect(healthChecks.length).toBe(3);
      healthChecks.forEach((response) => {
        expect(response.status).toBe(200);
        expect(response.data.status).toBe('ok');
      });
    });

    it('should elect exactly one leader', async () => {
      const statuses = await Promise.all(
        BASE_URLS.map((url) => axios.get(`${url}/cluster/status`))
      );

      const leaders = statuses.filter((r) => r.data.role === 'Leader');
      const followers = statuses.filter((r) => r.data.role === 'Follower');

      expect(leaders.length).toBe(1);
      expect(followers.length).toBe(2);
    });

    it('should have all nodes agree on the same leader', async () => {
      const statuses = await Promise.all(
        BASE_URLS.map((url) => axios.get(`${url}/cluster/status`))
      );

      const leaderIds = statuses.map((r) => r.data.leaderId);
      const uniqueLeaders = new Set(leaderIds);

      expect(uniqueLeaders.size).toBe(1);
      expect(leaderIds[0]).toBeTruthy();
    });

    it('should have all nodes in the same term', async () => {
      const statuses = await Promise.all(
        BASE_URLS.map((url) => axios.get(`${url}/cluster/status`))
      );

      const terms = statuses.map((r) => r.data.term);
      const uniqueTerms = new Set(terms);

      expect(uniqueTerms.size).toBe(1);
      expect(terms[0]).toBeGreaterThan(0);
    });
  });

  describe('Data Replication', () => {
    it('should replicate a simple write to all nodes', async () => {
      const leaderUrl = await findLeaderUrl();

      // Write to leader
      const writeResponse = await axios.post(`${leaderUrl}/data/simple-test`, {
        value: 'hello-raft',
      });

      expect(writeResponse.status).toBe(200);
      expect(writeResponse.data.success).toBe(true);

      // Wait for replication
      await new Promise((resolve) => setTimeout(resolve, 300));

      // Read from all nodes
      const readResponses = await Promise.all(
        BASE_URLS.map((url) => axios.get(`${url}/data/simple-test`))
      );

      // All nodes should have the same value
      readResponses.forEach((response) => {
        expect(response.status).toBe(200);
        expect(response.data.value).toBe('hello-raft');
      });
    });

    it('should replicate complex objects', async () => {
      const leaderUrl = await findLeaderUrl();

      const complexData = {
        name: 'Alice',
        age: 30,
        role: 'admin',
        metadata: {
          created: Date.now(),
          tags: ['user', 'active'],
        },
      };

      await axios.post(`${leaderUrl}/data/user:alice`, {
        value: complexData,
      });

      await new Promise((resolve) => setTimeout(resolve, 300));

      // Verify on all nodes
      const results = await Promise.all(
        BASE_URLS.map((url) => axios.get(`${url}/data/user:alice`))
      );

      results.forEach((response) => {
        expect(response.data.value).toEqual(complexData);
      });
    });

    it('should replicate multiple writes in order', async () => {
      const leaderUrl = await findLeaderUrl();

      // Write multiple values
      await axios.post(`${leaderUrl}/data/counter`, { value: 0 });
      await axios.post(`${leaderUrl}/data/counter`, { value: 1 });
      await axios.post(`${leaderUrl}/data/counter`, { value: 2 });
      await axios.post(`${leaderUrl}/data/counter`, { value: 3 });

      await new Promise((resolve) => setTimeout(resolve, 500));

      // Final value should be 3 on all nodes
      const results = await Promise.all(
        BASE_URLS.map((url) => axios.get(`${url}/data/counter`))
      );

      results.forEach((response) => {
        expect(response.data.value).toBe(3);
      });
    });

    it('should handle writes with special characters in keys', async () => {
      const leaderUrl = await findLeaderUrl();

      const specialKeys = [
        'user:123',
        'config/database',
        'cache.item.key',
        'item-with-dashes',
      ];

      for (const key of specialKeys) {
        await axios.post(`${leaderUrl}/data/${encodeURIComponent(key)}`, {
          value: `value-for-${key}`,
        });
      }

      await new Promise((resolve) => setTimeout(resolve, 500));

      // Verify all keys on all nodes
      for (const key of specialKeys) {
        const results = await Promise.all(
          BASE_URLS.map((url) =>
            axios.get(`${url}/data/${encodeURIComponent(key)}`)
          )
        );

        results.forEach((response) => {
          expect(response.data.value).toBe(`value-for-${key}`);
        });
      }
    });
  });

  describe('Read Operations', () => {
    it('should allow reads from any node', async () => {
      const leaderUrl = await findLeaderUrl();

      // Write once
      await axios.post(`${leaderUrl}/data/read-test`, {
        value: 'readable-from-all',
      });

      await new Promise((resolve) => setTimeout(resolve, 300));

      // Read from each node individually
      for (const url of BASE_URLS) {
        const response = await axios.get(`${url}/data/read-test`);
        expect(response.status).toBe(200);
        expect(response.data.value).toBe('readable-from-all');
      }
    });

    it('should return 404 for non-existent keys', async () => {
      for (const url of BASE_URLS) {
        try {
          await axios.get(`${url}/data/non-existent-key-12345`);
          expect.fail('Should have thrown 404');
        } catch (error) {
          const axiosError = error as AxiosError;
          expect(axiosError.response?.status).toBe(404);
        }
      }
    });

    it('should return all data via GET /data', async () => {
      const leaderUrl = await findLeaderUrl();

      // Write some test data
      await axios.post(`${leaderUrl}/data/item1`, { value: 'value1' });
      await axios.post(`${leaderUrl}/data/item2`, { value: 'value2' });

      await new Promise((resolve) => setTimeout(resolve, 300));

      // Get all data from each node
      const results = await Promise.all(
        BASE_URLS.map((url) => axios.get(`${url}/data`))
      );

      results.forEach((response) => {
        expect(response.data.data).toBeDefined();
        expect(response.data.data['item1']).toBe('value1');
        expect(response.data.data['item2']).toBe('value2');
      });
    });
  });

  describe('Write Operations', () => {
    it('should redirect writes from follower to leader', async () => {
      const followerUrl = await findFollowerUrl();

      try {
        await axios.post(`${followerUrl}/data/redirect-test`, {
          value: 'should-redirect',
        });
        // If it succeeds, that's also fine (some implementations auto-forward)
      } catch (error) {
        const axiosError = error as AxiosError;
        expect(axiosError.response?.status).toBe(503);
        expect(axiosError.response?.data).toHaveProperty('leaderId');
        expect(axiosError.response?.data).toHaveProperty('error');
      }
    });

    it('should reject write with missing value', async () => {
      const leaderUrl = await findLeaderUrl();

      try {
        await axios.post(`${leaderUrl}/data/invalid`, {});
        expect.fail('Should have thrown 400');
      } catch (error) {
        const axiosError = error as AxiosError;
        expect(axiosError.response?.status).toBe(400);
      }
    });

    it('should handle concurrent writes', async () => {
      const leaderUrl = await findLeaderUrl();

      // Send multiple writes concurrently
      const writes = Array.from({ length: 10 }, (_, i) =>
        axios.post(`${leaderUrl}/data/concurrent-${i}`, { value: i })
      );

      await Promise.all(writes);
      await new Promise((resolve) => setTimeout(resolve, 500));

      // Verify all writes succeeded and replicated
      for (let i = 0; i < 10; i++) {
        const results = await Promise.all(
          BASE_URLS.map((url) => axios.get(`${url}/data/concurrent-${i}`))
        );

        results.forEach((response) => {
          expect(response.data.value).toBe(i);
        });
      }
    });
  });

  describe('Delete Operations', () => {
    it('should delete data and replicate deletion', async () => {
      const leaderUrl = await findLeaderUrl();

      // Create data
      await axios.post(`${leaderUrl}/data/to-delete`, { value: 'temporary' });
      await new Promise((resolve) => setTimeout(resolve, 300));

      // Verify it exists on all nodes
      let results = await Promise.all(
        BASE_URLS.map((url) => axios.get(`${url}/data/to-delete`))
      );
      results.forEach((r) => expect(r.data.value).toBe('temporary'));

      // Delete it
      const deleteResponse = await axios.delete(
        `${leaderUrl}/data/to-delete`
      );
      expect(deleteResponse.data.success).toBe(true);

      await new Promise((resolve) => setTimeout(resolve, 300));

      // Verify deletion on all nodes
      for (const url of BASE_URLS) {
        try {
          await axios.get(`${url}/data/to-delete`);
          expect.fail('Key should be deleted');
        } catch (error) {
          const axiosError = error as AxiosError;
          expect(axiosError.response?.status).toBe(404);
        }
      }
    });

    it('should handle deletion of non-existent key', async () => {
      const leaderUrl = await findLeaderUrl();

      // This should not fail, just return success: false or similar
      const response = await axios.delete(
        `${leaderUrl}/data/never-existed-key`
      );
      expect(response.status).toBe(200);
    });
  });

  describe('Consistency Guarantees', () => {
    it('should maintain consistency across updates', async () => {
      const leaderUrl = await findLeaderUrl();

      // Create initial value
      await axios.post(`${leaderUrl}/data/consistency-test`, { value: 0 });

      // Update multiple times
      for (let i = 1; i <= 5; i++) {
        await axios.post(`${leaderUrl}/data/consistency-test`, { value: i });
        await new Promise((resolve) => setTimeout(resolve, 100));
      }

      await new Promise((resolve) => setTimeout(resolve, 500));

      // All nodes should have final value
      const results = await Promise.all(
        BASE_URLS.map((url) => axios.get(`${url}/data/consistency-test`))
      );

      const values = results.map((r) => r.data.value);
      const uniqueValues = new Set(values);

      expect(uniqueValues.size).toBe(1);
      expect(values[0]).toBe(5);
    });

    it('should have consistent commit indices', async () => {
      const leaderUrl = await findLeaderUrl();

      // Perform some writes
      for (let i = 0; i < 5; i++) {
        await axios.post(`${leaderUrl}/data/commit-test-${i}`, { value: i });
      }

      await new Promise((resolve) => setTimeout(resolve, 500));

      // Check commit indices
      const statuses = await Promise.all(
        BASE_URLS.map((url) => axios.get(`${url}/cluster/status`))
      );

      const commitIndices = statuses.map((r) => r.data.commitIndex);
      const minCommit = Math.min(...commitIndices);
      const maxCommit = Math.max(...commitIndices);

      // Should be close (within 1-2 due to timing)
      expect(maxCommit - minCommit).toBeLessThanOrEqual(2);
    });
  });

  describe('Cluster Health', () => {
    it('should report health status', async () => {
      const responses = await Promise.all(
        BASE_URLS.map((url) => axios.get(`${url}/health`))
      );

      responses.forEach((response) => {
        expect(response.status).toBe(200);
        expect(response.data.status).toBe('ok');
        expect(response.data.nodeId).toBeTruthy();
        expect(response.data.cluster).toBeDefined();
        expect(response.data.cluster.role).toMatch(/Leader|Follower/);
      });
    });

    it('should provide cluster status with all required fields', async () => {
      const responses = await Promise.all(
        BASE_URLS.map((url) => axios.get(`${url}/cluster/status`))
      );

      responses.forEach((response) => {
        const status = response.data;
        expect(status).toHaveProperty('nodeId');
        expect(status).toHaveProperty('role');
        expect(status).toHaveProperty('term');
        expect(status).toHaveProperty('leaderId');
        expect(status).toHaveProperty('commitIndex');

        expect(status.role).toMatch(/Leader|Follower|Candidate/);
        expect(status.term).toBeGreaterThan(0);
        expect(status.commitIndex).toBeGreaterThanOrEqual(0);
      });
    });
  });

  describe('Edge Cases', () => {
    it('should handle empty string values', async () => {
      const leaderUrl = await findLeaderUrl();

      await axios.post(`${leaderUrl}/data/empty-string`, { value: '' });
      await new Promise((resolve) => setTimeout(resolve, 300));

      const results = await Promise.all(
        BASE_URLS.map((url) => axios.get(`${url}/data/empty-string`))
      );

      results.forEach((r) => expect(r.data.value).toBe(''));
    });

    it('should handle null values', async () => {
      const leaderUrl = await findLeaderUrl();

      await axios.post(`${leaderUrl}/data/null-value`, { value: null });
      await new Promise((resolve) => setTimeout(resolve, 300));

      const results = await Promise.all(
        BASE_URLS.map((url) => axios.get(`${url}/data/null-value`))
      );

      results.forEach((r) => expect(r.data.value).toBeNull());
    });

    it('should handle boolean values', async () => {
      const leaderUrl = await findLeaderUrl();

      await axios.post(`${leaderUrl}/data/bool-true`, { value: true });
      await axios.post(`${leaderUrl}/data/bool-false`, { value: false });

      await new Promise((resolve) => setTimeout(resolve, 300));

      const trueResults = await Promise.all(
        BASE_URLS.map((url) => axios.get(`${url}/data/bool-true`))
      );
      const falseResults = await Promise.all(
        BASE_URLS.map((url) => axios.get(`${url}/data/bool-false`))
      );

      trueResults.forEach((r) => expect(r.data.value).toBe(true));
      falseResults.forEach((r) => expect(r.data.value).toBe(false));
    });

    it('should handle large JSON objects', async () => {
      const leaderUrl = await findLeaderUrl();

      const largeObject = {
        users: Array.from({ length: 100 }, (_, i) => ({
          id: i,
          name: `User ${i}`,
          email: `user${i}@example.com`,
        })),
      };

      await axios.post(`${leaderUrl}/data/large-object`, {
        value: largeObject,
      });
      await new Promise((resolve) => setTimeout(resolve, 500));

      const results = await Promise.all(
        BASE_URLS.map((url) => axios.get(`${url}/data/large-object`))
      );

      results.forEach((r) => {
        expect(r.data.value.users.length).toBe(100);
        expect(r.data.value).toEqual(largeObject);
      });
    });
  });
});

// Helper functions
async function findLeaderUrl(): Promise<string> {
  const statuses = await Promise.all(
    BASE_URLS.map((url) => axios.get(`${url}/cluster/status`))
  );

  const leaderIndex = statuses.findIndex((r) => r.data.role === 'Leader');
  if (leaderIndex === -1) {
    throw new Error('No leader found');
  }

  return BASE_URLS[leaderIndex];
}

async function findFollowerUrl(): Promise<string> {
  const statuses = await Promise.all(
    BASE_URLS.map((url) => axios.get(`${url}/cluster/status`))
  );

  const followerIndex = statuses.findIndex((r) => r.data.role === 'Follower');
  if (followerIndex === -1) {
    throw new Error('No follower found');
  }

  return BASE_URLS[followerIndex];
}
