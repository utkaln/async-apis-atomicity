# Implementation Log - Async APIs Project

## Project Overview

This document captures the complete implementation history, decisions, and current state of the Async APIs project (Upstream and Downstream APIs).

## Architecture Summary

Two NestJS applications that communicate asynchronously:
- **Upstream API** (Port 3001): Entry point that accepts client requests, stores them, and fires-and-forgets to Downstream
- **Downstream API** (Port 3002): Processing engine that executes 5-step sequential pipeline and callbacks to Upstream

## Data Model (FINAL - Generalized Names)

### Key Terminology Changes

**Original (Rate-Specific) → Final (Generalized):**
- `rateSequenceId` → `sliceId`
- `lines` → `products`
- `lineId` → `productId`
- `LineDto` → `ProductDto`
- `Line` interface → `Product` interface

### Request Structure

```json
{
  "callbackUrl": "http://localhost:3001/api/v1/callback",
  "sliceId": "1",
  "products": [
    {
      "productId": "ProductA",
      "payloadObject": "1234-abcd-5678-1-ProductA.json"
    },
    {
      "productId": "ProductB",
      "payloadObject": "1234-abcd-5678-1-ProductB.json"
    },
    {
      "productId": "ProductC",
      "payloadObject": "1234-abcd-5678-1-ProductC.json"
    }
  ]
}
```

**Field Explanations:**
- `sliceId`: Identifier for the transaction slice being processed
- `products`: Array of products to process
- `productId`: Identifier for each product (e.g., ProductA, ProductB, ProductC)
- `payloadObject`: S3 key reference where the product's payload data is stored

## Implementation Timeline

### Phase 1: Initial Architecture Design
**Date:** Session Start
**What Was Done:**
- Created comprehensive architecture documentation in `.claude/ARCHITECTURE.md`
- Defined fire-and-forget pattern between APIs
- Designed 5-step sequential pipeline for Downstream
- Created DynamoDB single-table design with GSI
- Planned S3 storage for requests/responses

**Key Files Created:**
- `.claude/ARCHITECTURE.md`
- `.claude/DEPENDENCIES.md`
- `.claude/SETUP.md`
- Environment file templates

### Phase 2: Package Configuration
**Issue:** User uses pnpm, not npm
**What Was Done:**
- Updated both `package.json` files with required dependencies
- Added AWS SDK v3 packages: @aws-sdk/client-dynamodb, @aws-sdk/client-s3, @aws-sdk/lib-dynamodb
- Added NestJS packages: @nestjs/axios, @nestjs/config
- Added utilities: uuid, class-validator, class-transformer

**Dependencies Added:**
```json
{
  "dependencies": {
    "@aws-sdk/client-dynamodb": "^3.689.0",
    "@aws-sdk/client-s3": "^3.689.0",
    "@aws-sdk/lib-dynamodb": "^3.689.0",
    "@nestjs/axios": "^3.1.2",
    "@nestjs/common": "^11.0.1",
    "@nestjs/config": "^3.3.0",
    "@nestjs/core": "^11.0.1",
    "@nestjs/platform-express": "^11.0.1",
    "axios": "^1.7.9",
    "class-transformer": "^0.5.1",
    "class-validator": "^0.14.1",
    "uuid": "^11.0.4"
  },
  "devDependencies": {
    "@types/node": "^22.10.7",
    "@types/uuid": "^10.0.0"
  }
}
```

### Phase 3: Full Implementation with Rate-Specific Names
**What Was Done:**

**Upstream API:**
- Created `ProcessRequestDto` with rateSequenceId and lines
- Created `Transaction` interface with Line type
- Implemented `ProcessService` with:
  - `processRequest()`: Upload to S3, create DynamoDB record, fire-and-forget call
  - `handleCallback()`: Receive callbacks, async processing
  - `processCallback()`: Download response from S3, update DynamoDB
  - `getStatus()`: Query transaction status
- Created supporting services: DynamoDBService, S3Service, HttpClientService
- Implemented retry logic with exponential backoff

**Downstream API:**
- Created `ProcessRequestDto` matching Upstream structure
- Created `ProcessingTransaction` interface with step tracking
- Implemented `ProcessorService` with 5-step pipeline:
  1. **Step 1:** Create DynamoDB record with all step statuses
  2. **Step 2:** Download request from S3
  3. **Step 3:** Process payload (**STUBBED** - logs and simulates 1s per line)
  4. **Step 4:** Upload response to S3
  5. **Step 5:** Callback to Upstream with results
- Each step updates its status in DynamoDB
- Error handling marks transaction as FAILED

**Key Implementation Details:**
- Fire-and-forget: Promise chain without await (line 39-48 in processor.service.ts)
- Immediate 202 responses from both APIs
- Sequential pipeline execution with individual step tracking
- Callback includes processing duration
- Stubbed business logic with detailed TODO comments

### Phase 4: Data Model Generalization
**Date:** Current Session
**Reason:** User requested generic names instead of rate-specific terminology

**Changes Made:**

**Upstream API Files Updated:**
1. `src/modules/process/dto/process-request.dto.ts`
   - `LineDto` → `ProductDto`
   - `lineId` → `productId`
   - `rateSequenceId` → `sliceId`
   - `lines` → `products`

2. `src/common/interfaces/transaction.interface.ts`
   - `Line` interface → `Product` interface
   - Updated Transaction fields

3. `src/modules/process/dto/transaction-response.dto.ts`
   - `LineStatus` → `ProductStatus`
   - Updated fields in `TransactionStatusResponseDto`

4. `src/modules/process/process.service.ts`
   - Updated all logging: "Rate Sequence" → "Slice ID", "Lines" → "Products"
   - Updated S3 metadata: `rate-sequence-id` → `slice-id`, `line-count` → `product-count`
   - Updated DynamoDB transaction creation to use sliceId and products
   - Updated downstream payload to use new field names
   - Updated getStatus response mapping

**Downstream API Files Updated:**
1. `src/modules/processor/dto/process-request.dto.ts`
   - `LineDto` → `ProductDto`
   - `lineId` → `productId`
   - `rateSequenceId` → `sliceId`
   - `lines` → `products`

2. `src/common/interfaces/processing-transaction.interface.ts`
   - `Line` interface → `Product` interface
   - Updated ProcessingTransaction fields

3. `src/modules/processor/processor.service.ts`
   - Updated all logging throughout
   - Updated Step 1 (createRecord) to use sliceId and products
   - Updated Step 3 (processPayload) stubbed logic:
     - Logs "Slice ID" instead of "Rate Sequence ID"
     - Logs "Products to process" instead of "Lines to process"
     - Iterates over `dto.products` with `product.productId`
     - Returns `processedProducts` instead of `processedLines`
     - Simulates 1 second per product
     - TODO comments updated to reference products

**Example Files Updated:**
- `upstream-api/resources/request.json`
  - Changed from IM, GL, DX to ProductA, ProductB, ProductC
  - Changed rateSequenceId to sliceId
  - Changed lines to products

### Phase 5: Dependency Installation Issues
**Problem:** pnpm workspace configuration conflict

**What Happened:**
1. Ran `pnpm install` in both projects
2. Dependencies appeared to install (1.2s) but no node_modules created
3. Build failed with "Cannot find module '@nestjs/common'" errors
4. Discovered pnpm-workspace.yaml at `/Users/utkalnayak/Documents/code/`
5. pnpm was installing to workspace level (../../..)
6. Tried various fixes:
   - Created .npmrc with `node-linker=hoisted`
   - Tried `pnpm install --force`
   - Tried `npm install` - discovered peer dependency conflict
   - @nestjs/axios@3.1.2 requires NestJS 10 but we have NestJS 11

**Root Causes:**
1. Parent directory has pnpm-workspace.yaml affecting subdirectories
2. Peer dependency mismatch between @nestjs/axios and @nestjs/common

**Decision:** User decided to start fresh with npm instead of pnpm

## Current State

### What's Complete ✅

**Code Implementation:**
- All DTOs, interfaces, and services fully implemented
- Field names generalized (sliceId, products, productId)
- Fire-and-forget pattern implemented
- Sequential 5-step pipeline implemented
- Callback mechanism implemented
- Retry logic with exponential backoff
- Error handling and transaction status tracking
- Step 3 stubbed with clear TODO comments

**Documentation:**
- Architecture design document
- Dependencies list
- Setup guide
- Testing guide (needs update for new names)
- CLAUDE.md files for both APIs (need update for new names)

### What Needs To Be Done ❌

**Immediate (Before Rebuilding):**
1. Update documentation with new field names:
   - `.claude/ARCHITECTURE.md`
   - `.claude/TESTING.md`
   - `upstream-api/.claude/CLAUDE.md`
   - `downstream-api/.claude/CLAUDE.md`

**After Rebuild with npm:**
1. Install dependencies with npm
2. Test compilation
3. Create .env files
4. Set up LocalStack
5. Create DynamoDB table and S3 buckets
6. Test end-to-end flow
7. Implement real business logic in Step 3

## File Structure Summary

```
async-apis/
├── .claude/
│   ├── ARCHITECTURE.md          (needs update - has old field names)
│   ├── DEPENDENCIES.md          (complete)
│   ├── SETUP.md                 (complete)
│   ├── TESTING.md               (needs update - has old field names)
│   └── IMPLEMENTATION_LOG.md    (this file)
│
├── upstream-api/
│   ├── .claude/
│   │   └── CLAUDE.md            (needs update - has old field names)
│   ├── src/
│   │   ├── config/
│   │   │   └── configuration.ts
│   │   ├── common/
│   │   │   ├── enums/
│   │   │   │   └── transaction-status.enum.ts
│   │   │   └── interfaces/
│   │   │       └── transaction.interface.ts  ✅ UPDATED
│   │   └── modules/
│   │       ├── dynamodb/
│   │       │   ├── dynamodb.module.ts
│   │       │   └── dynamodb.service.ts
│   │       ├── s3/
│   │       │   ├── s3.module.ts
│   │       │   └── s3.service.ts
│   │       ├── http-client/
│   │       │   ├── http-client.module.ts
│   │       │   └── http-client.service.ts
│   │       └── process/
│   │           ├── process.module.ts
│   │           ├── process.controller.ts
│   │           ├── process.service.ts         ✅ UPDATED
│   │           └── dto/
│   │               ├── process-request.dto.ts ✅ UPDATED
│   │               ├── callback-request.dto.ts
│   │               └── transaction-response.dto.ts ✅ UPDATED
│   ├── resources/
│   │   └── request.json          ✅ UPDATED
│   ├── package.json              ✅ Has all dependencies
│   └── .env.example
│
└── downstream-api/
    ├── .claude/
    │   └── CLAUDE.md             (needs update - has old field names)
    ├── src/
    │   ├── config/
    │   │   └── configuration.ts
    │   ├── common/
    │   │   ├── enums/
    │   │   │   └── processing-status.enum.ts
    │   │   └── interfaces/
    │   │       └── processing-transaction.interface.ts ✅ UPDATED
    │   └── modules/
    │       ├── dynamodb/
    │       │   ├── dynamodb.module.ts
    │       │   └── dynamodb.service.ts
    │       ├── s3/
    │       │   ├── s3.module.ts
    │       │   └── s3.service.ts
    │       ├── http-client/
    │       │   ├── http-client.module.ts
    │       │   └── http-client.service.ts
    │       └── processor/
    │           ├── processor.module.ts
    │           ├── processor.controller.ts
    │           ├── processor.service.ts      ✅ UPDATED
    │           └── dto/
    │               └── process-request.dto.ts ✅ UPDATED
    ├── package.json              ✅ Has all dependencies
    └── .env.example
```

## Key Design Patterns

### 1. Fire-and-Forget HTTP
```typescript
// Upstream calls Downstream without waiting
this.httpClientService.postFireAndForget(downstreamUrl, downstreamPayload);

// Returns 202 immediately to client
return {
  transactionId,
  status: 'PENDING',
  message: 'Request accepted for processing'
};
```

### 2. Async Processing with Callback
```typescript
// Downstream processes asynchronously
this.executeProcessingPipeline(downstreamTransactionId, dto)
  .then(() => { /* success */ })
  .catch((error) => { /* error */ });

// Returns 202 immediately
return {
  transactionId: downstreamTransactionId,
  status: 'PROCESSING',
  message: 'Request accepted for processing'
};
```

### 3. Sequential Pipeline with Step Tracking
```typescript
try {
  await this.stepCreateRecord(...);
  await this.stepDownloadPayload(...);
  await this.stepProcessPayload(...);  // STUBBED
  await this.stepUploadResponse(...);
  await this.stepCallback(...);
} catch (error) {
  await this.handlePipelineError(...);
}
```

Each step updates DynamoDB:
```typescript
processingSteps: {
  createRecord: { status: 'COMPLETED', timestamp: '...' },
  downloadPayload: { status: 'COMPLETED', timestamp: '...' },
  processPayload: { status: 'IN_PROGRESS', timestamp: '...' },
  uploadResponse: { status: 'PENDING', timestamp: '' },
  callback: { status: 'PENDING', timestamp: '', attempts: 0 }
}
```

### 4. Retry Logic with Exponential Backoff
```typescript
async postWithRetry(url: string, data: any) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await axios.post(url, data);
    } catch (error) {
      if (is4xx) throw error;  // Don't retry client errors
      if (attempt < maxRetries) {
        const delay = Math.pow(2, attempt) * 1000;  // 1s, 2s, 4s
        await sleep(delay);
      }
    }
  }
}
```

### 5. DynamoDB Single-Table Design
```typescript
// Upstream transactions
PK: "UPSTREAM#TXN#{transactionId}"
SK: "#METADATA"
GSI1PK: "STATUS#{status}"
GSI1SK: "{createdAt}"

// Downstream transactions
PK: "DOWNSTREAM#TXN#{transactionId}"
SK: "#METADATA"
GSI1PK: "STATUS#{status}"
GSI1SK: "{startedAt}"
```

## Important Implementation Notes

### Stub Implementation (Step 3)
Location: `downstream-api/src/modules/processor/processor.service.ts` lines 173-243

**Current Behavior:**
1. Logs slice ID and number of products
2. Logs each product ID and payload object key
3. Simulates processing time: 1 second × number of products
4. Returns stubbed response with `processed: true` flag

**To Implement Real Logic:**
```typescript
// For each product in dto.products:
for (const product of dto.products) {
  // 1. Download product payload from S3
  const payloadBuffer = await this.s3Service.downloadFromInput(product.payloadObject);
  const payloadData = JSON.parse(payloadBuffer.toString());

  // 2. Execute business logic based on productId
  const result = await this.processProduct(product.productId, payloadData);

  // 3. Upload processed result to S3
  const outputKey = `output/${downstreamTransactionId}/${product.productId}.json`;
  await this.s3Service.uploadToOutput(outputKey, JSON.stringify(result));

  processedProducts.push({
    productId: product.productId,
    inputKey: product.payloadObject,
    outputKey,
    processed: true
  });
}
```

### Configuration Files Needed

**Upstream API `.env`:**
```bash
NODE_ENV=development
PORT=3001
AWS_REGION=us-east-1
AWS_ACCESS_KEY_ID=test
AWS_SECRET_ACCESS_KEY=test
AWS_ENDPOINT=http://localhost:4566
DYNAMODB_TABLE_NAME=async-api-transactions
S3_INPUT_BUCKET=async-api-input
S3_OUTPUT_BUCKET=async-api-output
DOWNSTREAM_API_URL=http://localhost:3002
CALLBACK_BASE_URL=http://localhost:3001
```

**Downstream API `.env`:**
```bash
NODE_ENV=development
PORT=3002
AWS_REGION=us-east-1
AWS_ACCESS_KEY_ID=test
AWS_SECRET_ACCESS_KEY=test
AWS_ENDPOINT=http://localhost:4566
DYNAMODB_TABLE_NAME=async-api-transactions
S3_INPUT_BUCKET=async-api-input
S3_OUTPUT_BUCKET=async-api-output
```

### LocalStack Setup Commands

```bash
# Create DynamoDB table
aws dynamodb create-table \
  --table-name async-api-transactions \
  --attribute-definitions \
    AttributeDefinition=AttributeName=PK,AttributeType=S \
    AttributeDefinition=AttributeName=SK,AttributeType=S \
    AttributeDefinition=AttributeName=GSI1PK,AttributeType=S \
    AttributeDefinition=AttributeName=GSI1SK,AttributeType=S \
  --key-schema \
    AttributeName=PK,KeyType=HASH \
    AttributeName=SK,KeyType=RANGE \
  --global-secondary-indexes \
    "IndexName=GSI1,KeySchema=[{AttributeName=GSI1PK,KeyType=HASH},{AttributeName=GSI1SK,KeyType=RANGE}],Projection={ProjectionType=ALL},ProvisionedThroughput={ReadCapacityUnits=5,WriteCapacityUnits=5}" \
  --provisioned-throughput ReadCapacityUnits=5,WriteCapacityUnits=5 \
  --endpoint-url http://localhost:4566

# Create S3 buckets
aws s3 mb s3://async-api-input --endpoint-url http://localhost:4566
aws s3 mb s3://async-api-output --endpoint-url http://localhost:4566
```

## Test Requests

### Basic Test
```bash
curl -X POST http://localhost:3001/api/v1/process \
  -H "Content-Type: application/json" \
  -d '{
    "callbackUrl": "http://localhost:3001/api/v1/callback",
    "sliceId": "1",
    "products": [
      {
        "productId": "ProductA",
        "payloadObject": "1234-abcd-5678-1-ProductA.json"
      },
      {
        "productId": "ProductB",
        "payloadObject": "1234-abcd-5678-1-ProductB.json"
      },
      {
        "productId": "ProductC",
        "payloadObject": "1234-abcd-5678-1-ProductC.json"
      }
    ]
  }'
```

### Check Status
```bash
curl http://localhost:3001/api/v1/status/{transactionId}
```

## Next Steps After Rebuild

1. **Clean and Rebuild:**
   ```bash
   # Remove existing projects
   rm -rf upstream-api/node_modules upstream-api/dist
   rm -rf downstream-api/node_modules downstream-api/dist

   # OR start completely fresh with Nest CLI
   nest new upstream-api
   nest new downstream-api
   ```

2. **Copy Implementation Files:**
   - Copy all src/ files from current implementation
   - Copy configuration files
   - Ensure package.json has all dependencies

3. **Install with npm:**
   ```bash
   cd upstream-api && npm install --legacy-peer-deps
   cd downstream-api && npm install --legacy-peer-deps
   ```

4. **Build and Test:**
   ```bash
   npm run build
   npm run start:dev
   ```

5. **Test End-to-End:**
   - Submit test request
   - Verify logs in both APIs
   - Check DynamoDB records
   - Verify S3 objects
   - Confirm callback received

## Lessons Learned

1. **pnpm Workspace Conflicts**: Parent directory workspace configuration affects child projects
2. **Peer Dependencies**: NestJS ecosystem has strict version requirements
3. **Generalize Early**: Starting with generic names (sliceId, products) is better than refactoring later
4. **Stub First**: Getting the flow working before implementing complex business logic is valuable
5. **Document Everything**: Architecture decisions, field names, and implementation patterns must be captured

## Reference Links

- NestJS Documentation: https://docs.nestjs.com/
- AWS SDK v3 for JavaScript: https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/
- LocalStack: https://docs.localstack.cloud/
- DynamoDB Best Practices: https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/best-practices.html
