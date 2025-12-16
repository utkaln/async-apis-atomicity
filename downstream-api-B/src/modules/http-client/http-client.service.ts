import { Injectable, Logger } from '@nestjs/common';
import axios, { AxiosInstance } from 'axios';

@Injectable()
export class HttpClientService {
  private readonly logger = new Logger(HttpClientService.name);
  private readonly axiosInstance: AxiosInstance;

  constructor() {
    this.axiosInstance = axios.create({
      timeout: 30000,
      headers: {
        'Content-Type': 'application/json',
      },
    });
  }

  async postWithRetry(
    url: string,
    data: any,
    headers?: Record<string, string>,
    maxRetries = 3,
  ): Promise<any> {
    let lastError: any;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        this.logger.log(`HTTP POST attempt ${attempt}/${maxRetries}: ${url}`);

        const response = await this.axiosInstance.post(url, data, {
          headers: headers || {},
        });

        this.logger.log(
          `HTTP POST successful (${response.status}): ${url}`,
        );
        return response.data;
      } catch (error: any) {
        lastError = error;
        this.logger.warn(
          `HTTP POST attempt ${attempt}/${maxRetries} failed: ${url}`,
          error.message,
        );

        if (attempt < maxRetries) {
          const delayMs = Math.min(1000 * Math.pow(2, attempt - 1), 5000);
          this.logger.log(`Retrying in ${delayMs}ms...`);
          await this.sleep(delayMs);
        }
      }
    }

    this.logger.error(
      `HTTP POST failed after ${maxRetries} attempts: ${url}`,
      lastError.message,
    );
    throw lastError;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
