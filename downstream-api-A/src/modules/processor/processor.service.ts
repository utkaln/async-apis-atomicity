import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { v4 as uuidv4 } from 'uuid';
import { defer } from 'rxjs';
import { HttpClientService } from '../http-client/http-client.service';
import { ProcessRequestDto } from './dto/process-request.dto';

@Injectable()
export class ProcessorService {
  private readonly logger = new Logger(ProcessorService.name);

  constructor(
    private readonly httpClientService: HttpClientService,
    private readonly configService: ConfigService,
  ) {}

  asyncProcessTrx(dto: ProcessRequestDto): {
    transactionId: string;
    status: string;
    message: string;
  } {
    const downstreamTransactionId = uuidv4();

    this.logger.log(
      `Received processing request - Downstream TxnID: ${downstreamTransactionId}, Upstream TxnID: ${dto.transactionId}`,
    );
    this.logger.log(`Slice ID: ${dto.sliceId}, Products: ${dto.products.length}`);
    this.logger.log(
      `Products to process: ${dto.products.map((p) => p.productId).join(', ')}`,
    );

    // Start async processing using RxJS defer (fire and forget)
    defer(() => this.executeProcessingPipeline(downstreamTransactionId, dto))
      .subscribe({
        next: () => {
          this.logger.log(
            `Processing pipeline completed for: ${downstreamTransactionId}`,
          );
        },
        error: (error) => {
          this.logger.error(
            `Processing pipeline failed for: ${downstreamTransactionId}`,
            error.stack || error.message,
          );
        },
      });

    // Return 202 immediately
    return {
      transactionId: downstreamTransactionId,
      status: 'PROCESSING',
      message: 'Request accepted for processing',
    };
  }

  private async executeProcessingPipeline(
    downstreamTransactionId: string,
    dto: ProcessRequestDto,
  ): Promise<void> {
    const startTime = Date.now();

    this.logger.log(
      `[PIPELINE START] Processing ${downstreamTransactionId}`,
    );

    try {
      // Step 1: Download Payload from S3
      this.logger.log(`[STEP 1/5] Downloading payloads from S3...`);
      const downloadedPayloads = await this.downloadPayloadsFromS3(
        downstreamTransactionId,
        dto.products,
      );

      // Step 2: Transform the Request
      this.logger.log(`[STEP 2/5] Transforming request data...`);
      const transformedData = await this.transformRequest(
        downstreamTransactionId,
        dto,
        downloadedPayloads,
      );

      // Step 3: Process the Request
      this.logger.log(`[STEP 3/5] Processing business logic...`);
      const processedResult = await this.processRequest(
        downstreamTransactionId,
        transformedData,
      );

      // Step 4: Upload Response to S3
      this.logger.log(`[STEP 4/5] Uploading response to S3...`);
      const s3OutputKey = await this.uploadResponseToS3(
        downstreamTransactionId,
        processedResult,
      );

      // Step 5: Pingback to Upstream API for each product
      this.logger.log(`[STEP 5/5] Sending pingbacks to Upstream API...`);
      await this.pingbackToUpstream(
        dto.transactionId,
        downstreamTransactionId,
        dto.sliceId,
        processedResult.products,
        s3OutputKey,
        Date.now() - startTime,
      );

      this.logger.log(
        `✅ [PIPELINE COMPLETE] ${downstreamTransactionId} (${Date.now() - startTime}ms)`,
      );
    } catch (error) {
      this.logger.error(
        `❌ Pipeline failed for ${downstreamTransactionId}`,
        error.stack || error.message,
      );
      throw error;
    }
  }

  // ==================== STEP 1: Download Payloads from S3 (STUBBED) ====================
  private async downloadPayloadsFromS3(
    downstreamTransactionId: string,
    products: any[],
  ): Promise<any[]> {
    this.logger.log(
      `   🔧 STUBBED: Downloading ${products.length} payloads from S3`,
    );

    // TODO: Implement actual S3 download logic
    // For each product:
    //   1. Use product.payloadObject as S3 key
    //   2. Download from S3 using s3Service.downloadFromInput(product.payloadObject)
    //   3. Parse JSON payload
    //   4. Return array of downloaded payloads

    const downloadedPayloads: any[] = [];

    for (const [index, product] of products.entries()) {
      this.logger.log(
        `      Downloading payload ${index + 1}/${products.length}: ${product.payloadObject}`,
      );

      // Simulate S3 download delay
      await this.sleep(200);

      // Stubbed payload data
      const payload = {
        productId: product.productId,
        s3Key: product.payloadObject,
        data: {
          // Stubbed data structure
          mockField1: `value-${product.productId}`,
          mockField2: Math.random() * 100,
          timestamp: new Date().toISOString(),
        },
      };

      downloadedPayloads.push(payload);
      this.logger.log(
        `      ✓ Downloaded: ${product.payloadObject}`,
      );
    }

    this.logger.log(`   ✓ Step 1 complete: Downloaded ${downloadedPayloads.length} payloads`);
    return downloadedPayloads;
  }

  // ==================== STEP 2: Transform Request (STUBBED) ====================
  private async transformRequest(
    downstreamTransactionId: string,
    dto: ProcessRequestDto,
    downloadedPayloads: any[],
  ): Promise<any> {
    this.logger.log(`   🔧 STUBBED: Transforming request data`);

    // TODO: Implement actual transformation logic
    // This is where you would:
    //   1. Combine the original request (dto) with downloaded payloads
    //   2. Apply any business rules for transformation
    //   3. Validate and normalize data
    //   4. Prepare data structure for processing

    // Simulate transformation time
    await this.sleep(500);

    const transformed = {
      transactionId: downstreamTransactionId,
      upstreamTransactionId: dto.transactionId,
      sliceId: dto.sliceId,
      products: downloadedPayloads.map((payload, index) => ({
        productId: payload.productId,
        originalData: payload.data,
        s3Key: payload.s3Key,
        // Add any transformed fields here
        transformedAt: new Date().toISOString(),
        index,
      })),
      metadata: {
        totalProducts: downloadedPayloads.length,
        transformedAt: new Date().toISOString(),
      },
    };

    this.logger.log(
      `   ✓ Step 2 complete: Transformed ${transformed.products.length} products`,
    );
    return transformed;
  }

  // ==================== STEP 3: Process Request (STUBBED) ====================
  private async processRequest(
    downstreamTransactionId: string,
    transformedData: any,
  ): Promise<any> {
    this.logger.log(
      `   🔧 STUBBED: Processing business logic for ${transformedData.products.length} products`,
    );

    // TODO: Implement actual business logic
    // This is where you would:
    //   1. Apply your core business rules
    //   2. Perform calculations, validations, enrichments
    //   3. Generate output for each product
    //   4. Aggregate results

    const processedProducts: any[] = [];

    for (const [index, product] of transformedData.products.entries()) {
      this.logger.log(
        `      Processing product ${index + 1}/${transformedData.products.length}: ${product.productId}`,
      );

      // Simulate processing time (1 second per product)
      await this.sleep(1000);

      // Stubbed processing result
      const processedProduct = {
        productId: product.productId,
        inputS3Key: product.s3Key,
        // Stubbed business logic output
        result: {
          status: 'SUCCESS',
          calculatedValue: Math.random() * 1000,
          processedFields: {
            field1: `processed-${product.productId}`,
            field2: product.originalData?.mockField2 || 0,
          },
        },
        processedAt: new Date().toISOString(),
      };

      processedProducts.push(processedProduct);
      this.logger.log(`      ✓ Processed: ${product.productId}`);
    }

    const result = {
      transactionId: downstreamTransactionId,
      upstreamTransactionId: transformedData.upstreamTransactionId,
      sliceId: transformedData.sliceId,
      products: processedProducts,
      summary: {
        totalProcessed: processedProducts.length,
        successCount: processedProducts.length,
        failureCount: 0,
      },
      processedAt: new Date().toISOString(),
    };

    this.logger.log(
      `   ✓ Step 3 complete: Processed ${result.products.length} products`,
    );
    return result;
  }

  // ==================== STEP 4: Upload Response to S3 (STUBBED) ====================
  private async uploadResponseToS3(
    downstreamTransactionId: string,
    processedResult: any,
  ): Promise<string> {
    this.logger.log(`   🔧 STUBBED: Uploading response to S3`);

    // TODO: Implement actual S3 upload logic
    // This is where you would:
    //   1. Generate S3 key (e.g., output/{downstreamTransactionId}/{timestamp}.json)
    //   2. Convert processedResult to JSON
    //   3. Upload to S3 using s3Service.uploadToOutput(key, jsonString)
    //   4. Return the S3 key

    // Simulate S3 upload delay
    await this.sleep(300);

    // Generate stubbed S3 output key
    const timestamp = Date.now();
    const s3OutputKey = `output/${downstreamTransactionId}/${timestamp}.json`;

    this.logger.log(`   ✓ Step 4 complete: Uploaded to ${s3OutputKey}`);
    return s3OutputKey;
  }

  // ==================== STEP 5: Pingback to Upstream ====================
  private async pingbackToUpstream(
    upstreamTransactionId: string,
    downstreamTransactionId: string,
    sliceId: string,
    products: any[],
    s3OutputKey: string,
    processingDuration: number,
  ): Promise<void> {
    this.logger.log(
      `   📤 Sending ${products.length} pingbacks to Upstream API`,
    );

    const upstreamCallbackUrl = this.configService.get('upstream.callbackUrl');
    const completedAt = new Date().toISOString();

    // Send a callback for each product
    for (const [index, product] of products.entries()) {
      const callbackPayload = {
        upstreamTransactionId,
        downstreamTransactionId,
        sliceId,
        productId: product.productId,
        status: 'COMPLETED',
        s3OutputKey: `${s3OutputKey}#${product.productId}`, // Unique S3 key per product
        processingDuration,
        completedAt,
      };

      try {
        this.logger.log(
          `      Sending pingback ${index + 1}/${products.length} for product ${product.productId}`,
        );

        await this.httpClientService.postWithRetry(
          upstreamCallbackUrl,
          callbackPayload,
        );

        this.logger.log(
          `      ✓ Pingback sent successfully for product ${product.productId}`,
        );
      } catch (error) {
        this.logger.error(
          `      ✗ Failed to send pingback for product ${product.productId}`,
          error.stack || error.message,
        );
        // Continue with other pingbacks even if one fails
      }
    }

    this.logger.log(
      `   ✓ Step 5 complete: All pingbacks sent for upstream txn ${upstreamTransactionId}`,
    );
  }

  // ==================== Helper Methods ====================
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
