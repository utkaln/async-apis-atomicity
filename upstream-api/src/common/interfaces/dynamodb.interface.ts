import { TransactionStatus, SliceStatus, ProductStatus } from '../enums';

// DynamoDB Key Structure
export interface DynamoDBKeys {
  PK: string; // Partition Key: TXN#{transactionId}
  SK: string; // Sort Key: varies by entity type
}

// Transaction Metadata Record
export interface TransactionMetadataRecord extends DynamoDBKeys {
  transactionId: string;
  status: TransactionStatus;
  createdAt: string;
  updatedAt: string;
  ttl?: number; // Optional: Unix timestamp for automatic deletion
}

// Slice Record
export interface SliceRecord extends DynamoDBKeys {
  sliceId: string;
  sliceStatus: SliceStatus;
  totalProducts: number;
  completedProducts: number;
  createdAt: string;
  updatedAt: string;
}

// Product Record
export interface ProductRecord extends DynamoDBKeys {
  productId: string;
  sliceId: string;
  status: ProductStatus;
  payloadObject: string; // S3 key for input payload
  downstreamTransactionId: string | null;
  s3OutputKey: string | null;
  processingDuration: number | null; // milliseconds
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

// Helper functions to generate DynamoDB keys
export class DynamoDBKeyBuilder {
  static transactionPK(transactionId: string): string {
    return `TXN#${transactionId}`;
  }

  static transactionMetadataSK(): string {
    return 'METADATA';
  }

  static sliceSK(sliceId: string): string {
    return `SLICE#${sliceId}`;
  }

  static productSK(sliceId: string, productId: string): string {
    return `SLICE#${sliceId}#PRODUCT#${productId}`;
  }
}
