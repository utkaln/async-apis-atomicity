# Downstream API - Development Context

## Overview

This is the **Downstream API** in a two-API async communication system. It receives processing requests from the Upstream API via fire-and-forget calls, executes a 5-step sequential processing pipeline, and sends callbacks to Upstream when complete.

## Architecture Role

**Downstream API** acts as the processing engine:
1. Receives fire-and-forget requests from Upstream (POST /api/v1/process)
2. Returns 202 Accepted immediately
3. Executes 5-step sequential pipeline asynchronously:
   - **Step 1:** Create DynamoDB record to track processing
   - **Step 2:** Download request from S3
   - **Step 3:** Process payload (business logic - **CURRENTLY STUBBED**)
   - **Step 4:** Upload response to S3
   - **Step 5:** Send callback to Upstream with results
4. Updates DynamoDB at each step for observability
5. Handles errors gracefully and marks transactions as FAILED

## Key Design Decisions

### 1. Sequential 5-Step Pipeline
**Decision:** Break processing into explicit, ordered steps with individual status tracking

**Why:**
- Each step can fail independently
- Easy to debug where pipeline broke
- Clear observability (know exactly which step is running)
- Can add retry logic per step if needed
- DynamoDB stores step-by-step progress

**Implementation:** `executeProcessingPipeline()` in processor.service.ts:58

### 2. Immediate 202 Response + Async Processing
**Decision:** Return 202 immediately, execute pipeline in background

**Why:**
- Upstream doesn't wait (true fire-and-forget)
- No HTTP timeouts for long processing
- Can process for minutes/hours if needed
- Resilient to network interruptions after initial request

**Implementation:** Lines 39-48 - Promise chain without await

### 3. Step Status Tracking in DynamoDB
**Decision:** Store status for each processing step in DynamoDB

**Why:**
- Debugging: Know exactly where pipeline failed
- Monitoring: Track how long each step takes
- Observability: Query transactions stuck at specific step
- Resume capability: Could resume from failed step (future enhancement)

**Schema:**
```typescript
processingSteps: {
  createRecord: { status: 'COMPLETED', timestamp: '...' },
  downloadPayload: { status: 'COMPLETED', timestamp: '...' },
  processPayload: { status: 'PENDING', timestamp: '' },
  uploadResponse: { status: 'PENDING', timestamp: '' },
  callback: { status: 'PENDING', timestamp: '', attempts: 0 }
}
```

### 4. Separate Transaction ID
**Decision:** Downstream generates its own transaction ID separate from Upstream's

**Why:**
- Independent tracking in each system
- Upstream ID referenced as `upstreamTransactionId`
- Avoids confusion about which system owns the ID
- Allows Downstream to process same Upstream request multiple times

**Implementation:** Line 30 - `downstreamTransactionId = uuidv4()`

### 5. Stubbed Business Logic (Step 3)
**Decision:** Step 3 (process payload) is intentionally stubbed for gradual development

**Why:**
- Get end-to-end flow working first
- Verify pipeline mechanics before adding complex logic
- Allows testing of Steps 1, 2, 4, 5 independently
- Team can implement business logic incrementally

**Current Behavior:**
- Logs each line to be processed
- Simulates processing time (1 second per line)
- Returns stubbed response with `processed: true` flag
- Includes TODO comments for real implementation

**Location:** `stepProcessPayload()` in processor.service.ts:173-243

### 6. Data Model - Lines Array
**Decision:** Process multiple lines per request, each referencing an S3 payload

**Why:**
- Matches business requirement (rate sequences with multiple line types)
- Each line (IM, GL, DX, etc.) has its own payload in S3
- Scalable: Can process any number of lines
- Future: Can parallelize line processing

**Structure:**
```json
{
  "transactionId": "upstream-uuid",
  "rateSequenceId": "1",
  "lines": [
    {
      "lineId": "IM",
      "payloadObject": "1234-abcd-5678-1-IM.json"  // S3 key
    }
  ],
  "s3RequestKey": "requests/upstream-uuid/timestamp.json",
  "callbackUrl": "http://localhost:3001/api/v1/callback"
}
```

## Implementation Details

### Core Files

#### 1. Processor Service
**File:** `src/modules/processor/processor.service.ts`

This is the heart of Downstream API. Understanding this file is critical.

**Key Methods:**

**`processRequest(dto: ProcessRequestDto)` (Lines 25-56)**
- Entry point for all requests
- Returns 202 immediately with new downstream transaction ID
- Starts pipeline asynchronously (fire-and-forget internally)
- Logs transaction details for debugging

**`executeProcessingPipeline(...)` (Lines 58-100)**
- Orchestrates all 5 steps sequentially
- Wraps in try-catch for error handling
- Calls `handlePipelineError()` if any step fails
- Logs progress at each step

**Step 1: `stepCreateRecord(...)` (Lines 103-137)**
- Creates DynamoDB record with:
  - Transaction metadata
  - All processing steps initialized (most PENDING, createRecord COMPLETED)
  - GSI for status queries
  - Full request data for reference
- **Critical:** This must succeed or entire pipeline aborts

**Step 2: `stepDownloadPayload(...)` (Lines 140-170)**
- Downloads request from S3 using `s3RequestKey`
- Parses JSON payload
- Updates step status to COMPLETED
- On error: marks step as FAILED and throws

**Step 3: `stepProcessPayload(...)` (Lines 173-243) - ⚠️ STUBBED**
- **Current Implementation:**
  ```typescript
  // Logs each line
  dto.lines.forEach((line, index) => {
    this.logger.log(`   Line ${index + 1}: ${line.lineId} → ${line.payloadObject}`);
  });

  // Simulates processing (1 second per line)
  const processingTime = dto.lines.length * 1000;
  await new Promise((resolve) => setTimeout(resolve, processingTime));

  // Returns stubbed response
  return {
    transactionId: downstreamTransactionId,
    upstreamTransactionId: dto.transactionId,
    rateSequenceId: dto.rateSequenceId,
    processedLines: dto.lines.map(line => ({
      lineId: line.lineId,
      inputKey: line.payloadObject,
      processed: true,
      message: 'STUBBED: Line processed',
    })),
    processed: true,
    message: 'STUBBED: This payload was processed by Downstream API'
  };
  ```

- **TODO - Real Implementation Should:**
  1. For each line in `dto.lines`:
     - Download `line.payloadObject` from S3 (it's an S3 key)
     - Parse the payload data
     - Execute business logic (rate calculations, validations, etc.)
     - Generate output for this line
     - Upload processed result back to S3 (per-line output)
  2. Aggregate all line results
  3. Return aggregated response structure
  4. Update step status to COMPLETED

- **Key Insight:** The TODO comments (lines 192-200) explain exactly what needs to be implemented

**Step 4: `stepUploadResponse(...)` (Lines 246-301)**
- Generates output S3 key: `output/{downstreamId}/{timestamp}.json`
- Uploads processed result to S3 output bucket
- Adds metadata: transaction-id, processed-by, processed-at
- Updates step status to COMPLETED
- Updates DynamoDB with `s3OutputKey` field
- On error: marks step as FAILED and throws

**Step 5: `stepCallback(...)` (Lines 304-367)**
- Prepares callback payload:
  ```typescript
  {
    transactionId: upstreamTransactionId,  // Use Upstream's ID
    status: 'COMPLETED',
    s3OutputKey: 'output/...',
    processingDuration: 3456  // milliseconds
  }
  ```
- Sends POST to callback URL with retry logic
- Updates step status to COMPLETED
- Marks overall transaction as COMPLETED
- Updates GSI1PK for status queries

**Helper: `updateStepStatus(...)` (Lines 370-393)**
- Updates individual step status in DynamoDB
- Used by all steps to track progress
- Updates nested object: `processingSteps.{stepName}.status`

**Helper: `handlePipelineError(...)` (Lines 395-433)**
- Called when pipeline fails at any step
- Marks overall transaction as FAILED
- Stores error details (message, code, timestamp)
- Updates GSI1PK to `STATUS#FAILED` for failure queries
- Logs error for debugging

#### 2. DTOs (Data Transfer Objects)
**File:** `src/modules/processor/dto/process-request.dto.ts`

**`LineDto`**
```typescript
class LineDto {
  lineId: string;           // Line identifier (IM, GL, DX, etc.)
  payloadObject: string;    // S3 key reference to line's payload
}
```

**`ProcessRequestDto`**
```typescript
class ProcessRequestDto {
  transactionId: string;     // Upstream's transaction ID
  rateSequenceId: string;    // Rate sequence identifier
  lines: LineDto[];          // Array of lines to process
  s3RequestKey: string;      // S3 key for full request
  callbackUrl: string;       // Where to send callback
}
```

#### 3. Processing Transaction Interface
**File:** `src/common/interfaces/processing-transaction.interface.ts`

**Structure:**
```typescript
interface ProcessingTransaction {
  // DynamoDB keys
  PK: string;                              // "DOWNSTREAM#TXN#{downstreamId}"
  SK: string;                              // "#METADATA"
  GSI1PK: string;                          // "STATUS#{status}"
  GSI1SK: string;                          // "{startedAt}"

  // Transaction data
  EntityType: string;                      // "DownstreamTransaction"
  transactionId: string;                   // Downstream UUID
  upstreamTransactionId: string;           // Upstream's UUID
  rateSequenceId: string;                  // From request
  status: ProcessingStatus;                // PROCESSING, COMPLETED, FAILED
  lines: Line[];                           // Lines being processed
  callbackUrl: string;                     // Where to send callback

  // S3 references
  s3RequestKey: string;                    // Input location
  s3ResponseKey?: string;                  // Output location (after Step 4)

  // Step-by-step tracking
  processingSteps: {
    createRecord: { status: string; timestamp: string };
    downloadPayload: { status: string; timestamp: string };
    processPayload: { status: string; timestamp: string };
    uploadResponse: { status: string; timestamp: string };
    callback: { status: string; timestamp: string; attempts: number };
  };

  // Error tracking
  error?: {
    step: string;          // Which step failed
    message: string;       // Error message
    code: string;          // Error code
    timestamp: string;     // When it failed
  };

  // Timing
  startedAt: string;                       // ISO 8601
  completedAt?: string;                    // ISO 8601
  processingDuration?: number;             // Milliseconds
}
```

#### 4. Supporting Services

**`DynamoDBService`** (`src/modules/dynamodb/dynamodb.service.ts`)
- Wraps AWS SDK v3 DynamoDB client
- Methods: `get()`, `put()`, `update()`, `delete()`, `query()`, `scan()`
- Uses DocumentClient for automatic marshalling
- Removes undefined values automatically

**`S3Service`** (`src/modules/s3/s3.service.ts`)
- Wraps AWS SDK v3 S3 client
- Methods:
  - `downloadFromInput()` - Download from input bucket (Upstream requests)
  - `uploadToOutput()` - Upload to output bucket (processed responses)
  - `delete()`, `list()` - Utility methods
- Returns Buffer for downloads, accepts string/Buffer for uploads

**`HttpClientService`** (`src/modules/http-client/http-client.service.ts`)
- Wraps Axios with retry logic
- Method: `postWithRetry()` - Exponential backoff (1s, 2s, 4s)
- Skips retry for 4xx errors
- Retries 5xx and network errors
- Used for Step 5 callback

## Configuration

### Environment Variables
**File:** `.env`

```bash
# Server
NODE_ENV=development
PORT=3002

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
```

## API Endpoints

### POST /api/v1/process
**Purpose:** Receive processing requests from Upstream API

**Request Body:**
```json
{
  "transactionId": "upstream-uuid",
  "rateSequenceId": "1",
  "lines": [
    {
      "lineId": "IM",
      "payloadObject": "1234-abcd-5678-1-IM.json"
    },
    {
      "lineId": "GL",
      "payloadObject": "1234-abcd-5678-1-GL.json"
    }
  ],
  "s3RequestKey": "requests/upstream-uuid/timestamp.json",
  "callbackUrl": "http://localhost:3001/api/v1/callback"
}
```

**Response:** 202 Accepted
```json
{
  "transactionId": "downstream-uuid",
  "status": "PROCESSING",
  "message": "Request accepted for processing"
}
```

**What Happens:**
1. Generate new downstream transaction ID
2. Return 202 immediately
3. Start async pipeline:
   - Step 1: Create DynamoDB record
   - Step 2: Download from S3
   - Step 3: Process payload (STUBBED - 1s per line)
   - Step 4: Upload to S3
   - Step 5: Callback to Upstream
4. Total time: ~3-4 seconds for 3 lines

### Logs During Processing

```
[ProcessorService] Received processing request - Downstream TxnID: {downstreamId}, Upstream TxnID: {upstreamId}
[ProcessorService] Rate Sequence ID: 1, Lines: 3
[ProcessorService] Lines to process: IM, GL, DX
[ProcessorService] [STEP 1/5] Creating DynamoDB record: {downstreamId}
[ProcessorService] ✓ DynamoDB record created: {downstreamId}
[ProcessorService] [STEP 2/5] Downloading request from S3: {s3RequestKey}
[ProcessorService] ✓ Payload downloaded from S3: {s3RequestKey}
[ProcessorService] [STEP 3/5] Processing payload: {downstreamId}
[ProcessorService] 🔧 STUBBED: Processing payload for {downstreamId}
[ProcessorService]    Rate Sequence ID: 1
[ProcessorService]    Lines to process: 3
[ProcessorService]    Line 1: IM → 1234-abcd-5678-1-IM.json
[ProcessorService]    Line 2: GL → 1234-abcd-5678-1-GL.json
[ProcessorService]    Line 3: DX → 1234-abcd-5678-1-DX.json
[ProcessorService]    Simulating processing time: 3000ms
[ProcessorService] ✓ STUBBED: Payload processed: {downstreamId}
[ProcessorService] [STEP 4/5] Uploading response to S3: {downstreamId}
[ProcessorService] ✓ Response uploaded to S3: output/{downstreamId}/{timestamp}.json
[ProcessorService] [STEP 5/5] Sending callback to Upstream: {callbackUrl}
[ProcessorService] ✓ Callback sent successfully to: {callbackUrl}
[ProcessorService] ✅ All steps completed for: {downstreamId}
```

## Testing

### Local Setup
1. Start LocalStack: `localstack start`
2. Create DynamoDB table and S3 buckets (see root `.claude/TESTING.md`)
3. Start API: `pnpm start:dev`

### Test the Pipeline
**Don't call Downstream directly** - it expects to be called by Upstream

Instead:
1. Start both APIs (Upstream on 3001, Downstream on 3002)
2. Send request to Upstream API
3. Watch logs in both terminals
4. Verify callback received by Upstream

See root `.claude/TESTING.md` for detailed test scenarios.

### Verify DynamoDB Record
```bash
aws dynamodb query \
  --table-name async-api-transactions \
  --key-condition-expression "PK = :pk" \
  --expression-attribute-values '{":pk":{"S":"DOWNSTREAM#TXN#{downstreamId}"}}' \
  --endpoint-url http://localhost:4566
```

Check:
- ✅ All 5 steps show `status: "COMPLETED"`
- ✅ Each step has a timestamp
- ✅ Overall status is `COMPLETED`
- ✅ `s3ResponseKey` is populated

### Verify S3 Output
```bash
aws s3 ls s3://async-api-output/output/ --recursive --endpoint-url http://localhost:4566

# Download and view
aws s3 cp s3://async-api-output/output/{downstreamId}/{timestamp}.json - --endpoint-url http://localhost:4566
```

Should see stubbed response:
```json
{
  "transactionId": "downstream-uuid",
  "upstreamTransactionId": "upstream-uuid",
  "rateSequenceId": "1",
  "processedLines": [
    {
      "lineId": "IM",
      "inputKey": "1234-abcd-5678-1-IM.json",
      "processed": true,
      "message": "STUBBED: Line processed"
    }
  ],
  "processed": true,
  "processedAt": "2025-01-15T10:30:45.123Z",
  "message": "STUBBED: This payload was processed by Downstream API"
}
```

## Implementing Business Logic (Step 3)

**Location:** `src/modules/processor/processor.service.ts` lines 173-243

**Current Stub:**
```typescript
private async stepProcessPayload(
  downstreamTransactionId: string,
  dto: ProcessRequestDto,
  requestData: any,
): Promise<any> {
  // ... stubbed implementation with logs and simulated delay
}
```

**How to Implement Real Logic:**

### 1. Understand Input
- `dto.lines` - Array of lines to process
- Each line has:
  - `lineId` - Type of line (IM, GL, DX, etc.)
  - `payloadObject` - S3 key where line's data is stored

### 2. Process Each Line

```typescript
const processedLines = [];

for (const line of dto.lines) {
  // Download line's payload from S3
  const payloadBuffer = await this.s3Service.downloadFromInput(line.payloadObject);
  const payloadData = JSON.parse(payloadBuffer.toString());

  // Execute business logic based on lineId
  let result;
  switch (line.lineId) {
    case 'IM':
      result = await this.processIMLine(payloadData);
      break;
    case 'GL':
      result = await this.processGLLine(payloadData);
      break;
    case 'DX':
      result = await this.processDXLine(payloadData);
      break;
    default:
      throw new Error(`Unknown line type: ${line.lineId}`);
  }

  // Upload processed result back to S3 (optional, per-line)
  const lineOutputKey = `output/${downstreamTransactionId}/${line.lineId}.json`;
  await this.s3Service.uploadToOutput(
    lineOutputKey,
    JSON.stringify(result),
  );

  processedLines.push({
    lineId: line.lineId,
    inputKey: line.payloadObject,
    outputKey: lineOutputKey,
    processed: true,
  });
}

return {
  transactionId: downstreamTransactionId,
  upstreamTransactionId: dto.transactionId,
  rateSequenceId: dto.rateSequenceId,
  processedLines,
  processedAt: new Date().toISOString(),
};
```

### 3. Create Line Processing Methods

Add private methods for each line type:

```typescript
private async processIMLine(payloadData: any): Promise<any> {
  // IM line business logic
  // Rate calculations, validations, etc.
  return {
    // ... processed IM data
  };
}

private async processGLLine(payloadData: any): Promise<any> {
  // GL line business logic
  return {
    // ... processed GL data
  };
}

private async processDXLine(payloadData: any): Promise<any> {
  // DX line business logic
  return {
    // ... processed DX data
  };
}
```

### 4. Consider Parallel Processing

If lines are independent, process in parallel:

```typescript
const processedLines = await Promise.all(
  dto.lines.map(async (line) => {
    const payloadBuffer = await this.s3Service.downloadFromInput(line.payloadObject);
    const payloadData = JSON.parse(payloadBuffer.toString());
    const result = await this.processLine(line.lineId, payloadData);
    // ... upload and return
  })
);
```

### 5. Add Error Handling

```typescript
try {
  const payloadBuffer = await this.s3Service.downloadFromInput(line.payloadObject);
  // ...
} catch (error) {
  this.logger.error(`Failed to process line ${line.lineId}`, error);
  // Option 1: Fail entire transaction
  throw error;
  // Option 2: Mark line as failed, continue with others
  processedLines.push({
    lineId: line.lineId,
    processed: false,
    error: error.message,
  });
}
```

## Performance Considerations

### Current Performance
- **Step 1 (Create Record):** ~50ms
- **Step 2 (Download):** ~100-200ms
- **Step 3 (Process):** **1000ms × line count** (stubbed)
- **Step 4 (Upload):** ~100-200ms
- **Step 5 (Callback):** ~50-100ms

**Total for 3 lines:** ~3.5 seconds

### Optimization Strategies

**1. Parallel Line Processing**
- Current stub processes sequentially
- Real implementation should process lines in parallel if independent
- Could reduce 3-line processing from 3s to 1s

**2. Stream Large Files**
- Don't load entire payload into memory
- Use S3 streaming: `s3Client.send(new GetObjectCommand({...})).Body.pipe(...)`

**3. Batch DynamoDB Updates**
- Current: Update step status after each step (5 updates)
- Alternative: Batch update at end (1 update)
- Trade-off: Less observability during processing

**4. Async Callback**
- Step 5 already uses retry, but could use message queue (SQS)
- More reliable for delivery guarantees

## Error Scenarios

### Scenario 1: Step 2 Fails (S3 Download)
**Cause:** S3 key doesn't exist or network error

**What Happens:**
1. Step 2 catches error
2. Updates step status to FAILED
3. Throws error to pipeline
4. `handlePipelineError()` called
5. Overall status → FAILED
6. Error stored in DynamoDB with details

**DynamoDB Record:**
```typescript
{
  status: "FAILED",
  processingSteps: {
    createRecord: { status: "COMPLETED", ... },
    downloadPayload: { status: "FAILED", ... },
    processPayload: { status: "PENDING", ... },
    // ... rest PENDING
  },
  error: {
    step: "downloadPayload",  // Inferred from status
    message: "NoSuchKey: The specified key does not exist",
    code: "NoSuchKey",
    timestamp: "..."
  }
}
```

**No callback sent** - Upstream won't receive notification

**Recovery:** Manual retry or dead letter queue (future enhancement)

### Scenario 2: Step 5 Fails (Callback)
**Cause:** Upstream API is down

**What Happens:**
1. HttpClientService retries 3 times (1s, 2s, 4s)
2. All retries fail
3. Step 5 throws error
4. Pipeline marks transaction as FAILED
5. Response IS in S3, but Upstream doesn't know

**This is a critical failure mode to handle**

**Solutions:**
- Add dead letter queue for failed callbacks
- Periodic retry job for failed callbacks
- Webhook fallback mechanism

### Scenario 3: Business Logic Error (Step 3)
**Cause:** Invalid data, calculation error, etc.

**What Happens:**
1. Depends on implementation
2. If error thrown: Same as above scenarios
3. If error caught: Could partially succeed

**Best Practice:** Validate data early, fail fast if critical error

## Future Enhancements

### 1. Resume Failed Transactions
Add endpoint to resume from failed step:
```typescript
POST /api/v1/retry/:downstreamId
```
Read step status, resume from where it failed

### 2. Status Query Endpoint
Add endpoint to check Downstream transaction status:
```typescript
GET /api/v1/status/:downstreamId
```
Return full processing details, useful for debugging

### 3. Parallel Line Processing
Modify Step 3 to process all lines in parallel:
```typescript
const results = await Promise.all(
  dto.lines.map(line => this.processLine(line))
);
```

### 4. Per-Line Callbacks
Instead of single callback at end, callback per line:
```typescript
for (const line of dto.lines) {
  await this.processLine(line);
  await this.callbackForLine(line);
}
```

### 5. Dead Letter Queue
Add SQS queue for failed callbacks:
```typescript
if (callbackFails) {
  await this.sqsService.sendToDeadLetterQueue({
    transactionId,
    callbackUrl,
    payload
  });
}
```

### 6. Metrics and Monitoring
- Step duration metrics (how long each step takes)
- Success/failure rates per step
- Line processing metrics (duration by lineId)
- S3 operation metrics

### 7. Webhook Configuration
Allow different callback URLs per line or per rate sequence:
```typescript
lines: [
  {
    lineId: "IM",
    payloadObject: "...",
    callbackUrl: "http://different-service/callback"  // Optional
  }
]
```

## Common Issues and Solutions

### Issue: Pipeline stuck at Step 2
**Symptoms:** processingSteps.downloadPayload shows PENDING forever

**Causes:**
- S3 key doesn't exist
- S3 credentials wrong
- Network connectivity to S3

**Debug:**
- Check logs for error
- Verify S3 key exists: `aws s3 ls s3://async-api-input/{key}`
- Test S3 access: `aws s3 ls s3://async-api-input/`

### Issue: Callback not being sent
**Symptoms:** Step 5 never completes

**Causes:**
- Upstream API unreachable
- Callback URL wrong
- Firewall blocking outbound calls

**Debug:**
- Check logs for retry attempts
- Verify callback URL: `curl {callbackUrl}`
- Check network connectivity from Downstream

### Issue: Transaction not found in DynamoDB
**Symptoms:** No record after submitting request

**Causes:**
- Step 1 failed before record created
- DynamoDB connection issue
- Wrong table name

**Debug:**
- Check logs immediately after request
- Verify DynamoDB table exists
- Check AWS credentials and endpoint

## Related Documentation

- **Root Architecture:** `/async-apis/.claude/ARCHITECTURE.md` - Full system design
- **Testing Guide:** `/async-apis/.claude/TESTING.md` - End-to-end testing
- **Setup Guide:** `/async-apis/.claude/SETUP.md` - Installation and deployment
- **Upstream API:** `/async-apis/upstream-api/.claude/CLAUDE.md` - Upstream context

## Development History

### Phase 1: Initial Implementation
- Created NestJS application structure
- Implemented POST /process endpoint
- Built 5-step sequential pipeline
- Added DynamoDB, S3, HTTP client services
- Stubbed Step 3 (business logic)

### Phase 2: Data Model Refinement
**Critical Change:** Refactored from generic "payload" to "rateSequenceId + lines" structure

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

**Reason:** Matched actual business requirement from Upstream's `resources/request.json`

**Impact:**
- Updated ProcessRequestDto to include lines array
- Enhanced stub logging to show each line
- Updated ProcessingTransaction interface
- Changed stub to simulate 1s per line (scalable timing)
- Added TODO comments explaining real implementation

### Phase 3: Step Status Tracking Enhancement
- Added individual status tracking for all 5 steps
- Each step updates its own status in DynamoDB
- Added `updateStepStatus()` helper method
- Improved error handling with step-specific failures

## Key Learnings

1. **Sequential pipelines need explicit step tracking** - Store status for each step, not just overall status

2. **Stub first, implement later** - Get the pipeline mechanics working before adding complex business logic

3. **Error handling at every step** - Each step can fail independently, handle gracefully

4. **Async all the way** - Even the endpoint itself processes asynchronously

5. **Observability is critical** - Rich logging and step tracking makes debugging 10x easier

6. **S3 for data transfer** - Don't pass large payloads through HTTP, use S3 references

7. **Callback reliability matters** - Network issues happen, need retry and eventually dead letter queue