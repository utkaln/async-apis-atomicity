# Testing Guide - Async APIs

This guide provides step-by-step instructions for testing the Upstream and Downstream API integration.

## Prerequisites

1. **Install Dependencies** (Already completed)
   ```bash
   cd upstream-api && pnpm install
   cd ../downstream-api && pnpm install
   ```

2. **Set Up Environment Variables**

   Copy the example files and configure them:

   ```bash
   # Upstream API
   cp upstream-api/.env.example upstream-api/.env

   # Downstream API
   cp downstream-api/.env.example downstream-api/.env
   ```

   For local testing with LocalStack:
   - Set `AWS_ENDPOINT=http://localhost:4566`
   - Use dummy credentials: `AWS_ACCESS_KEY_ID=test`, `AWS_SECRET_ACCESS_KEY=test`
   - Set `AWS_REGION=us-east-1`

3. **Start LocalStack** (for local AWS services)
   ```bash
   localstack start
   ```

4. **Create AWS Resources**
   ```bash
   # Create DynamoDB tables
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

## Starting the APIs

### Terminal 1: Start Downstream API
```bash
cd downstream-api
pnpm start:dev
```

Expected output:
```
[Nest] INFO  Downstream API is running on port 3002
```

### Terminal 2: Start Upstream API
```bash
cd upstream-api
pnpm start:dev
```

Expected output:
```
[Nest] INFO  Upstream API is running on port 3001
```

## Test Scenario 1: Basic Request (3 Lines)

This test uses the exact structure from `upstream-api/resources/request.json`.

### Step 1: Submit Processing Request

```bash
curl -X POST http://localhost:3001/api/v1/process \
  -H "Content-Type: application/json" \
  -d '{
    "callbackUrl": "http://localhost:3001/api/v1/callback",
    "rateSequenceId": "1",
    "lines": [
      {
        "lineId": "IM",
        "payloadObject": "1234-abcd-5678-1-IM.json"
      },
      {
        "lineId": "GL",
        "payloadObject": "1234-abcd-5678-1-GL.json"
      },
      {
        "lineId": "DX",
        "payloadObject": "1234-abcd-5678-1-DX.json"
      }
    ]
  }'
```

**Expected Response** (202 Accepted):
```json
{
  "transactionId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "status": "PENDING",
  "message": "Request accepted for processing"
}
```

**Save the `transactionId`** - you'll need it to check status!

### Step 2: Verify Logs

**Upstream API Logs** should show:
```
[ProcessService] Processing request - Transaction ID: {txnId}, Rate Sequence: 1
[ProcessService] Lines to process: 3
[ProcessService] Uploaded request to S3: requests/{txnId}/{timestamp}.json
[ProcessService] Created DynamoDB record: {txnId}
[HttpClientService] Fire-and-forget request initiated: http://localhost:3002/api/v1/process
```

**Downstream API Logs** should show (after ~1-2 seconds):
```
[ProcessorService] Received processing request - Downstream TxnID: {downstreamId}, Upstream TxnID: {txnId}
[ProcessorService] Rate Sequence ID: 1, Lines: 3
[ProcessorService] Lines to process: IM, GL, DX
[ProcessorService] [STEP 1/5] Creating DynamoDB record: {downstreamId}
[ProcessorService] ✓ DynamoDB record created: {downstreamId}
[ProcessorService] [STEP 2/5] Downloading request from S3: requests/{txnId}/{timestamp}.json
[ProcessorService] ✓ Payload downloaded from S3: requests/{txnId}/{timestamp}.json
[ProcessorService] [STEP 3/5] Processing payload: {downstreamId}
[ProcessorService] 🔧 STUBBED: Processing payload for {downstreamId}
[ProcessorService]    Rate Sequence ID: 1
[ProcessorService]    Lines to process: 3
[ProcessorService]    Line 1: IM → 1234-abcd-5678-1-IM.json
[ProcessorService]    Line 2: GL → 1234-abcd-5678-1-GL.json
[ProcessorService]    Line 3: DX → 1234-abcd-5678-1-DX.json
[ProcessorService]    Simulating processing time: 3000ms
```

After 3 seconds (1 second per line):
```
[ProcessorService] ✓ STUBBED: Payload processed: {downstreamId}
[ProcessorService] [STEP 4/5] Uploading response to S3: {downstreamId}
[ProcessorService] ✓ Response uploaded to S3: output/{downstreamId}/{timestamp}.json
[ProcessorService] [STEP 5/5] Sending callback to Upstream: http://localhost:3001/api/v1/callback
[ProcessorService] ✓ Callback sent successfully to: http://localhost:3001/api/v1/callback
[ProcessorService] ✅ All steps completed for: {downstreamId}
```

**Upstream API Logs** (after callback received):
```
[ProcessService] Received callback for transaction: {txnId} with status: COMPLETED
[ProcessService] Downloaded response from S3: output/{downstreamId}/{timestamp}.json
[ProcessService] Updated DynamoDB record for transaction: {txnId}
[ProcessService] Callback processing completed for: {txnId}
```

### Step 3: Check Transaction Status

```bash
curl http://localhost:3001/api/v1/status/{transactionId}
```

**Expected Response** (COMPLETED):
```json
{
  "transactionId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "rateSequenceId": "1",
  "status": "COMPLETED",
  "callbackUrl": "http://localhost:3001/api/v1/callback",
  "lines": [
    {
      "lineId": "IM",
      "payloadObject": "1234-abcd-5678-1-IM.json"
    },
    {
      "lineId": "GL",
      "payloadObject": "1234-abcd-5678-1-GL.json"
    },
    {
      "lineId": "DX",
      "payloadObject": "1234-abcd-5678-1-DX.json"
    }
  ],
  "s3RequestKey": "requests/{txnId}/{timestamp}.json",
  "s3ResponseKey": "output/{downstreamId}/{timestamp}.json",
  "responseData": {
    "transactionId": "{downstreamId}",
    "upstreamTransactionId": "{txnId}",
    "rateSequenceId": "1",
    "processedLines": [
      {
        "lineId": "IM",
        "inputKey": "1234-abcd-5678-1-IM.json",
        "processed": true,
        "message": "STUBBED: Line processed"
      },
      {
        "lineId": "GL",
        "inputKey": "1234-abcd-5678-1-GL.json",
        "processed": true,
        "message": "STUBBED: Line processed"
      },
      {
        "lineId": "DX",
        "inputKey": "1234-abcd-5678-1-DX.json",
        "processed": true,
        "message": "STUBBED: Line processed"
      }
    ],
    "processed": true,
    "processedAt": "2025-01-15T10:30:45.123Z",
    "message": "STUBBED: This payload was processed by Downstream API"
  },
  "createdAt": "2025-01-15T10:30:40.000Z",
  "completedAt": "2025-01-15T10:30:48.000Z",
  "totalDuration": 8234
}
```

## Test Scenario 2: Single Line Request

Test with just one line to verify scaling:

```bash
curl -X POST http://localhost:3001/api/v1/process \
  -H "Content-Type: application/json" \
  -d '{
    "callbackUrl": "http://localhost:3001/api/v1/callback",
    "rateSequenceId": "2",
    "lines": [
      {
        "lineId": "IM",
        "payloadObject": "test-single-line.json"
      }
    ]
  }'
```

**Expected Processing Time**: ~1 second (1 line × 1 second)

## Test Scenario 3: Custom Callback URL

Test with a different callback URL:

```bash
curl -X POST http://localhost:3001/api/v1/process \
  -H "Content-Type: application/json" \
  -d '{
    "callbackUrl": "http://localhost:3001/api/v1/callback",
    "rateSequenceId": "3",
    "lines": [
      {
        "lineId": "TEST",
        "payloadObject": "custom-callback-test.json"
      }
    ]
  }'
```

## Verification Checklist

After running tests, verify:

### 1. DynamoDB Records

**Upstream Transactions:**
```bash
aws dynamodb query \
  --table-name async-api-transactions \
  --key-condition-expression "PK = :pk" \
  --expression-attribute-values '{":pk":{"S":"UPSTREAM#TXN#{transactionId}"}}' \
  --endpoint-url http://localhost:4566
```

Check for:
- ✅ `status = "COMPLETED"`
- ✅ `rateSequenceId` matches request
- ✅ `lines` array stored correctly
- ✅ `s3RequestKey` and `s3ResponseKey` populated
- ✅ `completedAt` timestamp exists

**Downstream Transactions:**
```bash
aws dynamodb query \
  --table-name async-api-transactions \
  --key-condition-expression "PK = :pk" \
  --expression-attribute-values '{":pk":{"S":"DOWNSTREAM#TXN#{downstreamId}"}}' \
  --endpoint-url http://localhost:4566
```

Check for:
- ✅ All 5 processing steps show `status: "COMPLETED"`
- ✅ Each step has a timestamp
- ✅ `processingDuration` is recorded

### 2. S3 Objects

**Input Bucket (Request Storage):**
```bash
aws s3 ls s3://async-api-input/requests/ --recursive --endpoint-url http://localhost:4566
```

**Output Bucket (Response Storage):**
```bash
aws s3 ls s3://async-api-output/output/ --recursive --endpoint-url http://localhost:4566
```

**Download and View Response:**
```bash
aws s3 cp s3://async-api-output/output/{downstreamId}/{timestamp}.json - --endpoint-url http://localhost:4566
```

### 3. HTTP Status Codes

- ✅ POST /api/v1/process → **202 Accepted** (not 200)
- ✅ POST /api/v1/callback → **202 Accepted** (not 200)
- ✅ GET /api/v1/status/{id} → **200 OK** (or 404 if not found)

### 4. Fire-and-Forget Pattern

- ✅ Upstream API returns immediately (within ~50ms)
- ✅ Downstream processing happens asynchronously
- ✅ No blocking or waiting for Downstream to complete
- ✅ Callback updates Upstream after completion

## Troubleshooting

### Issue: "Connection refused" to Downstream API

**Solution:** Ensure Downstream API is running on port 3002
```bash
curl http://localhost:3002/health
```

### Issue: "Table not found" error

**Solution:** Create DynamoDB table (see Prerequisites section)

### Issue: "Bucket does not exist" error

**Solution:** Create S3 buckets (see Prerequisites section)

### Issue: Callback not received

**Check:**
1. Downstream logs show "Callback sent successfully"
2. Upstream callback URL is correct
3. No network firewall blocking localhost connections
4. Check HTTP client retry logs for errors

### Issue: Status stuck at PENDING

**Check:**
1. Downstream API is running
2. Fire-and-forget call was initiated (check Upstream logs)
3. Check Downstream logs for pipeline errors
4. Verify DynamoDB and S3 credentials are correct

## Performance Expectations

### Response Times

- **POST /process** (Upstream): < 100ms (returns immediately)
- **POST /process** (Downstream): < 50ms (starts async pipeline)
- **POST /callback** (Upstream): < 50ms (starts async callback processing)

### Processing Times

- **Total Pipeline** (Downstream): ~1 second per line + overhead
  - Step 1 (Create Record): ~50ms
  - Step 2 (Download S3): ~100-200ms
  - Step 3 (Process): **1000ms × line count** (stubbed simulation)
  - Step 4 (Upload S3): ~100-200ms
  - Step 5 (Callback): ~50-100ms

**Example:** 3-line request = ~3.5 seconds total

### Retry Behavior

If callback fails:
- Attempt 1: Immediate
- Attempt 2: After 1 second
- Attempt 3: After 2 seconds
- Attempt 4: After 4 seconds
- **Total retry time**: Up to 7 seconds

## Next Steps

### 1. Implement Business Logic

Replace the stub in `downstream-api/src/modules/processor/processor.service.ts`:

```typescript
// Find this method (lines 173-243)
private async stepProcessPayload(
  downstreamTransactionId: string,
  dto: ProcessRequestDto,
  requestData: any,
): Promise<any> {
  // TODO: Replace stubbed logic with actual processing
  // For each line in dto.lines:
  //   1. Download line.payloadObject from S3
  //   2. Process the payload data
  //   3. Generate output
  //   4. Upload processed result back to S3
  // Return aggregated response
}
```

### 2. Add Monitoring

- CloudWatch metrics for processing duration
- Alarms for failed transactions
- Dashboard showing transaction counts by status

### 3. Add Error Handling

- Dead letter queue for failed callbacks
- Retry with exponential backoff for S3/DynamoDB errors
- Graceful degradation when services are unavailable

### 4. Deploy to AWS

- Use Terraform scripts from `.claude/SETUP.md`
- Configure real AWS credentials
- Update environment variables with production endpoints
- Set up VPC and security groups for API communication

## Test Data Files

The test requests reference S3 keys like `1234-abcd-5678-1-IM.json`. For full end-to-end testing, you'll need to upload sample payload files to S3:

```bash
# Example payload structure
echo '{
  "lineId": "IM",
  "data": {
    "field1": "value1",
    "field2": "value2"
  }
}' > sample-payload.json

aws s3 cp sample-payload.json s3://async-api-input/1234-abcd-5678-1-IM.json --endpoint-url http://localhost:4566
```

Then update Step 3 to actually download and process these files.