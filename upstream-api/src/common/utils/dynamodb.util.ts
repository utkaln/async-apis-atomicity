import { Logger } from '@nestjs/common';
import {
  DynamoDBDocumentClient,
  PutCommand,
  GetCommand,
  UpdateCommand,
  QueryCommand,
  DeleteCommand,
  BatchWriteCommand,
  TransactWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import {
  DynamoDBKeyBuilder,
  TransactionMetadataRecord,
  SliceRecord,
  ProductRecord,
} from '../interfaces';
import {
  TransactionStatus,
  SliceStatus,
  ProductStatus,
} from '../enums';

/**
 * DynamoDB Utility Class
 * Provides reusable methods for common DynamoDB operations
 */
export class DynamoDBUtil {
  private static logger = new Logger('DynamoDBUtil');

  // ==================== CRUD Operations ====================

  /**
   * Put a single item into DynamoDB
   */
  static async putItem(
    docClient: DynamoDBDocumentClient,
    tableName: string,
    item: any,
  ): Promise<void> {
    try {
      await docClient.send(
        new PutCommand({
          TableName: tableName,
          Item: item,
        }),
      );
      this.logger.debug(`Item inserted: ${JSON.stringify(item)}`);
    } catch (error) {
      this.logger.error('Failed to put item', error.stack || error.message);
      throw error;
    }
  }

  /**
   * Get a single item from DynamoDB by key
   */
  static async getItem<T = any>(
    docClient: DynamoDBDocumentClient,
    tableName: string,
    key: { PK: string; SK: string },
  ): Promise<T | null> {
    try {
      const result = await docClient.send(
        new GetCommand({
          TableName: tableName,
          Key: key,
        }),
      );
      return (result.Item as T) || null;
    } catch (error) {
      this.logger.error('Failed to get item', error.stack || error.message);
      throw error;
    }
  }

  /**
   * Update item with expression
   */
  static async updateItem(
    docClient: DynamoDBDocumentClient,
    tableName: string,
    key: { PK: string; SK: string },
    updateExpression: string,
    expressionAttributeNames?: Record<string, string>,
    expressionAttributeValues?: Record<string, any>,
  ): Promise<void> {
    try {
      await docClient.send(
        new UpdateCommand({
          TableName: tableName,
          Key: key,
          UpdateExpression: updateExpression,
          ExpressionAttributeNames: expressionAttributeNames,
          ExpressionAttributeValues: expressionAttributeValues,
        }),
      );
      this.logger.debug(`Item updated: ${JSON.stringify(key)}`);
    } catch (error) {
      this.logger.error('Failed to update item', error.stack || error.message);
      throw error;
    }
  }

  /**
   * Delete a single item
   */
  static async deleteItem(
    docClient: DynamoDBDocumentClient,
    tableName: string,
    key: { PK: string; SK: string },
  ): Promise<void> {
    try {
      await docClient.send(
        new DeleteCommand({
          TableName: tableName,
          Key: key,
        }),
      );
      this.logger.debug(`Item deleted: ${JSON.stringify(key)}`);
    } catch (error) {
      this.logger.error('Failed to delete item', error.stack || error.message);
      throw error;
    }
  }

  /**
   * Query items with key condition
   */
  static async queryItems<T = any>(
    docClient: DynamoDBDocumentClient,
    tableName: string,
    keyConditionExpression: string,
    expressionAttributeValues: Record<string, any>,
    expressionAttributeNames?: Record<string, string>,
    indexName?: string,
  ): Promise<T[]> {
    try {
      const result = await docClient.send(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: keyConditionExpression,
          ExpressionAttributeValues: expressionAttributeValues,
          ExpressionAttributeNames: expressionAttributeNames,
          IndexName: indexName,
        }),
      );
      return (result.Items as T[]) || [];
    } catch (error) {
      this.logger.error('Failed to query items', error.stack || error.message);
      throw error;
    }
  }

  /**
   * Batch write items (up to 25 items)
   */
  static async batchWriteItems(
    docClient: DynamoDBDocumentClient,
    tableName: string,
    items: any[],
  ): Promise<void> {
    if (items.length === 0) return;
    if (items.length > 25) {
      throw new Error('Batch write supports maximum 25 items');
    }

    try {
      await docClient.send(
        new BatchWriteCommand({
          RequestItems: {
            [tableName]: items.map((item) => ({
              PutRequest: { Item: item },
            })),
          },
        }),
      );
      this.logger.debug(`Batch wrote ${items.length} items`);
    } catch (error) {
      this.logger.error(
        'Failed to batch write items',
        error.stack || error.message,
      );
      throw error;
    }
  }

  /**
   * Transactional write (atomic - all or nothing)
   */
  static async transactWriteItems(
    docClient: DynamoDBDocumentClient,
    tableName: string,
    items: any[],
  ): Promise<void> {
    if (items.length === 0) return;
    if (items.length > 100) {
      throw new Error('Transaction supports maximum 100 items');
    }

    try {
      await docClient.send(
        new TransactWriteCommand({
          TransactItems: items.map((item) => ({
            Put: {
              TableName: tableName,
              Item: item,
            },
          })),
        }),
      );
      this.logger.debug(`Transaction wrote ${items.length} items`);
    } catch (error) {
      this.logger.error(
        'Failed to transact write items',
        error.stack || error.message,
      );
      throw error;
    }
  }

  // ==================== Business Logic Helpers ====================

  /**
   * Create transaction metadata record
   */
  static createTransactionMetadata(
    transactionId: string,
    status: TransactionStatus = TransactionStatus.PENDING,
  ): TransactionMetadataRecord {
    const now = new Date().toISOString();
    return {
      PK: DynamoDBKeyBuilder.transactionPK(transactionId),
      SK: DynamoDBKeyBuilder.transactionMetadataSK(),
      transactionId,
      status,
      createdAt: now,
      updatedAt: now,
    };
  }

  /**
   * Create slice record
   */
  static createSliceRecord(
    transactionId: string,
    sliceId: string,
    totalProducts: number,
    status: SliceStatus = SliceStatus.PENDING,
  ): SliceRecord {
    const now = new Date().toISOString();
    return {
      PK: DynamoDBKeyBuilder.transactionPK(transactionId),
      SK: DynamoDBKeyBuilder.sliceSK(sliceId),
      sliceId,
      sliceStatus: status,
      totalProducts,
      completedProducts: 0,
      createdAt: now,
      updatedAt: now,
    };
  }

  /**
   * Create product record
   */
  static createProductRecord(
    transactionId: string,
    sliceId: string,
    productId: string,
    payloadObject: string,
    status: ProductStatus = ProductStatus.PENDING,
  ): ProductRecord {
    const now = new Date().toISOString();
    return {
      PK: DynamoDBKeyBuilder.transactionPK(transactionId),
      SK: DynamoDBKeyBuilder.productSK(sliceId, productId),
      productId,
      sliceId,
      status,
      payloadObject,
      downstreamTransactionId: null,
      s3OutputKey: null,
      processingDuration: null,
      createdAt: now,
      updatedAt: now,
      completedAt: null,
    };
  }

  /**
   * Get all items for a transaction
   */
  static async getTransactionItems(
    docClient: DynamoDBDocumentClient,
    tableName: string,
    transactionId: string,
  ): Promise<any[]> {
    const PK = DynamoDBKeyBuilder.transactionPK(transactionId);
    return this.queryItems(
      docClient,
      tableName,
      'PK = :pk',
      { ':pk': PK },
    );
  }

  /**
   * Get all products for a slice
   */
  static async getSliceProducts(
    docClient: DynamoDBDocumentClient,
    tableName: string,
    transactionId: string,
    sliceId: string,
  ): Promise<ProductRecord[]> {
    const PK = DynamoDBKeyBuilder.transactionPK(transactionId);
    const skPrefix = `SLICE#${sliceId}#PRODUCT#`;

    return this.queryItems<ProductRecord>(
      docClient,
      tableName,
      'PK = :pk AND begins_with(SK, :skPrefix)',
      { ':pk': PK, ':skPrefix': skPrefix },
    );
  }

  /**
   * Update product to completed status with idempotency
   * Uses conditional update to ensure idempotency and prevent duplicate processing
   * Returns true if update succeeded, false if product was already completed
   */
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
          ConditionExpression: '#status = :pending', // Only update if status is PENDING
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
      this.logger.debug(`Product ${productId} marked as COMPLETED`);
      return true; // Successfully updated
    } catch (error) {
      if (error.name === 'ConditionalCheckFailedException') {
        // Product was already completed - this is idempotent behavior
        this.logger.log(
          `Product ${productId} already completed - idempotent request`,
        );
        return false; // Already completed
      }
      throw error; // Re-throw other errors
    }
  }

  /**
   * Atomically increment completed product count and update slice status
   * This method uses ADD operation for atomic counter increment
   * Returns the new completed count
   */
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
            'ADD completedProducts :inc SET updatedAt = :now',
          ExpressionAttributeValues: {
            ':inc': 1,
            ':now': now,
          },
          ReturnValues: 'ALL_NEW',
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
      this.logger.error(
        `Failed to increment slice product count`,
        error.stack || error.message,
      );
      throw error;
    }
  }

  /**
   * Update slice status to COMPLETED with conditional check
   * Only updates if completedProducts equals totalProducts
   */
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
            'completedProducts = totalProducts AND sliceStatus = :pending',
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

  /**
   * Update slice status and completed count (legacy method - prefer incrementSliceProductCount)
   */
  static async updateSliceStatus(
    docClient: DynamoDBDocumentClient,
    tableName: string,
    transactionId: string,
    sliceId: string,
    completedProducts: number,
    status: SliceStatus,
  ): Promise<void> {
    const now = new Date().toISOString();
    const key = {
      PK: DynamoDBKeyBuilder.transactionPK(transactionId),
      SK: DynamoDBKeyBuilder.sliceSK(sliceId),
    };

    await this.updateItem(
      docClient,
      tableName,
      key,
      'SET completedProducts = :completedCount, sliceStatus = :status, updatedAt = :now',
      undefined,
      {
        ':completedCount': completedProducts,
        ':status': status,
        ':now': now,
      },
    );
  }

  /**
   * Update transaction status
   */
  static async updateTransactionStatus(
    docClient: DynamoDBDocumentClient,
    tableName: string,
    transactionId: string,
    status: TransactionStatus,
  ): Promise<void> {
    const now = new Date().toISOString();
    const key = {
      PK: DynamoDBKeyBuilder.transactionPK(transactionId),
      SK: DynamoDBKeyBuilder.transactionMetadataSK(),
    };

    await this.updateItem(
      docClient,
      tableName,
      key,
      'SET #status = :status, updatedAt = :now',
      { '#status': 'status' },
      {
        ':status': status,
        ':now': now,
      },
    );
  }

  // ==================== Query Helpers ====================

  /**
   * Get slices by status using GSI
   */
  static async getSlicesByStatus(
    docClient: DynamoDBDocumentClient,
    tableName: string,
    sliceId: string,
    status: SliceStatus,
  ): Promise<SliceRecord[]> {
    return this.queryItems<SliceRecord>(
      docClient,
      tableName,
      'sliceId = :sliceId AND sliceStatus = :status',
      { ':sliceId': sliceId, ':status': status },
      undefined,
      'SliceStatusIndex',
    );
  }

  /**
   * Count completed products in a slice
   */
  static countCompletedProducts(products: ProductRecord[]): number {
    return products.filter((p) => p.status === ProductStatus.COMPLETED).length;
  }

  /**
   * Check if all products in slice are completed
   */
  static areAllProductsCompleted(products: ProductRecord[]): boolean {
    return products.every((p) => p.status === ProductStatus.COMPLETED);
  }

  // ==================== Utility Methods ====================

  /**
   * Generate TTL timestamp (for auto-deletion)
   * @param daysFromNow Number of days from now
   */
  static generateTTL(daysFromNow: number = 30): number {
    const now = Math.floor(Date.now() / 1000); // Unix timestamp
    const daysInSeconds = daysFromNow * 24 * 60 * 60;
    return now + daysInSeconds;
  }

  /**
   * Parse transaction ID from PK
   */
  static parseTransactionId(pk: string): string {
    return pk.replace('TXN#', '');
  }

  /**
   * Parse slice ID from SK
   */
  static parseSliceId(sk: string): string | null {
    const match = sk.match(/SLICE#([^#]+)/);
    return match ? match[1] : null;
  }

  /**
   * Parse product ID from SK
   */
  static parseProductId(sk: string): string | null {
    const match = sk.match(/PRODUCT#(.+)$/);
    return match ? match[1] : null;
  }

  /**
   * Validate DynamoDB item has required fields
   */
  static validateItem(item: any, requiredFields: string[]): boolean {
    return requiredFields.every((field) => item[field] !== undefined);
  }

  /**
   * Sanitize item for DynamoDB (remove undefined values)
   */
  static sanitizeItem(item: any): any {
    return Object.fromEntries(
      Object.entries(item).filter(([_, value]) => value !== undefined),
    );
  }
}
