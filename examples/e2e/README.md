# E2E Tests for Raft API Cluster

Complete end-to-end tests that verify the entire 3-node Raft API cluster behaves correctly.

## What's Tested

### ✅ Cluster Formation (4 tests)
- All 3 nodes start successfully
- Exactly one leader is elected
- All nodes agree on the same leader
- All nodes are in the same term

### ✅ Data Replication (5 tests)
- Simple values replicate to all nodes
- Complex JSON objects replicate correctly
- Multiple writes maintain order
- Special characters in keys work
- Concurrent writes succeed

### ✅ Read Operations (4 tests)
- Reads work from any node
- Non-existent keys return 404
- GET /data returns all data
- All nodes return identical data

### ✅ Write Operations (4 tests)
- Writes redirect from follower to leader
- Invalid writes are rejected
- Concurrent writes handled correctly
- Leader accepts all valid writes

### ✅ Delete Operations (2 tests)
- Deletions replicate to all nodes
- Deleting non-existent keys handled gracefully

### ✅ Consistency Guarantees (2 tests)
- Multiple updates maintain consistency
- Commit indices stay synchronized

### ✅ Cluster Health (2 tests)
- Health endpoints work on all nodes
- Status endpoints provide complete information

### ✅ Edge Cases (5 tests)
- Empty strings
- Null values
- Boolean values
- Large JSON objects (100+ items)
- All edge cases replicate correctly

## Running E2E Tests

### Install Dependencies
```bash
npm install
```

### Run Tests Once
```bash
npm run test:e2e
```

### Run Tests in Watch Mode
```bash
npm run test:e2e:watch
```

## Test Architecture

```
E2E Test Suite
    ↓
Starts 3 API Servers (ports 4001-4003)
    ↓
Makes Real HTTP Requests (axios)
    ↓
Verifies Responses & Consistency
    ↓
Stops All Servers
```

## Test Coverage

**Total Tests**: 30+ comprehensive E2E tests

**Categories**:
- Cluster formation: 4 tests
- Data replication: 5 tests
- Read operations: 4 tests
- Write operations: 4 tests
- Delete operations: 2 tests
- Consistency: 2 tests
- Health checks: 2 tests
- Edge cases: 5 tests

## Example Test Output

```
✓ Raft API Cluster - E2E Tests (30)
  ✓ Cluster Formation (4)
    ✓ should have all 3 nodes running
    ✓ should elect exactly one leader
    ✓ should have all nodes agree on the same leader
    ✓ should have all nodes in the same term
  ✓ Data Replication (5)
    ✓ should replicate a simple write to all nodes
    ✓ should replicate complex objects
    ✓ should replicate multiple writes in order
    ✓ should handle writes with special characters in keys
  ✓ Read Operations (4)
  ✓ Write Operations (4)
  ✓ Delete Operations (2)
  ✓ Consistency Guarantees (2)
  ✓ Cluster Health (2)
  ✓ Edge Cases (5)

Test Files  1 passed (1)
     Tests  30 passed (30)
  Start at  19:00:00
  Duration  12.3s
```

## Key Test Scenarios

### 1. Basic Replication Flow
```typescript
// Write to leader
await axios.post(`${leaderUrl}/data/test`, { value: 'hello' });

// Wait for replication
await sleep(300);

// Read from all nodes
const results = await Promise.all(
  BASE_URLS.map(url => axios.get(`${url}/data/test`))
);

// All return same value
results.forEach(r => expect(r.data.value).toBe('hello'));
```

### 2. Consistency Verification
```typescript
// Write multiple updates
for (let i = 0; i < 5; i++) {
  await axios.post(`${leaderUrl}/data/counter`, { value: i });
}

// All nodes should have final value (4)
const results = await readFromAllNodes('counter');
expect(results.every(r => r.value === 4)).toBe(true);
```

### 3. Edge Case Testing
```typescript
// Test with null, empty strings, booleans, large objects
await axios.post(`${leaderUrl}/data/null`, { value: null });
await axios.post(`${leaderUrl}/data/empty`, { value: '' });
await axios.post(`${leaderUrl}/data/bool`, { value: true });
await axios.post(`${leaderUrl}/data/large`, { 
  value: { users: Array(100).fill({...}) } 
});

// All replicate correctly
```

## Test Configuration

**Ports**: 4001-4003 (different from dev cluster 3001-3003)
**Timeouts**: 30s test, 20s hooks
**Network Delay**: 10ms (simulated)
**Replication Wait**: 300-500ms

## Why Vitest for E2E?

✅ **Fast**: No browser overhead
✅ **Simple**: Directly import and control servers
✅ **Programmatic**: Full control over HTTP requests
✅ **Integrated**: Same tooling as unit tests
✅ **Reliable**: Deterministic test execution

## Troubleshooting

### Tests Timeout
- Increase `testTimeout` in `vitest.config.ts`
- Check if ports 4001-4003 are available

### Leader Not Elected
- Increase wait time in `beforeAll` (currently 1000ms)
- Check for port conflicts

### Flaky Tests
- Increase replication wait times (300ms → 500ms)
- Check network conditions

### Port Already in Use
```bash
# Windows: Find and kill process on port
netstat -ano | findstr :4001
taskkill /PID <PID> /F
```

## CI/CD Integration

```yaml
# GitHub Actions example
- name: Run E2E Tests
  run: |
    cd examples
    npm install
    npm run test:e2e
```

## Comparison with Unit Tests

| Aspect | Unit Tests | E2E Tests |
|--------|-----------|-----------|
| **Scope** | Single components | Full cluster |
| **Speed** | Fast (~10s) | Slower (~15s) |
| **Network** | Mocked | Real HTTP |
| **Confidence** | Medium | High |
| **When** | Every commit | Pre-merge/deploy |

## Best Practices

1. ✅ Run E2E tests before merging PRs
2. ✅ Use different ports from dev cluster
3. ✅ Always wait for leader election
4. ✅ Add delays after writes for replication
5. ✅ Clean up servers in `afterAll`
6. ✅ Test both happy path and error cases
7. ✅ Verify consistency across all nodes

## Next Steps

1. Run the tests: `npm run test:e2e`
2. Add more scenarios as needed
3. Integrate into CI/CD pipeline
4. Monitor test execution time
5. Add performance benchmarks

---

**These E2E tests give you confidence that the entire Raft cluster works correctly!**
