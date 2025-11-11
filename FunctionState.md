# FunctionState: Distributed API Function State Store

## Overview

FunctionState is a distributed state store designed to capture and replicate the execution state of API functions across multiple nodes in a cluster. It enables distributed systems to maintain consistency when API operations need to be synchronized across multiple instances.

## Problem Statement

In distributed systems, API operations often need to be executed consistently across multiple nodes. When an API function is invoked on one node, other nodes in the cluster need to be aware of:

- What function was called
- What parameters were used
- What was the result
- When did it execute
- Current execution state (pending, completed, failed)

## Architecture

### Core Concepts

**FunctionState** tracks the complete state of API function executions:

```typescript
interface FunctionState {
  id: string;                    // Unique execution identifier
  functionName: string;          // Name of the API function
  parameters: any[];             // Function parameters
  result?: any;                  // Execution result
  error?: Error;                 // Error if execution failed
  status: 'pending' | 'completed' | 'failed';
  timestamp: number;             // Execution timestamp
  nodeId: string;                // Node that executed the function
}
```

### Distribution Strategy

FunctionState uses CRDT-based replication to ensure eventual consistency across all nodes:

1. **Local Execution**: API function executes on the local node
2. **State Capture**: Execution state is captured in a FunctionState object
3. **CRDT Replication**: State is replicated to all nodes via CRDT gossip protocol
4. **Convergence**: All nodes eventually converge to the same view of function executions

## Usage

### Basic Setup

```typescript
import { FunctionStateStore } from './functionStateStore';
import { CRDTNode } from './crdt';

// Initialize CRDT node for replication
const crdtNode = new CRDTNode('node-1', ['node-2', 'node-3']);

// Create function state store
const stateStore = new FunctionStateStore(crdtNode);

// Start replication
await stateStore.start();
```

### Executing Distributed Functions

#### Using Decorators (Recommended)

```typescript
import { Distributed, RaftDistributed } from './functionStateStore';

class UserAPI {
  // Use CRDT for eventual consistency (high availability, partition tolerant)
  @Distributed()
  async createUser(name: string, email: string) {
    // Your API logic here
    return { id: generateId(), name, email };
  }

  // Use Raft for strong consistency (linearizable, but requires quorum)
  @RaftDistributed({ timeout: 5000 })
  async transferFunds(fromId: string, toId: string, amount: number) {
    // Critical operation requiring strong consistency
    await db.accounts.transfer(fromId, toId, amount);
    return { success: true, timestamp: Date.now() };
  }

  @Distributed({ ttl: 60000 })
  async updateUser(id: string, updates: Partial<User>) {
    return await db.users.update(id, updates);
  }

  // Mixed approach: Use Raft for the delete, CRDT for cache invalidation
  @RaftDistributed({ priority: 'high' })
  async deleteUser(id: string) {
    await db.users.delete(id);
  }

  @Distributed()
  async invalidateUserCache(id: string) {
    cache.delete(`user:${id}`);
  }
}

// Initialize API with both state stores
const userAPI = new UserAPI();
await initializeDistributed(userAPI, crdtStateStore, raftStateStore);

// Just call the function normally - distribution happens automatically!
const user = await userAPI.createUser('John Doe', 'john@example.com');
```

#### Manual Execution (Alternative)

```typescript
// Define your API function
async function createUser(name: string, email: string) {
  // Your API logic here
  return { id: generateId(), name, email };
}

// Execute with state tracking
const result = await stateStore.execute(
  'createUser',
  [name, email],
  createUser
);

// State is automatically distributed to all nodes
```

### Querying Function State

```typescript
// Get all function executions
const allStates = stateStore.getAllStates();

// Get specific function execution
const state = stateStore.getState(executionId);

// Get all executions of a specific function
const userCreations = stateStore.getStatesByFunction('createUser');

// Get executions by status
const pendingOps = stateStore.getStatesByStatus('pending');
```

### Subscribing to State Changes

#### Using Decorators

```typescript
class UserAPI {
  @Distributed()
  async createUser(name: string, email: string) {
    return { id: generateId(), name, email };
  }

  // Automatically called when createUser completes on ANY node
  @OnDistributed('createUser')
  onUserCreated(state: FunctionState) {
    console.log('User created on', state.nodeId, ':', state.result);
    // Trigger side effects, send notifications, etc.
  }

  // React to any distributed function in this class
  @OnDistributed('*')
  onAnyOperation(state: FunctionState) {
    console.log(`${state.functionName} ${state.status}`);
  }
}
```

#### Manual Subscription

```typescript
// Subscribe to all state changes
stateStore.on('stateChange', (state: FunctionState) => {
  console.log(`Function ${state.functionName} ${state.status}`);
});

// Subscribe to specific function
stateStore.on('stateChange:createUser', (state: FunctionState) => {
  console.log('User created:', state.result);
});
```

## Implementation Details

### CRDT Integration

FunctionState uses an **OR-Set (Observed-Remove Set)** CRDT to maintain the collection of function states:

- **Add-wins semantics**: New function executions are always added
- **Tombstone tracking**: Removed/completed states are marked with tombstones
- **Conflict-free merging**: Concurrent executions on different nodes merge automatically

### Replication Protocol

The store uses **anti-entropy gossip** for state replication:

1. Each node periodically selects random peers
2. Nodes exchange their current state vectors
3. Missing states are transferred
4. CRDT merge ensures consistency

### Persistence Options

Function states can be persisted to ensure durability:

```typescript
const stateStore = new FunctionStateStore(crdtNode, {
  persistence: {
    enabled: true,
    storage: new FileStorage('./function-states'),
    syncInterval: 5000
  }
});
```

## Use Cases

### 1. Distributed Cache Invalidation (CRDT)

```typescript
class CacheAPI {
  @Distributed({ broadcast: true })
  async invalidateCache(userId: string) {
    cache.delete(`user:${userId}`);
  }
}

// All nodes will execute cache invalidation automatically
// Uses CRDT - eventual consistency is fine for cache invalidation
await cacheAPI.invalidateCache(userId);
```

### 2. Financial Transactions (Raft)

```typescript
class PaymentAPI {
  // Critical: Use Raft for strong consistency
  @RaftDistributed({ timeout: 10000, requireQuorum: true })
  async processPayment(orderId: string, amount: number, cardToken: string) {
    // This will only execute after Raft consensus
    const payment = await paymentGateway.charge(cardToken, amount);
    await db.orders.update(orderId, { paymentId: payment.id, status: 'paid' });
    return payment;
  }

  // Non-critical: Use CRDT for notifications
  @Distributed({ broadcast: true })
  async notifyPaymentProcessed(orderId: string) {
    await notificationService.send(orderId);
  }

  @OnDistributed('processPayment')
  async onPaymentProcessed(state: FunctionState) {
    if (state.status === 'completed') {
      // Trigger eventual consistency notification
      await this.notifyPaymentProcessed(state.parameters[0]);
    }
  }
}
```

### 3. Resource Allocation (Raft)

```typescript
class ResourceAPI {
  // Use Raft to prevent double-allocation
  @RaftDistributed({ timeout: 5000 })
  async allocateResource(resourceId: string, userId: string, duration: number) {
    const resource = await db.resources.findById(resourceId);
    if (resource.allocated) {
      throw new Error('Resource already allocated');
    }
    await db.resources.update(resourceId, {
      allocated: true,
      userId,
      until: Date.now() + duration
    });
    return { resourceId, userId, until: Date.now() + duration };
  }

  // Use CRDT for resource status updates
  @Distributed()
  async updateResourceStatus(resourceId: string, status: string) {
    await db.resources.update(resourceId, { status });
  }
}
```

### 4. Distributed Task Scheduling (CRDT)

```typescript
class TaskAPI {
  @Distributed({ strategy: 'round-robin' })
  async scheduleTask(task: Task) {
    await scheduler.schedule(task);
    return task.id;
  }

  @OnDistributed('scheduleTask')
  onTaskScheduled(state: FunctionState) {
    metrics.increment('tasks.scheduled');
  }
}
```

### 5. Leader Election with Raft

```typescript
class ClusterAPI {
  // Use Raft for distributed locking
  @RaftDistributed({ timeout: 3000 })
  async acquireLock(lockId: string, ownerId: string, ttl: number) {
    const lock = await db.locks.findById(lockId);
    if (lock && lock.expiresAt > Date.now()) {
      throw new Error('Lock already held');
    }
    await db.locks.upsert(lockId, {
      ownerId,
      expiresAt: Date.now() + ttl
    });
    return { lockId, ownerId };
  }

  @RaftDistributed({ timeout: 3000 })
  async releaseLock(lockId: string, ownerId: string) {
    await db.locks.delete(lockId, { ownerId });
  }
}
```

## Performance Considerations

- **Local-first**: Functions execute immediately on the local node
- **Async replication**: State replication happens asynchronously
- **Eventual consistency**: Other nodes will eventually see the execution
- **Memory overhead**: Keep historical states bounded with TTL or compaction

## Configuration

### Decorator Options

#### CRDT-based Distribution (@Distributed)

```typescript
interface DistributedOptions {
  // Time-to-live for this function's states (ms)
  ttl?: number;
  
  // Replication strategy
  strategy?: 'broadcast' | 'round-robin' | 'peer-to-peer';
  
  // Priority for replication
  priority?: 'low' | 'normal' | 'high';
  
  // Whether to persist this function's state
  persist?: boolean;
  
  // Whether to broadcast to all nodes
  broadcast?: boolean;
  
  // Retry configuration
  retry?: {
    attempts: number;
    backoff: number;
  };
}

// Apply CRDT decorator with options
@Distributed({
  ttl: 60000,
  strategy: 'broadcast',
  priority: 'high',
  persist: true
})
async myFunction() { }
```

#### Raft-based Distribution (@RaftDistributed)

```typescript
interface RaftDistributedOptions {
  // Timeout for achieving consensus (ms)
  timeout?: number;
  
  // Whether to require majority quorum
  requireQuorum?: boolean;
  
  // Priority for log replication
  priority?: 'low' | 'normal' | 'high';
  
  // Whether to persist in Raft log
  persist?: boolean;
  
  // Retry configuration for failed consensus
  retry?: {
    attempts: number;
    backoff: number;
  };
  
  // Whether this is a read-only operation (no log append)
  readOnly?: boolean;
}

// Apply Raft decorator with options
@RaftDistributed({
  timeout: 5000,
  requireQuorum: true,
  priority: 'high',
  persist: true
})
async myFunction() { }
```

### Global Configuration

```typescript
interface FunctionStateConfig {
  // Maximum number of states to keep in memory
  maxStates?: number;
  
  // Default time-to-live for completed states (ms)
  stateTTL?: number;
  
  // Replication interval (ms)
  replicationInterval?: number;
  
  // Enable compression for large results
  compression?: boolean;
  
  // Persistence configuration
  persistence?: PersistenceConfig;
  
  // Default decorator options
  defaults?: DistributedOptions;
}
```

## Choosing Between CRDT and Raft

FunctionState supports **both** CRDT and Raft distribution strategies via decorators:

### @Distributed (CRDT-based)

**Best for:**
- High availability operations
- Operations that can tolerate eventual consistency
- Geographically distributed systems
- Operations that must work during network partitions
- High-throughput, low-latency requirements

**Characteristics:**
- ✅ Works during network partitions (AP in CAP)
- ✅ No leader coordination needed
- ✅ Lower latency
- ✅ Better horizontal scalability
- ⚠️ Eventual consistency

**Example use cases:**
```typescript
@Distributed()
async updateUserProfile(id: string, profile: Profile) { }

@Distributed()
async invalidateCache(key: string) { }

@Distributed()
async logAnalyticsEvent(event: Event) { }
```

### @RaftDistributed (Raft-based)

**Best for:**
- Operations requiring strong consistency
- Financial transactions
- Operations with ordering requirements
- Critical state changes
- Operations that cannot tolerate conflicts

**Characteristics:**
- ✅ Strong consistency (linearizability)
- ✅ Guaranteed ordering
- ✅ Single source of truth (leader)
- ⚠️ Requires majority quorum
- ⚠️ Higher latency (consensus overhead)
- ⚠️ Unavailable during partitions (CP in CAP)

**Example use cases:**
```typescript
@RaftDistributed()
async transferMoney(from: string, to: string, amount: number) { }

@RaftDistributed()
async allocateResource(resourceId: string, userId: string) { }

@RaftDistributed()
async incrementCounter(key: string) { }
```

### Hybrid Approach

Combine both for optimal consistency/availability trade-offs:

```typescript
class BankingAPI {
  // Strong consistency for money transfers
  @RaftDistributed({ timeout: 5000 })
  async transfer(from: string, to: string, amount: number) {
    const result = await db.transfer(from, to, amount);
    // After Raft consensus, trigger eventual consistency updates
    await this.broadcastBalanceUpdate(from);
    await this.broadcastBalanceUpdate(to);
    return result;
  }

  // Eventual consistency for balance caching
  @Distributed({ broadcast: true })
  async broadcastBalanceUpdate(accountId: string) {
    const balance = await db.getBalance(accountId);
    cache.set(`balance:${accountId}`, balance);
  }

  // Read-only, no consistency needed
  @Distributed()
  async getTransactionHistory(accountId: string) {
    return await db.transactions.find({ accountId });
  }
}
```

## Handling Nested/Cascading Distributed Calls

When a distributed function calls another distributed function, the system needs to handle the call chain properly:

### Problem: Nested Distribution

```typescript
class OrderAPI {
  @RaftDistributed()
  async createOrder(userId: string, items: Item[]) {
    // This calls another distributed function!
    const inventory = await inventoryAPI.reserveItems(items);
    const payment = await paymentAPI.processPayment(userId, inventory.total);
    return await db.orders.create({ userId, items, paymentId: payment.id });
  }
}

class InventoryAPI {
  @RaftDistributed()  // ⚠️ Nested Raft call!
  async reserveItems(items: Item[]) {
    // ...
  }
}
```

### Solution 1: Local Execution Context (Recommended)

The decorators detect when they're called within an existing distributed context and execute locally:

```typescript
// Implementation handles nested calls automatically
export function RaftDistributed(options: RaftDistributedOptions = {}) {
  return function (target: any, propertyKey: string, descriptor: PropertyDescriptor) {
    const originalMethod = descriptor.value;

    descriptor.value = async function (...args: any[]) {
      const raftStore = getRaftStateStore(this);
      
      // Check if we're already in a distributed execution context
      const executionContext = getExecutionContext();
      
      if (executionContext.isDistributed) {
        // We're being called from within another distributed function
        // Execute locally without additional consensus
        return await originalMethod.apply(this, args);
      }

      // Top-level call - need consensus
      executionContext.isDistributed = true;
      try {
        // Achieve consensus and execute
        const result = await achieveConsensusAndExecute(
          raftStore,
          propertyKey,
          args,
          originalMethod,
          this,
          options
        );
        return result;
      } finally {
        executionContext.isDistributed = false;
      }
    };

    return descriptor;
  };
}
```

**How it works:**
- Only the **top-level** function goes through consensus
- **Nested calls** execute locally on the same node
- The entire operation is treated as a single atomic unit
- All nodes execute the same call chain deterministically

### Solution 2: Explicit Local Calls

Use `@Local` decorator to explicitly mark functions that should never be distributed:

```typescript
class InventoryAPI {
  @RaftDistributed()
  async reserveItems(items: Item[]) {
    // This always goes through Raft
    return await this._reserveItemsLocal(items);
  }

  @Local()  // Never distributed, always local
  async _reserveItemsLocal(items: Item[]) {
    // Actual implementation
    for (const item of items) {
      await db.inventory.decrement(item.id, item.quantity);
    }
  }
}

class OrderAPI {
  @RaftDistributed()
  async createOrder(userId: string, items: Item[]) {
    // Call the internal local method directly
    const inventory = await inventoryAPI._reserveItemsLocal(items);
    const payment = await paymentAPI._processPaymentLocal(userId, inventory.total);
    return await db.orders.create({ userId, items, paymentId: payment.id });
  }
}
```

### Solution 3: Saga Pattern for Cross-Service Coordination

For complex interdependencies, use a saga coordinator:

```typescript
class OrderSaga {
  @RaftDistributed({ timeout: 15000 })
  async createOrderSaga(userId: string, items: Item[]) {
    const saga = new Saga();

    try {
      // Step 1: Reserve inventory
      const inventory = await saga.execute(
        () => inventoryAPI._reserveItemsLocal(items),
        () => inventoryAPI._releaseItemsLocal(items)  // Compensation
      );

      // Step 2: Process payment
      const payment = await saga.execute(
        () => paymentAPI._processPaymentLocal(userId, inventory.total),
        () => paymentAPI._refundLocal(payment.id)  // Compensation
      );

      // Step 3: Create order
      const order = await saga.execute(
        () => orderAPI._createOrderLocal({ userId, items, paymentId: payment.id }),
        () => orderAPI._cancelOrderLocal(order.id)  // Compensation
      );

      return order;
    } catch (error) {
      // Automatically runs compensations in reverse order
      await saga.compensate();
      throw error;
    }
  }
}
```

### Solution 4: Distributed Transaction Decorator

For simpler cases, use a transaction decorator:

```typescript
class OrderAPI {
  @RaftDistributed()
  @Transaction([InventoryAPI, PaymentAPI, OrderAPI])
  async createOrder(userId: string, items: Item[]) {
    // All nested distributed calls execute locally within this transaction
    const inventory = await inventoryAPI.reserveItems(items);
    const payment = await paymentAPI.processPayment(userId, inventory.total);
    return await db.orders.create({ userId, items, paymentId: payment.id });
  }
}
```

### Best Practices for Nested Calls

1. **Default behavior**: Top-level consensus, local nested execution
2. **Keep transactions short**: Long-running Raft operations block the cluster
3. **Use sagas for multi-service**: When calling multiple independent services
4. **Idempotency**: Ensure nested operations are idempotent for retries
5. **Timeout tuning**: Set appropriate timeouts for complex call chains

```typescript
class ComplexAPI {
  @RaftDistributed({ 
    timeout: 30000,  // Longer timeout for complex operations
    retryOn: ['TIMEOUT', 'NETWORK_ERROR']
  })
  async complexOperation(data: any) {
    // Multiple nested calls
    const step1 = await serviceA.operation1(data);
    const step2 = await serviceB.operation2(step1);
    const step3 = await serviceC.operation3(step2);
    return step3;
  }
}
```

## Decorator Implementation Example

### CRDT-based Distribution

```typescript
// Simplified implementation showing the CRDT decorator pattern
export function Distributed(options: DistributedOptions = {}) {
  return function (
    target: any,
    propertyKey: string,
    descriptor: PropertyDescriptor
  ) {
    const originalMethod = descriptor.value;

    descriptor.value = async function (...args: any[]) {
      const crdtStore = getCRDTStateStore(this);
      const executionId = generateId();

      // Create state object
      const state: FunctionState = {
        id: executionId,
        functionName: propertyKey,
        parameters: args,
        status: 'pending',
        timestamp: Date.now(),
        nodeId: crdtStore.nodeId
      };

      try {
        // Execute locally
        const result = await originalMethod.apply(this, args);
        
        // Update state
        state.result = result;
        state.status = 'completed';
        
        // Replicate via CRDT (eventually consistent, no waiting)
        crdtStore.replicate(state, options); // Fire and forget
        
        return result;
      } catch (error) {
        state.error = error;
        state.status = 'failed';
        crdtStore.replicate(state, options);
        throw error;
      }
    };

    return descriptor;
  };
}
```

### Raft-based Distribution

```typescript
// Simplified implementation showing the Raft decorator pattern
export function RaftDistributed(options: RaftDistributedOptions = {}) {
  return function (
    target: any,
    propertyKey: string,
    descriptor: PropertyDescriptor
  ) {
    const originalMethod = descriptor.value;

    descriptor.value = async function (...args: any[]) {
      const raftStore = getRaftStateStore(this);
      const executionId = generateId();

      // Create state object
      const state: FunctionState = {
        id: executionId,
        functionName: propertyKey,
        parameters: args,
        status: 'pending',
        timestamp: Date.now(),
        nodeId: raftStore.nodeId
      };

      try {
        // Achieve Raft consensus BEFORE executing
        if (!options.readOnly) {
          const committed = await raftStore.proposeLogEntry(
            state,
            options.timeout || 5000
          );
          
          if (!committed) {
            throw new Error('Failed to achieve Raft consensus');
          }
        }

        // Execute locally only if we're the leader or after consensus
        const result = await originalMethod.apply(this, args);
        
        // Update state
        state.result = result;
        state.status = 'completed';
        
        // Commit result to Raft log
        await raftStore.commitResult(state);
        
        return result;
      } catch (error) {
        state.error = error;
        state.status = 'failed';
        await raftStore.commitResult(state);
        throw error;
      }
    };

    return descriptor;
  };
}

export function OnDistributed(functionName: string) {
  return function (
    target: any,
    propertyKey: string,
    descriptor: PropertyDescriptor
  ) {
    const stateStore = getStateStore(target);
    const handler = descriptor.value;

    // Subscribe to state changes
    const eventName = functionName === '*' 
      ? 'stateChange' 
      : `stateChange:${functionName}`;
    
    stateStore.on(eventName, (state: FunctionState) => {
      handler.call(target, state);
    });

    return descriptor;
  };
}
```

## Cross-API Call Examples

### Example 1: E-commerce Order Flow

```typescript
class OrderAPI {
  constructor(
    private inventoryAPI: InventoryAPI,
    private paymentAPI: PaymentAPI,
    private notificationAPI: NotificationAPI
  ) {}

  @RaftDistributed({ timeout: 10000 })
  async placeOrder(userId: string, cartItems: Item[]) {
    // All nested calls execute locally on the same node
    // Only this top-level function goes through Raft consensus
    
    // Check and reserve inventory (local execution)
    const reservation = await this.inventoryAPI.reserve(cartItems);
    
    // Process payment (local execution)
    const payment = await this.paymentAPI.charge(
      userId, 
      reservation.total
    );
    
    // Create order record
    const order = await db.orders.create({
      userId,
      items: cartItems,
      paymentId: payment.id,
      reservationId: reservation.id
    });

    // Trigger async notification (CRDT, fire-and-forget)
    await this.notificationAPI.sendOrderConfirmation(order.id);
    
    return order;
  }
}

class InventoryAPI {
  @RaftDistributed()  // Can be called top-level OR nested
  async reserve(items: Item[]) {
    // Execution context automatically detected
    for (const item of items) {
      const available = await db.inventory.getQuantity(item.id);
      if (available < item.quantity) {
        throw new Error(`Insufficient inventory for ${item.id}`);
      }
      await db.inventory.decrement(item.id, item.quantity);
    }
    return { items, total: calculateTotal(items) };
  }
}

class PaymentAPI {
  @RaftDistributed()
  async charge(userId: string, amount: number) {
    const user = await db.users.findById(userId);
    const payment = await paymentGateway.charge(user.paymentToken, amount);
    await db.payments.create(payment);
    return payment;
  }
}

class NotificationAPI {
  @Distributed({ broadcast: true })  // CRDT for notifications
  async sendOrderConfirmation(orderId: string) {
    const order = await db.orders.findById(orderId);
    await emailService.send(order.userEmail, 'Order Confirmed', order);
  }
}
```

### Example 2: Mixed Consistency Levels

```typescript
class UserAPI {
  constructor(
    private authAPI: AuthAPI,
    private profileAPI: ProfileAPI,
    private analyticsAPI: AnalyticsAPI
  ) {}

  @RaftDistributed()  // Strong consistency for user creation
  async createUser(email: string, password: string) {
    // Check if user exists (must be consistent)
    const existing = await this.authAPI.findByEmail(email);
    if (existing) {
      throw new Error('User already exists');
    }

    // Create auth record (local execution within Raft context)
    const auth = await this.authAPI.create(email, password);
    
    // Create profile (local execution within Raft context)
    const profile = await this.profileAPI.create(auth.id, { email });
    
    // Track analytics (CRDT, eventual consistency is fine)
    await this.analyticsAPI.trackUserSignup(auth.id);
    
    return { auth, profile };
  }
}

class AuthAPI {
  @RaftDistributed()
  async findByEmail(email: string) {
    return await db.auth.findOne({ email });
  }

  @RaftDistributed()
  async create(email: string, password: string) {
    const hashedPassword = await bcrypt.hash(password, 10);
    return await db.auth.create({ email, password: hashedPassword });
  }
}

class ProfileAPI {
  @RaftDistributed()
  async create(userId: string, data: ProfileData) {
    return await db.profiles.create({ userId, ...data });
  }
}

class AnalyticsAPI {
  @Distributed()  // Different consistency model!
  async trackUserSignup(userId: string) {
    // This will use CRDT even when called from Raft context
    // Because it's explicitly marked as @Distributed
    await analytics.track('user_signup', { userId, timestamp: Date.now() });
  }
}
```

### Example 3: Call Chain with Error Handling

```typescript
class BookingAPI {
  @RaftDistributed({ 
    timeout: 15000,
    retry: { attempts: 3, backoff: 1000 }
  })
  async bookAppointment(userId: string, serviceId: string, slotId: string) {
    try {
      // Validate availability
      const slot = await this.scheduleAPI.getSlot(slotId);
      if (slot.booked) {
        throw new Error('Slot no longer available');
      }

      // Reserve the slot
      await this.scheduleAPI.reserveSlot(slotId, userId);
      
      // Charge the user
      const charge = await this.billingAPI.charge(userId, slot.price);
      
      // Create booking
      const booking = await db.bookings.create({
        userId,
        serviceId,
        slotId,
        chargeId: charge.id
      });

      // Send confirmation (eventual consistency)
      await this.notificationAPI.sendBookingConfirmation(booking.id);
      
      return booking;
      
    } catch (error) {
      // If we're in a Raft context, the error will cause rollback
      // because the operation won't be committed to the log
      console.error('Booking failed:', error);
      throw error;
    }
  }
}
```

## Future Enhancements

- [x] Transaction support across multiple functions (`@Transaction`)
- [x] Nested distributed call handling (execution context detection)
- [ ] Automatic retry for failed executions (via `@Distributed({ retry: {...} })`)
- [ ] Saga pattern support for long-running transactions
- [ ] Causal ordering of function executions
- [ ] Selective replication (filter functions by importance)
- [ ] Metrics and monitoring integration (`@Monitored`)
- [ ] Conflict resolution strategies for business logic
- [ ] Rate limiting decorator (`@RateLimit`)
- [ ] Validation decorator (`@Validate`)
- [ ] Distributed tracing across nested calls
- [ ] Circuit breaker pattern (`@CircuitBreaker`)

## Related Components

- **CRDT Module**: Provides the underlying replication primitives
- **Raft Module**: Alternative for strongly consistent operations
- **Transport Layer**: Handles network communication between nodes
