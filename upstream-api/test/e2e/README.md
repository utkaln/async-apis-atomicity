# Race Condition E2E Tests

This directory contains Playwright end-to-end tests that validate the concurrent callback handling and race condition prevention mechanisms in the async API system.

## What These Tests Validate

### 1. **Concurrent Callback Handling**
- Multiple products completing simultaneously
- Atomic counter increments (no lost updates)
- Correct final state regardless of callback timing

### 2. **Idempotency**
- Duplicate callbacks are safely ignored
- Product status updates only happen once
- Counter increments only happen once per product

### 3. **Slice Status Race Condition**
- Multiple callbacks trying to mark slice as COMPLETED simultaneously
- Only one callback successfully updates the status
- Other callbacks fail gracefully with conditional check

### 4. **Stress Testing**
- 10+ products completing concurrently
- All counters remain accurate
- No data corruption or lost updates

### 5. **Partial Completion**
- Slice remains PENDING when not all products complete
- Counter reflects actual completion count
- Status updates only when truly complete

## Prerequisites

### 1. DynamoDB Setup

You need a DynamoDB table with the following configuration:

**Option A: Local DynamoDB (Recommended for Testing)**
```bash
# Install DynamoDB Local using Docker
docker run -p 8000:8000 amazon/dynamodb-local

# Create table
aws dynamodb create-table \
  --table-name async-transaction-processing-dev \
  --attribute-definitions \
    AttributeName=PK,AttributeType=S \
    AttributeName=SK,AttributeType=S \
  --key-schema \
    AttributeName=PK,KeyType=HASH \
    AttributeName=SK,KeyType=RANGE \
  --billing-mode PAY_PER_REQUEST \
  --endpoint-url http://localhost:8000
```

**Option B: AWS DynamoDB**
```bash
# Use terraform to create the table
cd terraform
terraform init
terraform apply
```

### 2. Environment Variables

Create a `.env` file in the upstream-api directory:

```bash
# For Local DynamoDB
AWS_REGION=us-east-1
DYNAMODB_ENDPOINT=http://localhost:8000
DYNAMODB_TABLE_NAME=async-transaction-processing-dev

# For AWS DynamoDB
AWS_REGION=us-east-1
DYNAMODB_TABLE_NAME=async-transaction-processing-dev
# Ensure AWS credentials are configured
```

### 3. Start the Upstream API

```bash
cd upstream-api
npm run start:dev
```

The API should be running on `http://localhost:3000`.

## Running the Tests

### Run all tests
```bash
npm run test:playwright
```

### Run tests with UI (interactive mode)
```bash
npm run test:playwright:ui
```

### Run tests in headed mode (see browser)
```bash
npm run test:playwright:headed
```

### Run tests in debug mode
```bash
npm run test:playwright:debug
```

### View test report
```bash
npm run test:playwright:report
```

### Run a specific test file
```bash
npx playwright test race-condition.spec.ts
```

### Run a specific test
```bash
npx playwright test -g "should handle concurrent callbacks"
```

## Test Scenarios

### Test 1: Concurrent Callbacks Without Lost Updates
**Scenario**: 3 products complete simultaneously, all callbacks arrive at once

**Expected Outcome**:
- ✅ Counter increments correctly to 3 (no lost updates)
- ✅ Slice status updated to COMPLETED
- ✅ All products marked COMPLETED

**What It Tests**:
- DynamoDB's atomic ADD operation serialization
- ReturnValues 'ALL_NEW' correctness
- No race conditions in counter increments

---

### Test 2: Duplicate Callback Idempotency
**Scenario**: Same callback sent twice (network retry simulation)

**Expected Outcome**:
- ✅ Counter only increments once
- ✅ Second callback ignored gracefully
- ✅ Product remains COMPLETED (not updated twice)

**What It Tests**:
- Conditional expression: `#status = :pending`
- ConditionalCheckFailedException handling
- Idempotent behavior on retry

---

### Test 3: Slice Status Update Race Condition
**Scenario**: All 3 callbacks return {3, 3} and try to update slice status

**Expected Outcome**:
- ✅ Only 1 callback successfully updates slice status
- ✅ Other callbacks fail condition check gracefully
- ✅ Slice marked COMPLETED exactly once

**What It Tests**:
- Conditional expression: `completedProducts = totalProducts AND sliceStatus = :pending`
- Double-condition check atomicity
- No duplicate status updates

---

### Test 4: Extremely Concurrent Callbacks (Stress Test)
**Scenario**: 10 products all complete within milliseconds

**Expected Outcome**:
- ✅ All 10 counters accurate
- ✅ No lost updates
- ✅ Slice marked COMPLETED
- ✅ All products COMPLETED

**What It Tests**:
- System behavior under high concurrency
- Scalability of atomic operations
- DynamoDB throughput handling

---

### Test 5: Partial Completion Scenario
**Scenario**: 3 products, only 2 complete

**Expected Outcome**:
- ✅ Counter = 2 (not 3)
- ✅ Slice status = PENDING (not COMPLETED)
- ✅ 1 product remains PENDING

**What It Tests**:
- Slice status update condition: `completedProducts = totalProducts`
- Status doesn't update prematurely
- Correct state representation

## Understanding Test Output

### Success Indicators
```
✅ Product marked COMPLETED
✅ Counter incremented: 1/3 → 2/3 → 3/3
✅ Slice status updated to COMPLETED
✅ Conditional check passed
```

### Idempotency Indicators
```
⚠️  Product already completed - idempotent callback ignored
✅ Counter NOT incremented (expected behavior)
```

### Race Condition Prevention
```
✅ ConditionalCheckFailedException caught (expected for duplicate updates)
✅ Only 1 callback updated slice status
✅ Other 2 callbacks failed condition check gracefully
```

## Troubleshooting

### Tests Fail: Connection Refused
- **Cause**: Upstream API not running
- **Solution**: Run `npm run start:dev` in upstream-api directory

### Tests Fail: DynamoDB Table Not Found
- **Cause**: DynamoDB table doesn't exist
- **Solution**: Create table using terraform or AWS CLI (see Prerequisites)

### Tests Fail: Counter Mismatch
- **Possible Cause**: Race condition in implementation
- **Check**: Review DynamoDB ADD operation in `dynamodb.util.ts:407`

### Tests Fail: Slice Status Not Updated
- **Possible Cause**: Conditional expression issue
- **Check**: Review condition at `dynamodb.util.ts:465`

### Tests Timeout
- **Cause**: Slow DynamoDB operations or network latency
- **Solution**: Increase timeout in `playwright.config.ts` (currently 60s)

## Implementation Details Tested

### 1. Atomic Counter (Lines 389-439 in dynamodb.util.ts)
```typescript
UpdateExpression: 'ADD completedProducts :inc'
```
Tests verify DynamoDB serializes concurrent ADD operations.

### 2. Product Update Idempotency (Lines 333-382)
```typescript
ConditionExpression: '#status = :pending'
```
Tests verify only PENDING products can be marked COMPLETED.

### 3. Slice Status Conditional Update (Lines 445-483)
```typescript
ConditionExpression: 'completedProducts = totalProducts AND sliceStatus = :pending'
```
Tests verify only one callback marks slice COMPLETED.

## Additional Resources

- **Architecture Doc**: `CONCURRENCY_WORKFLOW_EXPLAINED.md`
- **DynamoDB Utilities**: `src/common/utils/dynamodb.util.ts`
- **Service Layer**: `src/modules/dynamodb/dynamodb.service.ts`
- **Callback Handler**: `src/modules/process/process.service.ts`

## Contributing

When adding new tests:
1. Use descriptive test names that explain the scenario
2. Add comments explaining expected outcomes
3. Clean up test data in `finally` blocks
4. Verify tests pass consistently (run 3-5 times)
5. Update this README with new test scenarios
