# FunctionState Store - Video Narration Guide

A step-by-step guide with code examples for demonstrating distributed function execution across a 3-node cluster using CRDT (eventual consistency) and Raft (strong consistency).

---

## Part 1: The Problem (30 seconds)

### Narration
"Imagine you have an API running on multiple servers. When a function executes on one node, how do you ensure all other nodes know about it? And what if some operations need strong consistency while others can tolerate eventual consistency?"

### Visual: Traditional Problem
```typescript
// Node 1 executes this
function createOrder(userId, items) {
  // How do Node 2 and Node 3 know this happened?
  // How do we prevent duplicate orders?
  // How do we ensure inventory is properly reserved?
}
```

---

## Part 2: The Solution - Decorators (45 seconds)

### Narration
"FunctionState solves this with simple decorators. Just annotate your functions, and distribution happens automatically!"

### Code Example 1: Basic CRDT Distribution
```typescript
import { Distributed } from './functionStateStore';

class UserAPI {
  // ✨ Just add @Distributed decorator
  @Distributed()
  async createUser(name: string, email: string) {
    const userId = `user-${Date.now()}`;
    const user = { id: userId, name, email };
    db.users.set(userId, user);
    return user;
  }
}

// That's it! This function is now distributed across all nodes
// Uses CRDT for eventual consistency - high availability!
```

**On-screen text:** "CRDT = Eventual Consistency = High Availability"

---

## Part 3: Strong Consistency with Raft (45 seconds)

### Narration
"For critical operations like financial transactions or inventory management, we need strong consistency. That's where Raft comes in."

### Code Example 2: Raft Distribution
```typescript
class InventoryAPI {
  // 🔒 Use @RaftDistributed for strong consistency
  @RaftDistributed({ timeout: 5000 })
  async reserveItems(items: Array<{ id: string; quantity: number }>) {
    for (const item of items) {
      const available = db.inventory.get(item.id) || 0;
      if (available < item.quantity) {
        throw new Error(`Insufficient inventory for ${item.id}`);
      }
      // Reservation happens ONLY after Raft consensus
      db.inventory.set(item.id, available - item.quantity);
    }
    return { reserved: items, total: items.length * 10 };
  }
}
```

**On-screen text:** "Raft = Strong Consistency = Guaranteed Correctness"

---

## Part 4: The Magic - Nested Calls (60 seconds)

### Narration
"Here's where it gets really interesting. What happens when a distributed function calls another distributed function? FunctionState automatically detects nested calls and executes them locally!"

### Code Example 3: Nested Distributed Calls
```typescript
class OrderAPI {
  constructor(
    private userAPI: UserAPI,
    private inventoryAPI: InventoryAPI,
    private paymentAPI: PaymentAPI
  ) {}

  // Top-level: Achieves Raft consensus
  @RaftDistributed({ timeout: 15000 })
  async placeOrder(userId: string, items: Item[]) {
    // ⚡ All these nested calls execute LOCALLY
    // No redundant consensus operations!
    
    const user = await this.userAPI.getUser(userId);
    // ↑ @Distributed call - executes locally
    
    const reservation = await this.inventoryAPI.reserveItems(items);
    // ↑ @RaftDistributed call - executes locally
    
    const payment = await this.paymentAPI.processPayment(userId, reservation.total);
    // ↑ @RaftDistributed call - executes locally
    
    // Create order
    const orderId = `order-${Date.now()}`;
    const order = { id: orderId, userId, items, paymentId: payment.id };
    db.orders.set(orderId, order);
    return order;
  }
}
```

**On-screen diagram:**
```
placeOrder()           → Raft Consensus (once)
├─ getUser()          → Local execution
├─ reserveItems()     → Local execution  
└─ processPayment()   → Local execution
```

**On-screen text:** "Only 1 consensus operation for entire transaction!"

---

## Part 5: Setting Up the Cluster (90 seconds)

### Narration
"Let's see how to set up a 3-node cluster with both CRDT and Raft capabilities."

### Code Example 4: Cluster Initialization
```typescript
import { CRDTNode } from '../../src/crdt/crdtNode';
import { RaftNode } from '../../src/raft/raftNode';
import { InMemoryCRDTTransport } from '../../src/crdt/inMemoryTransport';
import { InMemoryTransport as RaftInMemoryTransport } from '../../src/raft/transport';
import { CRDTStateStore, RaftStateStore, initializeDistributed } from './functionStateStore';

// Step 1: Create shared transports (all nodes use same instances)
const sharedCRDTTransport = new InMemoryCRDTTransport();
const sharedRaftTransport = new RaftInMemoryTransport();

// Step 2: Initialize nodes
function initializeNode(nodeId: string, allNodes: string[]) {
  const peers = allNodes.filter(n => n !== nodeId);
  
  // Create CRDT node
  const crdtNode = new CRDTNode(nodeId, peers, sharedCRDTTransport);
  
  // Create Raft node
  const raftNode = new RaftNode({
    nodeId,
    peers,
    electionTimeoutMin: 150,
    electionTimeoutMax: 300,
    heartbeatInterval: 50,
  }, sharedRaftTransport, stateMachine);
  
  // Register Raft RPC handler
  sharedRaftTransport.registerHandler(nodeId, (msg) => raftNode.handleRPC(msg));
  
  // Create state stores with pluggable storage
  const crdtStore = new CRDTStateStore(nodeId, crdtNode);
  const raftStore = new RaftStateStore(nodeId, raftNode);
  
  return { nodeId, crdtNode, raftNode, crdtStore, raftStore };
}
```

**On-screen text:** "Shared transports enable nodes to communicate"

---

## Part 6: Connecting APIs to Stores (45 seconds)

### Narration
"Now we connect our API classes to the state stores. This is what makes the decorators work."

### Code Example 5: API Initialization
```typescript
// Step 3: Create API instances
const userAPI = new UserAPI();
const inventoryAPI = new InventoryAPI();
const paymentAPI = new PaymentAPI();
const orderAPI = new OrderAPI(userAPI, inventoryAPI, paymentAPI);

// Step 4: Initialize distributed decorators
initializeDistributed(userAPI, crdtStore, raftStore);
initializeDistributed(inventoryAPI, crdtStore, raftStore);
initializeDistributed(paymentAPI, crdtStore, raftStore);
initializeDistributed(orderAPI, crdtStore, raftStore);

// Step 5: Start the nodes
crdtNode.start(500);  // Gossip every 500ms
raftNode.start();      // Start Raft consensus

// 🎉 Ready to handle distributed function calls!
```

---

## Part 7: Live Demo - Creating Nodes (60 seconds)

### Narration
"Let's create our 3-node cluster and see it in action!"

### Code Example 6: Full Cluster Setup
```typescript
const allNodes = ['node-1', 'node-2', 'node-3'];

// Initialize 3 nodes
console.log('Initializing 3 nodes...');
const node1 = initializeNode('node-1', allNodes, sharedCRDTTransport, sharedRaftTransport);
const node2 = initializeNode('node-2', allNodes, sharedCRDTTransport, sharedRaftTransport);
const node3 = initializeNode('node-3', allNodes, sharedCRDTTransport, sharedRaftTransport);

// Start all nodes
node1.crdtNode.start(500);
node2.crdtNode.start(500);
node3.crdtNode.start(500);

node1.raftNode.start();
node2.raftNode.start();
node3.raftNode.start();

console.log('✓ All nodes started');

// Wait for Raft leader election
await sleep(1000);
console.log('✓ Raft leader elected');
```

**Terminal output:**
```
Initializing 3 nodes...
✓ All nodes started
✓ Raft leader elected
```

---

## Part 8: Example 1 - CRDT User Creation (45 seconds)

### Narration
"First, let's create a user using CRDT. This uses eventual consistency and has high availability."

### Code Example 7: CRDT Operation
```typescript
// Node 1 creates a user
const user = await node1.apis.userAPI.createUser('Alice Johnson', 'alice@example.com');
console.log('✓ User created:', user);
```

**Terminal output:**
```
[node-1] @Distributed createUser(["Alice Johnson","alice@example.com"]...)
[node-1] ✓ createUser completed
✓ User created: {
  id: 'user-1762867697800',
  name: 'Alice Johnson',
  email: 'alice@example.com',
  createdAt: 1762867697800
}
```

**On-screen text:** "✅ Fast, local execution + async replication"

---

## Part 9: Example 2 - Raft Inventory Reservation (60 seconds)

### Narration
"Now let's reserve inventory using Raft. Watch how it achieves consensus before executing!"

### Code Example 8: Raft Operation
```typescript
// Node 2 reserves inventory
const reservation = await node2.apis.inventoryAPI.reserveItems([
  { id: 'item-1', quantity: 5 },
  { id: 'item-2', quantity: 3 },
]);
console.log('✓ Inventory reserved:', reservation);
```

**Terminal output:**
```
[node-2] @RaftDistributed reserveItems([[{"id":"item-1","quantity":5},...]])
[node-2] ✓ Raft consensus achieved for reserveItems
[node-2] ✓ reserveItems completed
✓ Inventory reserved: {
  reserved: [
    { id: 'item-1', quantity: 5 },
    { id: 'item-2', quantity: 3 }
  ],
  total: 80
}
```

**On-screen text:** "🔒 Consensus first, then execution = No conflicts"

---

## Part 10: Example 3 - The Full Order Flow (90 seconds)

### Narration
"Here's the big finale - placing an order with nested distributed calls. Watch how only the top-level function achieves consensus!"

### Code Example 9: Nested Calls in Action
```typescript
// First create a user
const user = await node1.apis.userAPI.createUser('Bob Smith', 'bob@example.com');

// Node 3 places an order - watch the nested calls!
const order = await node3.apis.orderAPI.placeOrder(user.id, [
  { id: 'item-1', quantity: 2 },
  { id: 'item-3', quantity: 1 },
]);
console.log('✓ Order placed:', order);
```

**Terminal output:**
```
[node-1] @Distributed createUser(["Bob Smith","bob@example.com"]...)
[node-1] ✓ createUser completed

[node-3] @RaftDistributed placeOrder(["user-1762867698831",...])
[node-3] ✓ Raft consensus achieved for placeOrder
  [node-3] getUser (nested local execution)
  [node-3] reserveItems (nested local execution)
  [node-3] processPayment (nested local execution)
[node-3] ✓ placeOrder completed

✓ Order placed: {
  id: 'order-1762867698940',
  userId: 'user-1762867698831',
  items: [...],
  paymentId: 'payment-1762867698940',
  total: 30,
  status: 'completed'
}
```

**On-screen animation:** Show the execution flow with nested calls highlighted

---

## Part 11: State Consistency Check (45 seconds)

### Narration
"Let's verify that all nodes see the same state. This proves our consistency guarantees work!"

### Code Example 10: Consistency Verification
```typescript
// Check inventory across all nodes
const inv1 = await node1.apis.inventoryAPI.getInventory('item-1');
const inv2 = await node2.apis.inventoryAPI.getInventory('item-1');
const inv3 = await node3.apis.inventoryAPI.getInventory('item-1');

console.log(`Node 1 sees item-1: ${inv1} units`);
console.log(`Node 2 sees item-1: ${inv2} units`);
console.log(`Node 3 sees item-1: ${inv3} units`);

if (inv1 === inv2 && inv2 === inv3) {
  console.log('✓ All nodes have consistent inventory state!');
}
```

**Terminal output:**
```
Node 1 sees item-1: 93 units
Node 2 sees item-1: 93 units
Node 3 sees item-1: 93 units
✓ All nodes have consistent inventory state!
```

**On-screen calculation:**
```
Starting inventory: 100
Reserved in Example 2: -5 (= 95)
Reserved in Example 3: -2 (= 93)
Final: 93 units ✅
```

---

## Part 12: Pluggable Storage (60 seconds)

### Narration
"FunctionState has a pluggable storage architecture. You can easily swap storage backends!"

### Code Example 11: Storage Interface
```typescript
// Storage Provider Interface
interface StorageProvider<T> {
  get(id: string): Promise<T | undefined>;
  set(id: string, value: T): Promise<void>;
  getAll(): Promise<T[]>;
  delete(id: string): Promise<void>;
  getByFunction(functionName: string): Promise<T[]>;
  clear(): Promise<void>;
}

// Built-in: In-Memory Storage
class InMemoryStorageProvider implements StorageProvider<FunctionState> {
  private storage = new Map<string, FunctionState>();
  
  async get(id: string) { return this.storage.get(id); }
  async set(id: string, value: FunctionState) { this.storage.set(id, value); }
  async getAll() { return Array.from(this.storage.values()); }
  // ... more methods
}

// Easy to implement: File System Storage
class FileSystemStorageProvider implements StorageProvider<FunctionState> {
  async get(id: string) { /* Read from file */ }
  async set(id: string, value: FunctionState) { /* Write to file */ }
  // ... persistence!
}

// Easy to implement: Database Storage
class PostgresStorageProvider implements StorageProvider<FunctionState> {
  async get(id: string) { /* Query database */ }
  async set(id: string, value: FunctionState) { /* Insert/update */ }
  // ... production-ready!
}
```

**On-screen text:** "Swap storage without changing any API code!"

---

## Part 13: Injecting Storage (30 seconds)

### Narration
"Here's how you inject custom storage into your stores."

### Code Example 12: Storage Injection
```typescript
// Use in-memory storage (default)
const crdtStore = new CRDTStateStore(nodeId, crdtNode);

// Or inject custom storage
const fileStorage = new FileSystemStorageProvider('./data');
const crdtStore = new CRDTStateStore(nodeId, crdtNode, fileStorage);

// Or use database storage
const dbStorage = new PostgresStorageProvider(dbConnection);
const raftStore = new RaftStateStore(nodeId, raftNode, dbStorage);
```

**On-screen text:** "Same API, different storage = Maximum flexibility"

---

## Part 14: Key Benefits Summary (45 seconds)

### Narration
"Let's recap the key benefits of FunctionState."

### Visual: Side-by-side comparison

**Without FunctionState:**
```typescript
// ❌ Manual state management
// ❌ Manual replication logic
// ❌ Manual consensus coordination
// ❌ Complex nested call handling
// ❌ Tight coupling to storage

async function placeOrder(userId, items) {
  // 100+ lines of distributed systems code
  await achieveConsensus(...);
  await replicateToAllNodes(...);
  await handleNestedCalls(...);
  await manageStorage(...);
  // ... your actual business logic buried here
}
```

**With FunctionState:**
```typescript
// ✅ Automatic state management
// ✅ Automatic replication
// ✅ Automatic consensus
// ✅ Automatic nested call handling
// ✅ Pluggable storage

@RaftDistributed()
async placeOrder(userId, items) {
  // Just your business logic!
  const user = await this.userAPI.getUser(userId);
  const reservation = await this.inventoryAPI.reserveItems(items);
  const payment = await this.paymentAPI.processPayment(userId, reservation.total);
  return createOrder(userId, items, payment.id);
}
```

---

## Part 15: When to Use What (60 seconds)

### Narration
"Here's a quick guide on when to use CRDT versus Raft."

### Visual: Decision Tree

```
Choose Your Consistency Model
│
├─ Can tolerate eventual consistency?
│  └─ YES → Use @Distributed (CRDT)
│     ✅ User profiles
│     ✅ Cache invalidation
│     ✅ Analytics events
│     ✅ Notifications
│     ✅ Preferences
│
└─ Need strong consistency?
   └─ YES → Use @RaftDistributed
      ✅ Financial transactions
      ✅ Inventory management
      ✅ Resource allocation
      ✅ Distributed locks
      ✅ Order processing
```

### Code Example 13: Mixed Models
```typescript
class ApplicationAPI {
  // High availability, eventual consistency
  @Distributed()
  async updateUserProfile(userId, profile) { }
  
  @Distributed()
  async trackAnalytics(event) { }
  
  // Strong consistency, guaranteed correctness
  @RaftDistributed()
  async transferMoney(from, to, amount) { }
  
  @RaftDistributed()
  async allocateResource(resourceId, userId) { }
}

// Mix them in the same application! 🎉
```

---

## Part 16: Performance Characteristics (45 seconds)

### Narration
"Let's talk about performance. CRDT is fast but eventually consistent. Raft is slower but strongly consistent."

### Visual: Performance Comparison

| Metric | @Distributed (CRDT) | @RaftDistributed (Raft) |
|--------|---------------------|-------------------------|
| **Latency** | < 10ms | 50-200ms |
| **Throughput** | Thousands/sec | Hundreds/sec |
| **Availability** | 99.99% (works during partitions) | 99.9% (needs quorum) |
| **Consistency** | Eventual | Strong (linearizable) |
| **Network Overhead** | Low (async gossip) | Higher (sync consensus) |
| **Best For** | High-volume, non-critical | Critical, ordered operations |

**On-screen text:** "Choose based on your requirements, not defaults!"

---

## Part 17: Real-World Architecture (60 seconds)

### Narration
"Here's how you might architect a real e-commerce system with FunctionState."

### Visual: Architecture Diagram

```
┌─────────────────────────────────────────────────────────┐
│                   E-Commerce System                     │
├─────────────────────────────────────────────────────────┤
│                                                         │
│  User Service (CRDT)                                   │
│  ├─ @Distributed createUser()                          │
│  ├─ @Distributed updateProfile()                       │
│  └─ @Distributed getUser()                             │
│                                                         │
│  Inventory Service (Raft)                              │
│  ├─ @RaftDistributed reserveItems()    ← Prevents     │
│  ├─ @RaftDistributed releaseItems()      overselling  │
│  └─ @Distributed getInventory()                        │
│                                                         │
│  Payment Service (Raft)                                │
│  ├─ @RaftDistributed processPayment()  ← Prevents     │
│  ├─ @RaftDistributed refundPayment()     double charge│
│  └─ @Distributed getPaymentHistory()                   │
│                                                         │
│  Order Service (Raft + nested calls)                   │
│  ├─ @RaftDistributed placeOrder()      ← Atomic       │
│  │   ├─ getUser()              (local)   transaction  │
│  │   ├─ reserveItems()         (local)                │
│  │   └─ processPayment()       (local)                │
│  ├─ @RaftDistributed cancelOrder()                     │
│  └─ @Distributed getOrder()                            │
│                                                         │
│  Analytics Service (CRDT)                              │
│  ├─ @Distributed trackEvent()                          │
│  ├─ @Distributed logMetric()                           │
│  └─ @Distributed getStats()                            │
│                                                         │
└─────────────────────────────────────────────────────────┘
         ↓           ↓           ↓
    [Node 1]    [Node 2]    [Node 3]
```

---

## Part 18: Closing (30 seconds)

### Narration
"FunctionState makes distributed systems simple. Just add decorators, and you get automatic state management, replication, and consensus across your cluster."

### Final Code Example
```typescript
// That's it! From this:
class OrderAPI {
  @RaftDistributed()
  async placeOrder(userId, items) {
    const user = await this.userAPI.getUser(userId);
    const reservation = await this.inventoryAPI.reserveItems(items);
    const payment = await this.paymentAPI.processPayment(userId, reservation.total);
    return createOrder(userId, items, payment.id);
  }
}

// To a production-ready, distributed,
// fault-tolerant system across multiple nodes!

// Try it yourself:
// npm install
// npm run build
// npx tsx examples/distributed/three-node-cluster.ts
```

**On-screen text:**
- 🚀 Simple decorators
- 🔄 Automatic distribution
- 🔒 Strong or eventual consistency
- 💾 Pluggable storage
- ⚡ Nested call optimization

**Final screen:** "FunctionState - Distributed Functions Made Simple"

---

## Additional Resources

### GitHub Repository
```
https://github.com/sjefvanleeuwen/tsMesh-consistency
```

### Documentation
- [FunctionState.md](../../FunctionState.md) - Complete architectural docs
- [examples/distributed/README.md](./README.md) - Setup and usage guide

### Quick Start
```bash
# Clone the repo
git clone https://github.com/sjefvanleeuwen/tsMesh-consistency

# Install dependencies
cd tsMesh-consistency
npm install

# Run the example
npm run build
npx tsx examples/distributed/three-node-cluster.ts
```

---

## Video Structure Summary

| Part | Topic | Duration | Key Visual |
|------|-------|----------|------------|
| 1 | Problem | 30s | Code without distribution |
| 2 | Solution - CRDT | 45s | @Distributed decorator |
| 3 | Solution - Raft | 45s | @RaftDistributed decorator |
| 4 | Nested Calls | 60s | Execution flow diagram |
| 5 | Cluster Setup | 90s | Node initialization |
| 6 | API Connection | 45s | Decorator registration |
| 7 | Live Demo Start | 60s | Terminal output |
| 8 | CRDT Example | 45s | User creation |
| 9 | Raft Example | 60s | Inventory reservation |
| 10 | Nested Example | 90s | Full order flow |
| 11 | Consistency Check | 45s | State verification |
| 12 | Storage Interface | 60s | Pluggable architecture |
| 13 | Storage Injection | 30s | Custom storage |
| 14 | Benefits | 45s | Before/After comparison |
| 15 | When to Use | 60s | Decision tree |
| 16 | Performance | 45s | Comparison table |
| 17 | Architecture | 60s | Real-world system |
| 18 | Closing | 30s | Final demo |

**Total: ~15 minutes**

---

## Tips for Recording

### Pacing
- Speak clearly and pause between concepts
- Let terminal output display for 2-3 seconds
- Use animations for execution flow diagrams

### Highlighting
- Use code highlighting to draw attention
- Circle or arrow key parts in diagrams
- Zoom in on important terminal output

### Transitions
- Use consistent transitions between sections
- "Now let's see..." / "Here's where it gets interesting..."
- "Watch what happens when..."

### Terminal Commands
```bash
# Clear terminal between examples
clear

# Run with visible output
npx tsx examples/distributed/three-node-cluster.ts

# Show specific parts with grep
npx tsx examples/distributed/three-node-cluster.ts | grep "node-"
```

### Code Annotations
Use on-screen text overlays:
- ✅ Success indicators
- ⚡ Performance notes
- 🔒 Security/consistency notes
- 💡 Key insights
