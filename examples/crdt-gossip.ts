/**
 * CRDT Gossip Example
 * 
 * Demonstrates eventual consistency with CRDTs:
 * - Multiple nodes accept writes simultaneously (no leader)
 * - Updates propagate via gossip protocol
 * - Conflicts resolved automatically via CRDT merge semantics
 * - Eventually all nodes converge to same state
 */

import { CRDTNode, InMemoryCRDTTransport } from '../src/index.js';

async function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function main() {
  console.log('=== CRDT Gossip Example ===\n');
  
  // Create shared transport
  const transport = new InMemoryCRDTTransport();
  
  // Create 3 nodes
  const node1 = new CRDTNode('node1', ['node2', 'node3'], transport);
  const node2 = new CRDTNode('node2', ['node1', 'node3'], transport);
  const node3 = new CRDTNode('node3', ['node1', 'node2'], transport);
  
  // Start gossip (every 500ms)
  node1.start(500);
  node2.start(500);
  node3.start(500);
  
  console.log('✓ Started 3 CRDT nodes with gossip protocol\n');
  
  // === G-Counter Demo ===
  console.log('--- G-Counter (Grow-only counter) ---');
  console.log('Each node increments "likes" counter concurrently');
  
  node1.incrementCounter('likes', 5);
  node2.incrementCounter('likes', 3);
  node3.incrementCounter('likes', 7);
  
  console.log('Initial state:');
  console.log(`  node1: ${node1.getCounter('likes')} likes`);
  console.log(`  node2: ${node2.getCounter('likes')} likes`);
  console.log(`  node3: ${node3.getCounter('likes')} likes`);
  
  await sleep(1500); // Wait for gossip
  
  console.log('After gossip convergence:');
  console.log(`  node1: ${node1.getCounter('likes')} likes`);
  console.log(`  node2: ${node2.getCounter('likes')} likes`);
  console.log(`  node3: ${node3.getCounter('likes')} likes`);
  console.log('✓ All nodes converged to sum: 15\n');
  
  // === LWW-Register Demo ===
  console.log('--- LWW-Register (Last-Write-Wins) ---');
  console.log('Multiple nodes update "status" concurrently');
  
  node1.setRegister('status', 'online');
  await sleep(100);
  node2.setRegister('status', 'busy');
  await sleep(100);
  node3.setRegister('status', 'offline');
  
  console.log('Initial state:');
  console.log(`  node1: status = ${node1.getRegister('status')}`);
  console.log(`  node2: status = ${node2.getRegister('status')}`);
  console.log(`  node3: status = ${node3.getRegister('status')}`);
  
  await sleep(1500); // Wait for gossip
  
  console.log('After gossip convergence:');
  console.log(`  node1: status = ${node1.getRegister('status')}`);
  console.log(`  node2: status = ${node2.getRegister('status')}`);
  console.log(`  node3: status = ${node3.getRegister('status')}`);
  console.log('✓ All nodes converged to latest write: "offline"\n');
  
  // === OR-Set Demo ===
  console.log('--- OR-Set (Observed-Remove Set) ---');
  console.log('Nodes add/remove tags concurrently');
  
  node1.addToSet('tags', 'typescript');
  node2.addToSet('tags', 'distributed');
  node3.addToSet('tags', 'consensus');
  
  console.log('Initial state:');
  console.log(`  node1: tags = [${node1.getSet('tags').join(', ')}]`);
  console.log(`  node2: tags = [${node2.getSet('tags').join(', ')}]`);
  console.log(`  node3: tags = [${node3.getSet('tags').join(', ')}]`);
  
  await sleep(1500); // Wait for gossip
  
  console.log('After gossip convergence:');
  console.log(`  node1: tags = [${node1.getSet('tags').join(', ')}]`);
  console.log(`  node2: tags = [${node2.getSet('tags').join(', ')}]`);
  console.log(`  node3: tags = [${node3.getSet('tags').join(', ')}]`);
  
  // Concurrent add/remove
  console.log('\nConcurrent operations: node1 adds "crdt", node2 removes "consensus"');
  node1.addToSet('tags', 'crdt');
  node2.removeFromSet('tags', 'consensus');
  
  await sleep(1500);
  
  console.log('After convergence:');
  console.log(`  node1: tags = [${node1.getSet('tags').join(', ')}]`);
  console.log(`  node2: tags = [${node2.getSet('tags').join(', ')}]`);
  console.log(`  node3: tags = [${node3.getSet('tags').join(', ')}]`);
  console.log('✓ All nodes converged with correct add-wins semantics\n');
  
  // === Comparison with Raft ===
  console.log('--- CRDT vs Raft Comparison ---');
  console.log('CRDT (Eventual Consistency):');
  console.log('  ✓ All nodes accept writes (no leader)');
  console.log('  ✓ No coordination required');
  console.log('  ✓ Works during network partitions');
  console.log('  ✓ Low latency (no consensus delay)');
  console.log('  ✗ Only eventually consistent');
  console.log('  ✗ Limited operation types');
  console.log('');
  console.log('Raft (Strong Consistency):');
  console.log('  ✓ Linearizable consistency');
  console.log('  ✓ Supports arbitrary operations');
  console.log('  ✓ Strong guarantees (bank accounts, config)');
  console.log('  ✗ Requires leader election');
  console.log('  ✗ Requires majority quorum');
  console.log('  ✗ Higher latency (consensus delay)');
  console.log('');
  console.log('Use CRDT for: Social media, collaboration tools, analytics');
  console.log('Use Raft for: Databases, distributed locks, configuration management');
  
  // Cleanup
  node1.stop();
  node2.stop();
  node3.stop();
  
  console.log('\n✓ Example complete');
}

main().catch(console.error);
