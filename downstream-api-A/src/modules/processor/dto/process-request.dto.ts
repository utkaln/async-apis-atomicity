import { IsNotEmpty, IsString, IsArray, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class ProductDto {
  @IsNotEmpty()
  @IsString()
  productId: string;

  @IsNotEmpty()
  @IsString()
  payloadObject: string; // S3 key reference (for future implementation)
}

export class ProcessRequestDto {
  @IsNotEmpty()
  @IsString()
  transactionId: string; // Upstream transaction ID

  @IsNotEmpty()
  @IsString()
  sliceId: string;

  @IsNotEmpty()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProductDto)
  products: ProductDto[];
}
