# Rebuild Guide - Starting Fresh with npm

This guide will help you rebuild the Upstream and Downstream APIs using npm instead of pnpm, avoiding workspace conflicts.

## Why Rebuild?

The current implementation encountered pnpm workspace configuration conflicts from a parent directory (`/Users/utkalnayak/Documents/code/pnpm-workspace.yaml`), preventing proper dependency installation.

## What to Preserve

Before deleting anything, ensure these files are backed up (they already exist in the current implementation):

### Code Files (All Updated with Generalized Names ✅)
- `upstream-api/src/**/*` - All source code
- `downstream-api/src/**/*` - All source code
- `upstream-api/resources/request.json` - Example request
- Both `.env.example` files

### Documentation Files
- `.claude/ARCHITECTURE.md` (needs field name updates)
- `.claude/DEPENDENCIES.md`
- `.claude/SETUP.md`
- `.claude/TESTING.md` (needs field name updates)
- `.claude/IMPLEMENTATION_LOG.md` (complete history)
- `upstream-api/.claude/CLAUDE.md` (needs field name updates)
- `downstream-api/.claude/CLAUDE.md` (needs field name updates)

## Option 1: Clean Current Projects (Recommended)

This keeps your existing code and just fixes dependencies.

### Step 1: Clean Existing Projects

```bash
cd /Users/utkalnayak/Documents/code/local/async-apis

# Remove build artifacts and dependencies
rm -rf upstream-api/node_modules
rm -rf upstream-api/dist
rm -rf upstream-api/pnpm-lock.yaml
rm -rf upstream-api/.npmrc

rm -rf downstream-api/node_modules
rm -rf downstream-api/dist
rm -rf downstream-api/pnpm-lock.yaml
rm -rf downstream-api/.npmrc
```

### Step 2: Install with npm

```bash
# Upstream API
cd upstream-api
npm install --legacy-peer-deps

# Verify installation
ls node_modules/@nestjs/common  # Should show files

# Downstream API
cd ../downstream-api
npm install --legacy-peer-deps

# Verify installation
ls node_modules/@nestjs/common  # Should show files
```

**Why `--legacy-peer-deps`?**
- @nestjs/axios@3.1.2 officially supports NestJS up to v10
- We're using NestJS v11 (latest)
- `--legacy-peer-deps` bypasses the peer dependency check
- This is safe because NestJS 11 is backward compatible

### Step 3: Build Both Projects

```bash
# Upstream API
cd upstream-api
npm run build

# Should see: "Successfully compiled"
# Check dist folder exists: ls dist

# Downstream API
cd ../downstream-api
npm run build

# Should see: "Successfully compiled"
# Check dist folder exists: ls dist
```

### Step 4: Verify Compilation Success

Both builds should complete with 0 errors. If you see errors:
- Check that all files are present in src/
- Verify TypeScript errors in the output
- See "Troubleshooting" section below

## Option 2: Complete Rebuild from Scratch

If Option 1 doesn't work, start completely fresh.

### Step 1: Create New Projects with Nest CLI

```bash
cd /Users/utkalnayak/Documents/code/local/async-apis

# Backup current implementations
mv upstream-api upstream-api-backup
mv downstream-api downstream-api-backup

# Create new projects
npx @nestjs/cli new upstream-api
# When prompted, select: npm

npx @nestjs/cli new downstream-api
# When prompted, select: npm
```

### Step 2: Copy Implementation Files

```bash
# Upstream API
cp -r upstream-api-backup/src/* upstream-api/src/
cp upstream-api-backup/package.json upstream-api/
cp upstream-api-backup/.env.example upstream-api/
cp -r upstream-api-backup/resources upstream-api/
cp -r upstream-api-backup/.claude upstream-api/

# Downstream API
cp -r downstream-api-backup/src/* downstream-api/src/
cp downstream-api-backup/package.json downstream-api/
cp downstream-api-backup/.env.example downstream-api/
cp -r downstream-api-backup/.claude downstream-api/
```

### Step 3: Install Dependencies

```bash
cd upstream-api
npm install --legacy-peer-deps

cd ../downstream-api
npm install --legacy-peer-deps
```

### Step 4: Build and Test

```bash
cd upstream-api
npm run build
npm run start:dev  # Test in one terminal

cd downstream-api
npm run build
npm run start:dev  # Test in another terminal
```

## Dependencies Reference

Both projects need these dependencies (already in package.json):

### Production Dependencies
```json
{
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
  "reflect-metadata": "^0.2.2",
  "rxjs": "^7.8.1",
  "uuid": "^11.0.4"
}
```

### Dev Dependencies
```json
{
  "@nestjs/cli": "^11.0.0",
  "@nestjs/schematics": "^11.0.0",
  "@nestjs/testing": "^11.0.1",
  "@types/express": "^5.0.0",
  "@types/jest": "^30.0.0",
  "@types/node": "^22.10.7",
  "@types/supertest": "^6.0.2",
  "@types/uuid": "^10.0.0",
  "typescript": "^5.7.3"
}
```

## Environment Setup

After successful build, create .env files:

### Upstream API (.env)
```bash
cp .env.example .env
```

Edit `.env`:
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

### Downstream API (.env)
```bash
cp .env.example .env
```

Edit `.env`:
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

## LocalStack Setup

### 1. Start LocalStack

```bash
# If using Docker
docker run -d \
  --name localstack \
  -p 4566:4566 \
  -e SERVICES=dynamodb,s3 \
  localstack/localstack

# OR if using LocalStack CLI
localstack start -d
```

### 2. Create DynamoDB Table

```bash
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
  --endpoint-url http://localhost:4566 \
  --region us-east-1

# Verify table created
aws dynamodb list-tables --endpoint-url http://localhost:4566 --region us-east-1
```

### 3. Create S3 Buckets

```bash
aws s3 mb s3://async-api-input --endpoint-url http://localhost:4566 --region us-east-1
aws s3 mb s3://async-api-output --endpoint-url http://localhost:4566 --region us-east-1

# Verify buckets created
aws s3 ls --endpoint-url http://localhost:4566
```

## Start the Applications

### Terminal 1: Downstream API
```bash
cd /Users/utkalnayak/Documents/code/local/async-apis/downstream-api
npm run start:dev
```

Expected output:
```
[Nest] INFO  Downstream API is running on port 3002
```

### Terminal 2: Upstream API
```bash
cd /Users/utkalnayak/Documents/code/local/async-apis/upstream-api
npm run start:dev
```

Expected output:
```
[Nest] INFO  Upstream API is running on port 3001
```

## Test the Implementation

### 1. Submit a Test Request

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

**Expected Response (202 Accepted):**
```json
{
  "transactionId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "status": "PENDING",
  "message": "Request accepted for processing"
}
```

**Save the transactionId!**

### 2. Watch the Logs

**Upstream API logs should show:**
```
[ProcessService] Processing request - Transaction ID: {txnId}, Slice ID: 1
[ProcessService] Products to process: 3
[ProcessService] Uploaded request to S3: requests/{txnId}/{timestamp}.json
[ProcessService] Created DynamoDB record: {txnId}
[HttpClientService] Fire-and-forget request initiated: http://localhost:3002/api/v1/process
```

**Downstream API logs should show (after 1-2 seconds):**
```
[ProcessorService] Received processing request - Downstream TxnID: {downstreamId}, Upstream TxnID: {txnId}
[ProcessorService] Slice ID: 1, Products: 3
[ProcessorService] Products to process: ProductA, ProductB, ProductC
[ProcessorService] [STEP 1/5] Creating DynamoDB record: {downstreamId}
[ProcessorService] ✓ DynamoDB record created: {downstreamId}
[ProcessorService] [STEP 2/5] Downloading request from S3
[ProcessorService] ✓ Payload downloaded from S3
[ProcessorService] [STEP 3/5] Processing payload: {downstreamId}
[ProcessorService] 🔧 STUBBED: Processing payload for {downstreamId}
[ProcessorService]    Slice ID: 1
[ProcessorService]    Products to process: 3
[ProcessorService]    Product 1: ProductA → 1234-abcd-5678-1-ProductA.json
[ProcessorService]    Product 2: ProductB → 1234-abcd-5678-1-ProductB.json
[ProcessorService]    Product 3: ProductC → 1234-abcd-5678-1-ProductC.json
[ProcessorService]    Simulating processing time: 3000ms
```

Wait 3 seconds...

```
[ProcessorService] ✓ STUBBED: Payload processed: {downstreamId}
[ProcessorService] [STEP 4/5] Uploading response to S3
[ProcessorService] ✓ Response uploaded to S3
[ProcessorService] [STEP 5/5] Sending callback to Upstream
[ProcessorService] ✓ Callback sent successfully
[ProcessorService] ✅ All steps completed for: {downstreamId}
```

**Upstream API logs (after callback):**
```
[ProcessService] Received callback for transaction: {txnId} with status: COMPLETED
[ProcessService] Downloaded response from S3
[ProcessService] Updated DynamoDB record for transaction: {txnId}
[ProcessService] Callback processing completed for: {txnId}
```

### 3. Check Transaction Status

```bash
curl http://localhost:3001/api/v1/status/{transactionId}
```

**Expected Response:**
```json
{
  "transactionId": "a1b2c3d4-...",
  "sliceId": "1",
  "status": "COMPLETED",
  "callbackUrl": "http://localhost:3001/api/v1/callback",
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
  ],
  "s3RequestKey": "requests/{txnId}/{timestamp}.json",
  "s3ResponseKey": "output/{downstreamId}/{timestamp}.json",
  "responseData": {
    "transactionId": "{downstreamId}",
    "upstreamTransactionId": "{txnId}",
    "sliceId": "1",
    "processedProducts": [
      {
        "productId": "ProductA",
        "inputKey": "1234-abcd-5678-1-ProductA.json",
        "processed": true,
        "message": "STUBBED: Product processed"
      },
      {
        "productId": "ProductB",
        "inputKey": "1234-abcd-5678-1-ProductB.json",
        "processed": true,
        "message": "STUBBED: Product processed"
      },
      {
        "productId": "ProductC",
        "inputKey": "1234-abcd-5678-1-ProductC.json",
        "processed": true,
        "message": "STUBBED: Product processed"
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

### 4. Verify Data in DynamoDB

```bash
# List all transactions
aws dynamodb scan \
  --table-name async-api-transactions \
  --endpoint-url http://localhost:4566 \
  --region us-east-1

# Query specific transaction
aws dynamodb query \
  --table-name async-api-transactions \
  --key-condition-expression "PK = :pk" \
  --expression-attribute-values '{":pk":{"S":"UPSTREAM#TXN#'${transactionId}'"}}' \
  --endpoint-url http://localhost:4566 \
  --region us-east-1
```

### 5. Verify Files in S3

```bash
# List request files
aws s3 ls s3://async-api-input/requests/ --recursive --endpoint-url http://localhost:4566

# List response files
aws s3 ls s3://async-api-output/output/ --recursive --endpoint-url http://localhost:4566

# Download and view a response
aws s3 cp s3://async-api-output/output/{downstreamId}/{timestamp}.json - \
  --endpoint-url http://localhost:4566 | jq .
```

## Troubleshooting

### Issue: "Cannot find module '@nestjs/common'"

**Cause:** node_modules not installed or corrupted

**Fix:**
```bash
rm -rf node_modules package-lock.json
npm install --legacy-peer-deps
```

### Issue: "Port 3001 already in use"

**Cause:** Previous process still running

**Fix:**
```bash
# Find process
lsof -i :3001

# Kill process
kill -9 <PID>

# Or change port in .env
PORT=3003
```

### Issue: "Connection refused to LocalStack"

**Cause:** LocalStack not running

**Fix:**
```bash
# Check if LocalStack is running
docker ps | grep localstack

# Or check LocalStack status
localstack status

# Restart if needed
localstack restart
```

### Issue: TypeScript compilation errors

**Cause:** Missing type definitions or syntax errors

**Fix:**
```bash
# Check specific error message
npm run build 2>&1 | grep error

# Common fixes:
npm install --save-dev @types/node @types/uuid
```

### Issue: Peer dependency warnings

**Cause:** Version mismatches (expected with NestJS 11 and @nestjs/axios)

**Fix:** These warnings are safe to ignore when using `--legacy-peer-deps`

### Issue: pnpm workspace still interfering

**Cause:** pnpm-workspace.yaml in parent directory

**Fix:** Move project to a different location:
```bash
mv /Users/utkalnayak/Documents/code/local/async-apis \
   /Users/utkalnayak/async-apis-project
```

## Success Checklist

After rebuild, verify:
- ✅ Both projects build without errors
- ✅ Both APIs start successfully
- ✅ Test request returns 202 with transaction ID
- ✅ Logs show all 5 steps completing
- ✅ Callback received by Upstream
- ✅ Status endpoint returns COMPLETED
- ✅ DynamoDB has both Upstream and Downstream records
- ✅ S3 has request and response files

## Next Steps After Successful Rebuild

1. **Implement Real Business Logic** in Step 3:
   - Location: `downstream-api/src/modules/processor/processor.service.ts` (lines 173-243)
   - Replace stubbed logic with actual product processing
   - Download product payloads from S3
   - Execute business calculations
   - Upload results back to S3

2. **Add Error Handling Enhancements:**
   - Dead letter queue for failed callbacks
   - Retry mechanism for specific steps
   - Alerting for stuck transactions

3. **Add Monitoring:**
   - CloudWatch metrics
   - Duration tracking per step
   - Success/failure rate dashboards

4. **Deploy to AWS:**
   - Use Terraform configs in `terraform/` folder
   - Set up real DynamoDB and S3
   - Configure VPC and security groups
   - Set up API Gateway if needed

## Support Documentation

For more details, see:
- `.claude/IMPLEMENTATION_LOG.md` - Complete implementation history
- `.claude/ARCHITECTURE.md` - System architecture and design decisions
- `.claude/TESTING.md` - Detailed testing scenarios
- `upstream-api/.claude/CLAUDE.md` - Upstream API implementation details
- `downstream-api/.claude/CLAUDE.md` - Downstream API implementation details
