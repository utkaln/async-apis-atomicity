# Async APIs with DynamoDB Implementation Summary

## Overview

This document summarizes the complete implementation of the async API architecture with DynamoDB integration for transaction state management.

## Architecture

```
┌─────────────┐         ┌──────────────────┐         ┌──────────────────┐
│   Client    │────────>│   Upstream API   │────────>│ Downstream API   │
│             │<────────│   (Port 3000)    │         │   (Port 3001)    │
└─────────────┘         └──────────────────┘         └──────────────────┘
                                │                              │
                                │                              │
                                ▼                              │
                        ┌───────────────┐                      │
                        │   DynamoDB    │<─────────────────────┘
                        │               │   (Callback/Pingback)
                        └───────────────┘
```

## Flow

1. **Client → Upstream API** (`POST /api/v1/process`)
   - Upstream receives request with `sliceId` and `products[]`
   - Generates `transactionId`
   - Persists initial state to DynamoDB (fire-and-forget)
   - Calls Downstream API (fire-and-forget)
   - Returns `202 ACCEPTED` immediately

2. **Upstream API → DynamoDB** (Initial State)
   - Creates transaction metadata: `status = PENDING`
   - Creates slice record: `status = PENDING`, `completedProducts = 0`
   - Creates product records: all `status = PENDING`

3. **Upstream API → Downstream API** (`POST /api/v1/process`)
   - Fire-and-forget HTTP call
   - Passes `transactionId`, `sliceId`, `products[]`

4. **Downstream API Processing** (Async Pipeline)
   - Step 1: Download payloads from S3 (stubbed)
   - Step 2: Transform request (stubbed)
   - Step 3: Process business logic (stubbed - 1s per product)
   - Step 4: Upload response to S3 (stubbed)
   - Step 5: Pingback to Upstream API (real HTTP calls)

5. **Downstream API → Upstream API** (`POST /api/v1/callback`)
   - Sends callback for EACH product individually
   - Includes: `upstreamTransactionId`, `downstreamTransactionId`, `sliceId`, `productId`, `s3OutputKey`, `processingDuration`

6. **Upstream API Callback Handler**
   - Updates product status to `COMPLETED`
   - Queries all products in the slice
   - If ALL products completed → updates slice status to `COMPLETED`
   - Otherwise slice remains `PENDING`

## DynamoDB Table Design

### Single Table Design with Composite Keys

**Table Name:** `async-transaction-processing`

**Keys:**
- `PK` (Partition Key): `TXN#{transactionId}`
- `SK` (Sort Key): Entity-specific pattern

### Entity Patterns

| Entity Type | PK | SK | Example |
|------------|----|----|---------|
| Transaction Metadata | TXN#abc-123 | METADATA | Transaction-level status |
| Slice Record | TXN#abc-123 | SLICE#slice-1 | Slice progress tracking |
| Product Record | TXN#abc-123 | SLICE#slice-1#PRODUCT#prod-1 | Individual product status |

### Status Flow

#### Initial State (when request received)
```
Transaction: PENDING
Slice: PENDING (completedProducts: 0/3)
Products: [PENDING, PENDING, PENDING]
```

#### After 1st Product Completes
```
Transaction: PENDING
Slice: PENDING (completedProducts: 1/3)
Products: [COMPLETED, PENDING, PENDING]
```

#### After All Products Complete
```
Transaction: PENDING
Slice: COMPLETED (completedProducts: 3/3)
Products: [COMPLETED, COMPLETED, COMPLETED]
```

#### Transaction Completion (Future Endpoint)
```
Transaction: COMPLETED (via future endpoint)
Slice: COMPLETED
Products: [COMPLETED, COMPLETED, COMPLETED]
```

## Files Created/Modified

### Terraform Infrastructure (`terraform/`)
- `main.tf` - DynamoDB table with GSI for slice status queries
- `variables.tf` - Configuration variables
- `terraform.tfvars.example` - Example configuration
- `README.md` - Deployment and usage documentation

### Upstream API

#### Configuration
- `src/config/configuration.ts` - Added AWS config (region, table name, DynamoDB endpoint)

#### Common Types
- `src/common/enums/status.enum.ts` - TransactionStatus, SliceStatus, ProductStatus
- `src/common/interfaces/dynamodb.interface.ts` - DynamoDB record interfaces and key builder

#### DynamoDB Module
- `src/modules/dynamodb/dynamodb.service.ts` - Core DynamoDB operations
  - `createTransaction()` - Atomically create transaction, slice, and products
  - `updateProductStatus()` - Mark product complete, check slice status
  - `checkAndUpdateSliceStatus()` - Update slice when all products done
  - `getTransactionStatus()` - Query transaction state
- `src/modules/dynamodb/dynamodb.module.ts` - Module definition

#### Process Module
- `src/modules/process/process.service.ts` - Updated to:
  - Persist initial state to DynamoDB (fire-and-forget)
  - Handle callbacks from Downstream API
- `src/modules/process/process.controller.ts` - Added callback endpoint
- `src/modules/process/dto/callback-request.dto.ts` - Callback payload structure
- `src/modules/process/dto/callback-response.dto.ts` - Callback response

#### App Module
- `src/app.module.ts` - Import DynamoDBModule

### Downstream API

#### Configuration
- `src/config/configuration.ts` - Added upstream callback URL and timeout

#### HTTP Client Module (NEW)
- `src/modules/http-client/http-client.service.ts` - HTTP client with retry logic
- `src/modules/http-client/http-client.module.ts` - Module definition

#### Processor Module
- `src/modules/processor/processor.service.ts` - Updated to:
  - Inject HttpClientService and ConfigService
  - Send real HTTP callbacks for each product
  - Include retry logic for reliability
- `src/modules/processor/processor.module.ts` - Import HttpClientModule

#### App Module
- `src/app.module.ts` - Import HttpClientModule

## Dependencies Added

### Upstream API
```bash
npm install @aws-sdk/client-dynamodb @aws-sdk/lib-dynamodb
```

### Downstream API
```bash
npm install axios
```

## Environment Variables

### Upstream API
```bash
# App
PORT=3000
NODE_ENV=development

# Downstream API
DOWNSTREAM_API_URL=http://localhost:3001
DOWNSTREAM_TIMEOUT=30000

# AWS DynamoDB
AWS_REGION=us-east-1
DYNAMODB_TABLE_NAME=async-transaction-processing-dev
AWS_DYNAMODB_ENDPOINT=http://localhost:8000  # For local DynamoDB (optional)
```

### Downstream API
```bash
# App
PORT=3001
NODE_ENV=development

# Upstream API Callback
UPSTREAM_CALLBACK_URL=http://localhost:3000/api/v1/callback
UPSTREAM_TIMEOUT=30000
```

## API Endpoints

### Upstream API (Port 3000)

#### POST /api/v1/process
Process request and initiate downstream pipeline

**Request:**
```json
{
  "sliceId": "slice-1",
  "products": [
    {
      "productId": "prod-1",
      "payloadObject": "input/slice-1/prod-1.json"
    },
    {
      "productId": "prod-2",
      "payloadObject": "input/slice-1/prod-2.json"
    }
  ]
}
```

**Response:** `202 ACCEPTED`
```json
{
  "transactionId": "abc-123-xyz",
  "status": "PENDING",
  "message": "Request accepted for processing"
}
```

#### POST /api/v1/callback
Receive completion pingback from Downstream API

**Request:**
```json
{
  "upstreamTransactionId": "abc-123-xyz",
  "downstreamTransactionId": "downstream-789",
  "sliceId": "slice-1",
  "productId": "prod-1",
  "status": "COMPLETED",
  "s3OutputKey": "output/downstream-789/1734260400000.json#prod-1",
  "processingDuration": 2500,
  "completedAt": "2025-12-15T10:00:45.000Z"
}
```

**Response:** `200 OK`
```json
{
  "status": "SUCCESS",
  "message": "Callback processed successfully"
}
```

### Downstream API (Port 3001)

#### POST /api/v1/process
Execute async processing pipeline

**Request:**
```json
{
  "transactionId": "abc-123-xyz",
  "sliceId": "slice-1",
  "products": [
    {
      "productId": "prod-1",
      "payloadObject": "input/slice-1/prod-1.json"
    },
    {
      "productId": "prod-2",
      "payloadObject": "input/slice-1/prod-2.json"
    }
  ]
}
```

**Response:** `202 ACCEPTED`
```json
{
  "transactionId": "downstream-789",
  "status": "PROCESSING",
  "message": "Request accepted for processing"
}
```

## Testing

### Local Development Setup

1. **Start DynamoDB Local (Optional)**
```bash
docker run -p 8000:8000 amazon/dynamodb-local
export AWS_DYNAMODB_ENDPOINT=http://localhost:8000
```

2. **Deploy DynamoDB Table**
```bash
cd terraform
terraform init
terraform apply -auto-approve
```

3. **Start Upstream API**
```bash
cd upstream-api
npm run start:dev
```

4. **Start Downstream API**
```bash
cd downstream-api
npm run start:dev
```

### Test End-to-End Flow

```bash
# Send request to Upstream API
curl -X POST http://localhost:3000/api/v1/process \
  -H "Content-Type: application/json" \
  -d '{
    "sliceId": "slice-1",
    "products": [
      {
        "productId": "prod-1",
        "payloadObject": "input/slice-1/prod-1.json"
      },
      {
        "productId": "prod-2",
        "payloadObject": "input/slice-1/prod-2.json"
      },
      {
        "productId": "prod-3",
        "payloadObject": "input/slice-1/prod-3.json"
      }
    ]
  }'
```

### Expected Log Flow

**Upstream API:**
```
Processing request - Transaction ID: abc-123, Slice ID: slice-1
Products to process: 3
Product IDs: prod-1, prod-2, prod-3
Transaction abc-123 persisted to DynamoDB
Initiated fire-and-forget call to Downstream API: abc-123
```

**Downstream API:**
```
[PIPELINE START] Processing downstream-xyz
[STEP 1/5] Downloading payloads from S3...
   🔧 STUBBED: Downloading 3 payloads from S3
   ✓ Step 1 complete: Downloaded 3 payloads
[STEP 2/5] Transforming request data...
   ✓ Step 2 complete: Transformed 3 products
[STEP 3/5] Processing business logic...
   ✓ Step 3 complete: Processed 3 products
[STEP 4/5] Uploading response to S3...
   ✓ Step 4 complete: Uploaded to output/downstream-xyz/1734260400000.json
[STEP 5/5] Sending pingbacks to Upstream API...
   Sending pingback 1/3 for product prod-1
   ✓ Pingback sent successfully for product prod-1
   Sending pingback 2/3 for product prod-2
   ✓ Pingback sent successfully for product prod-2
   Sending pingback 3/3 for product prod-3
   ✓ Pingback sent successfully for product prod-3
✅ [PIPELINE COMPLETE] downstream-xyz (5500ms)
```

**Upstream API (Callbacks):**
```
Received pingback - Upstream TxnID: abc-123, Downstream TxnID: downstream-xyz, Product: prod-1
Updated product prod-1 to COMPLETED for transaction abc-123
Slice slice-1: 1/3 products completed
Successfully processed callback for product prod-1

Received pingback - Upstream TxnID: abc-123, Downstream TxnID: downstream-xyz, Product: prod-2
Updated product prod-2 to COMPLETED for transaction abc-123
Slice slice-1: 2/3 products completed
Successfully processed callback for product prod-2

Received pingback - Upstream TxnID: abc-123, Downstream TxnID: downstream-xyz, Product: prod-3
Updated product prod-3 to COMPLETED for transaction abc-123
Slice slice-1: 3/3 products completed
✅ Slice slice-1 marked as COMPLETED
Successfully processed callback for product prod-3
```

## Key Implementation Details

### Fire-and-Forget Pattern
- Upstream API returns 202 immediately
- DynamoDB persistence happens asynchronously
- Downstream API call happens asynchronously
- All operations use promises with `.then()/.catch()` instead of `await`

### RxJS Usage
- Downstream API uses `defer()` and `.subscribe()` for async pipeline
- Allows fire-and-forget execution without blocking response

### Slice Completion Logic
- DynamoDB service queries all products after each product update
- Counts completed products
- Updates slice status to COMPLETED when all products done
- Implemented in `checkAndUpdateSliceStatus()` method

### Error Handling
- HTTP client includes retry logic (3 attempts with exponential backoff)
- Callbacks continue even if individual product pingbacks fail
- All errors logged but don't block other operations

### Atomicity
- Transaction creation uses DynamoDB TransactWriteCommand
- Ensures transaction, slice, and all products created atomically
- If any write fails, entire transaction rolls back

## Future Enhancements

1. **S3 Integration**
   - Implement real S3 download in Step 1
   - Implement real S3 upload in Step 4

2. **Transaction Completion Endpoint**
   - Add endpoint to mark entire transaction as COMPLETED
   - Validation to ensure all slices are completed first

3. **Monitoring & Observability**
   - CloudWatch metrics for success/failure rates
   - Alerts for failed pingbacks
   - Dashboard for transaction status

4. **Dead Letter Queue**
   - Queue for failed callbacks
   - Retry mechanism for persistent failures

5. **Testing**
   - Unit tests for DynamoDB service
   - Integration tests for end-to-end flow
   - Load testing for concurrent requests

## Troubleshooting

### DynamoDB Connection Issues
- Verify AWS credentials configured
- Check AWS_REGION environment variable
- For local DynamoDB, ensure Docker container running

### Callback Failures
- Check Upstream API is accessible from Downstream
- Verify UPSTREAM_CALLBACK_URL is correct
- Check firewall/network rules

### Build Errors
- Run `npm install` in both directories
- Ensure all dependencies installed correctly
- Check TypeScript version compatibility
