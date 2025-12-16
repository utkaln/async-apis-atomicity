import { Controller, Post, Body, HttpCode, HttpStatus } from '@nestjs/common';
import { ProcessorService } from './processor.service';
import { ProcessRequestDto } from './dto/process-request.dto';

@Controller('api/v1')
export class ProcessorController {
  constructor(private readonly processorService: ProcessorService) {}

  @Post('process')
  @HttpCode(HttpStatus.ACCEPTED) // 202
  processRequest(@Body() dto: ProcessRequestDto): {
    transactionId: string;
    status: string;
    message: string;
  } {
    return this.processorService.asyncProcessTrx(dto);
  }
}
