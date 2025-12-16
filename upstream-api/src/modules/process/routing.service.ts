import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface ProductRouting {
  productId: string;
  payloadObject: string;
  downstreamInstance: string; // 'A', 'B', 'C'
  downstreamUrl: string;
}

@Injectable()
export class RoutingService {
  private readonly logger = new Logger(RoutingService.name);
  private readonly instances: Record<string, string>;
  private readonly routingStrategy: string;

  constructor(private readonly configService: ConfigService) {
    this.instances =
      this.configService.get('downstream.instances') || {
        A: 'http://localhost:3001',
        B: 'http://localhost:3002',
        C: 'http://localhost:3003',
      };
    this.routingStrategy =
      this.configService.get('downstream.routingStrategy') || 'pattern';
  }

  /**
   * Route products to downstream API instances
   * Strategy: Extract suffix from productId (e.g., "prod-A" -> "A")
   * and route to corresponding instance
   */
  routeProducts(
    products: Array<{ productId: string; payloadObject: string }>,
  ): Map<string, ProductRouting[]> {
    const routingMap = new Map<string, ProductRouting[]>();

    for (const product of products) {
      const instance = this.determineInstance(product.productId);
      const url = this.instances[instance];

      if (!url) {
        this.logger.warn(
          `No URL found for instance ${instance}, using first available`,
        );
        const firstInstance = Object.keys(this.instances)[0];
        const firstUrl = this.instances[firstInstance];

        if (!routingMap.has(firstUrl)) {
          routingMap.set(firstUrl, []);
        }

        const firstUrlProducts = routingMap.get(firstUrl);
        if (firstUrlProducts) {
          firstUrlProducts.push({
            productId: product.productId,
            payloadObject: product.payloadObject,
            downstreamInstance: firstInstance,
            downstreamUrl: firstUrl,
          });
        }
        continue;
      }

      if (!routingMap.has(url)) {
        routingMap.set(url, []);
      }

      const urlProducts = routingMap.get(url);
      if (urlProducts) {
        urlProducts.push({
          productId: product.productId,
          payloadObject: product.payloadObject,
          downstreamInstance: instance,
          downstreamUrl: url,
        });
      }
    }

    return routingMap;
  }

  /**
   * Determine which downstream instance should handle this product
   * Extracts suffix from productId (e.g., "prod-A" -> "A")
   */
  private determineInstance(productId: string): string {
    // Pattern matching strategy: extract last part after hyphen
    // Examples:
    //   "prod-A" -> "A"
    //   "product-B-001" -> "001" (then map to instance)
    //   "item-C" -> "C"

    const parts = productId.split('-');
    const suffix = parts[parts.length - 1].toUpperCase();

    // Check if suffix matches an instance key
    if (this.instances[suffix]) {
      this.logger.debug(`Routing ${productId} to instance ${suffix}`);
      return suffix;
    }

    // If suffix is a number or doesn't match, try to find a letter in productId
    const match = productId.match(/[A-C]/i);
    if (match) {
      const letter = match[0].toUpperCase();
      if (this.instances[letter]) {
        this.logger.debug(
          `Routing ${productId} to instance ${letter} (pattern match)`,
        );
        return letter;
      }
    }

    // Default to round-robin
    const instanceKeys = Object.keys(this.instances);
    const hash = productId
      .split('')
      .reduce((acc, char) => acc + char.charCodeAt(0), 0);
    const index = hash % instanceKeys.length;
    const selectedInstance = instanceKeys[index];

    this.logger.debug(
      `Routing ${productId} to instance ${selectedInstance} (round-robin)`,
    );
    return selectedInstance;
  }

  /**
   * Get all available downstream instance URLs
   */
  getAvailableInstances(): Record<string, string> {
    return { ...this.instances };
  }
}
