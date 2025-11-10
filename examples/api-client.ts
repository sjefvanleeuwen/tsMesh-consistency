/**
 * Simple client to interact with the Raft API cluster
 * Demonstrates automatic leader discovery and failover
 */

import axios from 'axios';

const NODES = [
  'http://localhost:3001',
  'http://localhost:3002',
  'http://localhost:3003',
];

async function getClusterStatus() {
  console.log('\n📊 Cluster Status:');
  console.log('═══════════════════════════════════════════════════════════');
  
  for (const node of NODES) {
    try {
      const response = await axios.get(`${node}/cluster/status`);
      const { nodeId, role, term, leaderId, commitIndex } = response.data;
      const icon = role === 'Leader' ? '👑' : '📦';
      console.log(`  ${icon} ${nodeId}: ${role.padEnd(10)} | Term: ${term} | Commit: ${commitIndex} | Leader: ${leaderId}`);
    } catch (error) {
      console.log(`  ❌ ${node}: Unreachable`);
    }
  }
  console.log('═══════════════════════════════════════════════════════════\n');
}

async function setValue(key: string, value: any, nodeUrl?: string) {
  const targetNode = nodeUrl || NODES[0];
  
  try {
    console.log(`\n✍️  Setting ${key} = ${JSON.stringify(value)} via ${targetNode}...`);
    const response = await axios.post(`${targetNode}/data/${key}`, { value });
    console.log(`   ✅ Success:`, response.data);
    return true;
  } catch (error: any) {
    if (error.response?.data?.leaderId) {
      console.log(`   ⚠️  Not the leader. Leader is: ${error.response.data.leaderId}`);
      console.log(`   🔄 Retrying on leader...`);
      
      // Find leader's URL
      const leaderNode = NODES.find(n => n.includes(error.response.data.leaderId));
      if (leaderNode) {
        return setValue(key, value, leaderNode);
      }
    }
    console.log(`   ❌ Error:`, error.response?.data || error.message);
    return false;
  }
}

async function getValue(key: string, nodeIndex: number = 0) {
  const nodeUrl = NODES[nodeIndex];
  
  try {
    console.log(`\n📖 Reading ${key} from ${nodeUrl}...`);
    const response = await axios.get(`${nodeUrl}/data/${key}`);
    console.log(`   ✅ Value:`, response.data.value);
    return response.data.value;
  } catch (error: any) {
    if (error.response?.status === 404) {
      console.log(`   ⚠️  Key not found`);
    } else {
      console.log(`   ❌ Error:`, error.message);
    }
    return null;
  }
}

async function getAllData(nodeIndex: number = 0) {
  const nodeUrl = NODES[nodeIndex];
  
  try {
    console.log(`\n📚 Getting all data from ${nodeUrl}...`);
    const response = await axios.get(`${nodeUrl}/data`);
    console.log(`   ✅ Data:`, JSON.stringify(response.data.data, null, 2));
    return response.data.data;
  } catch (error: any) {
    console.log(`   ❌ Error:`, error.message);
    return null;
  }
}

async function deleteValue(key: string) {
  try {
    console.log(`\n🗑️  Deleting ${key}...`);
    const response = await axios.delete(`${NODES[0]}/data/${key}`);
    console.log(`   ✅ Success:`, response.data);
    return true;
  } catch (error: any) {
    if (error.response?.data?.leaderId) {
      console.log(`   ⚠️  Not the leader. Leader is: ${error.response.data.leaderId}`);
      const leaderNode = NODES.find(n => n.includes(error.response.data.leaderId));
      if (leaderNode) {
        const response = await axios.delete(`${leaderNode}/data/${key}`);
        console.log(`   ✅ Success on leader:`, response.data);
        return true;
      }
    }
    console.log(`   ❌ Error:`, error.response?.data || error.message);
    return false;
  }
}

async function demo() {
  console.log(`
╔══════════════════════════════════════════════════════════════════╗
║                                                                  ║
║         Raft API Cluster Client Demo                            ║
║                                                                  ║
╚══════════════════════════════════════════════════════════════════╝
  `);

  // Wait a bit for cluster to stabilize
  console.log('⏳ Waiting for cluster to elect leader...');
  await new Promise(resolve => setTimeout(resolve, 1000));

  // Show cluster status
  await getClusterStatus();

  // Write some data
  await setValue('user:alice', { name: 'Alice', email: 'alice@example.com', role: 'admin' });
  await setValue('user:bob', { name: 'Bob', email: 'bob@example.com', role: 'user' });
  await setValue('counter', 42);

  // Wait for replication
  await new Promise(resolve => setTimeout(resolve, 200));

  // Read from different nodes (demonstrating reads work on all nodes)
  console.log('\n\n🔍 Reading from different nodes to verify replication:');
  console.log('═══════════════════════════════════════════════════════════');
  await getValue('user:alice', 0);
  await getValue('user:alice', 1);
  await getValue('user:alice', 2);

  // Get all data
  await getAllData(1);

  // Update a value
  await setValue('counter', 100);
  await new Promise(resolve => setTimeout(resolve, 200));
  await getValue('counter', 2);

  // Delete a value
  await deleteValue('user:bob');
  await new Promise(resolve => setTimeout(resolve, 200));
  
  // Verify deletion on all nodes
  console.log('\n\n🔍 Verifying deletion across all nodes:');
  console.log('═══════════════════════════════════════════════════════════');
  await getValue('user:bob', 0);
  await getValue('user:bob', 1);
  await getValue('user:bob', 2);

  // Final cluster status
  await getClusterStatus();

  console.log('\n✅ Demo completed!\n');
}

// Run demo if executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  demo().catch(console.error);
}
