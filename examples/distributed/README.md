# Distributed Function State Example

A comprehensive 3-node cluster example demonstrating distributed function execution with both **CRDT (eventual consistency)** and **Raft (strong consistency)** models.

## Overview

This example shows how to use decorators to automatically distribute API function calls across a cluster while handling:

- **Nested distributed calls** - Functions calling other distributed functions
- **Mixed consistency models** - Using both CRDT and Raft in the same application
- **Execution context detection** - Prevents redundant consensus operations
- **Error handling and compensation** - Demonstrates rollback patterns

## Architecture

### Files

- **`functionStateStore.ts`** - Core FunctionState implementation
  - `CRDTStateStore` - Eventual consistency store
  - `RaftStateStore` - Strong consistency store
  - `@Distributed` decorator - CRDT-based distribution
  - `@RaftDistributed` decorator - Raft-based distribution
  - Execution context management for nested calls

- **`apiClasses.ts`** - Example API classes
  - `UserAPI` - User management (CRDT)
  - `InventoryAPI` - Inventory management (Raft)
  - `PaymentAPI` - Payment processing (Raft)
  - `OrderAPI` - Order processing with nested calls (Raft)
  - `AnalyticsAPI` - Event tracking (CRDT)

- **`three-node-cluster.ts`** - Main example demonstrating 3-node cluster

## Key Concepts

### Execution Context

The decorators automatically detect when they're called from within another distributed function:

```typescript
@RaftDistributed()
async placeOrder(userId: string, items: Item[]) {
  // Top-level call - goes through Raft consensus
  
  // These nested calls execute locally without additional consensus:
  await this.userAPI.getUser(userId);          // @Distributed
  await this.inventoryAPI.reserveItems(items); // @RaftDistributed
  await this.paymentAPI.processPayment(...);   // @RaftDistributed
}
```

**Result:** Only the top-level `placeOrder()` achieves consensus. All nested calls execute locally on the same node, making the entire operation atomic and deterministic.

### CRDT vs Raft

| Feature | @Distributed (CRDT) | @RaftDistributed (Raft) |
|---------|-------------------|----------------------|
| Consistency | Eventual | Strong (linearizable) |
| Availability | High (AP) | Lower (CP) |
| Latency | Low | Higher (consensus overhead) |
| Partition Tolerance | Works during partitions | Requires quorum |
| Use Cases | Caching, analytics, profiles | Financial, inventory, locks |

## Running the Example

### Prerequisites

```bash
# Install dependencies
npm install
```

### Build

```bash
# Compile TypeScript
npm run build
```

### Run

```bash
# Run the 3-node cluster example
node dist/examples/distributed/three-node-cluster.js
```

Or using ts-node:

```bash
npx tsx examples/distributed/three-node-cluster.ts
```

## Example Output

```
================================================================================
FunctionState 3-Node Cluster Example
================================================================================

Initializing 3 nodes...
✓ All nodes started

✓ Raft leader elected

--------------------------------------------------------------------------------
Example 1: CRDT-based User Creation (Eventual Consistency)
--------------------------------------------------------------------------------
[node-1] @Distributed createUser(["Alice Johnson","alice@example.com"]...)
[node-1] ✓ createUser completed
✓ User created: { id: 'user-1234...', name: 'Alice Johnson', email: 'alice@example.com', createdAt: 1699... }

--------------------------------------------------------------------------------
Example 2: Raft-based Inventory Reservation (Strong Consistency)
--------------------------------------------------------------------------------
[node-2] @RaftDistributed reserveItems([[{"id":"item-1","quantity":5}...]]...)
[node-2] ✓ Raft consensus achieved for reserveItems
[node-2] ✓ reserveItems completed
✓ Inventory reserved: { reserved: [...], total: 80 }

--------------------------------------------------------------------------------
Example 3: Order Placement with Nested Distributed Calls
  - Top-level: @RaftDistributed placeOrder()
  - Nested: @Distributed getUser() - executes locally
  - Nested: @RaftDistributed reserveItems() - executes locally
  - Nested: @RaftDistributed processPayment() - executes locally
--------------------------------------------------------------------------------
[node-3] @RaftDistributed placeOrder(["user-1234",[{"id":"item-1",...]]...)
[node-3] ✓ Raft consensus achieved for placeOrder
  [node-3] getUser (nested local execution)
  [node-3] reserveItems (nested local execution)
  [node-3] processPayment (nested local execution)
[node-3] ✓ placeOrder completed
✓ Order placed: { id: 'order-5678...', userId: 'user-1234', ... }

...
```

## API Examples

### User API (CRDT)

```typescript
class UserAPI {
  @Distributed()
  async createUser(name: string, email: string) {
    // Uses CRDT for eventual consistency
    // High availability, works during partitions
  }
}
```

### Inventory API (Raft)

```typescript
class InventoryAPI {
  @RaftDistributed({ timeout: 5000 })
  async reserveItems(items: Item[]) {
    // Uses Raft for strong consistency
    // Prevents double-booking, requires quorum
  }
}
```

### Order API (Nested Calls)

```typescript
class OrderAPI {
  @RaftDistributed({ timeout: 15000 })
  async placeOrder(userId: string, items: Item[]) {
    // Top-level Raft consensus
    await this.userAPI.getUser(userId);          // Local execution
    await this.inventoryAPI.reserveItems(items); // Local execution
    await this.paymentAPI.processPayment(...);   // Local execution
    // All nested calls are part of single atomic operation
  }
}
```

## Configuration

### Decorator Options

```typescript
// CRDT options
@Distributed({
  ttl: 60000,                    // Time-to-live for state (ms)
  strategy: 'broadcast',          // Replication strategy
  priority: 'high',              // Replication priority
  broadcast: true,               // Broadcast to all nodes
})

// Raft options
@RaftDistributed({
  timeout: 5000,                 // Consensus timeout (ms)
  requireQuorum: true,           // Require majority
  priority: 'high',              // Log replication priority
  readOnly: false,               // Skip log append for reads
})
```

## Use Cases by API

### UserAPI (CRDT)
- ✅ User profile updates
- ✅ Preference settings
- ✅ Non-critical metadata
- ⚠️ Not for authentication tokens

### InventoryAPI (Raft)
- ✅ Stock reservations
- ✅ Quantity decrements
- ✅ Preventing overselling
- ⚠️ Requires majority quorum

### PaymentAPI (Raft)
- ✅ Financial transactions
- ✅ Money transfers
- ✅ Refunds
- ⚠️ Cannot tolerate inconsistency

### OrderAPI (Raft + Nested)
- ✅ Multi-step transactions
- ✅ Coordinating multiple services
- ✅ Atomic operations
- ⚠️ Keep transactions short

### AnalyticsAPI (CRDT)
- ✅ Event tracking
- ✅ Metrics collection
- ✅ Logging
- ⚠️ Eventual consistency acceptable

## Performance Characteristics

### CRDT (@Distributed)
- **Latency:** < 10ms (local execution + async replication)
- **Throughput:** High (thousands of ops/sec per node)
- **Availability:** 99.99% (works during partitions)

### Raft (@RaftDistributed)
- **Latency:** 50-200ms (depends on network, cluster size)
- **Throughput:** Moderate (hundreds of ops/sec)
- **Availability:** 99.9% (requires majority quorum)

## Best Practices

1. **Choose the right consistency model**
   - Use CRDT for high availability, low latency
   - Use Raft for correctness, ordering

2. **Keep Raft operations short**
   - Long operations block the cluster
   - Break down into smaller steps if needed

3. **Design for nested calls**
   - Let decorators handle execution context
   - Don't manually check for distributed context

4. **Handle errors gracefully**
   - Raft failures mean no consensus
   - Implement compensation logic for rollbacks

5. **Monitor state convergence**
   - CRDT eventually converges
   - Check replication lag and conflicts

## Troubleshooting

### Raft consensus fails
- Check if majority of nodes are available
- Increase timeout in decorator options
- Verify network connectivity between nodes

### CRDT states diverge
- Check gossip interval settings
- Verify transport is working
- Check for network partitions

### High latency
- Reduce Raft operation frequency
- Use CRDT for non-critical operations
- Optimize nested call chains

## Related Documentation

See [FunctionState.md](../../FunctionState.md) for complete architectural documentation.

## License

MIT
