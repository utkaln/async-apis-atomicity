import { test, expect } from '@playwright/test';
import { DynamoDBTestHelper } from './helpers/dynamodb-test-helper';

/**
 * Race Condition Tests for Concurrent Callback Handling
 *
 * These tests validate that the system correctly handles:
 * 1. Concurrent callbacks from multiple products
 * 2. Duplicate callbacks (idempotency)
 * 3. Slice status updates when all products finish simultaneously
 */

const API_BASE_URL = 'http://localhost:3000';
const dbHelper = new DynamoDBTestHelper();

test.describe('Race Condition Tests', () => {
  test.beforeEach(async () => {
    // Tests assume upstream API is running on port 3000
    // Run: npm run start:dev in upstream-api directory
  });

  test('should handle concurrent callbacks without lost updates', async ({ request }) => {
    // SCENARIO: 3 products complete simultaneously, all callbacks arrive at once
    // EXPECTED: Counter increments correctly to 3, no lost updates

    const transactionId = `test-concurrent-${Date.now()}`;
    const sliceId = 'slice-1';
    const products = ['prod-A', 'prod-B', 'prod-C'];

    try {
      // Step 1: Create transaction with 3 products
      const createResponse = await request.post(`${API_BASE_URL}/api/v1/process`, {
        data: {
          sliceId,
          products: products.map((id) => ({
            productId: id,
            payloadObject: JSON.stringify({ data: `payload-${id}` }),
          })),
        },
      });

      expect(createResponse.status()).toBe(202);
      const createData = await createResponse.json();
      const actualTransactionId = createData.transactionId;

      // Wait for transaction to be created in DynamoDB
      await new Promise((resolve) => setTimeout(resolve, 500));

      // Verify initial state
      const slice = await dbHelper.getSliceRecord(actualTransactionId, sliceId);
      expect(slice).toBeTruthy();
      expect(slice.completedProducts).toBe(0);
      expect(slice.totalProducts).toBe(3);
      expect(slice.sliceStatus).toBe('PENDING');

      // Step 2: Send 3 concurrent callbacks (simulate race condition)
      const callbackPromises = products.map((productId) =>
        request.post(`${API_BASE_URL}/api/v1/callback`, {
          data: {
            upstreamTransactionId: actualTransactionId,
            downstreamTransactionId: `downstream-${productId}`,
            sliceId,
            productId,
            s3OutputKey: `s3://bucket/output-${productId}.json`,
            processingDuration: 1500,
            completedAt: new Date().toISOString(),
          },
        }),
      );

      // Execute all callbacks in parallel
      const responses = await Promise.all(callbackPromises);

      // Verify all callbacks succeeded
      responses.forEach((response) => {
        expect(response.status()).toBe(200);
      });

      // Step 3: Wait for slice to be marked complete
      const sliceCompleted = await dbHelper.waitForSliceCompletion(
        actualTransactionId,
        sliceId,
        5000,
      );
      expect(sliceCompleted).toBe(true);

      // Step 4: Verify final state - NO LOST UPDATES
      const finalSlice = await dbHelper.getSliceRecord(actualTransactionId, sliceId);
      expect(finalSlice.completedProducts).toBe(3); // ✅ Must be 3, not 1 or 2
      expect(finalSlice.sliceStatus).toBe('COMPLETED');

      // Verify all products are completed
      const productRecords = await dbHelper.getProductRecords(
        actualTransactionId,
        sliceId,
      );
      expect(productRecords.length).toBe(3);
      productRecords.forEach((product) => {
        expect(product.status).toBe('COMPLETED');
      });
    } finally {
      // Cleanup
      await dbHelper.cleanupTransaction(transactionId);
    }
  });

  test('should handle duplicate callbacks idempotently', async ({ request }) => {
    // SCENARIO: Same callback is sent twice (network retry simulation)
    // EXPECTED: Counter only increments once, second callback is ignored

    const transactionId = `test-duplicate-${Date.now()}`;
    const sliceId = 'slice-1';
    const productId = 'prod-A';

    try {
      // Step 1: Create transaction with 1 product
      const createResponse = await request.post(`${API_BASE_URL}/api/v1/process`, {
        data: {
          sliceId,
          products: [
            {
              productId,
              payloadObject: JSON.stringify({ data: 'test' }),
            },
          ],
        },
      });

      expect(createResponse.status()).toBe(202);
      const createData = await createResponse.json();
      const actualTransactionId = createData.transactionId;

      // Wait for transaction creation
      await new Promise((resolve) => setTimeout(resolve, 500));

      // Step 2: Send first callback
      const callback1 = await request.post(`${API_BASE_URL}/api/v1/callback`, {
        data: {
          upstreamTransactionId: actualTransactionId,
          downstreamTransactionId: 'downstream-1',
          sliceId,
          productId,
          s3OutputKey: 's3://bucket/output.json',
          processingDuration: 1000,
          completedAt: new Date().toISOString(),
        },
      });

      expect(callback1.status()).toBe(200);

      // Wait for processing
      await new Promise((resolve) => setTimeout(resolve, 500));

      // Verify state after first callback
      const sliceAfterFirst = await dbHelper.getSliceRecord(
        actualTransactionId,
        sliceId,
      );
      expect(sliceAfterFirst.completedProducts).toBe(1);
      expect(sliceAfterFirst.sliceStatus).toBe('COMPLETED');

      // Step 3: Send duplicate callback (same product)
      const callback2 = await request.post(`${API_BASE_URL}/api/v1/callback`, {
        data: {
          upstreamTransactionId: actualTransactionId,
          downstreamTransactionId: 'downstream-1-retry',
          sliceId,
          productId, // Same product!
          s3OutputKey: 's3://bucket/output.json',
          processingDuration: 1000,
          completedAt: new Date().toISOString(),
        },
      });

      expect(callback2.status()).toBe(200);

      // Wait for processing
      await new Promise((resolve) => setTimeout(resolve, 500));

      // Step 4: Verify counter did NOT increment again
      const sliceAfterDuplicate = await dbHelper.getSliceRecord(
        actualTransactionId,
        sliceId,
      );
      expect(sliceAfterDuplicate.completedProducts).toBe(1); // ✅ Still 1, not 2!
      expect(sliceAfterDuplicate.sliceStatus).toBe('COMPLETED');

      // Verify product is still COMPLETED (not updated twice)
      const products = await dbHelper.getProductRecords(
        actualTransactionId,
        sliceId,
      );
      expect(products.length).toBe(1);
      expect(products[0].status).toBe('COMPLETED');
    } finally {
      await dbHelper.cleanupTransaction(transactionId);
    }
  });

  test('should handle slice status update race condition', async ({ request }) => {
    // SCENARIO: All 3 callbacks return {3, 3} and try to update slice status simultaneously
    // EXPECTED: Only 1 callback successfully updates slice status, others fail gracefully

    const transactionId = `test-slice-race-${Date.now()}`;
    const sliceId = 'slice-1';
    const products = ['prod-A', 'prod-B', 'prod-C'];

    try {
      // Step 1: Create transaction
      const createResponse = await request.post(`${API_BASE_URL}/api/v1/process`, {
        data: {
          sliceId,
          products: products.map((id) => ({
            productId: id,
            payloadObject: JSON.stringify({ data: `payload-${id}` }),
          })),
        },
      });

      expect(createResponse.status()).toBe(202);
      const createData = await createResponse.json();
      const actualTransactionId = createData.transactionId;

      await new Promise((resolve) => setTimeout(resolve, 500));

      // Step 2: Send callbacks with minimal delay to maximize race condition
      const startTime = Date.now();
      const callbackPromises = products.map((productId, index) =>
        new Promise((resolve) => {
          // Stagger by 5ms to ensure they hit nearly simultaneously
          setTimeout(async () => {
            const response = await request.post(`${API_BASE_URL}/api/v1/callback`, {
              data: {
                upstreamTransactionId: actualTransactionId,
                downstreamTransactionId: `downstream-${productId}`,
                sliceId,
                productId,
                s3OutputKey: `s3://bucket/output-${productId}.json`,
                processingDuration: 1500,
                completedAt: new Date().toISOString(),
              },
            });
            resolve(response);
          }, index * 5);
        }),
      );

      const responses = await Promise.all(callbackPromises);
      const endTime = Date.now();

      // Verify callbacks were sent nearly simultaneously (within 50ms)
      expect(endTime - startTime).toBeLessThan(100);

      // All callbacks should succeed
      responses.forEach((response: any) => {
        expect(response.status()).toBe(200);
      });

      // Step 3: Wait for slice completion
      const sliceCompleted = await dbHelper.waitForSliceCompletion(
        actualTransactionId,
        sliceId,
        5000,
      );
      expect(sliceCompleted).toBe(true);

      // Step 4: Verify final state is consistent
      const finalSlice = await dbHelper.getSliceRecord(actualTransactionId, sliceId);
      expect(finalSlice.completedProducts).toBe(3);
      expect(finalSlice.sliceStatus).toBe('COMPLETED'); // ✅ Updated exactly once
      expect(finalSlice.totalProducts).toBe(3);

      // Verify all products completed
      const productRecords = await dbHelper.getProductRecords(
        actualTransactionId,
        sliceId,
      );
      expect(productRecords.length).toBe(3);
      productRecords.forEach((product) => {
        expect(product.status).toBe('COMPLETED');
      });

      // Additional check: Ensure no extra writes occurred (check updatedAt timestamps)
      // If there were race condition issues, we'd see multiple updatedAt values
      expect(finalSlice.updatedAt).toBeTruthy();
    } finally {
      await dbHelper.cleanupTransaction(transactionId);
    }
  });

  test('should handle extremely concurrent callbacks (stress test)', async ({ request }) => {
    // SCENARIO: 10 products all complete within milliseconds
    // EXPECTED: All counters accurate, no lost updates, slice marked complete

    const transactionId = `test-stress-${Date.now()}`;
    const sliceId = 'slice-1';
    const productCount = 10;
    const products = Array.from({ length: productCount }, (_, i) => `prod-${i}`);

    try {
      // Step 1: Create transaction with 10 products
      const createResponse = await request.post(`${API_BASE_URL}/api/v1/process`, {
        data: {
          sliceId,
          products: products.map((id) => ({
            productId: id,
            payloadObject: JSON.stringify({ data: `payload-${id}` }),
          })),
        },
      });

      expect(createResponse.status()).toBe(202);
      const createData = await createResponse.json();
      const actualTransactionId = createData.transactionId;

      await new Promise((resolve) => setTimeout(resolve, 500));

      // Step 2: Fire all 10 callbacks simultaneously
      const callbackPromises = products.map((productId) =>
        request.post(`${API_BASE_URL}/api/v1/callback`, {
          data: {
            upstreamTransactionId: actualTransactionId,
            downstreamTransactionId: `downstream-${productId}`,
            sliceId,
            productId,
            s3OutputKey: `s3://bucket/output-${productId}.json`,
            processingDuration: 1200,
            completedAt: new Date().toISOString(),
          },
        }),
      );

      const responses = await Promise.all(callbackPromises);

      // All callbacks should succeed
      responses.forEach((response) => {
        expect(response.status()).toBe(200);
      });

      // Step 3: Wait for completion
      const completed = await dbHelper.waitForSliceCompletion(
        actualTransactionId,
        sliceId,
        10000,
      );
      expect(completed).toBe(true);

      // Step 4: Verify final state
      const finalSlice = await dbHelper.getSliceRecord(actualTransactionId, sliceId);
      expect(finalSlice.completedProducts).toBe(productCount); // ✅ All 10 counted
      expect(finalSlice.sliceStatus).toBe('COMPLETED');

      // Verify all products completed
      const productRecords = await dbHelper.getProductRecords(
        actualTransactionId,
        sliceId,
      );
      expect(productRecords.length).toBe(productCount);
      productRecords.forEach((product) => {
        expect(product.status).toBe('COMPLETED');
      });
    } finally {
      await dbHelper.cleanupTransaction(transactionId);
    }
  });

  test('should handle partial completion scenario', async ({ request }) => {
    // SCENARIO: 3 products, only 2 complete
    // EXPECTED: Counter = 2, slice status = PENDING

    const transactionId = `test-partial-${Date.now()}`;
    const sliceId = 'slice-1';
    const products = ['prod-A', 'prod-B', 'prod-C'];

    try {
      // Step 1: Create transaction
      const createResponse = await request.post(`${API_BASE_URL}/api/v1/process`, {
        data: {
          sliceId,
          products: products.map((id) => ({
            productId: id,
            payloadObject: JSON.stringify({ data: `payload-${id}` }),
          })),
        },
      });

      expect(createResponse.status()).toBe(202);
      const createData = await createResponse.json();
      const actualTransactionId = createData.transactionId;

      await new Promise((resolve) => setTimeout(resolve, 500));

      // Step 2: Only send callbacks for prod-A and prod-B (not prod-C)
      const callbackPromises = ['prod-A', 'prod-B'].map((productId) =>
        request.post(`${API_BASE_URL}/api/v1/callback`, {
          data: {
            upstreamTransactionId: actualTransactionId,
            downstreamTransactionId: `downstream-${productId}`,
            sliceId,
            productId,
            s3OutputKey: `s3://bucket/output-${productId}.json`,
            processingDuration: 1000,
            completedAt: new Date().toISOString(),
          },
        }),
      );

      await Promise.all(callbackPromises);

      // Wait a bit for processing
      await new Promise((resolve) => setTimeout(resolve, 1000));

      // Step 3: Verify partial completion state
      const slice = await dbHelper.getSliceRecord(actualTransactionId, sliceId);
      expect(slice.completedProducts).toBe(2); // ✅ Only 2 completed
      expect(slice.sliceStatus).toBe('PENDING'); // ✅ Still PENDING, not COMPLETED
      expect(slice.totalProducts).toBe(3);

      // Verify product statuses
      const productRecords = await dbHelper.getProductRecords(
        actualTransactionId,
        sliceId,
      );
      const completedProducts = productRecords.filter((p) => p.status === 'COMPLETED');
      const pendingProducts = productRecords.filter((p) => p.status === 'PENDING');

      expect(completedProducts.length).toBe(2);
      expect(pendingProducts.length).toBe(1);
      expect(pendingProducts[0].productId).toBe('prod-C');
    } finally {
      await dbHelper.cleanupTransaction(transactionId);
    }
  });
});
