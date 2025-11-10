# Chaos Engineering Tests

Comprehensive chaos engineering test suite for validating Raft cluster resilience under extreme conditions.

## Overview

The chaos tests simulate real-world failure scenarios to validate that the Raft cluster maintains consistency and availability guarantees even under adverse conditions.

## Test Categories

### 1. Node Failure Scenarios
Tests cluster behavior when nodes crash or become unavailable.

**Tests:**
- **Minority failure (2/5 nodes)**: Verifies cluster continues operating with quorum
- **Node recovery**: Validates rejoined nodes catch up on missed operations  
- **Leader failure**: Confirms new leader election and continued operation
- **Majority failure (3/5 nodes)**: Verifies cluster correctly loses availability without quorum

**Key Validations:**
- Cluster maintains availability with minority failures
- New leader elected within ~1-2 seconds after leader crash
- Rejoined nodes successfully catch up via log replication
- No writes accepted without quorum (safety guarantee)

### 2. Cascading Failures
Tests sequential and overlapping failures.

**Tests:**
- **Sequential node failures**: Nodes fail one after another
- **Rapid leader changes**: Multiple consecutive leader failures

**Key Validations:**
- Cluster survives multiple sequential failures while maintaining quorum
- Data written between failures remains consistent
- Multiple rapid leader elections don't compromise consistency

### 3. Split-Brain Prevention
Tests network partitions and split-brain scenarios.

**Tests:**
- **Quorum-based split prevention**: Validates only the majority partition accepts writes

**Key Validations:**
- Minority partition cannot accept writes (no quorum)
- Majority partition remains operational
- Partitions reconcile correctly when healed
- No conflicting writes in different partitions

### 4. Data Consistency Under Chaos
Tests linearizability and consistency guarantees under extreme conditions.

**Tests:**
- **Concurrent writes with failures**: Random failures during write operations
- **Rolling restarts**: Write operations during sequential node restarts

**Key Validations:**
- All successful writes are replicated consistently
- No data corruption or inconsistency
- Linearizability maintained across all nodes

### 5. Recovery and Catch-up
Tests log replication and state transfer after extended partitions.

**Tests:**
- **Single node catch-up**: Node misses several operations then rejoins
- **Extended partition catch-up**: Node misses many operations (20+ writes)

**Key Validations:**
- Nodes successfully catch up via AppendEntries RPCs
- No data loss for committed entries
- State machines converge to consistent state

### 6. Stress Test
Long-running test combining multiple chaos scenarios.

**Tests:**
- **15-second prolonged chaos**: Continuous writes with random node restarts

**Key Validations:**
- Cluster remains stable over extended period
- Successful writes eventually committed
- System recovers from continuous disruption

## Running the Tests

### Run all chaos tests
```bash
npm run test:chaos
```

### Run in watch mode (for development)
```bash
npm run test:chaos:watch
```

### Run specific test suite
```bash
npx vitest run e2e/chaos.e2e.test.ts -t "Node Failure Scenarios"
```

### Run single test
```bash
npx vitest run e2e/chaos.e2e.test.ts -t "should continue operating when minority"
```

## Test Configuration

**Cluster Setup:**
- 5 nodes (chaos-node1 through chaos-node5)
- Ports: 5001-5005
- Separate cluster ID for test isolation

**Timeouts:**
- Leader election: ~1-2 seconds
- Catch-up operations: 2-4 seconds
- Stress test duration: 15 seconds

**Why 5 Nodes?**
A 5-node cluster provides more interesting failure scenarios:
- Can tolerate 2 node failures (majority = 3)
- Allows testing 2-vs-3 network partitions
- Better demonstrates cascading failures
- More realistic production-like scenario

## Chaos Scenarios Explained

### Minority Failure (2/5 nodes down)
```
Initial:  [N1-L] [N2-F] [N3-F] [N4-F] [N5-F]
Failure:  [N1-L] [N2-F] [N3-F] [N4-X] [N5-X]
Result:   Still operational (3/5 quorum maintained)
```

### Leader Failure
```
Initial:  [N1-L] [N2-F] [N3-F] [N4-F] [N5-F]
Failure:  [N1-X] [N2-F] [N3-F] [N4-F] [N5-F]
Election: [N1-X] [N2-L] [N3-F] [N4-F] [N5-F]  (new leader elected)
```

### Majority Failure (3/5 nodes down)
```
Initial:  [N1-L] [N2-F] [N3-F] [N4-F] [N5-F]
Failure:  [N1-L] [N2-F] [N3-X] [N4-X] [N5-X]
Result:   No quorum (2/5) - cluster unavailable
```

### Split-Brain Prevention
```
Partition:  [N1-L] [N2-F] [N3-F] | [N4-?] [N5-?]
            ^^^ Majority (3/5)   |   Minority (2/5)
Result:     Only majority accepts writes
```

## Expected Results

All 15+ chaos tests should pass, demonstrating:

✅ **Availability**: Cluster operational with minority failures  
✅ **Consistency**: No split-brain or conflicting writes  
✅ **Partition Tolerance**: Correct behavior during network partitions  
✅ **Durability**: Committed writes never lost  
✅ **Convergence**: All nodes eventually reach consistent state  

## Interpreting Test Output

### Successful Test Run
```
✓ Node Failure Scenarios (4)
  ✓ should continue operating when minority (2/5) nodes fail
  ✓ should recover when failed nodes rejoin
  ✓ should handle leader failure and elect new leader
  ✓ should lose availability when majority (3/5) nodes fail
```

### Expected Behaviors
- **Write failures during majority outage**: Normal (no quorum)
- **Temporary unavailability during leader election**: Normal (1-2s)
- **Some writes failing in stress test**: Normal (chaos scenario)

### Warning Signs
- ❌ Split-brain: Different values for same key on different nodes
- ❌ Data loss: Committed data disappearing
- ❌ Infinite loops: No leader election despite quorum
- ❌ Corruption: Invalid state machine state

## Performance Expectations

**Timing benchmarks:**
- Leader election after failure: 1-2 seconds
- Node catch-up (5 writes): < 3 seconds  
- Node catch-up (20 writes): < 4 seconds
- Full test suite: ~4-6 minutes

**Resource usage:**
- 5 nodes × ~50MB memory = ~250MB total
- Minimal CPU (no real I/O, in-memory only)
- No disk usage (persistence layer is stubbed)

## Troubleshooting

### Tests Timing Out
```bash
# Increase Vitest timeout
npx vitest run e2e/chaos.e2e.test.ts --testTimeout=60000
```

### Port Already in Use
```bash
# Check for processes on ports 5001-5005
netstat -ano | findstr ":500[1-5]"

# Kill specific process (replace PID)
taskkill /PID <PID> /F
```

### Flaky Tests
Some timing-sensitive tests may occasionally fail due to:
- Node election taking slightly longer
- Network delays in in-memory transport simulation
- Timing races in concurrent operations

**Solutions:**
1. Run tests with `--pool=forks --poolOptions.forks.singleFork` (already in npm script)
2. Increase timeouts in individual tests
3. Add more wait time after cluster operations

## Advanced Testing

### Custom Chaos Scenarios

You can create custom chaos scenarios by combining the helper functions:

```typescript
// Example: 3-node cascading failure with writes
await writeToLeader('key1', 'value1', BASE_URLS);

for (let i = 0; i < 3; i++) {
  await nodes[i].stop();
  await new Promise(r => setTimeout(r, 1000));
  await writeToLeader(`key${i+2}`, `value${i+2}`, BASE_URLS);
}

// Verify eventual consistency
const consistent = await verifyEventualConsistency(
  'key1', 'value1', BASE_URLS
);
```

### Simulating Network Delays

The in-memory transport already includes network simulation. To increase delays:

```typescript
// In transport.ts configuration
const transport = new InMemoryTransport({
  minDelay: 50,  // Increase from 5ms
  maxDelay: 200, // Increase from 20ms
  dropRate: 0.1, // 10% packet loss
});
```

### Failure Injection

Create more sophisticated failure patterns:

```typescript
// Intermittent failures (flapping node)
async function flappingNode(node: APIServer, iterations: number) {
  for (let i = 0; i < iterations; i++) {
    await node.stop();
    await new Promise(r => setTimeout(r, 500));
    await node.start();
    await new Promise(r => setTimeout(r, 1000));
  }
}
```

## References

- [Raft Paper](https://raft.github.io/raft.pdf) - Section 5: Leader Election
- [Jepsen Testing](https://jepsen.io/) - Distributed systems verification
- [Chaos Engineering Principles](https://principlesofchaos.org/)

## Related Documentation

- [README.md](../README.md) - Main documentation
- [ARCHITECTURE.md](../ARCHITECTURE.md) - System design
- [e2e/README.md](./README.md) - Standard E2E tests
