import { Module } from '@nestjs/common';
import { ProcessController } from './process.controller';
import { ProcessService } from './process.service';
import { RoutingService } from './routing.service';
import { DynamoDBModule } from '../dynamodb/dynamodb.module';
import { HttpClientModule } from '../http-client/http-client.module';

@Module({
  imports: [DynamoDBModule, HttpClientModule],
  controllers: [ProcessController],
  providers: [ProcessService, RoutingService],
})
export class ProcessModule {}
