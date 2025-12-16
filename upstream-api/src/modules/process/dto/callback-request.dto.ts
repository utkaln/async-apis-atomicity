import { IsNotEmpty, IsString, IsNumber } from 'class-validator';

export class CallbackRequestDto {
  @IsNotEmpty()
  @IsString()
  upstreamTransactionId: string;

  @IsNotEmpty()
  @IsString()
  downstreamTransactionId: string;

  @IsNotEmpty()
  @IsString()
  sliceId: string;

  @IsNotEmpty()
  @IsString()
  productId: string;

  @IsNotEmpty()
  @IsString()
  status: string; // Should be "COMPLETED"

  @IsNotEmpty()
  @IsString()
  s3OutputKey: string;

  @IsNotEmpty()
  @IsNumber()
  processingDuration: number; // milliseconds

  @IsNotEmpty()
  @IsString()
  completedAt: string; // ISO timestamp
}
