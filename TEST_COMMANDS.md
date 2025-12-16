# Test Commands for Multi-Instance Routing

## Prerequisites

Ensure all 4 services are running:
- Upstream API on port 3000
- Downstream API A on port 3001
- Downstream API B on port 3002
- Downstream API C on port 3003

## Test 1: Route Products to All Three Downstream Instances

This command sends 3 products (prod-A, prod-B, prod-C) which will be automatically routed to their respective downstream instances.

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
1. Upstream API receives the request
2. Routing service analyzes product IDs:
   - `prod-A` → routes to Downstream API A (port 3001)
   - `prod-B` → routes to Downstream API B (port 3002)
   - `prod-C` → routes to Downstream API C (port 3003)
3. Upstream makes 3 parallel fire-and-forget calls
4. Each downstream instance processes its product
5. Each sends a callback when complete
6. Slice marked COMPLETED when all products done

**Check Upstream Logs:**
```
Processing request - Transaction ID: abc-123, Slice ID: slice-1
Products to process: 3
Product IDs: prod-A, prod-B, prod-C
Routing 3 products to 3 downstream API instance(s)
Calling http://localhost:3001 with 1 product(s): prod-A (instance A)
Calling http://localhost:3002 with 1 product(s): prod-B (instance B)
Calling http://localhost:3003 with 1 product(s): prod-C (instance C)
```

---

## Test 2: Multiple Products to Same Instance

Send multiple products with the same pattern to route them to the same instance.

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
- All 3 products routed to Downstream API A (port 3001)
- API A processes all 3 products in its pipeline
- API A sends 3 callbacks (one per product)

---

## Test 3: Mixed Distribution

Distribute products across multiple instances with different quantities.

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

**Routing Distribution:**
- API A: prod-A-001, prod-A-002 (2 products)
- API B: prod-B-001 (1 product)
- API C: prod-C-001, prod-C-002 (2 products)

---

## Test 4: Large Batch Test

Test with a larger number of products.

```bash
curl -X POST http://localhost:3000/api/v1/process \
  -H "Content-Type: application/json" \
  -d '{
    "sliceId": "slice-4",
    "products": [
      {"productId": "prod-A-001", "payloadObject": "input/prod-A-001.json"},
      {"productId": "prod-A-002", "payloadObject": "input/prod-A-002.json"},
      {"productId": "prod-A-003", "payloadObject": "input/prod-A-003.json"},
      {"productId": "prod-B-001", "payloadObject": "input/prod-B-001.json"},
      {"productId": "prod-B-002", "payloadObject": "input/prod-B-002.json"},
      {"productId": "prod-B-003", "payloadObject": "input/prod-B-003.json"},
      {"productId": "prod-C-001", "payloadObject": "input/prod-C-001.json"},
      {"productId": "prod-C-002", "payloadObject": "input/prod-C-002.json"},
      {"productId": "prod-C-003", "payloadObject": "input/prod-C-003.json"}
    ]
  }'
```

**Routing Distribution:**
- API A: 3 products
- API B: 3 products
- API C: 3 products

**Expected Processing Time:**
- Each product takes ~2.5 seconds (simulated delays)
- Sequential: 3 products × 2.5s = 7.5s per instance
- All 3 instances run in parallel
- Total time: ~7.5 seconds (vs 22.5s if sequential)

---

## Test 5: Direct Downstream API Call (Bypass Routing)

Test a downstream API directly without going through Upstream routing.

### Call Downstream API A Directly:
```bash
curl -X POST http://localhost:3001/api/v1/process \
  -H "Content-Type: application/json" \
  -d '{
    "transactionId": "manual-test-123",
    "sliceId": "slice-test",
    "products": [
      {
        "productId": "test-product-A",
        "payloadObject": "input/test/product-A.json"
      }
    ]
  }'
```

### Call Downstream API B Directly:
```bash
curl -X POST http://localhost:3002/api/v1/process \
  -H "Content-Type: application/json" \
  -d '{
    "transactionId": "manual-test-456",
    "sliceId": "slice-test",
    "products": [
      {
        "productId": "test-product-B",
        "payloadObject": "input/test/product-B.json"
      }
    ]
  }'
```

### Call Downstream API C Directly:
```bash
curl -X POST http://localhost:3003/api/v1/process \
  -H "Content-Type: application/json" \
  -d '{
    "transactionId": "manual-test-789",
    "sliceId": "slice-test",
    "products": [
      {
        "productId": "test-product-C",
        "payloadObject": "input/test/product-C.json"
      }
    ]
  }'
```

**Note:** Direct calls bypass the Upstream API, so:
- No DynamoDB state will be created
- Callbacks will be sent to Upstream but may fail if transaction doesn't exist
- Useful for testing individual downstream instances

---

## Test 6: Health Check

Verify all services are running:

```bash
# Check Upstream API
curl http://localhost:3000

# Check Downstream API A
curl http://localhost:3001

# Check Downstream API B
curl http://localhost:3002

# Check Downstream API C
curl http://localhost:3003
```

Expected response from each:
```
Upstream API is running
Downstream API is running
```

---

## Test 7: Test Callback Endpoint (Manual)

Manually test the callback endpoint on Upstream API:

```bash
curl -X POST http://localhost:3000/api/v1/callback \
  -H "Content-Type: application/json" \
  -d '{
    "upstreamTransactionId": "test-123",
    "downstreamTransactionId": "down-456",
    "sliceId": "slice-test",
    "productId": "prod-A",
    "status": "COMPLETED",
    "s3OutputKey": "output/test/123.json",
    "processingDuration": 2500,
    "completedAt": "2025-12-15T10:00:00.000Z"
  }'
```

**Expected Response:**
```json
{
  "status": "SUCCESS",
  "message": "Callback processed successfully"
}
```

---

## Monitoring Tips

### Watch Logs in Real-Time

**Terminal 1 - Upstream API:**
```bash
cd /Users/utkalnayak/Documents/code/local/async-apis/upstream-api
npm run start:dev
```

**Terminal 2 - Downstream API A:**
```bash
cd /Users/utkalnayak/Documents/code/local/async-apis/downstream-api
PORT=3001 npm run start:dev
```

**Terminal 3 - Downstream API B:**
```bash
cd /Users/utkalnayak/Documents/code/local/async-apis/downstream-api
PORT=3002 npm run start:dev
```

**Terminal 4 - Downstream API C:**
```bash
cd /Users/utkalnayak/Documents/code/local/async-apis/downstream-api
PORT=3003 npm run start:dev
```

### Key Log Patterns to Watch

**Upstream API - Routing Decision:**
```
Routing 3 products to 3 downstream API instance(s)
Calling http://localhost:3001 with 1 product(s): prod-A (instance A)
```

**Downstream API - Pipeline Execution:**
```
[PIPELINE START] Processing downstream-xyz-123
[STEP 1/5] Downloading payloads from S3...
[STEP 5/5] Sending pingbacks to Upstream API...
✅ [PIPELINE COMPLETE] downstream-xyz-123 (3500ms)
```

**Upstream API - Callback Receipt:**
```
Received pingback - Upstream TxnID: abc-123, Downstream TxnID: down-456, Product: prod-A
Slice slice-1: 1/3 products completed
```

**Upstream API - Slice Completion:**
```
Slice slice-1: 3/3 products completed
✅ Slice slice-1 marked as COMPLETED
```

---

## Troubleshooting Commands

### Check for Port Conflicts
```bash
lsof -i :3000
lsof -i :3001
lsof -i :3002
lsof -i :3003
```

### Kill All Running Instances
```bash
lsof -ti:3000,3001,3002,3003 | xargs kill -9
```

### Check TypeScript Compilation
```bash
cd /Users/utkalnayak/Documents/code/local/async-apis/upstream-api
npx tsc --noEmit
```

---

## Expected Timing (With Stubbed Delays)

**Single Product Processing:**
- S3 Download: 200ms
- Transform: 500ms
- Process: 1000ms
- S3 Upload: 300ms
- Callback: 200ms
- **Total: ~2.2 seconds**

**3 Products to 3 Instances (Parallel):**
- Each instance: ~2.2 seconds
- **Total: ~2.2 seconds** (parallel execution)

**3 Products to 1 Instance (Sequential):**
- Instance processes all 3 sequentially
- Download: 3 × 200ms = 600ms
- Transform: 500ms
- Process: 3 × 1000ms = 3000ms
- Upload: 300ms
- Callbacks: 3 × 200ms = 600ms
- **Total: ~5 seconds**

---

## Copy-Paste Quick Test

The most common test scenario in one command:

```bash
curl -X POST http://localhost:3000/api/v1/process \
  -H "Content-Type: application/json" \
  -d '{"sliceId":"slice-1","products":[{"productId":"prod-A","payloadObject":"input/prod-A.json"},{"productId":"prod-B","payloadObject":"input/prod-B.json"},{"productId":"prod-C","payloadObject":"input/prod-C.json"}]}'
```

Watch the logs in all 4 terminals to see the routing and processing in action!
