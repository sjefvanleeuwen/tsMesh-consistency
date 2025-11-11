/**
 * Function State 3-Node Cluster Example
 * 
 * Demonstrates distributed function execution with both CRDT and Raft consistency models
 * across 3 nodes. Shows nested distributed calls and how execution context prevents
 * redundant consensus operations.
 */

import { CRDTNode } from '../../src/crdt/crdtNode.js';
import { RaftNode } from '../../src/raft/raftNode.js';
import { InMemoryCRDTTransport } from '../../src/crdt/inMemoryTransport.js';
import { InMemoryTransport as RaftInMemoryTransport } from '../../src/raft/transport.js';
import type { NodeId } from '../../src/common/types.js';
import { RaftConfig, RaftState, StateMachine } from '../../src/raft/types.js';
import {
  CRDTStateStore,
  RaftStateStore,
  initializeDistributed,
  FunctionState,
} from './functionStateStore.js';
import {
  UserAPI,
  InventoryAPI,
  PaymentAPI,
  OrderAPI,
  AnalyticsAPI,
} from './apiClasses.js';

/**
 * Simple state machine for Raft
 */
class FunctionStateMachine implements StateMachine<FunctionState> {
  private state: any = {};

  apply(command: FunctionState): void {
    // State is already executed, this just logs it
    this.state[command.id] = command;
  }

  getState(): any {
    return this.state;
  }

  reset(): void {
    this.state = {};
  }
}

/**
 * Initialize a node with both CRDT and Raft capabilities
 */
function initializeNode(
  nodeId: NodeId,
  allNodes: NodeId[],
  sharedCRDTTransport: InMemoryCRDTTransport,
  sharedRaftTransport: RaftInMemoryTransport<FunctionState>
) {
  const peers = allNodes.filter(n => n !== nodeId);

  // Initialize CRDT node
  const crdtNode = new CRDTNode(nodeId, peers, sharedCRDTTransport);

  // Initialize Raft node
  const raftConfig: RaftConfig = {
    nodeId,
    peers,
    electionTimeoutMin: 150,
    electionTimeoutMax: 300,
    heartbeatInterval: 50,
  };
  const stateMachine = new FunctionStateMachine();
  const raftNode = new RaftNode<FunctionState>(raftConfig, sharedRaftTransport, stateMachine);

  // Register Raft RPC handler
  sharedRaftTransport.registerHandler(nodeId, (msg) => raftNode.handleRPC(msg));

  // Create state stores
  const crdtStore = new CRDTStateStore(nodeId, crdtNode);
  const raftStore = new RaftStateStore(nodeId, raftNode);

  // Create API instances
  const userAPI = new UserAPI();
  const inventoryAPI = new InventoryAPI();
  const paymentAPI = new PaymentAPI();
  const orderAPI = new OrderAPI(userAPI, inventoryAPI, paymentAPI);
  const analyticsAPI = new AnalyticsAPI();

  // Initialize distributed decorators
  initializeDistributed(userAPI, crdtStore, raftStore);
  initializeDistributed(inventoryAPI, crdtStore, raftStore);
  initializeDistributed(paymentAPI, crdtStore, raftStore);
  initializeDistributed(orderAPI, crdtStore, raftStore);
  initializeDistributed(analyticsAPI, crdtStore, raftStore);

  return {
    nodeId,
    crdtNode,
    raftNode,
    crdtStore,
    raftStore,
    apis: {
      userAPI,
      inventoryAPI,
      paymentAPI,
      orderAPI,
      analyticsAPI,
    },
  };
}

/**
 * Helper to pause execution
 */
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Main demonstration
 */
async function main() {
  console.log('='.repeat(80));
  console.log('FunctionState 3-Node Cluster Example');
  console.log('='.repeat(80));
  console.log();

  const allNodes: NodeId[] = ['node-1', 'node-2', 'node-3'];

  // Create shared transports (all nodes must use the same transport instances)
  const sharedCRDTTransport = new InMemoryCRDTTransport();
  const sharedRaftTransport = new RaftInMemoryTransport<FunctionState>();

  // Initialize 3 nodes
  console.log('Initializing 3 nodes...');
  const node1 = initializeNode('node-1', allNodes, sharedCRDTTransport, sharedRaftTransport);
  const node2 = initializeNode('node-2', allNodes, sharedCRDTTransport, sharedRaftTransport);
  const node3 = initializeNode('node-3', allNodes, sharedCRDTTransport, sharedRaftTransport);

  // Start CRDT gossip
  node1.crdtNode.start(500);
  node2.crdtNode.start(500);
  node3.crdtNode.start(500);

  // Start Raft consensus
  node1.raftNode.start();
  node2.raftNode.start();
  node3.raftNode.start();

  console.log('✓ All nodes started');
  console.log();

  // Wait for Raft leader election
  await sleep(1000);
  console.log('✓ Raft leader elected');
  console.log();

  // Example 1: CRDT-based user creation (eventual consistency)
  console.log('-'.repeat(80));
  console.log('Example 1: CRDT-based User Creation (Eventual Consistency)');
  console.log('-'.repeat(80));
  
  try {
    const user = await node1.apis.userAPI.createUser('Alice Johnson', 'alice@example.com');
    console.log(`✓ User created:`, user);
  } catch (error: any) {
    console.error('✗ Error:', error.message);
  }
  
  await sleep(500);
  console.log();

  // Example 2: Raft-based inventory reservation (strong consistency)
  console.log('-'.repeat(80));
  console.log('Example 2: Raft-based Inventory Reservation (Strong Consistency)');
  console.log('-'.repeat(80));
  
  try {
    const reservation = await node2.apis.inventoryAPI.reserveItems([
      { id: 'item-1', quantity: 5 },
      { id: 'item-2', quantity: 3 },
    ]);
    console.log(`✓ Inventory reserved:`, reservation);
  } catch (error: any) {
    console.error('✗ Error:', error.message);
  }
  
  await sleep(500);
  console.log();

  // Example 3: Nested distributed calls (order placement)
  console.log('-'.repeat(80));
  console.log('Example 3: Order Placement with Nested Distributed Calls');
  console.log('  - Top-level: @RaftDistributed placeOrder()');
  console.log('  - Nested: @Distributed getUser() - executes locally');
  console.log('  - Nested: @RaftDistributed reserveItems() - executes locally');
  console.log('  - Nested: @RaftDistributed processPayment() - executes locally');
  console.log('-'.repeat(80));
  
  try {
    // First create a user
    const user = await node1.apis.userAPI.createUser('Bob Smith', 'bob@example.com');
    await sleep(100);

    // Now place an order (demonstrates nested calls)
    const order = await node3.apis.orderAPI.placeOrder(user.id, [
      { id: 'item-1', quantity: 2 },
      { id: 'item-3', quantity: 1 },
    ]);
    console.log(`✓ Order placed:`, order);
  } catch (error: any) {
    console.error('✗ Error:', error.message);
  }
  
  await sleep(500);
  console.log();

  // Example 4: Check inventory levels across nodes
  console.log('-'.repeat(80));
  console.log('Example 4: Query Inventory Levels (all nodes should see same state)');
  console.log('-'.repeat(80));
  
  try {
    const inv1 = await node1.apis.inventoryAPI.getInventory('item-1');
    const inv2 = await node2.apis.inventoryAPI.getInventory('item-1');
    const inv3 = await node3.apis.inventoryAPI.getInventory('item-1');
    
    console.log(`Node 1 sees item-1: ${inv1} units`);
    console.log(`Node 2 sees item-1: ${inv2} units`);
    console.log(`Node 3 sees item-1: ${inv3} units`);
    
    if (inv1 === inv2 && inv2 === inv3) {
      console.log('✓ All nodes have consistent inventory state!');
    }
  } catch (error: any) {
    console.error('✗ Error:', error.message);
  }
  
  console.log();

  // Example 5: Mixed consistency - Raft + CRDT
  console.log('-'.repeat(80));
  console.log('Example 5: Mixed Consistency Models');
  console.log('  - Analytics tracking uses CRDT even when called from Raft context');
  console.log('-'.repeat(80));
  
  try {
    await node1.apis.analyticsAPI.trackEvent('user_signup', { userId: 'user-123' });
    console.log('✓ Analytics event tracked with eventual consistency');
  } catch (error: any) {
    console.error('✗ Error:', error.message);
  }
  
  console.log();

  // Example 6: Order cancellation (error handling and compensation)
  console.log('-'.repeat(80));
  console.log('Example 6: Order Cancellation (Compensation Pattern)');
  console.log('-'.repeat(80));
  
  try {
    // Get the order we placed earlier
    const orders = await node1.raftStore.getStatesByFunction('placeOrder');
    if (orders.length > 0) {
      const lastOrder = orders[orders.length - 1];
      if (lastOrder.result) {
        const cancelledOrder = await node2.apis.orderAPI.cancelOrder(lastOrder.result.id);
        console.log(`✓ Order cancelled:`, cancelledOrder);
      }
    }
  } catch (error: any) {
    console.error('✗ Error:', error.message);
  }
  
  console.log();

  // Show final state
  console.log('='.repeat(80));
  console.log('Final State Summary');
  console.log('='.repeat(80));
  const node1CrdtStates = await node1.crdtStore.getAllStates();
  const node1RaftStates = await node1.raftStore.getAllStates();
  const node2CrdtStates = await node2.crdtStore.getAllStates();
  const node2RaftStates = await node2.raftStore.getAllStates();
  const node3CrdtStates = await node3.crdtStore.getAllStates();
  const node3RaftStates = await node3.raftStore.getAllStates();
  
  console.log(`Node 1: ${node1CrdtStates.length} CRDT states, ${node1RaftStates.length} Raft states`);
  console.log(`Node 2: ${node2CrdtStates.length} CRDT states, ${node2RaftStates.length} Raft states`);
  console.log(`Node 3: ${node3CrdtStates.length} CRDT states, ${node3RaftStates.length} Raft states`);
  console.log();

  // Cleanup
  node1.crdtNode.stop();
  node2.crdtNode.stop();
  node3.crdtNode.stop();
  node1.raftNode.stop();
  node2.raftNode.stop();
  node3.raftNode.stop();

  console.log('✓ Example completed');
}

// Run the example
main().catch(console.error);
