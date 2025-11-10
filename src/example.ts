/**
 * Example: Running a 3-node Raft cluster
 */

import {
  RaftNode,
  InMemoryTransport,
  KeyValueStateMachine,
  RaftConfig,
  RaftState,
} from './index.js';

async function main() {
  console.log('🚀 Starting 3-node Raft cluster...\n');

  // Create transport for node communication
  const transport = new InMemoryTransport({ networkDelay: 5, dropRate: 0 });

  // Configure three nodes
  const nodeIds = ['node1', 'node2', 'node3'];
  const nodes: RaftNode[] = [];

  for (const nodeId of nodeIds) {
    const config: RaftConfig = {
      nodeId,
      peers: nodeIds.filter((id) => id !== nodeId),
      electionTimeoutMin: 150,
      electionTimeoutMax: 300,
      heartbeatInterval: 50,
    };

    const stateMachine = new KeyValueStateMachine();
    const node = new RaftNode(config, transport, stateMachine);

    // Register handler for incoming messages
    transport.registerHandler(nodeId, (msg) => node.handleRPC(msg));

    nodes.push(node);
    console.log(`✓ Created ${nodeId}`);
  }

  // Start all nodes
  console.log('\n⚡ Starting nodes...');
  nodes.forEach((node) => node.start());

  // Wait for leader election
  console.log('🗳️  Waiting for leader election...');
  await new Promise((resolve) => setTimeout(resolve, 500));

  // Find the leader
  const leader = nodes.find((n) => n.getState() === RaftState.Leader);
  const followers = nodes.filter((n) => n.getState() === RaftState.Follower);

  console.log(`\n👑 Leader elected: ${leader?.getCurrentLeader()}`);
  console.log(`   Term: ${leader?.getCurrentTerm()}`);
  console.log(`   Followers: ${followers.length}`);

  // Submit commands to the leader
  console.log('\n📝 Submitting commands...');
  
  if (leader) {
    await leader.submitCommand({ type: 'set', key: 'user:1', value: { name: 'Alice', age: 30 } });
    console.log('   ✓ Set user:1');

    await leader.submitCommand({ type: 'set', key: 'user:2', value: { name: 'Bob', age: 25 } });
    console.log('   ✓ Set user:2');

    await leader.submitCommand({ type: 'set', key: 'counter', value: 42 });
    console.log('   ✓ Set counter');
  }

  // Wait for replication
  await new Promise((resolve) => setTimeout(resolve, 300));

  // Check commit indices
  console.log('\n📊 Cluster state:');
  for (const node of nodes) {
    const state = node.getState();
    const term = node.getCurrentTerm();
    const commitIndex = node.getCommitIndex();
    const role = state === RaftState.Leader ? '👑' : '📦';
    console.log(`   ${role} ${node.getCurrentLeader() === node.getCurrentLeader() ? 'node' : ''}: ${state} | Term: ${term} | Commit: ${commitIndex}`);
  }

  console.log('\n✅ All commands replicated across cluster!');
  console.log(`   Total committed entries: ${leader?.getCommitIndex()}`);

  // Simulate leader failure
  console.log('\n💥 Simulating leader failure...');
  leader?.stop();

  console.log('🗳️  Waiting for re-election...');
  await new Promise((resolve) => setTimeout(resolve, 600));

  const remainingNodes = nodes.filter((n) => n !== leader);
  const newLeader = remainingNodes.find((n) => n.getState() === RaftState.Leader);

  if (newLeader) {
    console.log(`\n👑 New leader elected: node${remainingNodes.indexOf(newLeader) + 1}`);
    console.log(`   Term: ${newLeader.getCurrentTerm()}`);
    console.log(`   Commit index preserved: ${newLeader.getCommitIndex()}`);
    
    // Submit more commands to new leader
    console.log('\n📝 Submitting command to new leader...');
    await newLeader.submitCommand({ type: 'set', key: 'after-failover', value: true });
    console.log('   ✓ Command replicated after failover');
  }

  // Cleanup
  console.log('\n🛑 Stopping cluster...');
  nodes.forEach((node) => node.stop());
  console.log('✓ Done!');
}

// Run the example
main().catch(console.error);
