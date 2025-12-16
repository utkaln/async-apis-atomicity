# Upstream API - Development Context

## Overview

This is the **Upstream API** in a two-API async communication system. It receives processing requests from clients, stores them in S3, creates transaction records in DynamoDB, and initiates fire-and-forget calls to the Downstream API. Once Downstream completes processing, it receives callbacks with the results.

## Architecture Role

**Upstream API** acts as the entry point and orchestrator:
1. Accepts client requests (POST /api/v1/process)
2. Stores request in S3 for audit trail
3. Creates transaction record in DynamoDB
4. Initiates fire-and-forget call to Downstream API
5. Returns 202 Accepted immediately to client
6. Receives callback from Downstream when processing completes
7. Downloads results from S3
8. Updates transaction status
9. Provides status endpoint for clients to check progress

## Key Design Decisions

### 1. Fire-and-Forget Pattern
**Decision:** Use fire-and-forget HTTP calls instead of waiting for Downstream response

**Why:**
- Client gets immediate response (202 Accepted)
- No timeout issues with long-running processing
- Upstream isn't blocked by Downstream processing time
- Horizontal scaling is easier (no connection pooling issues)

**Implementation:** `HttpClientService.postFireAndForget()` initiates async call without awaiting

### 2. Transaction Tracking in DynamoDB
**Decision:** Single-table design with PK/SK and GSI for status queries

**Why:**
- Efficient queries by transaction ID
- GSI allows querying by status (e.g., find all PENDING transactions)
- Supports future additions (like querying by rate sequence ID)

**Schema:**
```
PK: "UPSTREAM#TXN#{transactionId}"
SK: "#METADATA"
GSI1PK: "STATUS#{status}"  (for status-based queries)
GSI1SK: "{createdAt}"      (for time-based ordering)
```

### 3. S3 for Request/Response Storage
**Decision:** Store full request and response payloads in S3, not DynamoDB

**Why:**
- DynamoDB has 400KB item size limit
- Large payloads with multiple lines can exceed this
- S3 is cheaper for large object storage
- Keeps DynamoDB fast for transaction metadata queries

**Structure:**
- Input bucket: `requests/{transactionId}/{timestamp}.json`
- Output bucket: `output/{downstreamId}/{timestamp}.json` (from Downstream)

### 4. Callback Processing
**Decision:** Callback endpoint also returns 202 and processes asynchronously

**Why:**
- Downstream doesn't wait for callback to complete
- Protects Downstream from hanging if Upstream is slow
- Consistent async pattern throughout system

### 5. Data Model - Lines Array
**Decision:** Request contains `rateSequenceId` and array of `lines`

**Why:**
- Matches actual business requirement (multi-line rate processing)
- Each line references an S3 key for its payload
- Allows tracking processing status per line (future enhancement)

**Structure:**
```json
{
  "callbackUrl": "http://localhost:3001/api/v1/callback",
  "rateSequenceId": "1",
  "lines": [
    {
      "lineId": "IM",
      "payloadObject": "1234-abcd-5678-1-IM.json"
    }
  ]
}
```

## Implementation Details

### Core Files

#### 1. Process Service
**File:** `src/modules/process/process.service.ts`

**Key Methods:**

**`processRequest(dto: ProcessRequestDto)`**
- Main entry point for client requests
- Steps:
  1. Generate UUID transaction ID
  2. Upload full request to S3 (input bucket)
  3. Create DynamoDB transaction record (status: PENDING)
  4. Fire-and-forget call to Downstream API
  5. Return 202 with transaction ID
- **Line 87:** Fire-and-forget call - this is critical, it doesn't await

**`handleCallback(dto: CallbackRequestDto)`**
- Receives callbacks from Downstream
- Returns 202 immediately
- Starts async processing in background
- **Line 105-111:** Async processing without blocking response

**`processCallback(...)` (private)**
- Downloads response from S3 if status is COMPLETED
- Updates DynamoDB with:
  - New status (COMPLETED or FAILED)
  - S3 response key
  - Response data
  - Error details (if failed)
  - Processing duration
- Updates GSI1PK for status-based queries

**`getStatus(transactionId: string)`**
- Queries DynamoDB by transaction ID
- Returns full transaction details including response data
- Throws 404 if transaction not found

#### 2. DTOs (Data Transfer Objects)
**Files:**
- `src/modules/process/dto/process-request.dto.ts` - Client request structure
- `src/modules/process/dto/callback-request.dto.ts` - Downstream callback structure
- `src/modules/process/dto/transaction-response.dto.ts` - Status response structure

**Key Classes:**

**`LineDto`**
```typescript
{
  lineId: string;           // Line identifier (e.g., "IM", "GL", "DX")
  payloadObject: string;    // S3 key reference to line payload
}
```

**`ProcessRequestDto`**
```typescript
{
  callbackUrl?: string;     // Optional, defaults to configured URL
  rateSequenceId: string;   // Rate sequence identifier
  lines: LineDto[];         // Array of lines to process
}
```

**`CallbackRequestDto`**
```typescript
{
  transactionId: string;           // Upstream transaction ID
  status: TransactionStatus;       // COMPLETED or FAILED
  s3OutputKey?: string;            // S3 key for response (if COMPLETED)
  error?: { message, code };       // Error details (if FAILED)
  processingDuration?: number;     // Time in milliseconds
}
```

#### 3. Transaction Interface
**File:** `src/common/interfaces/transaction.interface.ts`

**Structure:**
```typescript
interface Transaction {
  // DynamoDB keys
  PK: string;                      // "UPSTREAM#TXN#{transactionId}"
  SK: string;                      // "#METADATA"
  GSI1PK: string;                  // "STATUS#{status}"
  GSI1SK: string;                  // "{createdAt}" for ordering

  // Transaction data
  EntityType: string;              // "UpstreamTransaction"
  transactionId: string;           // UUID
  rateSequenceId: string;          // From client request
  status: TransactionStatus;       // PENDING, COMPLETED, FAILED
  callbackUrl: string;             // Where to receive callbacks
  lines: Line[];                   // Array of lines to process

  // S3 references
  s3RequestKey: string;            // Input bucket location
  s3ResponseKey?: string;          // Output bucket location (after callback)

  // Response data
  responseData?: any;              // Full response from Downstream
  error?: { message, code };       // Error details if failed

  // Timestamps
  createdAt: string;               // ISO 8601
  updatedAt: string;               // ISO 8601
  completedAt?: string;            // ISO 8601
  totalDuration?: number;          // Milliseconds
}
```

#### 4. Supporting Services

**`DynamoDBService`** (`src/modules/dynamodb/dynamodb.service.ts`)
- Wraps AWS SDK v3 DynamoDB client
- Provides simplified methods: `get()`, `put()`, `update()`, `delete()`, `query()`, `scan()`
- Uses DocumentClient for automatic marshalling
- Removes undefined values automatically

**`S3Service`** (`src/modules/s3/s3.service.ts`)
- Wraps AWS SDK v3 S3 client
- Methods:
  - `uploadToInput()` - Upload to input bucket
  - `downloadFromOutput()` - Download from output bucket (Downstream responses)
  - `delete()` - Delete object
  - `list()` - List objects by prefix
- Sets ContentType to `application/json` automatically

**`HttpClientService`** (`src/modules/http-client/http-client.service.ts`)
- Wraps Axios with retry logic
- Methods:
  - `postWithRetry()` - POST with exponential backoff (1s, 2s, 4s)
  - `postFireAndForget()` - Async POST without waiting
- Skips retry for 4xx errors (client errors are not transient)
- Retries 5xx errors and network failures

## Configuration

### Environment Variables
**File:** `.env`

```bash
# Server
NODE_ENV=development
PORT=3001

# AWS Configuration
AWS_REGION=us-east-1
AWS_ACCESS_KEY_ID=test
AWS_SECRET_ACCESS_KEY=test
AWS_ENDPOINT=http://localhost:4566  # LocalStack for local dev

# DynamoDB
DYNAMODB_TABLE_NAME=async-api-transactions

# S3
S3_INPUT_BUCKET=async-api-input
S3_OUTPUT_BUCKET=async-api-output

# Downstream API
DOWNSTREAM_API_URL=http://localhost:3002

# Callback URL (where this API receives callbacks)
CALLBACK_BASE_URL=http://localhost:3001
```

### Config Module
**File:** `src/config/configuration.ts`

Structured configuration:
```typescript
{
  app: { nodeEnv, port },
  aws: {
    region,
    credentials: { accessKeyId, secretAccessKey },
    endpoint,
    dynamodb: { tableName },
    s3: { inputBucket, outputBucket }
  },
  downstream: { apiUrl },
  callback: { baseUrl }
}
```

## API Endpoints

### POST /api/v1/process
**Purpose:** Accept processing requests from clients

**Request Body:**
```json
{
  "callbackUrl": "http://localhost:3001/api/v1/callback",
  "rateSequenceId": "1",
  "lines": [
    {
      "lineId": "IM",
      "payloadObject": "1234-abcd-5678-1-IM.json"
    }
  ]
}
```

**Response:** 202 Accepted
```json
{
  "transactionId": "uuid",
  "status": "PENDING",
  "message": "Request accepted for processing"
}
```

**What Happens:**
1. Request uploaded to S3
2. DynamoDB record created
3. Fire-and-forget call to Downstream
4. Immediate return to client

### POST /api/v1/callback
**Purpose:** Receive callbacks from Downstream API

**Request Body:**
```json
{
  "transactionId": "uuid",
  "status": "COMPLETED",
  "s3OutputKey": "output/downstream-id/timestamp.json",
  "processingDuration": 3456
}
```

**Response:** 202 Accepted
```json
{
  "message": "Callback received",
  "transactionId": "uuid"
}
```

**What Happens:**
1. Immediate 202 response to Downstream
2. Async processing:
   - Download response from S3
   - Update DynamoDB with status, response data, duration
   - Update GSI for status queries

### GET /api/v1/status/:transactionId
**Purpose:** Check transaction status

**Response:** 200 OK
```json
{
  "transactionId": "uuid",
  "rateSequenceId": "1",
  "status": "COMPLETED",
  "callbackUrl": "http://localhost:3001/api/v1/callback",
  "lines": [
    {
      "lineId": "IM",
      "payloadObject": "1234-abcd-5678-1-IM.json"
    }
  ],
  "s3RequestKey": "requests/uuid/timestamp.json",
  "s3ResponseKey": "output/downstream-id/timestamp.json",
  "responseData": { /* full response from Downstream */ },
  "createdAt": "2025-01-15T10:30:40.000Z",
  "completedAt": "2025-01-15T10:30:48.000Z",
  "totalDuration": 8234
}
```

**Response:** 404 Not Found (if transaction doesn't exist)

## Testing

### Local Setup
1. Start LocalStack: `localstack start`
2. Create DynamoDB table and S3 buckets (see `.claude/TESTING.md`)
3. Start API: `pnpm start:dev`

### Sample Request
```bash
curl -X POST http://localhost:3001/api/v1/process \
  -H "Content-Type: application/json" \
  -d '{
    "callbackUrl": "http://localhost:3001/api/v1/callback",
    "rateSequenceId": "1",
    "lines": [
      {
        "lineId": "IM",
        "payloadObject": "test-payload.json"
      }
    ]
  }'
```

### Expected Behavior
1. Immediate 202 response with transaction ID
2. Request stored in S3: `s3://async-api-input/requests/{id}/{timestamp}.json`
3. DynamoDB record created with status PENDING
4. Fire-and-forget call to Downstream API logged
5. After Downstream completes (~1-2 seconds per line):
   - Callback received
   - Response downloaded from S3
   - DynamoDB updated to COMPLETED
6. GET /status returns full details including response data

## Future Enhancements

### 1. Per-Line Status Tracking
Currently we track overall transaction status. Could enhance to track each line individually:
```typescript
lines: [
  {
    lineId: "IM",
    payloadObject: "...",
    status: "COMPLETED",
    s3ProcessedKey: "..."
  }
]
```

### 2. Webhook Notifications
Add optional webhook to notify external systems when transaction completes:
```typescript
interface ProcessRequestDto {
  webhookUrl?: string;  // Client's webhook for notifications
  // ... existing fields
}
```

### 3. Retry Failed Transactions
Add endpoint to retry failed transactions:
```typescript
POST /api/v1/retry/:transactionId
```

### 4. Query by Rate Sequence
Add GSI on rateSequenceId to query all transactions for a rate sequence:
```typescript
GET /api/v1/status/rate-sequence/:rateSequenceId
```

### 5. Bulk Status Query
Query multiple transactions at once:
```typescript
POST /api/v1/status/bulk
Body: { transactionIds: ["uuid1", "uuid2"] }
```

### 6. Metrics and Monitoring
- Processing duration percentiles (p50, p95, p99)
- Success/failure rates
- Callback retry counts
- S3 upload/download times

## Common Issues and Solutions

### Issue: Callback not received
**Symptoms:** Transaction stuck at PENDING status

**Debug Steps:**
1. Check Downstream API logs - did it complete?
2. Check callback URL configuration
3. Verify Upstream API is reachable from Downstream
4. Check HttpClientService retry logs

### Issue: Response data not showing in status endpoint
**Symptoms:** `responseData` field is null even though status is COMPLETED

**Causes:**
- S3 download failed during callback processing
- Check logs: "Failed to download response from S3"
- Verify S3OutputKey in callback is correct
- Check S3 bucket permissions

### Issue: Transaction not found (404)
**Symptoms:** GET /status returns 404

**Causes:**
- Transaction ID typo
- DynamoDB connection issue
- Wrong table name in configuration

## Related Documentation

- **Root Architecture:** `/async-apis/.claude/ARCHITECTURE.md` - Full system design
- **Testing Guide:** `/async-apis/.claude/TESTING.md` - End-to-end testing
- **Setup Guide:** `/async-apis/.claude/SETUP.md` - Installation and deployment
- **Downstream API:** `/async-apis/downstream-api/.claude/CLAUDE.md` - Downstream context

## Development History

### Phase 1: Initial Implementation
- Created NestJS application structure
- Implemented basic endpoints (POST /process, POST /callback, GET /status)
- Added DynamoDB, S3, and HTTP client services
- Implemented fire-and-forget pattern

### Phase 2: Data Model Refinement
**Critical Change:** Refactored from generic "payload" to specific "rateSequenceId + lines" structure

**Before:**
```typescript
{ payload: any }
```

**After:**
```typescript
{
  rateSequenceId: string,
  lines: [{ lineId, payloadObject }]
}
```

**Reason:** Matched actual business requirement from `resources/request.json`

**Impact:** Updated all DTOs, interfaces, and service logic to handle lines array

### Phase 3: Callback Processing Enhancement
- Made callback processing fully asynchronous
- Added S3 response download in callback handler
- Store full responseData in DynamoDB for status queries
- Added processing duration tracking

## Key Learnings

1. **Fire-and-forget is powerful but requires callbacks** - Client gets instant response, but you need a robust callback mechanism to report results

2. **Async processing everywhere** - Both the main endpoint AND the callback endpoint process asynchronously to avoid blocking

3. **S3 for large payloads** - Don't try to store large objects in DynamoDB, use S3 and store references

4. **Status tracking is essential** - Clients need a way to check progress since they don't wait for completion

5. **Retry logic matters** - Network issues happen, exponential backoff prevents thundering herd

6. **Single-table design scales** - DynamoDB single-table with GSI allows efficient queries without multiple tables