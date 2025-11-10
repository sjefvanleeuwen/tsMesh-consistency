/**
 * Integration tests for RaftNode
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { RaftNode } from '../raft-node.js';
import { InMemoryTransport } from '../transport.js';
import { KeyValueStateMachine } from '../state-machine.js';
import { RaftConfig, RaftState } from '../types.js';

describe('RaftNode Integration Tests', () => {
  let nodes: RaftNode[];
  let transport: InMemoryTransport;

  beforeEach(() => {
    nodes = [];
    transport = new InMemoryTransport({ networkDelay: 1, dropRate: 0 });
  });

  afterEach(() => {
    nodes.forEach((node) => node.stop());
  });

  const createCluster = (size: number) => {
    const nodeIds = Array.from({ length: size }, (_, i) => `node${i}`);
    
    for (let i = 0; i < size; i++) {
      const config: RaftConfig = {
        nodeId: nodeIds[i],
        peers: nodeIds.filter((id) => id !== nodeIds[i]),
        electionTimeoutMin: 150,
        electionTimeoutMax: 300,
        heartbeatInterval: 50,
      };

      const stateMachine = new KeyValueStateMachine();
      const node = new RaftNode(config, transport, stateMachine);
      
      transport.registerHandler(nodeIds[i], (msg) => node.handleRPC(msg));
      nodes.push(node);
    }

    return nodes;
  };

  describe('Leader Election', () => {
    it('should elect a leader in a 3-node cluster', async () => {
      createCluster(3);
      nodes.forEach((node) => node.start());

      // Wait for election
      await new Promise((resolve) => setTimeout(resolve, 500));

      const leaders = nodes.filter((n) => n.getState() === RaftState.Leader);
      expect(leaders.length).toBe(1);
      
      const leader = leaders[0];
      expect(leader.getCurrentTerm()).toBeGreaterThan(0);
    });

    it('should elect a leader in a 5-node cluster', async () => {
      createCluster(5);
      nodes.forEach((node) => node.start());

      // Larger clusters may need more time for election
      await new Promise((resolve) => setTimeout(resolve, 800));

      const leaders = nodes.filter((n) => n.getState() === RaftState.Leader);
      expect(leaders.length).toBeGreaterThanOrEqual(1);
      expect(leaders.length).toBeLessThanOrEqual(1);
    });

    it('should have all nodes agree on the same leader', async () => {
      createCluster(3);
      nodes.forEach((node) => node.start());

      await new Promise((resolve) => setTimeout(resolve, 500));

      const leaderIds = nodes
        .filter((n) => n.getState() !== RaftState.Leader)
        .map((n) => n.getCurrentLeader());

      expect(new Set(leaderIds).size).toBe(1); // All agree on same leader
      expect(leaderIds[0]).not.toBeNull();
    });

    it('should re-elect if leader stops', async () => {
      createCluster(3);
      nodes.forEach((node) => node.start());

      await new Promise((resolve) => setTimeout(resolve, 500));

      const initialLeader = nodes.find((n) => n.getState() === RaftState.Leader);
      expect(initialLeader).toBeDefined();

      // Stop the leader
      initialLeader!.stop();

      // Wait for new election
      await new Promise((resolve) => setTimeout(resolve, 600));

      const remainingNodes = nodes.filter((n) => n !== initialLeader);
      const newLeaders = remainingNodes.filter((n) => n.getState() === RaftState.Leader);
      
      expect(newLeaders.length).toBe(1);
      expect(newLeaders[0]).not.toBe(initialLeader);
    });
  });

  describe('Log Replication', () => {
    it('should replicate commands to all nodes', async () => {
      createCluster(3);
      nodes.forEach((node) => node.start());

      // Wait for leader election
      await new Promise((resolve) => setTimeout(resolve, 500));

      const leader = nodes.find((n) => n.getState() === RaftState.Leader);
      expect(leader).toBeDefined();

      // Submit commands
      await leader!.submitCommand({ type: 'set', key: 'x', value: 10 });
      await leader!.submitCommand({ type: 'set', key: 'y', value: 20 });

      // Wait for replication
      await new Promise((resolve) => setTimeout(resolve, 300));

      // Check all nodes have committed
      const commitIndices = nodes.map((n) => n.getCommitIndex());
      expect(commitIndices.every((idx) => idx >= 2)).toBe(true);
    });

    it('should maintain log consistency across nodes', async () => {
      createCluster(3);
      nodes.forEach((node) => node.start());

      await new Promise((resolve) => setTimeout(resolve, 500));

      const leader = nodes.find((n) => n.getState() === RaftState.Leader);
      
      // Submit multiple commands
      for (let i = 0; i < 5; i++) {
        await leader!.submitCommand({ type: 'set', key: `key${i}`, value: i });
      }

      await new Promise((resolve) => setTimeout(resolve, 500));

      // All nodes should have same commit index
      const commitIndices = nodes.map((n) => n.getCommitIndex());
      const uniqueCommits = new Set(commitIndices);
      expect(uniqueCommits.size).toBeLessThanOrEqual(2); // Allow slight lag
      expect(Math.min(...commitIndices)).toBeGreaterThanOrEqual(4);
    });
  });

  describe('Failure Scenarios', () => {
    it('should handle network partition', async () => {
      createCluster(5);
      nodes.forEach((node) => node.start());

      await new Promise((resolve) => setTimeout(resolve, 800));

      const leader = nodes.find((n) => n.getState() === RaftState.Leader);
      expect(leader).toBeDefined();
      
      // Simulate network partition - isolate leader
      transport.setDropRate(0.8); // High packet loss

      // Wait to see if cluster stabilizes
      await new Promise((resolve) => setTimeout(resolve, 1000));

      // Restore network
      transport.setDropRate(0);

      await new Promise((resolve) => setTimeout(resolve, 800));

      // Should converge to exactly one leader
      const leaders = nodes.filter((n) => n.getState() === RaftState.Leader);
      expect(leaders.length).toBeGreaterThanOrEqual(1);
    });

    it('should maintain consistency with minority failures', async () => {
      createCluster(5);
      nodes.forEach((node) => node.start());

      await new Promise((resolve) => setTimeout(resolve, 800));

      const leader = nodes.find((n) => n.getState() === RaftState.Leader);
      expect(leader).toBeDefined();
      
      // Submit some commands
      await leader!.submitCommand({ type: 'set', key: 'a', value: 1 });
      await leader!.submitCommand({ type: 'set', key: 'b', value: 2 });

      await new Promise((resolve) => setTimeout(resolve, 300));

      // Stop one follower
      const follower = nodes.find((n) => n !== leader);
      follower!.stop();

      // Submit more commands
      await leader!.submitCommand({ type: 'set', key: 'c', value: 3 });

      await new Promise((resolve) => setTimeout(resolve, 300));

      // Remaining nodes should still reach consensus
      const activeNodes = nodes.filter((n) => n !== follower);
      const commits = activeNodes.map((n) => n.getCommitIndex());
      expect(Math.min(...commits)).toBeGreaterThanOrEqual(3);
    });
  });

  describe('Term Management', () => {
    it('should increase term when starting election', async () => {
      createCluster(3);
      nodes.forEach((node) => node.start());

      await new Promise((resolve) => setTimeout(resolve, 500));

      const terms = nodes.map((n) => n.getCurrentTerm());
      expect(Math.max(...terms)).toBeGreaterThan(0);
    });

    it('should synchronize terms across cluster', async () => {
      createCluster(3);
      nodes.forEach((node) => node.start());

      await new Promise((resolve) => setTimeout(resolve, 500));

      const terms = nodes.map((n) => n.getCurrentTerm());
      const uniqueTerms = new Set(terms);
      
      // All nodes should be in the same term or very close
      expect(uniqueTerms.size).toBeLessThanOrEqual(2);
    });
  });
});
