import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';

@Injectable()
export class HttpClientService {
  private readonly logger = new Logger(HttpClientService.name);

  constructor(private readonly httpService: HttpService) {}

  /**
   * Fire-and-forget POST request
   * Returns immediately without waiting for response
   */
  postFireAndForget(
    url: string,
    data: any,
    headers?: Record<string, string>,
  ): void {
    this.logger.log(`Fire-and-forget request initiated: ${url}`);
    this.logger.debug(`Payload: ${JSON.stringify(data)}`);

    // Start the request but don't await it
    this.postWithRetry(url, data, headers)
      .then(() => {
        this.logger.log(`Fire-and-forget request completed: ${url}`);
      })
      .catch((error) => {
        this.logger.error(
          `Fire-and-forget request failed: ${url}`,
          error.message,
        );
        this.logger.error(`Error details: ${JSON.stringify(error.response?.data || error)}`);
      });
  }

  /**
   * POST with retry logic (exponential backoff)
   */
  async postWithRetry(
    url: string,
    data: any,
    headers?: Record<string, string>,
    maxRetries: number = 3,
  ): Promise<any> {
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const response = await firstValueFrom(
          this.httpService.post(url, data, { headers }),
        );
        return response.data;
      } catch (error) {
        const status = error.response?.status;

        // Don't retry on 4xx errors (client errors)
        if (status && status >= 400 && status < 500) {
          this.logger.error(`Client error (${status}), not retrying: ${url}`);
          throw error;
        }

        // Retry on 5xx or network errors
        if (attempt < maxRetries) {
          const delay = Math.pow(2, attempt) * 1000; // 1s, 2s, 4s
          this.logger.warn(
            `Request failed (attempt ${attempt + 1}/${maxRetries + 1}), retrying in ${delay}ms: ${url}`,
          );
          await this.sleep(delay);
        } else {
          this.logger.error(
            `Request failed after ${maxRetries + 1} attempts: ${url}`,
          );
          throw error;
        }
      }
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
