import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { v4 as uuidv4 } from 'uuid';
import { HttpClientService } from '../http-client/http-client.service';
import { DynamoDBService } from '../dynamodb/dynamodb.service';
import { RoutingService } from './routing.service';
import { ProcessRequestDto } from './dto/process-request.dto';
import { ProcessResponseDto } from './dto/process-response.dto';
import { CallbackRequestDto } from './dto/callback-request.dto';
import { CallbackResponseDto } from './dto/callback-response.dto';

@Injectable()
export class ProcessService {
  private readonly logger = new Logger(ProcessService.name);

  constructor(
    private readonly httpClientService: HttpClientService,
    private readonly dynamoDBService: DynamoDBService,
    private readonly routingService: RoutingService,
    private readonly configService: ConfigService,
  ) {}

  processRequest(dto: ProcessRequestDto): ProcessResponseDto {
    const transactionId = uuidv4();

    this.logger.log(
      `Processing request - Transaction ID: ${transactionId}, Slice ID: ${dto.sliceId}`,
    );
    this.logger.log(`Products to process: ${dto.products.length}`);
    this.logger.log(
      `Product IDs: ${dto.products.map((p) => p.productId).join(', ')}`,
    );

    // Persist initial transaction state to DynamoDB (fire and forget)
    this.dynamoDBService
      .createTransaction(transactionId, dto.sliceId, dto.products)
      .then(() => {
        this.logger.log(
          `Transaction ${transactionId} persisted to DynamoDB`,
        );
      })
      .catch((error) => {
        this.logger.error(
          `Failed to persist transaction ${transactionId} to DynamoDB`,
          error.stack || error.message,
        );
      });

    // Route products to different downstream API instances
    const routingMap = this.routingService.routeProducts(dto.products);

    this.logger.log(
      `Routing ${dto.products.length} products to ${routingMap.size} downstream API instance(s)`,
    );

    // Call each downstream API with its assigned products (Fire and Forget)
    for (const [downstreamUrl, products] of routingMap.entries()) {
      const downstreamPayload = {
        transactionId,
        sliceId: dto.sliceId,
        products: products.map((p) => ({
          productId: p.productId,
          payloadObject: p.payloadObject,
        })),
      };

      this.logger.log(
        `Calling ${downstreamUrl} with ${products.length} product(s): ${products.map((p) => `${p.productId} (instance ${p.downstreamInstance})`).join(', ')}`,
      );
      this.logger.debug(
        `Downstream payload: ${JSON.stringify(downstreamPayload)}`,
      );

      this.httpClientService.postFireAndForget(
        `${downstreamUrl}/api/v1/process`,
        downstreamPayload,
      );
    }

    this.logger.log(
      `Initiated fire-and-forget calls to ${routingMap.size} Downstream API instance(s): ${transactionId}`,
    );

    // Return 202 Accepted immediately
    return {
      transactionId,
      status: 'PENDING',
      message: 'Request accepted for processing',
    };
  }

  async handleCallback(dto: CallbackRequestDto): Promise<CallbackResponseDto> {
    this.logger.log(
      `Received pingback - Upstream TxnID: ${dto.upstreamTransactionId}, ` +
        `Downstream TxnID: ${dto.downstreamTransactionId}, ` +
        `Product: ${dto.productId}`,
    );

    try {
      // Update product status in DynamoDB
      // This will also check if all products are completed and update slice status
      await this.dynamoDBService.updateProductStatus(
        dto.upstreamTransactionId,
        dto.sliceId,
        dto.productId,
        dto.downstreamTransactionId,
        dto.s3OutputKey,
        dto.processingDuration,
      );

      this.logger.log(
        `Successfully processed callback for product ${dto.productId}`,
      );

      return {
        status: 'SUCCESS',
        message: 'Callback processed successfully',
      };
    } catch (error) {
      this.logger.error(
        `Failed to process callback for product ${dto.productId}`,
        error.stack || error.message,
      );
      throw error;
    }
  }
}
