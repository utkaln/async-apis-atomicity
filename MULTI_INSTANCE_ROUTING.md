# Multi-Instance Downstream API Routing

## Overview

The Upstream API now supports routing different products to different Downstream API instances. This allows for horizontal scaling and load distribution across multiple downstream workers.

## Architecture

```
                           ┌──────────────────────────┐
                           │   Upstream API           │
                           │   (Port 3000)            │
                           └────────────┬─────────────┘
                                       │
                    ┌──────────────────┼──────────────────┐
                    │                  │                  │
                    ▼                  ▼                  ▼
         ┌─────────────────┐ ┌─────────────────┐ ┌─────────────────┐
         │ Downstream API A│ │ Downstream API B│ │ Downstream API C│
         │   (Port 3001)   │ │   (Port 3002)   │ │   (Port 3003)   │
         └─────────────────┘ └─────────────────┘ └─────────────────┘
              │ prod-A            │ prod-B            │ prod-C
              └───────────────────┴───────────────────┘
                                  │
                                  ▼
                          ┌──────────────┐
                          │   DynamoDB   │
                          └──────────────┘
```

## Routing Strategy

### Pattern-Based Routing

Products are routed based on their `productId` pattern:

| Product ID Pattern | Routed To | Example |
|-------------------|-----------|---------|
| Contains "A" | Downstream API A (port 3001) | prod-A, product-A-001, item-A |
| Contains "B" | Downstream API B (port 3002) | prod-B, product-B-001, item-B |
| Contains "C" | Downstream API C (port 3003) | prod-C, product-C-001, item-C |
| No match | Round-robin distribution | prod-001, item-xyz |

### Routing Logic

1. **Extract suffix** from productId (last part after hyphen)
   - `prod-A` → `A`
   - `item-B-001` → `001`

2. **Match to instance**
   - If suffix matches instance key (A, B, C), route there
   - Otherwise, search for letter A-C in productId
   - If still no match, use hash-based round-robin

## Configuration

### Environment Variables

```bash
# Upstream API
DOWNSTREAM_API_A_URL=http://localhost:3001
DOWNSTREAM_API_B_URL=http://localhost:3002
DOWNSTREAM_API_C_URL=http://localhost:3003
DOWNSTREAM_ROUTING_STRATEGY=pattern  # 'pattern' or 'round-robin'
```

### Configuration File

`upstream-api/src/config/configuration.ts`

```typescript
downstream: {
  instances: {
    A: process.env.DOWNSTREAM_API_A_URL || 'http://localhost:3001',
    B: process.env.DOWNSTREAM_API_B_URL || 'http://localhost:3002',
    C: process.env.DOWNSTREAM_API_C_URL || 'http://localhost:3003',
  },
  routingStrategy: 'pattern',
}
```

## How It Works

### 1. Request Processing

When Upstream API receives a request:

```json
{
  "sliceId": "slice-1",
  "products": [
    { "productId": "prod-A", "payloadObject": "s3://..." },
    { "productId": "prod-B", "payloadObject": "s3://..." },
    { "productId": "prod-C", "payloadObject": "s3://..." }
  ]
}
```

### 2. Product Routing

The `RoutingService` analyzes each product and groups them by downstream instance:

```
prod-A  → Downstream API A (localhost:3001)
prod-B  → Downstream API B (localhost:3002)
prod-C  → Downstream API C (localhost:3003)
```

### 3. Parallel Downstream Calls

Upstream makes parallel fire-and-forget calls to each instance:

```
POST http://localhost:3001/api/v1/process
{
  "transactionId": "abc-123",
  "sliceId": "slice-1",
  "products": [{ "productId": "prod-A", "payloadObject": "..." }]
}

POST http://localhost:3002/api/v1/process
{
  "transactionId": "abc-123",
  "sliceId": "slice-1",
  "products": [{ "productId": "prod-B", "payloadObject": "..." }]
}

POST http://localhost:3003/api/v1/process
{
  "transactionId": "abc-123",
  "sliceId": "slice-1",
  "products": [{ "productId": "prod-C", "payloadObject": "..." }]
}
```

### 4. Independent Processing

Each downstream instance processes its assigned products independently and sends callbacks back to Upstream.

### 5. DynamoDB Updates

As each product completes, Upstream updates DynamoDB. When ALL products are done (across all instances), the slice is marked COMPLETED.

## Running Multiple Downstream Instances

### Terminal 1: Downstream API A (Port 3001)
```bash
cd downstream-api
PORT=3001 npm run start:dev
```

### Terminal 2: Downstream API B (Port 3002)
```bash
cd downstream-api
PORT=3002 npm run start:dev
```

### Terminal 3: Downstream API C (Port 3003)
```bash
cd downstream-api
PORT=3003 npm run start:dev
```

### Terminal 4: Upstream API (Port 3000)
```bash
cd upstream-api
npm run start:dev
```

## Testing Multi-Instance Routing

### Test Request

```bash
curl -X POST http://localhost:3000/api/v1/process \
  -H "Content-Type: application/json" \
  -d '{
    "sliceId": "slice-1",
    "products": [
      {
        "productId": "prod-A",
        "payloadObject": "input/slice-1/prod-A.json"
      },
      {
        "productId": "prod-B",
        "payloadObject": "input/slice-1/prod-B.json"
      },
      {
        "productId": "prod-C",
        "payloadObject": "input/slice-1/prod-C.json"
      }
    ]
  }'
```

### Expected Logs

**Upstream API:**
```
Processing request - Transaction ID: abc-123, Slice ID: slice-1
Products to process: 3
Product IDs: prod-A, prod-B, prod-C
Routing 3 products to 3 downstream API instance(s)
Calling http://localhost:3001 with 1 product(s): prod-A (instance A)
Calling http://localhost:3002 with 1 product(s): prod-B (instance B)
Calling http://localhost:3003 with 1 product(s): prod-C (instance C)
Initiated fire-and-forget calls to 3 Downstream API instance(s): abc-123
```

**Downstream API A (Port 3001):**
```
Received processing request - Downstream TxnID: down-A-123, Upstream TxnID: abc-123
Slice ID: slice-1, Products: 1
Products to process: prod-A
[PIPELINE START] Processing down-A-123
...
[STEP 5/5] Sending pingbacks to Upstream API...
   Sending pingback 1/1 for product prod-A
   ✓ Pingback sent successfully for product prod-A
✅ [PIPELINE COMPLETE] down-A-123 (3500ms)
```

**Downstream API B (Port 3002):**
```
Received processing request - Downstream TxnID: down-B-456, Upstream TxnID: abc-123
Slice ID: slice-1, Products: 1
Products to process: prod-B
[PIPELINE START] Processing down-B-456
...
✅ [PIPELINE COMPLETE] down-B-456 (3200ms)
```

**Downstream API C (Port 3003):**
```
Received processing request - Downstream TxnID: down-C-789, Upstream TxnID: abc-123
Slice ID: slice-1, Products: 1
Products to process: prod-C
[PIPELINE START] Processing down-C-789
...
✅ [PIPELINE COMPLETE] down-C-789 (3800ms)
```

**Upstream API (Callbacks):**
```
Received pingback - Upstream TxnID: abc-123, Downstream TxnID: down-A-123, Product: prod-A
Updated product prod-A to COMPLETED for transaction abc-123
Slice slice-1: 1/3 products completed

Received pingback - Upstream TxnID: abc-123, Downstream TxnID: down-B-456, Product: prod-B
Updated product prod-B to COMPLETED for transaction abc-123
Slice slice-1: 2/3 products completed

Received pingback - Upstream TxnID: abc-123, Downstream TxnID: down-C-789, Product: prod-C
Updated product prod-C to COMPLETED for transaction abc-123
Slice slice-1: 3/3 products completed
✅ Slice slice-1 marked as COMPLETED
```

## Benefits

### 1. Horizontal Scaling
- Each downstream instance can run on different machines
- Add more instances by configuring additional URLs
- Scale based on product volume

### 2. Fault Isolation
- If one instance fails, others continue processing
- Failed products can be retried independently
- Easier to identify problematic product types

### 3. Resource Optimization
- Different instances can have different resource allocations
- Route heavy products to beefier instances
- Optimize based on product characteristics

### 4. Parallel Processing
- Multiple products processed simultaneously
- Reduces overall transaction completion time
- Better resource utilization

## Advanced Routing Strategies

### Custom Routing Rules

You can extend `RoutingService.determineInstance()` to implement custom rules:

```typescript
// Route by product size
if (product.size > 1000000) {
  return 'C'; // High-capacity instance
}

// Route by priority
if (product.priority === 'high') {
  return 'A'; // Fast instance
}

// Route by geography
if (product.region === 'us-east') {
  return 'A';
} else if (product.region === 'us-west') {
  return 'B';
}
```

### Load-Based Routing

Implement dynamic routing based on instance load:

```typescript
// Query instance health/load
const loads = await this.getInstanceLoads();
const leastLoadedInstance = Object.keys(loads)
  .sort((a, b) => loads[a] - loads[b])[0];
return leastLoadedInstance;
```

## Monitoring

### Key Metrics to Track

1. **Products per Instance** - Distribution balance
2. **Processing Time per Instance** - Performance comparison
3. **Success/Failure Rates** - Reliability by instance
4. **Callback Latency** - Network performance
5. **Concurrent Requests** - Load patterns

### DynamoDB Queries

Query products by instance (add GSI on downstreamTransactionId if needed):

```typescript
// Get all products processed by instance A
const result = await dynamodb.query({
  TableName: 'transactions',
  FilterExpression: 'contains(downstreamTransactionId, :instance)',
  ExpressionAttributeValues: {
    ':instance': 'A'
  }
});
```

## Troubleshooting

### Issue: Products not routing to expected instance

**Check:**
- Product ID naming convention
- Routing logic in `RoutingService.determineInstance()`
- Environment variables for instance URLs

### Issue: One instance not receiving products

**Check:**
- Instance is running and accessible
- URL configuration is correct
- Network connectivity between Upstream and Downstream
- Firewall rules

### Issue: Callbacks failing from one instance

**Check:**
- Downstream instance can reach Upstream API
- UPSTREAM_CALLBACK_URL is correct on downstream
- Network connectivity for callbacks

## Future Enhancements

1. **Service Discovery**
   - Auto-discover downstream instances
   - Dynamic instance registration/deregistration

2. **Health Checks**
   - Monitor instance health
   - Route away from unhealthy instances

3. **Circuit Breakers**
   - Prevent cascading failures
   - Fallback routing strategies

4. **Rate Limiting**
   - Per-instance rate limits
   - Prevent overwhelming instances

5. **Metrics Dashboard**
   - Real-time routing visualization
   - Performance analytics per instance
