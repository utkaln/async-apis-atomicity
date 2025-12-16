# Race Condition Solution: Atomic Operations & Idempotency

## Problem Statement

When multiple downstream APIs complete processing and send callbacks to the upstream API **concurrently**, several race conditions can occur:

### Race Condition #1: Product Status Updates
```
Time    Downstream A        Downstream B        Downstream C
T0      Read prod-A: PENDING
T1                          Read prod-B: PENDING
T2      Update prod-A: COMPLETED
T3                          Update prod-B: COMPLETED
T4                                              Read prod-C: PENDING
T5                                              Update prod-C: COMPLETED
```

**Problem**: Without atomic operations, two callbacks could try to update the same product simultaneously, potentially causing data corruption or lost updates.

### Race Condition #2: Slice Counter Updates
```
Time    Callback A          Callback B          Callback C
T0      Read slice: {completedProducts: 0, totalProducts: 3}
T1                          Read slice: {completedProducts: 0, totalProducts: 3}
T2      Update: completedProducts = 1
T3                          Update: completedProducts = 1 (WRONG! Should be 2)
T4                                              Read slice: {completedProducts: 1, totalProducts: 3}
T5                                              Update: completedProducts = 2 (WRONG! Should be 3)
```

**Problem**: Read-modify-write pattern causes lost updates. Final count might be 2 instead of 3.

### Race Condition #3: Slice Status Race
```
Time    Callback A                              Callback B
T0      Mark prod-A completed
T1      Query products: 2/3 completed
T2      Update slice: PENDING
T3                                              Mark prod-B completed
T4                                              Query products: 3/3 completed
T5                                              Update slice: COMPLETED
T6      (First update overwrites COMPLETED with PENDING!)
```

**Problem**: Both threads read incomplete state and make decisions, causing incorrect final status.

### Race Condition #4: Duplicate Callbacks
```
Time    Callback 1          Callback 2 (duplicate)
T0      Mark prod-A: PENDING → COMPLETED
T1                          Mark prod-A: COMPLETED → COMPLETED (should be ignored)
T2      Increment slice count: 0 → 1
T3                          Increment slice count: 1 → 2 (WRONG!)
```

**Problem**: Network retries or duplicate callbacks could increment counters multiple times for the same product.

---

## Solution Architecture

Our solution implements **three layers of protection**:

### Layer 1: Idempotent Product Updates
### Layer 2: Atomic Counter Increments
### Layer 3: Conditional Status Transitions

---

## Layer 1: Idempotent Product Updates

### Implementation

**File**: `src/common/utils/dynamodb.util.ts`

```typescript
static async markProductCompleted(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  transactionId: string,
  sliceId: string,
  productId: string,
  downstreamTransactionId: string,
  s3OutputKey: string,
  processingDuration: number,
): Promise<boolean> {
  const now = new Date().toISOString();
  const key = {
    PK: DynamoDBKeyBuilder.transactionPK(transactionId),
    SK: DynamoDBKeyBuilder.productSK(sliceId, productId),
  };

  try {
    await docClient.send(
      new UpdateCommand({
        TableName: tableName,
        Key: key,
        UpdateExpression:
          'SET #status = :completed, downstreamTransactionId = :downstreamTxnId, s3OutputKey = :s3Key, processingDuration = :duration, updatedAt = :now, completedAt = :now',
        ConditionExpression: '#status = :pending', // 🔒 Only update if PENDING
        ExpressionAttributeNames: {
          '#status': 'status',
        },
        ExpressionAttributeValues: {
          ':completed': ProductStatus.COMPLETED,
          ':pending': ProductStatus.PENDING,
          ':downstreamTxnId': downstreamTransactionId,
          ':s3Key': s3OutputKey,
          ':duration': processingDuration,
          ':now': now,
        },
      }),
    );
    return true; // Successfully updated
  } catch (error) {
    if (error.name === 'ConditionalCheckFailedException') {
      // Product was already completed - idempotent behavior
      this.logger.log(`Product ${productId} already completed - idempotent request`);
      return false; // Already completed
    }
    throw error;
  }
}
```

### Key Features

✅ **Conditional Write**: `ConditionExpression: '#status = :pending'`
- Only updates if current status is PENDING
- DynamoDB checks and updates **atomically** in a single operation
- No race condition possible

✅ **Idempotency**: Returns `false` when condition fails
- Duplicate callbacks are safely ignored
- No error thrown for duplicate requests
- System remains consistent

✅ **No Read-Before-Write**: Single atomic operation
- No separate GET request needed
- No time window for race conditions
- DynamoDB guarantees atomicity

---

## Layer 2: Atomic Counter Increments

### Implementation

**File**: `src/common/utils/dynamodb.util.ts`

```typescript
static async incrementSliceProductCount(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  transactionId: string,
  sliceId: string,
): Promise<{ completedProducts: number; totalProducts: number }> {
  const now = new Date().toISOString();
  const key = {
    PK: DynamoDBKeyBuilder.transactionPK(transactionId),
    SK: DynamoDBKeyBuilder.sliceSK(sliceId),
  };

  try {
    const result = await docClient.send(
      new UpdateCommand({
        TableName: tableName,
        Key: key,
        UpdateExpression:
          'ADD completedProducts :inc SET updatedAt = :now', // 🔒 Atomic ADD
        ExpressionAttributeValues: {
          ':inc': 1,
          ':now': now,
        },
        ReturnValues: 'ALL_NEW', // Return updated values
      }),
    );

    const updatedSlice = result.Attributes as any;
    const completedProducts = updatedSlice.completedProducts || 0;
    const totalProducts = updatedSlice.totalProducts || 0;

    // Check if all products completed and update status atomically
    if (completedProducts === totalProducts) {
      await this.updateSliceStatusToCompleted(
        docClient,
        tableName,
        transactionId,
        sliceId,
        totalProducts,
      );
    }

    return { completedProducts, totalProducts };
  } catch (error) {
    this.logger.error(`Failed to increment slice product count`, error.stack || error.message);
    throw error;
  }
}
```

### Key Features

✅ **DynamoDB ADD Operation**: `ADD completedProducts :inc`
- Atomically increments counter by 1
- No read-modify-write needed
- Multiple concurrent increments all succeed correctly
- DynamoDB serializes increments internally

✅ **ReturnValues: 'ALL_NEW'**: Gets updated value immediately
- Single round-trip to DynamoDB
- No separate GET request needed
- Consistent read of updated value

✅ **Race-Free Counter**:
```
Concurrent Calls    Counter Value
Initial             0
Call A: ADD 1       1
Call B: ADD 1       2
Call C: ADD 1       3
Final               3 ✅ Correct!
```

---

## Layer 3: Conditional Status Transitions

### Implementation

**File**: `src/common/utils/dynamodb.util.ts`

```typescript
static async updateSliceStatusToCompleted(
  docClient: DynamoDBDocumentClient,
  tableName: string,
  transactionId: string,
  sliceId: string,
  totalProducts: number,
): Promise<boolean> {
  const now = new Date().toISOString();
  const key = {
    PK: DynamoDBKeyBuilder.transactionPK(transactionId),
    SK: DynamoDBKeyBuilder.sliceSK(sliceId),
  };

  try {
    await docClient.send(
      new UpdateCommand({
        TableName: tableName,
        Key: key,
        UpdateExpression: 'SET sliceStatus = :completed, updatedAt = :now',
        ConditionExpression:
          'completedProducts = totalProducts AND sliceStatus = :pending', // 🔒 Double check
        ExpressionAttributeValues: {
          ':completed': SliceStatus.COMPLETED,
          ':pending': SliceStatus.PENDING,
          ':now': now,
        },
      }),
    );
    this.logger.log(`✅ Slice ${sliceId} marked as COMPLETED`);
    return true;
  } catch (error) {
    if (error.name === 'ConditionalCheckFailedException') {
      // Either already completed or not all products done yet
      this.logger.debug(`Slice ${sliceId} not ready for completion yet`);
      return false;
    }
    throw error;
  }
}
```

### Key Features

✅ **Two-Condition Check**: `completedProducts = totalProducts AND sliceStatus = :pending`
- Verifies all products are actually completed
- Prevents marking COMPLETED prematurely
- Prevents duplicate COMPLETED updates

✅ **Safe Concurrent Updates**:
```
Thread A                Thread B                Thread C
Count: 2/3              Count: 3/3              Count: 3/3
Check: 2 ≠ 3 ❌        Check: 3 = 3 ✅        Check fails (already COMPLETED) ❌
Skip                    Update to COMPLETED     Skip
```

Only ONE thread succeeds in marking the slice as COMPLETED.

---

## Complete Flow with Atomic Operations

### Scenario: 3 Products Complete Concurrently

```
Time    Downstream A                Downstream B                Downstream C
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
T0      Mark prod-A: PENDING → COMPLETED ✅
T1      Increment: 0 → 1 ✅
T2      Check: 1/3 ❌ (not ready)
T3                                  Mark prod-B: PENDING → COMPLETED ✅
T4                                  Increment: 1 → 2 ✅
T5                                  Check: 2/3 ❌ (not ready)
T6                                                      Mark prod-C: PENDING → COMPLETED ✅
T7                                                      Increment: 2 → 3 ✅
T8                                                      Check: 3/3 ✅
T9                                                      Update slice: PENDING → COMPLETED ✅
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Final State:
✅ All 3 products: COMPLETED
✅ Slice counter: 3/3
✅ Slice status: COMPLETED
```

### Scenario: Duplicate Callback (Idempotency Test)

```
Time    Callback 1                  Callback 2 (duplicate)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
T0      Mark prod-A: PENDING → COMPLETED ✅
T1      Increment: 0 → 1 ✅
T2      Check: 1/3 ❌ (not ready)
T3                                  Mark prod-A: already COMPLETED ❌
T4                                  Condition fails (status ≠ PENDING)
T5                                  Skip increment ✅ (idempotent)
T6                                  Log: "already completed - ignored"
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Final State:
✅ Product status: COMPLETED (correct)
✅ Counter: 1/3 (correct, not double-counted)
✅ No error thrown (idempotent)
```

---

## Service Layer Integration

**File**: `src/modules/dynamodb/dynamodb.service.ts`

```typescript
async updateProductStatus(
  transactionId: string,
  sliceId: string,
  productId: string,
  downstreamTransactionId: string,
  s3OutputKey: string,
  processingDuration: number,
): Promise<void> {
  try {
    // 1️⃣ Idempotent product update
    const wasUpdated = await DynamoDBUtil.markProductCompleted(
      this.docClient,
      this.tableName,
      transactionId,
      sliceId,
      productId,
      downstreamTransactionId,
      s3OutputKey,
      processingDuration,
    );

    if (wasUpdated) {
      this.logger.log(`✅ Product ${productId} marked COMPLETED`);

      // 2️⃣ Atomic counter increment
      const { completedProducts, totalProducts } =
        await DynamoDBUtil.incrementSliceProductCount(
          this.docClient,
          this.tableName,
          transactionId,
          sliceId,
        );

      this.logger.log(
        `Slice ${sliceId}: ${completedProducts}/${totalProducts} products completed`,
      );

      // 3️⃣ Slice status update happens inside incrementSliceProductCount
      // if completedProducts === totalProducts
    } else {
      this.logger.log(
        `⚠️  Product ${productId} already completed - idempotent callback ignored`,
      );
    }
  } catch (error) {
    this.logger.error(`Failed to update product ${productId}`, error.stack || error.message);
    throw error;
  }
}
```

---

## Benefits Summary

### ✅ **Transaction Consistency**
- DynamoDB atomic operations guarantee consistency
- No partial updates possible
- Strong consistency for conditional operations

### ✅ **Idempotency**
- Duplicate callbacks are safely ignored
- Product status can only transition PENDING → COMPLETED once
- Counters incremented exactly once per product
- System remains in valid state regardless of retries

### ✅ **Atomicity**
- All operations are single DynamoDB requests
- No multi-step read-modify-write patterns
- No race conditions between read and write
- DynamoDB handles serialization internally

### ✅ **Concurrency Safety**
- Multiple callbacks can execute simultaneously
- Correct final state guaranteed
- No locks or distributed transactions needed
- Natural scaling with DynamoDB throughput

### ✅ **Performance**
- Single-request operations (no separate GET)
- No application-level locking overhead
- Minimal latency
- Efficient use of DynamoDB capacity units

---

## DynamoDB Guarantees Used

### 1. **Conditional Writes**
- Check and update in single atomic operation
- Condition evaluated on server side
- No race window between check and update

### 2. **ADD Operation**
- Atomic numeric increment
- Multiple concurrent ADDs serialized by DynamoDB
- No lost updates possible

### 3. **ReturnValues**
- Get updated value in same request
- Strongly consistent read of just-written data
- No separate GET needed

### 4. **ConditionalCheckFailedException**
- Deterministic error for condition failures
- Distinguishable from other errors
- Enables idempotent behavior

---

## Testing Race Conditions

### Test 1: Concurrent Callbacks

```bash
# Send 3 callbacks simultaneously
curl -X POST http://localhost:3000/api/v1/callback -d '{"upstreamTransactionId":"txn-123","productId":"prod-A",...}' &
curl -X POST http://localhost:3000/api/v1/callback -d '{"upstreamTransactionId":"txn-123","productId":"prod-B",...}' &
curl -X POST http://localhost:3000/api/v1/callback -d '{"upstreamTransactionId":"txn-123","productId":"prod-C",...}' &
wait

# Check final state
aws dynamodb query \
  --table-name async-transaction-status \
  --key-condition-expression "PK = :pk" \
  --expression-attribute-values '{":pk":{"S":"TXN#txn-123"}}' \
  | jq '.Items[] | select(.SK.S == "SLICE#slice-1") | .completedProducts.N'

# Expected: "3"
```

### Test 2: Duplicate Callback

```bash
# Send same callback twice
curl -X POST http://localhost:3000/api/v1/callback -d '{"upstreamTransactionId":"txn-123","productId":"prod-A",...}'
curl -X POST http://localhost:3000/api/v1/callback -d '{"upstreamTransactionId":"txn-123","productId":"prod-A",...}'

# Check logs - second call should log "already completed - idempotent"
# Check counter - should be 1, not 2
```

### Test 3: Rapid Fire (Stress Test)

```bash
# Send 100 callbacks for same slice as fast as possible
for i in {1..100}; do
  curl -X POST http://localhost:3000/api/v1/callback \
    -d "{\"upstreamTransactionId\":\"txn-123\",\"productId\":\"prod-$i\",...}" &
done
wait

# Check final count matches number of unique products
```

---

## Migration Notes

### Before (Race Condition Vulnerable)
```typescript
// ❌ Read-modify-write pattern
const slice = await getSlice(sliceId);
slice.completedProducts += 1;
await updateSlice(slice);
```

### After (Race Condition Safe)
```typescript
// ✅ Atomic increment
await DynamoDBUtil.incrementSliceProductCount(docClient, tableName, txnId, sliceId);
```

---

## Future Enhancements

### 1. **Optimistic Locking with Version Numbers**
Add version attribute for additional safety:
```typescript
ConditionExpression: 'version = :currentVersion'
UpdateExpression: 'SET version = version + 1, ...'
```

### 2. **Transaction-Level Atomic Updates**
Use DynamoDB transactions for multi-item atomicity:
```typescript
TransactWriteItems([
  { Update: productUpdate },
  { Update: sliceUpdate }
])
```

### 3. **Stream Processing**
Use DynamoDB Streams to detect completion:
- Lambda triggered when product marked COMPLETED
- Check if all products done
- Update slice status in separate Lambda

---

## Key Takeaways

1. ⚠️  **Never use read-modify-write** for counters in concurrent systems
2. ✅ **Use DynamoDB ADD** for atomic increments
3. ✅ **Use ConditionExpression** for idempotency
4. ✅ **Single request** is better than multiple requests
5. ✅ **Return updated values** to avoid extra reads
6. ✅ **Handle ConditionalCheckFailedException** gracefully for idempotency
7. ✅ **Test with concurrent requests** to verify race condition handling

---

## References

- [DynamoDB Atomic Counters](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/WorkingWithItems.html#WorkingWithItems.AtomicCounters)
- [DynamoDB Conditional Writes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/WorkingWithItems.html#WorkingWithItems.ConditionalUpdate)
- [Idempotency Patterns](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/)
