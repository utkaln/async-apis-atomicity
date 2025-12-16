# Concurrency Workflow: How We Avoid Race Conditions

## Complete Workflow Step-by-Step

This document explains exactly how our system handles concurrent callbacks from multiple downstream APIs without race conditions.

---

## Scenario Setup

- **Transaction**: `txn-123` with `slice-1` containing 3 products: `prod-A`, `prod-B`, `prod-C`
- **Downstream APIs**: A, B, C process products simultaneously
- **Challenge**: All 3 callbacks arrive at upstream API concurrently

---

## Initial State in DynamoDB

```json
// Transaction Metadata
{
  "PK": "TXN#txn-123",
  "SK": "METADATA",
  "transactionId": "txn-123",
  "status": "PENDING"
}

// Slice Record
{
  "PK": "TXN#txn-123",
  "SK": "SLICE#slice-1",
  "sliceId": "slice-1",
  "sliceStatus": "PENDING",
  "totalProducts": 3,
  "completedProducts": 0  // ← This counter is critical
}

// Product Records (all PENDING)
{
  "PK": "TXN#txn-123",
  "SK": "SLICE#slice-1#PRODUCT#prod-A",
  "status": "PENDING"
}
{
  "PK": "TXN#txn-123",
  "SK": "SLICE#slice-1#PRODUCT#prod-B",
  "status": "PENDING"
}
{
  "PK": "TXN#txn-123",
  "SK": "SLICE#slice-1#PRODUCT#prod-C",
  "status": "PENDING"
}
```

---

## Phase 1: Three Concurrent Callbacks Arrive

### Timeline (T0 - T10 milliseconds)

```
Time   Callback A (prod-A)              Callback B (prod-B)              Callback C (prod-C)
─────  ────────────────────────────────  ────────────────────────────────  ────────────────────────────────
T0     HTTP POST /callback
       {productId: "prod-A"}

T1                                      HTTP POST /callback
                                        {productId: "prod-B"}

T2                                                                        HTTP POST /callback
                                                                          {productId: "prod-C"}

T3     Enter updateProductStatus()      Enter updateProductStatus()      Enter updateProductStatus()

T4     Call markProductCompleted()      Call markProductCompleted()      Call markProductCompleted()
       ↓                                 ↓                                ↓
```

---

## Phase 2: Idempotent Product Updates (No Race Condition)

### How It Works

Each callback tries to update its product with a **conditional write**:

```typescript
// This is what EACH callback executes in parallel
await docClient.send(
  new UpdateCommand({
    Key: { PK: "TXN#txn-123", SK: "SLICE#slice-1#PRODUCT#prod-X" },
    UpdateExpression: 'SET #status = :completed, ...',
    ConditionExpression: '#status = :pending',  // 🔒 CRITICAL: Only succeeds if current status = PENDING
    ExpressionAttributeValues: {
      ':completed': 'COMPLETED',
      ':pending': 'PENDING'
    }
  })
);
```

### Why No Race Condition Here?

DynamoDB performs **check-and-set atomically** in a **single operation**:

```
Callback A → DynamoDB: "Update prod-A to COMPLETED IF status=PENDING"
             DynamoDB checks: prod-A.status === "PENDING" ? ✅ YES
             DynamoDB updates: prod-A.status = "COMPLETED"
             Returns: Success

Callback B → DynamoDB: "Update prod-B to COMPLETED IF status=PENDING"
             DynamoDB checks: prod-B.status === "PENDING" ? ✅ YES
             DynamoDB updates: prod-B.status = "COMPLETED"
             Returns: Success

Callback C → DynamoDB: "Update prod-C to COMPLETED IF status=PENDING"
             DynamoDB checks: prod-C.status === "PENDING" ? ✅ YES
             DynamoDB updates: prod-C.status = "COMPLETED"
             Returns: Success
```

**Key Point**: Each product is separate, so no conflict. The condition check ensures each product can only be marked COMPLETED once.

### Result After Phase 2

```json
// All 3 products now COMPLETED
{"PK": "TXN#txn-123", "SK": "...#PRODUCT#prod-A", "status": "COMPLETED"}
{"PK": "TXN#txn-123", "SK": "...#PRODUCT#prod-B", "status": "COMPLETED"}
{"PK": "TXN#txn-123", "SK": "...#PRODUCT#prod-C", "status": "COMPLETED"}

// Slice counter still 0 (about to be updated)
{"PK": "TXN#txn-123", "SK": "SLICE#slice-1", "completedProducts": 0}
```

---

## Phase 3: Atomic Counter Increments (THE CRITICAL PART)

### The OLD Way (Race Condition ❌)

```typescript
// ❌ THIS IS WRONG - RACE CONDITION!
// Read current value
const slice = await getSlice(sliceId);
const currentCount = slice.completedProducts; // T5: reads 0

// Increment locally
const newCount = currentCount + 1; // T6: calculates 1

// Write back
await updateSlice({ completedProducts: newCount }); // T7: writes 1
```

**What happens with 3 concurrent callbacks:**

```
Time   Callback A           Callback B           Callback C           Actual DB Value
────   ──────────────────   ──────────────────   ──────────────────   ───────────────
T5     Read: 0              Read: 0              Read: 0              0
T6     Calculate: 0+1=1     Calculate: 0+1=1     Calculate: 0+1=1     0
T7     Write: 1             -                    -                    1
T8     -                    Write: 1             -                    1 (LOST UPDATE!)
T9     -                    -                    Write: 1             1 (LOST UPDATE!)

Final: completedProducts = 1 ❌ WRONG! Should be 3!
```

### The NEW Way (Atomic, No Race Condition ✅)

```typescript
// ✅ THIS IS CORRECT - ATOMIC INCREMENT
await docClient.send(
  new UpdateCommand({
    Key: { PK: "TXN#txn-123", SK: "SLICE#slice-1" },
    UpdateExpression: 'ADD completedProducts :inc',  // 🔒 ATOMIC ADD
    ExpressionAttributeValues: { ':inc': 1 },
    ReturnValues: 'ALL_NEW'
  })
);
```

**What happens with 3 concurrent callbacks:**

DynamoDB serializes the ADD operations internally:

```
Time   Callback A           Callback B           Callback C           Actual DB Value
────   ──────────────────   ──────────────────   ──────────────────   ───────────────
T5     Send: ADD 1 →        Send: ADD 1 →        Send: ADD 1 →        0
T6     [DynamoDB Queue]     [DynamoDB Queue]     [DynamoDB Queue]     0
       ↓                    ↓                    ↓
T7     DynamoDB processes:  Waiting...           Waiting...
       0 + 1 = 1 ✅                                                   1
T8     Returns: 1           DynamoDB processes:  Waiting...
                            1 + 1 = 2 ✅                             2
T9     -                    Returns: 2           DynamoDB processes:
                                                 2 + 1 = 3 ✅        3

Final: completedProducts = 3 ✅ CORRECT!
```

**Key Point**: DynamoDB **serializes concurrent ADD operations**. Even though all 3 requests arrive simultaneously, DynamoDB processes them one-by-one internally, ensuring no lost updates.

### Result After Phase 3

```json
// Slice counter now accurate
{
  "PK": "TXN#txn-123",
  "SK": "SLICE#slice-1",
  "sliceStatus": "PENDING",  // Still PENDING
  "totalProducts": 3,
  "completedProducts": 3  // ✅ Accurate count
}
```

---

## Phase 4: Slice Status Update (Conditional)

After each counter increment, we check if all products are done:

```typescript
const { completedProducts, totalProducts } =
  await incrementSliceProductCount(...); // Returns {3, 3}

// Check if all products completed
if (completedProducts === totalProducts) {  // 3 === 3 ✅
  await updateSliceStatusToCompleted(...);
}
```

### Potential Race Condition Here

All 3 callbacks might try to update slice status to COMPLETED simultaneously!

```
Time   Callback A                    Callback B                    Callback C
────   ───────────────────────────   ───────────────────────────   ───────────────────────────
T10    Counter result: {3, 3}        Counter result: {3, 3}        Counter result: {3, 3}
T11    Check: 3 === 3 ✅            Check: 3 === 3 ✅            Check: 3 === 3 ✅
T12    Call updateSliceStatusToCompleted()
T13                                  Call updateSliceStatusToCompleted()
T14                                                                Call updateSliceStatusToCompleted()
```

### How We Prevent Race Condition

Use **conditional write** with **double check**:

```typescript
await docClient.send(
  new UpdateCommand({
    Key: { PK: "TXN#txn-123", SK: "SLICE#slice-1" },
    UpdateExpression: 'SET sliceStatus = :completed',
    ConditionExpression:
      'completedProducts = totalProducts AND sliceStatus = :pending',
      // 🔒 Only succeeds if BOTH conditions true
    ExpressionAttributeValues: {
      ':completed': 'COMPLETED',
      ':pending': 'PENDING'
    }
  })
);
```

**What happens:**

```
Time   Callback A                         Callback B                         Callback C
────   ────────────────────────────────   ────────────────────────────────   ────────────────────────────────
T12    Send conditional update:           -                                  -
       Check: completedProducts=3 ✅
              AND sliceStatus=PENDING ✅
       DynamoDB updates:
       sliceStatus = "COMPLETED"
       Returns: Success ✅

T13    -                                  Send conditional update:           -
                                          Check: completedProducts=3 ✅
                                                 AND sliceStatus=PENDING ❌
                                          (sliceStatus is now "COMPLETED")
                                          Returns: ConditionalCheckFailedException
                                          Code catches exception → returns false ✅

T14    -                                  -                                  Send conditional update:
                                                                             Check: completedProducts=3 ✅
                                                                                    AND sliceStatus=PENDING ❌
                                                                             Returns: ConditionalCheckFailedException
                                                                             Code catches exception → returns false ✅
```

**Result**: Only ONE callback successfully updates slice to COMPLETED. The other two fail the condition check (because status is already COMPLETED) and are safely ignored.

---

## Code Flow in Service Layer

Here's how it all ties together in `dynamodb.service.ts`:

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
    // STEP 1: Mark product as completed (idempotent)
    // Uses: ConditionExpression: '#status = :pending'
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
      // Product was PENDING → COMPLETED ✅
      this.logger.log(`✅ Product ${productId} marked COMPLETED`);

      // STEP 2: Atomically increment slice counter
      // Uses: ADD completedProducts :inc (atomic operation)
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

      // STEP 3: Update slice status (happens inside incrementSliceProductCount)
      // If completedProducts === totalProducts:
      //   Uses: ConditionExpression: 'completedProducts = totalProducts AND sliceStatus = :pending'
      //   Only ONE concurrent call succeeds

    } else {
      // Product was already COMPLETED (duplicate callback) ✅
      this.logger.log(
        `⚠️  Product ${productId} already completed - idempotent callback ignored`,
      );
      // Counter NOT incremented (idempotent behavior)
    }
  } catch (error) {
    this.logger.error(`Failed to update product ${productId}`, error.stack || error.message);
    throw error;
  }
}
```

---

## Complete Timeline: All 3 Phases Together

```
Time    Callback A (prod-A)                     Callback B (prod-B)                     Callback C (prod-C)                     DB State
──────  ───────────────────────────────────────  ───────────────────────────────────────  ───────────────────────────────────────  ─────────────────────────
T0      Receive callback                                                                                                          Initial
T1                                               Receive callback                                                                  Initial
T2                                                                                        Receive callback                          Initial
T3      markProductCompleted(prod-A)            markProductCompleted(prod-B)            markProductCompleted(prod-C)
T4      Condition: status=PENDING? YES ✅       Condition: status=PENDING? YES ✅       Condition: status=PENDING? YES ✅
T5      Update prod-A → COMPLETED               Update prod-B → COMPLETED               Update prod-C → COMPLETED               prod-A/B/C: COMPLETED
T6      incrementSliceProductCount()            incrementSliceProductCount()            incrementSliceProductCount()
T7      ADD 1 (queued in DynamoDB)              ADD 1 (queued in DynamoDB)              ADD 1 (queued in DynamoDB)
T8      DynamoDB: 0+1=1 ✅                      Wait...                                 Wait...                                 completedProducts: 1
T9      Returns {1, 3}                          DynamoDB: 1+1=2 ✅                      Wait...                                 completedProducts: 2
T10     Check: 1≠3 (not done yet)               Returns {2, 3}                          DynamoDB: 2+1=3 ✅                      completedProducts: 3
T11                                              Check: 2≠3 (not done yet)               Returns {3, 3}
T12                                                                                      Check: 3===3 ✅ (all done!)
T13                                                                                      updateSliceStatusToCompleted()
T14                                                                                      Condition: completedProducts=3 AND
                                                                                                    sliceStatus=PENDING? YES ✅
T15                                                                                      Update slice → COMPLETED                sliceStatus: COMPLETED ✅
──────  ───────────────────────────────────────  ───────────────────────────────────────  ───────────────────────────────────────  ─────────────────────────

FINAL STATE:
✅ prod-A: COMPLETED
✅ prod-B: COMPLETED
✅ prod-C: COMPLETED
✅ completedProducts: 3/3
✅ sliceStatus: COMPLETED
```

---

## Bonus: Handling Duplicate Callbacks

What if Callback A is sent twice (network retry)?

```
Time    Callback A (1st)                        Callback A (2nd - duplicate)            DB State
──────  ───────────────────────────────────────  ───────────────────────────────────────  ─────────────────────────
T0      markProductCompleted(prod-A)                                                      prod-A: PENDING
T1      Condition: status=PENDING? YES ✅
T2      Update prod-A → COMPLETED                                                         prod-A: COMPLETED
T3      incrementSliceProductCount()
T4      ADD 1 → completedProducts = 1                                                     completedProducts: 1
T5                                               markProductCompleted(prod-A)
T6                                               Condition: status=PENDING? NO ❌
                                                 (status is COMPLETED)
T7                                               ConditionalCheckFailedException caught
                                                 Returns: false
T8                                               if(wasUpdated) → SKIPPED ✅
                                                 Counter NOT incremented ✅
T9                                               Log: "already completed - ignored"       completedProducts: 1 (still correct!)
──────  ───────────────────────────────────────  ───────────────────────────────────────  ─────────────────────────

Result: Duplicate callback safely ignored, counter remains accurate ✅
```

---

## Summary: How We Avoid Race Conditions

### 1. Product Updates: Conditional Write

- ✅ Use `ConditionExpression: '#status = :pending'`
- ✅ Atomic check-and-set in single operation
- ✅ Each product can only transition PENDING → COMPLETED once
- ✅ Duplicate callbacks fail condition check (idempotent)

**Implementation**: `DynamoDBUtil.markProductCompleted()` - Returns `boolean`

### 2. Counter Increments: ADD Operation

- ✅ Use DynamoDB `ADD completedProducts :inc`
- ✅ DynamoDB serializes concurrent ADDs internally
- ✅ No read-modify-write, no lost updates
- ✅ All increments counted accurately

**Implementation**: `DynamoDBUtil.incrementSliceProductCount()` - Uses atomic ADD

### 3. Slice Status: Double-Condition Check

- ✅ Use `ConditionExpression: 'completedProducts = totalProducts AND sliceStatus = :pending'`
- ✅ Only succeeds when truly complete AND not already marked
- ✅ Only ONE concurrent call succeeds
- ✅ Other calls fail gracefully (idempotent)

**Implementation**: `DynamoDBUtil.updateSliceStatusToCompleted()` - Returns `boolean`

---

## Key DynamoDB Features Used

### 1. Conditional Writes
- Check and update in single atomic operation
- Condition evaluated on server side
- No race window between check and update

### 2. ADD Operation
- Atomic numeric increment
- Multiple concurrent ADDs serialized by DynamoDB
- No lost updates possible

### 3. ReturnValues
- Get updated value in same request
- Strongly consistent read of just-written data
- No separate GET needed

### 4. ConditionalCheckFailedException
- Deterministic error for condition failures
- Distinguishable from other errors
- Enables idempotent behavior

---

## Visual Summary: Race-Free Flow

```
┌─────────────────────────────────────────────────────────────────────┐
│                    3 Concurrent Callbacks                           │
│         Callback A          Callback B          Callback C          │
└──────────┬──────────────────────┬──────────────────────┬────────────┘
           │                      │                      │
           ▼                      ▼                      ▼
    ┌──────────────┐      ┌──────────────┐      ┌──────────────┐
    │ Mark prod-A  │      │ Mark prod-B  │      │ Mark prod-C  │
    │  COMPLETED   │      │  COMPLETED   │      │  COMPLETED   │
    │              │      │              │      │              │
    │ Conditional  │      │ Conditional  │      │ Conditional  │
    │ Write ✅     │      │ Write ✅     │      │ Write ✅     │
    └──────┬───────┘      └──────┬───────┘      └──────┬───────┘
           │                      │                      │
           ▼                      ▼                      ▼
    ┌──────────────────────────────────────────────────────────┐
    │         DynamoDB Atomic Counter (Serialized)             │
    │                                                            │
    │   ADD 1  →  0 + 1 = 1  ✅                                │
    │   ADD 1  →  1 + 1 = 2  ✅                                │
    │   ADD 1  →  2 + 1 = 3  ✅                                │
    │                                                            │
    │   Final: completedProducts = 3 ✅                        │
    └──────────────────────────┬───────────────────────────────┘
                               │
                               ▼
                        ┌─────────────┐
                        │  3 === 3 ?  │
                        │     YES     │
                        └──────┬──────┘
                               │
                               ▼
                    ┌──────────────────────┐
                    │  Update Slice Status │
                    │    to COMPLETED      │
                    │                      │
                    │   Conditional Write  │
                    │   (only 1 succeeds)  │
                    └──────────────────────┘
```

---

## Files to Reference

1. **Implementation**: `src/common/utils/dynamodb.util.ts`
   - `markProductCompleted()` - Lines 333-382
   - `incrementSliceProductCount()` - Lines 389-439
   - `updateSliceStatusToCompleted()` - Lines 445-483

2. **Service Layer**: `src/modules/dynamodb/dynamodb.service.ts`
   - `updateProductStatus()` - Lines 83-133

3. **Detailed Explanation**: `RACE_CONDITION_SOLUTION.md`

4. **Usage Guide**: `src/common/utils/DYNAMODB_UTIL_GUIDE.md`

---

## Key Takeaway

**No locks, no distributed transactions, no application-level coordination needed!**

DynamoDB's native atomic operations (conditional writes, ADD operation, ReturnValues) handle everything automatically. The secret is:

1. **Never read-modify-write** for counters
2. **Always use conditional writes** for state transitions
3. **Let DynamoDB serialize** concurrent operations
4. **Handle condition failures** gracefully for idempotency

This approach scales naturally with DynamoDB's throughput and requires no additional infrastructure. 🎯
