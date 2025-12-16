# Quick Start Guide

## Prerequisites

- Node.js installed
- npm installed
- 4 terminal windows available
- DynamoDB Local (optional, for testing with DynamoDB)

## Step 1: Start All Services

### Terminal 1: Downstream API A (Port 3001)
```bash
cd /Users/utkalnayak/Documents/code/local/async-apis/downstream-api
PORT=3001 npm run start:dev
```

### Terminal 2: Downstream API B (Port 3002)
```bash
cd /Users/utkalnayak/Documents/code/local/async-apis/downstream-api
PORT=3002 npm run start:dev
```

### Terminal 3: Downstream API C (Port 3003)
```bash
cd /Users/utkalnayak/Documents/code/local/async-apis/downstream-api
PORT=3003 npm run start:dev
```

### Terminal 4: Upstream API (Port 3000)
```bash
cd /Users/utkalnayak/Documents/code/local/async-apis/upstream-api
npm run start:dev
```

## Step 2: Optional - Start DynamoDB Local

### Terminal 5 (Optional):
```bash
docker run -p 8000:8000 amazon/dynamodb-local

# Set environment variable in Upstream API terminal
export AWS_DYNAMODB_ENDPOINT=http://localhost:8000
```

## Step 3: Deploy DynamoDB Table (Optional)

```bash
cd /Users/utkalnayak/Documents/code/local/async-apis/terraform
terraform init
terraform apply -auto-approve
```

## Step 4: Test the System

### Test 1: Single Product to Each Instance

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

**Expected Response:**
```json
{
  "transactionId": "abc-123-xyz-789",
  "status": "PENDING",
  "message": "Request accepted for processing"
}
```

**What Happens:**
1. Upstream routes `prod-A` → API A (3001)
2. Upstream routes `prod-B` → API B (3002)
3. Upstream routes `prod-C` → API C (3003)
4. Each instance processes its product independently
5. Each sends a callback when done
6. Slice marked COMPLETED when all products done

### Test 2: Multiple Products to Same Instance

```bash
curl -X POST http://localhost:3000/api/v1/process \
  -H "Content-Type: application/json" \
  -d '{
    "sliceId": "slice-2",
    "products": [
      {
        "productId": "prod-A-001",
        "payloadObject": "input/slice-2/prod-A-001.json"
      },
      {
        "productId": "prod-A-002",
        "payloadObject": "input/slice-2/prod-A-002.json"
      },
      {
        "productId": "prod-A-003",
        "payloadObject": "input/slice-2/prod-A-003.json"
      }
    ]
  }'
```

**What Happens:**
- All 3 products routed to API A (3001)
- API A processes all 3 sequentially in one pipeline
- Sends 3 callbacks (one per product)

### Test 3: Mixed Products

```bash
curl -X POST http://localhost:3000/api/v1/process \
  -H "Content-Type: application/json" \
  -d '{
    "sliceId": "slice-3",
    "products": [
      {
        "productId": "prod-A-001",
        "payloadObject": "input/slice-3/prod-A-001.json"
      },
      {
        "productId": "prod-A-002",
        "payloadObject": "input/slice-3/prod-A-002.json"
      },
      {
        "productId": "prod-B-001",
        "payloadObject": "input/slice-3/prod-B-001.json"
      },
      {
        "productId": "prod-C-001",
        "payloadObject": "input/slice-3/prod-C-001.json"
      },
      {
        "productId": "prod-C-002",
        "payloadObject": "input/slice-3/prod-C-002.json"
      }
    ]
  }'
```

**What Happens:**
- `prod-A-001, prod-A-002` → API A (3001) - 2 products
- `prod-B-001` → API B (3002) - 1 product
- `prod-C-001, prod-C-002` → API C (3003) - 2 products

### Test 4: Direct Downstream API Call (Bypass Routing)

```bash
curl -X POST http://localhost:3001/api/v1/process \
  -H "Content-Type: application/json" \
  -d '{
    "transactionId": "manual-test-123",
    "sliceId": "slice-test",
    "products": [
      {
        "productId": "test-product",
        "payloadObject": "input/test/product.json"
      }
    ]
  }'
```

**Expected Response:**
```json
{
  "transactionId": "downstream-xyz-789",
  "status": "PROCESSING",
  "message": "Request accepted for processing"
}
```

## Step 5: Monitor Logs

### Upstream API Logs (Port 3000)
Watch for:
- Product routing decisions
- Multiple downstream calls
- Callback receipts
- Slice completion

### Downstream API Logs (Ports 3001, 3002, 3003)
Watch for:
- Request receipts
- Pipeline execution (5 steps)
- Callback attempts
- Completion messages

## Expected Timing

With stubbed delays:
- S3 Download: 200ms per product
- Transform: 500ms
- Process: 1000ms per product
- S3 Upload: 300ms
- Callbacks: 200ms

**Example for 3 products (one each to A, B, C):**
- Total time: ~2-3 seconds (parallel processing)
- Sequential would be: ~6-9 seconds

## Checking DynamoDB State

If using DynamoDB, query the transaction state:

```bash
# Using AWS CLI with local endpoint
aws dynamodb query \
  --table-name async-transaction-processing-dev \
  --key-condition-expression "PK = :pk" \
  --expression-attribute-values '{":pk":{"S":"TXN#abc-123-xyz-789"}}' \
  --endpoint-url http://localhost:8000
```

## Troubleshooting

### Issue: No downstream APIs responding

**Check:**
```bash
# Verify all instances are running
curl http://localhost:3001
curl http://localhost:3002
curl http://localhost:3003

# Should return: "Downstream API is running"
```

### Issue: Callbacks failing

**Check:**
```bash
# Verify Upstream callback endpoint
curl http://localhost:3000/api/v1/callback \
  -X POST \
  -H "Content-Type: application/json" \
  -d '{
    "upstreamTransactionId": "test",
    "downstreamTransactionId": "test",
    "sliceId": "test",
    "productId": "test",
    "status": "COMPLETED",
    "s3OutputKey": "test",
    "processingDuration": 1000,
    "completedAt": "2025-12-15T10:00:00.000Z"
  }'
```

### Issue: Products not routing correctly

**Check Upstream logs** for routing decisions:
```
Routing prod-A to instance A
Routing prod-B to instance B
Routing prod-C to instance C
```

### Issue: DynamoDB connection errors

**If using local DynamoDB:**
```bash
# Check Docker container is running
docker ps | grep dynamodb

# Verify endpoint is accessible
curl http://localhost:8000

# Check environment variable is set
echo $AWS_DYNAMODB_ENDPOINT
```

## Stopping All Services

Press `Ctrl+C` in each terminal to stop the services.

To kill all processes if terminals are not accessible:
```bash
# Kill by port
lsof -ti:3000,3001,3002,3003 | xargs kill -9

# Or kill all node processes (careful!)
pkill -f "nest start"
```

## Environment Variables Reference

### Upstream API
```bash
PORT=3000
NODE_ENV=development

# Downstream instances
DOWNSTREAM_API_A_URL=http://localhost:3001
DOWNSTREAM_API_B_URL=http://localhost:3002
DOWNSTREAM_API_C_URL=http://localhost:3003
DOWNSTREAM_ROUTING_STRATEGY=pattern

# DynamoDB
AWS_REGION=us-east-1
DYNAMODB_TABLE_NAME=async-transaction-processing-dev
AWS_DYNAMODB_ENDPOINT=http://localhost:8000  # Optional: for local
```

### Downstream APIs
```bash
PORT=3001  # or 3002, 3003
NODE_ENV=development

# Upstream callback
UPSTREAM_CALLBACK_URL=http://localhost:3000/api/v1/callback
UPSTREAM_TIMEOUT=30000
```

## Next Steps

1. Review `MULTI_INSTANCE_ROUTING.md` for detailed routing strategy
2. Review `IMPLEMENTATION_SUMMARY.md` for DynamoDB integration
3. Implement real S3 upload/download
4. Add monitoring and metrics
5. Deploy to production environment
