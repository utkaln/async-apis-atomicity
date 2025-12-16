import { Controller, Post, Body, HttpCode, HttpStatus } from '@nestjs/common';
import { ProcessService } from './process.service';
import { ProcessRequestDto } from './dto/process-request.dto';
import { ProcessResponseDto } from './dto/process-response.dto';
import { CallbackRequestDto } from './dto/callback-request.dto';
import { CallbackResponseDto } from './dto/callback-response.dto';

@Controller('api/v1')
export class ProcessController {
  constructor(private readonly processService: ProcessService) {}

  @Post('process')
  @HttpCode(HttpStatus.ACCEPTED) // 202
  processRequest(@Body() dto: ProcessRequestDto): ProcessResponseDto {
    return this.processService.processRequest(dto);
  }

  @Post('callback')
  @HttpCode(HttpStatus.OK) // 200
  async handleCallback(
    @Body() dto: CallbackRequestDto,
  ): Promise<CallbackResponseDto> {
    return this.processService.handleCallback(dto);
  }
}
