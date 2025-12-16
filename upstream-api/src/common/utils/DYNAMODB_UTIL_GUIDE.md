# DynamoDB Utility Class Guide

## Overview

The `DynamoDBUtil` class provides reusable, tested methods for common DynamoDB operations. It abstracts away the complexity of DynamoDB SDK calls and provides business-logic helpers specific to our transaction processing use case.

## Location

```
src/common/utils/dynamodb.util.ts
```

## Features

### 1. **CRUD Operations** - Generic database operations
### 2. **Business Logic Helpers** - Transaction/Slice/Product specific methods
### 3. **Query Helpers** - Common query patterns
### 4. **Utility Methods** - Parsing, validation, sanitization

---

## Usage Examples

### Import the Utility

```typescript
import { DynamoDBUtil } from '../../common/utils';
```

---

## CRUD Operations

### Put Item

```typescript
await DynamoDBUtil.putItem(
  this.docClient,
  this.tableName,
  {
    PK: 'TXN#123',
    SK: 'METADATA',
    transactionId: '123',
    status: 'PENDING',
  }
);
```

### Get Item

```typescript
const item = await DynamoDBUtil.getItem<TransactionMetadataRecord>(
  this.docClient,
  this.tableName,
  { PK: 'TXN#123', SK: 'METADATA' }
);
```

### Update Item

```typescript
await DynamoDBUtil.updateItem(
  this.docClient,
  this.tableName,
  { PK: 'TXN#123', SK: 'METADATA' },
  'SET #status = :status, updatedAt = :now',
  { '#status': 'status' },
  { ':status': 'COMPLETED', ':now': new Date().toISOString() }
);
```

### Query Items

```typescript
const products = await DynamoDBUtil.queryItems<ProductRecord>(
  this.docClient,
  this.tableName,
  'PK = :pk AND begins_with(SK, :sk)',
  { ':pk': 'TXN#123', ':sk': 'SLICE#slice-1#PRODUCT#' }
);
```

### Batch Write (up to 25 items)

```typescript
await DynamoDBUtil.batchWriteItems(
  this.docClient,
  this.tableName,
  [item1, item2, item3]
);
```

### Transactional Write (atomic)

```typescript
await DynamoDBUtil.transactWriteItems(
  this.docClient,
  this.tableName,
  [transactionMetadata, sliceRecord, ...productRecords]
);
```

---

## Business Logic Helpers

### Create Transaction Metadata

```typescript
const metadata = DynamoDBUtil.createTransactionMetadata(
  'txn-123',
  TransactionStatus.PENDING
);

await DynamoDBUtil.putItem(this.docClient, this.tableName, metadata);
```

### Create Slice Record

```typescript
const slice = DynamoDBUtil.createSliceRecord(
  'txn-123',
  'slice-1',
  3 // total products
);

await DynamoDBUtil.putItem(this.docClient, this.tableName, slice);
```

### Create Product Record

```typescript
const product = DynamoDBUtil.createProductRecord(
  'txn-123',
  'slice-1',
  'prod-A',
  's3://bucket/key.json'
);

await DynamoDBUtil.putItem(this.docClient, this.tableName, product);
```

### Mark Product as Completed (Idempotent & Atomic)

```typescript
// Returns true if updated, false if already completed
const wasUpdated = await DynamoDBUtil.markProductCompleted(
  this.docClient,
  this.tableName,
  'txn-123',
  'slice-1',
  'prod-A',
  'downstream-xyz',
  's3://output/key.json',
  2500 // processing duration in ms
);

if (wasUpdated) {
  console.log('Product marked as completed');
} else {
  console.log('Product was already completed - duplicate callback');
}
```

**Features:**
- ✅ Idempotent - duplicate calls return false instead of error
- ✅ Atomic - uses conditional write (status = PENDING)
- ✅ Race-safe - multiple concurrent callbacks handled correctly

### Increment Slice Product Count (Atomic Counter)

```typescript
// Atomically increments completedProducts counter
// Automatically marks slice COMPLETED when all products done
const { completedProducts, totalProducts } =
  await DynamoDBUtil.incrementSliceProductCount(
    this.docClient,
    this.tableName,
    'txn-123',
    'slice-1'
  );

console.log(`${completedProducts}/${totalProducts} products completed`);
```

**Features:**
- ✅ Atomic increment - uses DynamoDB ADD operation
- ✅ No race conditions - multiple concurrent increments work correctly
- ✅ Auto-completion - marks slice COMPLETED when counter reaches totalProducts
- ✅ Returns updated counts immediately

### Update Slice Status to Completed (Conditional)

```typescript
// Only updates if all products completed AND status is PENDING
const wasCompleted = await DynamoDBUtil.updateSliceStatusToCompleted(
  this.docClient,
  this.tableName,
  'txn-123',
  'slice-1',
  3 // totalProducts
);

if (wasCompleted) {
  console.log('Slice marked as COMPLETED');
} else {
  console.log('Slice not ready or already completed');
}
```

**Features:**
- ✅ Conditional - only succeeds if completedProducts = totalProducts
- ✅ Idempotent - safe to call multiple times
- ✅ Race-safe - only one concurrent call succeeds

### Update Slice Status (Legacy - Use incrementSliceProductCount Instead)

```typescript
// ⚠️ This method has race conditions with concurrent updates
// Use incrementSliceProductCount for production code
await DynamoDBUtil.updateSliceStatus(
  this.docClient,
  this.tableName,
  'txn-123',
  'slice-1',
  3, // completed products count
  SliceStatus.COMPLETED
);
```

### Update Transaction Status

```typescript
await DynamoDBUtil.updateTransactionStatus(
  this.docClient,
  this.tableName,
  'txn-123',
  TransactionStatus.COMPLETED
);
```

---

## Query Helpers

### Get All Transaction Items

```typescript
const items = await DynamoDBUtil.getTransactionItems(
  this.docClient,
  this.tableName,
  'txn-123'
);
// Returns: [metadata, slice, product1, product2, product3]
```

### Get All Products in a Slice

```typescript
const products = await DynamoDBUtil.getSliceProducts(
  this.docClient,
  this.tableName,
  'txn-123',
  'slice-1'
);
```

### Get Slices by Status (using GSI)

```typescript
const completedSlices = await DynamoDBUtil.getSlicesByStatus(
  this.docClient,
  this.tableName,
  'slice-1',
  SliceStatus.COMPLETED
);
```

### Count Completed Products

```typescript
const products = await DynamoDBUtil.getSliceProducts(...);
const completedCount = DynamoDBUtil.countCompletedProducts(products);
```

### Check if All Products Completed

```typescript
const products = await DynamoDBUtil.getSliceProducts(...);
const allCompleted = DynamoDBUtil.areAllProductsCompleted(products);

if (allCompleted) {
  await DynamoDBUtil.updateSliceStatus(..., SliceStatus.COMPLETED);
}
```

---

## Utility Methods

### Generate TTL (Time To Live)

```typescript
const ttl = DynamoDBUtil.generateTTL(30); // 30 days from now
const item = {
  ...metadata,
  ttl, // DynamoDB will auto-delete after 30 days
};
```

### Parse IDs from Keys

```typescript
const transactionId = DynamoDBUtil.parseTransactionId('TXN#123');
// Returns: '123'

const sliceId = DynamoDBUtil.parseSliceId('SLICE#slice-1');
// Returns: 'slice-1'

const productId = DynamoDBUtil.parseProductId('SLICE#slice-1#PRODUCT#prod-A');
// Returns: 'prod-A'
```

### Validate Item

```typescript
const isValid = DynamoDBUtil.validateItem(
  item,
  ['PK', 'SK', 'transactionId']
);
```

### Sanitize Item (remove undefined values)

```typescript
const item = {
  PK: 'TXN#123',
  SK: 'METADATA',
  optional: undefined,
  status: 'PENDING',
};

const clean = DynamoDBUtil.sanitizeItem(item);
// Returns: { PK: 'TXN#123', SK: 'METADATA', status: 'PENDING' }
```

---

## Refactoring DynamoDB Service Example

### Before (in dynamodb.service.ts):

```typescript
async createTransaction(transactionId: string, sliceId: string, products: any[]) {
  const now = new Date().toISOString();
  const PK = DynamoDBKeyBuilder.transactionPK(transactionId);

  const transactionItems: any[] = [];

  // Manual creation of metadata
  const transactionMetadata: TransactionMetadataRecord = {
    PK,
    SK: DynamoDBKeyBuilder.transactionMetadataSK(),
    transactionId,
    status: TransactionStatus.PENDING,
    createdAt: now,
    updatedAt: now,
  };
  transactionItems.push({
    Put: { TableName: this.tableName, Item: transactionMetadata },
  });

  // ... more manual code ...
}
```

### After (using DynamoDBUtil):

```typescript
import { DynamoDBUtil } from '../../common/utils';

async createTransaction(transactionId: string, sliceId: string, products: any[]) {
  const items = [];

  // Create metadata using utility
  items.push(DynamoDBUtil.createTransactionMetadata(transactionId));

  // Create slice using utility
  items.push(DynamoDBUtil.createSliceRecord(transactionId, sliceId, products.length));

  // Create products using utility
  products.forEach(p => {
    items.push(DynamoDBUtil.createProductRecord(
      transactionId,
      sliceId,
      p.productId,
      p.payloadObject
    ));
  });

  // Atomic write using utility
  await DynamoDBUtil.transactWriteItems(this.docClient, this.tableName, items);
}
```

---

## Complete Workflow Example

### Creating a Transaction

```typescript
// 1. Create all records
const metadata = DynamoDBUtil.createTransactionMetadata('txn-123');
const slice = DynamoDBUtil.createSliceRecord('txn-123', 'slice-1', 3);
const product1 = DynamoDBUtil.createProductRecord('txn-123', 'slice-1', 'prod-A', 's3://...');
const product2 = DynamoDBUtil.createProductRecord('txn-123', 'slice-1', 'prod-B', 's3://...');
const product3 = DynamoDBUtil.createProductRecord('txn-123', 'slice-1', 'prod-C', 's3://...');

// 2. Write atomically
await DynamoDBUtil.transactWriteItems(
  docClient,
  tableName,
  [metadata, slice, product1, product2, product3]
);
```

### Processing a Callback (Race-Safe with Atomic Operations)

```typescript
// 1. Mark product as completed (idempotent)
const wasUpdated = await DynamoDBUtil.markProductCompleted(
  docClient,
  tableName,
  upstreamTxnId,
  sliceId,
  productId,
  downstreamTxnId,
  s3OutputKey,
  processingDuration
);

if (wasUpdated) {
  // 2. Atomically increment slice counter
  // This also checks and marks slice COMPLETED if all products done
  const { completedProducts, totalProducts } =
    await DynamoDBUtil.incrementSliceProductCount(
      docClient,
      tableName,
      upstreamTxnId,
      sliceId
    );

  console.log(`Progress: ${completedProducts}/${totalProducts}`);
  // Slice is automatically marked COMPLETED when counter reaches total
} else {
  console.log('Duplicate callback ignored (idempotent)');
}
```

**Why this approach is better:**
- ✅ No race conditions with concurrent callbacks
- ✅ Idempotent - duplicate callbacks safely ignored
- ✅ Atomic counter - no lost increments
- ✅ Automatic slice completion - no manual checking needed
- ✅ Fewer DynamoDB operations - better performance

### Processing a Callback (Legacy - Has Race Conditions)

```typescript
// ⚠️ This pattern has race conditions - DO NOT USE in production

// 1. Mark product as completed
await DynamoDBUtil.markProductCompleted(
  docClient,
  tableName,
  upstreamTxnId,
  sliceId,
  productId,
  downstreamTxnId,
  s3OutputKey,
  processingDuration
);

// 2. Get all products in slice (extra database read)
const products = await DynamoDBUtil.getSliceProducts(
  docClient,
  tableName,
  upstreamTxnId,
  sliceId
);

// 3. Check if all completed (non-atomic)
const completedCount = DynamoDBUtil.countCompletedProducts(products);
const allCompleted = DynamoDBUtil.areAllProductsCompleted(products);

// 4. Update slice if all done (race condition here!)
if (allCompleted) {
  await DynamoDBUtil.updateSliceStatus(
    docClient,
    tableName,
    upstreamTxnId,
    sliceId,
    completedCount,
    SliceStatus.COMPLETED
  );
}
```

**Problems with this approach:**
- ❌ Multiple callbacks can read stale data
- ❌ Race condition: count might be wrong if concurrent updates
- ❌ Extra database operations (getSliceProducts)
- ❌ Not idempotent for duplicate callbacks
- ❌ Slice might never reach COMPLETED status due to race

---

## Benefits of Using DynamoDBUtil

### ✅ **Reusability**
- Write once, use everywhere
- Consistent patterns across services

### ✅ **Testability**
- Easy to mock static methods
- Unit test utility methods independently

### ✅ **Maintainability**
- Single source of truth
- Change once, affects all usages

### ✅ **Type Safety**
- Generic methods with TypeScript types
- Compile-time error checking

### ✅ **Error Handling**
- Centralized error logging
- Consistent error messages

### ✅ **Documentation**
- Self-documenting method names
- Clear parameter types

---

## Future Enhancements

### 1. **Pagination Support**
```typescript
static async queryItemsWithPagination(...)
```

### 2. **Conditional Updates**
```typescript
static async conditionalUpdate(condition: string, ...)
```

### 3. **Bulk Operations**
```typescript
static async bulkDelete(keys: any[])
```

### 4. **Caching Layer**
```typescript
static async getCachedItem(...)
```

### 5. **Metrics & Monitoring**
```typescript
static recordMetric(operation: string, duration: number)
```

---

## Testing the Utility

```typescript
import { DynamoDBUtil } from './dynamodb.util';

describe('DynamoDBUtil', () => {
  describe('createTransactionMetadata', () => {
    it('should create valid metadata record', () => {
      const metadata = DynamoDBUtil.createTransactionMetadata('txn-123');

      expect(metadata.PK).toBe('TXN#txn-123');
      expect(metadata.SK).toBe('METADATA');
      expect(metadata.transactionId).toBe('txn-123');
      expect(metadata.status).toBe(TransactionStatus.PENDING);
    });
  });

  describe('countCompletedProducts', () => {
    it('should count completed products correctly', () => {
      const products = [
        { status: ProductStatus.COMPLETED } as ProductRecord,
        { status: ProductStatus.PENDING } as ProductRecord,
        { status: ProductStatus.COMPLETED } as ProductRecord,
      ];

      const count = DynamoDBUtil.countCompletedProducts(products);
      expect(count).toBe(2);
    });
  });
});
```

---

## Best Practices

1. **Always use the utility for DynamoDB operations** instead of direct SDK calls
2. **Prefer transactional writes** for multi-item operations
3. **Use typed generics** when querying for type safety
4. **Add TTL** to records that should auto-expire
5. **Validate items** before writing to DynamoDB
6. **Sanitize items** to remove undefined values
7. **Log operations** at debug level for troubleshooting

---

## Migration Guide

To migrate existing DynamoDB service code to use the utility:

1. Import `DynamoDBUtil` from `../../common/utils`
2. Replace manual record creation with `create*` methods
3. Replace direct SDK calls with utility methods
4. Remove duplicate code
5. Update tests to use utility methods

The utility class is backward compatible and can be adopted incrementally!
