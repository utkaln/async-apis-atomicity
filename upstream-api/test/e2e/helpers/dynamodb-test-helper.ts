import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  QueryCommand,
  DeleteCommand,
} from '@aws-sdk/lib-dynamodb';

export class DynamoDBTestHelper {
  private docClient: DynamoDBDocumentClient;
  private tableName: string;

  constructor(
    tableName: string = process.env.DYNAMODB_TABLE_NAME || 'test-async-transactions-CHANGE-ME'
  ) {
    const client = new DynamoDBClient({
      region: process.env.AWS_REGION || 'us-east-1',
      ...(process.env.DYNAMODB_ENDPOINT && {
        endpoint: process.env.DYNAMODB_ENDPOINT,
      }),
    });

    this.docClient = DynamoDBDocumentClient.from(client, {
      marshallOptions: {
        removeUndefinedValues: true,
        convertClassInstanceToMap: true,
      },
    });

    this.tableName = tableName;
  }

  /**
   * Get all items for a transaction
   */
  async getTransactionItems(transactionId: string): Promise<any[]> {
    const result = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: 'PK = :pk',
        ExpressionAttributeValues: {
          ':pk': `TXN#${transactionId}`,
        },
      }),
    );

    return result.Items || [];
  }

  /**
   * Get transaction metadata
   */
  async getTransactionMetadata(transactionId: string): Promise<any> {
    const items = await this.getTransactionItems(transactionId);
    return items.find((item) => item.SK === 'METADATA');
  }

  /**
   * Get slice record
   */
  async getSliceRecord(transactionId: string, sliceId: string): Promise<any> {
    const items = await this.getTransactionItems(transactionId);
    return items.find((item) => item.SK === `SLICE#${sliceId}`);
  }

  /**
   * Get all product records for a slice
   */
  async getProductRecords(
    transactionId: string,
    sliceId: string,
  ): Promise<any[]> {
    const items = await this.getTransactionItems(transactionId);
    return items.filter((item) =>
      item.SK.startsWith(`SLICE#${sliceId}#PRODUCT#`),
    );
  }

  /**
   * Clean up a transaction (delete all items)
   */
  async cleanupTransaction(transactionId: string): Promise<void> {
    const items = await this.getTransactionItems(transactionId);

    for (const item of items) {
      await this.docClient.send(
        new DeleteCommand({
          TableName: this.tableName,
          Key: {
            PK: item.PK,
            SK: item.SK,
          },
        }),
      );
    }
  }

  /**
   * Wait for a condition with timeout
   */
  async waitForCondition(
    condition: () => Promise<boolean>,
    timeout: number = 10000,
    interval: number = 100,
  ): Promise<boolean> {
    const startTime = Date.now();

    while (Date.now() - startTime < timeout) {
      if (await condition()) {
        return true;
      }
      await new Promise((resolve) => setTimeout(resolve, interval));
    }

    return false;
  }

  /**
   * Wait for slice to be completed
   */
  async waitForSliceCompletion(
    transactionId: string,
    sliceId: string,
    timeout: number = 10000,
  ): Promise<boolean> {
    return this.waitForCondition(async () => {
      const slice = await this.getSliceRecord(transactionId, sliceId);
      return slice?.sliceStatus === 'COMPLETED';
    }, timeout);
  }

  /**
   * Wait for all products to be completed
   */
  async waitForAllProductsCompleted(
    transactionId: string,
    sliceId: string,
    expectedCount: number,
    timeout: number = 10000,
  ): Promise<boolean> {
    return this.waitForCondition(async () => {
      const products = await this.getProductRecords(transactionId, sliceId);
      return products.every((p) => p.status === 'COMPLETED') && products.length === expectedCount;
    }, timeout);
  }
}
