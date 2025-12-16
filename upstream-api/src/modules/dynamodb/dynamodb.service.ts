import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { DynamoDBUtil } from '../../common/utils';

@Injectable()
export class DynamoDBService {
  private readonly logger = new Logger(DynamoDBService.name);
  private readonly docClient: DynamoDBDocumentClient;
  private readonly tableName: string;

  constructor(private readonly configService: ConfigService) {
    const client = new DynamoDBClient({
      region: this.configService.get('aws.region'),
      ...(this.configService.get('aws.dynamodbEndpoint') && {
        endpoint: this.configService.get('aws.dynamodbEndpoint'),
      }),
    });

    this.docClient = DynamoDBDocumentClient.from(client, {
      marshallOptions: {
        removeUndefinedValues: true,
        convertClassInstanceToMap: true,
      },
    });

    this.tableName = this.configService.get('aws.dynamodbTableName');

    if (!this.tableName) {
      throw new Error(
        'DYNAMODB_TABLE_NAME environment variable is required. ' +
        'Please set it in your .env file to prevent accidentally connecting to the wrong table.'
      );
    }
  }

  // ==================== CREATE INITIAL TRANSACTION ====================
  async createTransaction(
    transactionId: string,
    sliceId: string,
    products: Array<{ productId: string; payloadObject: string }>,
  ): Promise<void> {
    try {
      const items = [];

      // 1. Create transaction metadata using utility
      items.push(DynamoDBUtil.createTransactionMetadata(transactionId));

      // 2. Create slice record using utility
      items.push(
        DynamoDBUtil.createSliceRecord(transactionId, sliceId, products.length),
      );

      // 3. Create product records using utility
      products.forEach((p) => {
        items.push(
          DynamoDBUtil.createProductRecord(
            transactionId,
            sliceId,
            p.productId,
            p.payloadObject,
          ),
        );
      });

      // 4. Execute atomic transaction write
      await DynamoDBUtil.transactWriteItems(
        this.docClient,
        this.tableName,
        items,
      );

      this.logger.log(
        `Created transaction ${transactionId} with ${products.length} products`,
      );
    } catch (error) {
      this.logger.error(
        `Failed to create transaction ${transactionId}`,
        error.stack || error.message,
      );
      throw error;
    }
  }

  // ==================== UPDATE PRODUCT STATUS ====================
  async updateProductStatus(
    transactionId: string,
    sliceId: string,
    productId: string,
    downstreamTransactionId: string,
    s3OutputKey: string,
    processingDuration: number,
  ): Promise<void> {
    try {
      // Mark product as completed using idempotent update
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
        this.logger.log(
          `✅ Product ${productId} marked COMPLETED for transaction ${transactionId}`,
        );

        // Atomically increment slice completed count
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
      } else {
        this.logger.log(
          `⚠️  Product ${productId} already completed - idempotent callback ignored`,
        );
      }
    } catch (error) {
      this.logger.error(
        `Failed to update product ${productId}`,
        error.stack || error.message,
      );
      throw error;
    }
  }

  // ==================== GET TRANSACTION STATUS ====================
  async getTransactionStatus(transactionId: string): Promise<any> {
    try {
      // Get all transaction items using utility
      const items = await DynamoDBUtil.getTransactionItems(
        this.docClient,
        this.tableName,
        transactionId,
      );

      return items;
    } catch (error) {
      this.logger.error(
        `Failed to get transaction ${transactionId} status`,
        error.stack || error.message,
      );
      throw error;
    }
  }
}
