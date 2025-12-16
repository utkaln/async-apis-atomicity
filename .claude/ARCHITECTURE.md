# Async APIs Architecture Documentation

**Project**: Upstream & Downstream API Communication Pattern
**Last Updated**: 2025-12-15
**Status**: Initial Design Phase

---

## Table of Contents

1. [Overview](#overview)
2. [System Architecture](#system-architecture)
3. [Workflow Sequence](#workflow-sequence)
4. [Component Design](#component-design)
5. [Data Models](#data-models)
6. [API Specifications](#api-specifications)
7. [Infrastructure](#infrastructure)
8. [Design Decisions](#design-decisions)
9. [Implementation Progress](#implementation-progress)

---

## Overview

### Purpose
This system implements an asynchronous, fire-and-forget communication pattern between two NestJS applications: **Upstream API** and **Downstream API**. The pattern enables non-blocking request processing with status tracking and callback-based completion notification.

### Key Requirements
- ✅ Asynchronous communication with immediate 202 (Accepted) responses
- ✅ Transaction status tracking in DynamoDB
- ✅ Payload storage and retrieval via S3
- ✅ Sequential processing in Downstream API
- ✅ Callback mechanism for status updates
- ✅ Idempotent operations
- ✅ Error handling and retry mechanisms

### Technology Stack
- **Framework**: NestJS (Node.js with TypeScript)
- **Database**: AWS DynamoDB (NoSQL)
- **Storage**: AWS S3 (Object Storage)
- **Infrastructure**: Terraform (Infrastructure as Code)
- **Runtime**: Node.js 20.x

---

## System Architecture

### High-Level Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                          CLIENT APPLICATION                          │
└──────────────────────────────┬──────────────────────────────────────┘
                               │
                               │ 1. POST /process
                               │    { payload, metadata }
                               ▼
┌─────────────────────────────────────────────────────────────────────┐
│                         UPSTREAM API                                 │
│  ┌──────────────────────────────────────────────────────────────┐  │
│  │  1. Receive request                                          │  │
│  │  2. Generate transaction ID                                  │  │
│  │  3. Upload payload to S3 (input bucket)                      │  │
│  │  4. Create DynamoDB record (status: PENDING)                 │  │
│  │  5. Call Downstream API (async)                              │  │
│  │  6. Return 202 Accepted with transaction ID                  │  │
│  └──────────────────────────────────────────────────────────────┘  │
│                               │                                      │
│                               │ Async Fire & Forget                  │
│                               ▼                                      │
│  ┌──────────────────────────────────────────────────────────────┐  │
│  │  Callback Endpoint: POST /callback                           │  │
│  │  1. Receive completion notification                          │  │
│  │  2. Return 202 Accepted                                      │  │
│  │  3. Download response from S3 (output bucket)                │  │
│  │  4. Update DynamoDB record (status: COMPLETED/FAILED)        │  │
│  └──────────────────────────────────────────────────────────────┘  │
└──────────────────────────┬──────────────────────────────────────────┘
                           │
                           │ 2. POST /process
                           │    { transactionId, s3Key, callbackUrl }
                           ▼
┌─────────────────────────────────────────────────────────────────────┐
│                        DOWNSTREAM API                                │
│  ┌──────────────────────────────────────────────────────────────┐  │
│  │  1. Receive request → Return 202 Accepted                    │  │
│  │  2. Start async processing pipeline:                         │  │
│  │     a. Create DynamoDB record (status: PROCESSING)           │  │
│  │     b. Download payload from S3 (input bucket)               │  │
│  │     c. Process payload (business logic)                      │  │
│  │     d. Upload response to S3 (output bucket)                 │  │
│  │     e. Update DynamoDB record (status: COMPLETED)            │  │
│  │  3. Ping back Upstream API (callback)                        │  │
│  └──────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────┘
                           │
                           │ 3. Callback
                           │    { transactionId, status, s3Key }
                           │
                           └────────────────────────▶ (Back to Upstream)
```

### AWS Infrastructure

```
┌────────────────────────────────────────────────────────────────┐
│                         AWS SERVICES                            │
│                                                                 │
│  ┌─────────────────┐    ┌─────────────────┐    ┌───────────┐ │
│  │   DynamoDB      │    │      S3         │    │ CloudWatch│ │
│  │                 │    │                 │    │           │ │
│  │  Transactions   │    │  Input Bucket   │    │  Logs &   │ │
│  │  Table          │    │  Output Bucket  │    │  Metrics  │ │
│  │                 │    │                 │    │           │ │
│  │  - Upstream     │    │  - Payloads     │    │  - API    │ │
│  │    Txns         │    │  - Responses    │    │    Logs   │ │
│  │  - Downstream   │    │                 │    │  - Traces │ │
│  │    Txns         │    │                 │    │           │ │
│  └─────────────────┘    └─────────────────┘    └───────────┘ │
│                                                                 │
│  All encrypted with KMS, versioned, and monitored               │
└────────────────────────────────────────────────────────────────┘
```

---

## Workflow Sequence

### Detailed Sequence Diagram

```mermaid
sequenceDiagram
    participant Client
    participant UpstreamAPI
    participant DynamoDB
    participant S3
    participant DownstreamAPI

    Note over Client,DownstreamAPI: Phase 1: Request Initiation

    Client->>UpstreamAPI: POST /process (payload)
    activate UpstreamAPI

    UpstreamAPI->>UpstreamAPI: Generate transactionId
    UpstreamAPI->>S3: Upload payload (input bucket)
    S3-->>UpstreamAPI: s3Key

    UpstreamAPI->>DynamoDB: Create transaction record
    Note right of DynamoDB: status: PENDING<br/>s3InputKey: key<br/>createdAt: timestamp

    UpstreamAPI->>DownstreamAPI: POST /process (async, no await)
    Note over UpstreamAPI: Fire and forget

    UpstreamAPI-->>Client: 202 Accepted (transactionId)
    deactivate UpstreamAPI

    Note over DownstreamAPI,S3: Phase 2: Downstream Processing

    activate DownstreamAPI
    DownstreamAPI-->>UpstreamAPI: 202 Accepted

    DownstreamAPI->>DynamoDB: Create downstream record
    Note right of DynamoDB: status: PROCESSING<br/>transactionId<br/>startedAt: timestamp

    DownstreamAPI->>S3: Download payload (input bucket)
    S3-->>DownstreamAPI: payload data

    DownstreamAPI->>DownstreamAPI: Process payload
    Note over DownstreamAPI: Business logic<br/>transformation

    DownstreamAPI->>S3: Upload response (output bucket)
    S3-->>DownstreamAPI: outputKey

    DownstreamAPI->>DynamoDB: Update downstream record
    Note right of DynamoDB: status: COMPLETED<br/>s3OutputKey: key<br/>completedAt: timestamp

    Note over DownstreamAPI,UpstreamAPI: Phase 3: Callback Notification

    DownstreamAPI->>UpstreamAPI: POST /callback (transactionId, status, s3Key)
    deactivate DownstreamAPI

    activate UpstreamAPI
    UpstreamAPI-->>DownstreamAPI: 202 Accepted

    UpstreamAPI->>S3: Download response (output bucket)
    S3-->>UpstreamAPI: response data

    UpstreamAPI->>DynamoDB: Update upstream record
    Note right of DynamoDB: status: COMPLETED<br/>s3OutputKey: key<br/>completedAt: timestamp<br/>responseData: data

    deactivate UpstreamAPI

    Note over Client,DownstreamAPI: Client polls GET /status/{transactionId} for updates
```

### Step-by-Step Flow

#### **Upstream API: Request Handler**

1. **Receive Request** (`POST /process`)
   - Validate incoming payload
   - Generate unique `transactionId` (UUID v4)

2. **Store Payload in S3**
   - Upload payload to S3 input bucket
   - Key format: `input/{transactionId}/{timestamp}.json`
   - Store metadata: content-type, original filename, size

3. **Create Transaction Record in DynamoDB**
   ```json
   {
     "PK": "UPSTREAM#TXN#{transactionId}",
     "SK": "#METADATA",
     "transactionId": "uuid",
     "status": "PENDING",
     "s3InputKey": "input/...",
     "callbackUrl": "http://upstream-api/callback",
     "createdAt": "ISO8601",
     "updatedAt": "ISO8601"
   }
   ```

4. **Call Downstream API (Fire & Forget)**
   - Make async HTTP POST to Downstream API
   - Do not await response (fire and forget)
   - Include: `transactionId`, `s3Key`, `callbackUrl`

5. **Return 202 Accepted**
   ```json
   {
     "transactionId": "uuid",
     "status": "PENDING",
     "message": "Request accepted for processing"
   }
   ```

#### **Downstream API: Processing Pipeline**

1. **Receive Request** (`POST /process`)
   - Validate request parameters
   - Immediately return 202 Accepted
   - Start async processing (do not block response)

2. **Create DynamoDB Record**
   ```json
   {
     "PK": "DOWNSTREAM#TXN#{transactionId}",
     "SK": "#METADATA",
     "transactionId": "uuid",
     "status": "PROCESSING",
     "upstreamTransactionId": "uuid",
     "s3InputKey": "input/...",
     "startedAt": "ISO8601"
   }
   ```

3. **Download Payload from S3** (Sequential Step 1)
   - Retrieve payload from S3 input bucket
   - Validate file integrity
   - Parse JSON payload

4. **Process Payload** (Sequential Step 2)
   - Apply business logic
   - Transform data
   - Validate output
   - Handle errors gracefully

5. **Upload Response to S3** (Sequential Step 3)
   - Upload processed result to S3 output bucket
   - Key format: `output/{transactionId}/{timestamp}.json`
   - Store processing metadata

6. **Update DynamoDB Record** (Sequential Step 4)
   ```json
   {
     "status": "COMPLETED",
     "s3OutputKey": "output/...",
     "completedAt": "ISO8601",
     "processingDuration": "milliseconds"
   }
   ```

7. **Ping Back Upstream API** (Sequential Step 5)
   - POST to callback URL
   - Include: `transactionId`, `status`, `s3OutputKey`
   - Implement retry with exponential backoff (max 3 retries)

#### **Upstream API: Callback Handler**

1. **Receive Callback** (`POST /callback`)
   - Validate transaction exists
   - Return 202 Accepted immediately
   - Start async processing

2. **Download Response from S3**
   - Retrieve processed result from output bucket
   - Validate file integrity

3. **Update Transaction Record**
   ```json
   {
     "status": "COMPLETED",
     "s3OutputKey": "output/...",
     "completedAt": "ISO8601",
     "totalDuration": "milliseconds",
     "responseData": "processed result"
   }
   ```

---

## Component Design

### Upstream API Structure

```
upstream-api/
├── src/
│   ├── modules/
│   │   ├── process/
│   │   │   ├── process.module.ts
│   │   │   ├── process.controller.ts       # POST /process, POST /callback, GET /status/:id
│   │   │   ├── process.service.ts          # Business logic orchestration
│   │   │   └── dto/
│   │   │       ├── process-request.dto.ts
│   │   │       ├── callback-request.dto.ts
│   │   │       └── transaction-response.dto.ts
│   │   ├── dynamodb/
│   │   │   ├── dynamodb.module.ts
│   │   │   ├── dynamodb.service.ts         # DynamoDB client wrapper
│   │   │   └── repositories/
│   │   │       └── transaction.repository.ts
│   │   ├── s3/
│   │   │   ├── s3.module.ts
│   │   │   └── s3.service.ts               # S3 operations (upload/download)
│   │   └── http-client/
│   │       ├── http-client.module.ts
│   │       └── http-client.service.ts      # HTTP calls with retry logic
│   ├── common/
│   │   ├── interfaces/
│   │   │   └── transaction.interface.ts
│   │   ├── constants/
│   │   │   └── transaction-status.enum.ts
│   │   └── interceptors/
│   │       └── logging.interceptor.ts
│   └── config/
│       └── configuration.ts                # Environment variables
```

### Downstream API Structure

```
downstream-api/
├── src/
│   ├── modules/
│   │   ├── processor/
│   │   │   ├── processor.module.ts
│   │   │   ├── processor.controller.ts     # POST /process
│   │   │   ├── processor.service.ts        # Main processing orchestration
│   │   │   ├── pipeline/
│   │   │   │   ├── pipeline.service.ts     # Sequential pipeline executor
│   │   │   │   ├── steps/
│   │   │   │   │   ├── create-record.step.ts
│   │   │   │   │   ├── download-payload.step.ts
│   │   │   │   │   ├── process-payload.step.ts
│   │   │   │   │   ├── upload-response.step.ts
│   │   │   │   │   └── callback.step.ts
│   │   │   └── dto/
│   │   │       └── process-request.dto.ts
│   │   ├── dynamodb/
│   │   │   ├── dynamodb.module.ts
│   │   │   ├── dynamodb.service.ts
│   │   │   └── repositories/
│   │   │       └── processing.repository.ts
│   │   ├── s3/
│   │   │   ├── s3.module.ts
│   │   │   └── s3.service.ts
│   │   └── http-client/
│   │       ├── http-client.module.ts
│   │       └── http-client.service.ts      # Callback with retry
│   ├── common/
│   │   ├── interfaces/
│   │   │   ├── processing-context.interface.ts
│   │   │   └── pipeline-step.interface.ts
│   │   └── constants/
│   │       └── processing-status.enum.ts
│   └── config/
│       └── configuration.ts
```

---

## Data Models

### DynamoDB Table Design (Single Table)

**Table Name**: `AsyncApisTransactions`

#### Upstream Transaction Record

```typescript
interface UpstreamTransaction {
  PK: string;                    // "UPSTREAM#TXN#{transactionId}"
  SK: string;                    // "#METADATA"
  GSI1PK: string;                // "STATUS#{status}"
  GSI1SK: string;                // "{createdAt}"
  EntityType: string;            // "UpstreamTransaction"
  transactionId: string;         // UUID v4
  status: TransactionStatus;     // PENDING | PROCESSING | COMPLETED | FAILED
  s3InputKey: string;           // S3 key for input payload
  s3OutputKey?: string;          // S3 key for output response
  callbackUrl: string;           // URL for downstream callback
  metadata: {
    clientId?: string;
    requestSource?: string;
    payloadSize: number;
  };
  responseData?: any;            // Processed response (optional, stored inline)
  error?: {
    message: string;
    code: string;
    timestamp: string;
  };
  createdAt: string;             // ISO 8601
  updatedAt: string;             // ISO 8601
  completedAt?: string;          // ISO 8601
  totalDuration?: number;        // milliseconds
}
```

#### Downstream Processing Record

```typescript
interface DownstreamTransaction {
  PK: string;                    // "DOWNSTREAM#TXN#{transactionId}"
  SK: string;                    // "#METADATA"
  GSI1PK: string;                // "STATUS#{status}"
  GSI1SK: string;                // "{startedAt}"
  EntityType: string;            // "DownstreamTransaction"
  transactionId: string;         // Local transaction ID
  upstreamTransactionId: string; // Original upstream transaction ID
  status: ProcessingStatus;      // PROCESSING | COMPLETED | FAILED
  s3InputKey: string;
  s3OutputKey?: string;
  callbackUrl: string;
  processingSteps: {
    createRecord: { status: string; timestamp: string; };
    downloadPayload: { status: string; timestamp: string; };
    processPayload: { status: string; timestamp: string; };
    uploadResponse: { status: string; timestamp: string; };
    callback: { status: string; timestamp: string; attempts: number; };
  };
  error?: {
    step: string;
    message: string;
    code: string;
    timestamp: string;
  };
  startedAt: string;
  completedAt?: string;
  processingDuration?: number;
}
```

### Enums

```typescript
enum TransactionStatus {
  PENDING = 'PENDING',
  PROCESSING = 'PROCESSING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED'
}

enum ProcessingStatus {
  PROCESSING = 'PROCESSING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED'
}
```

### S3 Object Structure

#### Input Payload
```
Bucket: async-apis-input
Key: input/{transactionId}/{timestamp}.json
Metadata:
  - transaction-id: {transactionId}
  - content-type: application/json
  - uploaded-by: upstream-api
  - original-size: {bytes}
```

#### Output Response
```
Bucket: async-apis-output
Key: output/{transactionId}/{timestamp}.json
Metadata:
  - transaction-id: {transactionId}
  - content-type: application/json
  - processed-by: downstream-api
  - processing-duration: {milliseconds}
```

---

## API Specifications

### Upstream API Endpoints

#### 1. POST /api/v1/process
**Description**: Submit payload for async processing

**Request**:
```typescript
{
  payload: any;              // JSON payload to process
  metadata?: {
    clientId?: string;
    priority?: 'low' | 'normal' | 'high';
    [key: string]: any;
  };
}
```

**Response**: `202 Accepted`
```typescript
{
  transactionId: string;
  status: 'PENDING';
  message: string;
  estimatedCompletionTime?: string;
}
```

**Errors**:
- `400 Bad Request`: Invalid payload
- `500 Internal Server Error`: Service unavailable

---

#### 2. POST /api/v1/callback
**Description**: Receive completion notification from Downstream API

**Request**:
```typescript
{
  transactionId: string;
  status: 'COMPLETED' | 'FAILED';
  s3OutputKey?: string;
  error?: {
    message: string;
    code: string;
  };
  processingDuration: number;
}
```

**Response**: `202 Accepted`
```typescript
{
  message: 'Callback received';
  transactionId: string;
}
```

---

#### 3. GET /api/v1/status/:transactionId
**Description**: Query transaction status

**Response**: `200 OK`
```typescript
{
  transactionId: string;
  status: TransactionStatus;
  s3InputKey: string;
  s3OutputKey?: string;
  responseData?: any;
  error?: {
    message: string;
    code: string;
  };
  createdAt: string;
  completedAt?: string;
  totalDuration?: number;
}
```

**Errors**:
- `404 Not Found`: Transaction not found

---

### Downstream API Endpoints

#### 1. POST /api/v1/process
**Description**: Receive payload for processing

**Request**:
```typescript
{
  transactionId: string;     // Original upstream transaction ID
  s3InputKey: string;        // S3 key for input payload
  callbackUrl: string;       // URL to call when processing completes
  metadata?: {
    [key: string]: any;
  };
}
```

**Response**: `202 Accepted`
```typescript
{
  transactionId: string;     // Downstream transaction ID
  status: 'PROCESSING';
  message: string;
}
```

**Errors**:
- `400 Bad Request`: Invalid request parameters
- `500 Internal Server Error`: Cannot initiate processing

---

#### 2. GET /api/v1/status/:transactionId
**Description**: Query processing status (optional, for debugging)

**Response**: `200 OK`
```typescript
{
  transactionId: string;
  upstreamTransactionId: string;
  status: ProcessingStatus;
  processingSteps: {
    [stepName: string]: {
      status: string;
      timestamp: string;
    };
  };
  startedAt: string;
  completedAt?: string;
}
```

---

## Infrastructure

### AWS Resources (Terraform)

#### DynamoDB Table
```hcl
resource "aws_dynamodb_table" "transactions" {
  name           = "AsyncApisTransactions-${var.environment}"
  billing_mode   = "PAY_PER_REQUEST"
  hash_key       = "PK"
  range_key      = "SK"

  attribute {
    name = "PK"
    type = "S"
  }

  attribute {
    name = "SK"
    type = "S"
  }

  attribute {
    name = "GSI1PK"
    type = "S"
  }

  attribute {
    name = "GSI1SK"
    type = "S"
  }

  global_secondary_index {
    name            = "GSI1"
    hash_key        = "GSI1PK"
    range_key       = "GSI1SK"
    projection_type = "ALL"
  }

  ttl {
    attribute_name = "TTL"
    enabled        = true
  }

  point_in_time_recovery {
    enabled = true
  }

  server_side_encryption {
    enabled     = true
    kms_key_arn = aws_kms_key.dynamodb.arn
  }

  tags = {
    Name        = "async-apis-transactions"
    Environment = var.environment
  }
}
```

#### S3 Buckets
```hcl
# Input Bucket
resource "aws_s3_bucket" "input" {
  bucket = "async-apis-input-${var.environment}-${var.account_id}"

  tags = {
    Name        = "async-apis-input"
    Environment = var.environment
  }
}

# Output Bucket
resource "aws_s3_bucket" "output" {
  bucket = "async-apis-output-${var.environment}-${var.account_id}"

  tags = {
    Name        = "async-apis-output"
    Environment = var.environment
  }
}

# Versioning
resource "aws_s3_bucket_versioning" "input" {
  bucket = aws_s3_bucket.input.id
  versioning_configuration {
    status = "Enabled"
  }
}

# Lifecycle policies (delete after 30 days)
resource "aws_s3_bucket_lifecycle_configuration" "input" {
  bucket = aws_s3_bucket.input.id

  rule {
    id     = "delete-old-files"
    status = "Enabled"

    expiration {
      days = 30
    }
  }
}

# Encryption
resource "aws_s3_bucket_server_side_encryption_configuration" "input" {
  bucket = aws_s3_bucket.input.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.s3.arn
    }
  }
}
```

---

## Design Decisions

### 1. Fire-and-Forget Pattern
**Decision**: Use async HTTP call without awaiting response
**Rationale**:
- Reduces latency for client requests (immediate 202 response)
- Decouples services for better resilience
- Allows independent scaling of Upstream and Downstream APIs
- Client doesn't wait for potentially long processing

**Trade-offs**:
- No immediate error feedback from Downstream
- Need robust error handling and retry mechanisms
- Requires status polling or webhook for completion

**Alternative Considered**: Synchronous call with timeout
**Rejected Because**: Would block Upstream API and defeat the purpose of async processing

---

### 2. DynamoDB for Transaction Tracking
**Decision**: Use DynamoDB single-table design for both upstream and downstream transactions
**Rationale**:
- Low latency for high-volume read/write operations
- Serverless with auto-scaling (no capacity planning)
- Single-table design reduces cost and complexity
- GSI enables querying by status
- TTL for automatic cleanup of old records

**Trade-offs**:
- No complex SQL queries (but not needed for this use case)
- Eventual consistency for GSI (acceptable for status queries)

**Alternative Considered**: RDS PostgreSQL
**Rejected Because**: Over-engineered for simple KV lookups, higher cost, requires capacity planning

---

### 3. S3 for Payload Storage
**Decision**: Store payloads in S3 instead of passing directly or in DynamoDB
**Rationale**:
- Handles large payloads (up to 5TB vs 400KB DynamoDB limit)
- Reduces data transfer between APIs
- Immutable audit trail with versioning
- Cost-effective for large data storage
- Built-in lifecycle management

**Trade-offs**:
- Additional latency for S3 operations
- Need to manage S3 keys and cleanup

**Alternative Considered**: Pass payload in HTTP body
**Rejected Because**: Size limits, increased network traffic, no persistence

---

### 4. Sequential Processing in Downstream
**Decision**: Execute processing steps sequentially, not in parallel
**Rationale**:
- Each step depends on previous step's output
- Simpler error handling and debugging
- Clear audit trail of processing order
- Matches business requirement

**Trade-offs**:
- Longer total processing time vs parallel execution
- Single point of failure (any step failure stops pipeline)

**Mitigation**: Implement checkpointing to resume from failed step

---

### 5. Callback Mechanism
**Decision**: Downstream calls back to Upstream when processing completes
**Rationale**:
- Push-based notification (faster than polling)
- Upstream doesn't need to know Downstream internals
- Clear separation of responsibilities

**Trade-offs**:
- Network dependency (Downstream must reach Upstream)
- Need retry logic for failed callbacks

**Alternative Considered**: SQS queue for notifications
**Could Add Later**: If callback reliability becomes an issue

---

### 6. Idempotency
**Decision**: Make all operations idempotent with transaction IDs
**Rationale**:
- Safe retries on network failures
- Prevents duplicate processing
- Essential for distributed systems

**Implementation**:
- Use UUID v4 for transaction IDs
- DynamoDB conditional writes (attribute_not_exists)
- Check transaction status before reprocessing

---

### 7. Error Handling Strategy
**Decision**: Store errors in DynamoDB, implement retry with exponential backoff
**Rationale**:
- Full error visibility and audit trail
- Automatic recovery from transient failures
- No lost requests

**Implementation**:
- Max 3 retries for HTTP calls
- Exponential backoff: 1s, 2s, 4s
- Store error details in DynamoDB for debugging
- Status transitions: PENDING → PROCESSING → COMPLETED/FAILED

---

## Implementation Progress

### Phase 1: Foundation ✅
- [x] Create architecture documentation
- [x] Design system workflow
- [ ] Set up development environment

### Phase 2: Core Services 🚧
- [ ] Implement DynamoDB service module
- [ ] Implement S3 service module
- [ ] Implement HTTP client with retry logic
- [ ] Create shared DTOs and interfaces

### Phase 3: Upstream API 📋
- [ ] POST /process endpoint
- [ ] Transaction creation logic
- [ ] S3 upload functionality
- [ ] Async call to Downstream
- [ ] POST /callback endpoint
- [ ] GET /status/:id endpoint

### Phase 4: Downstream API 📋
- [ ] POST /process endpoint
- [ ] Sequential pipeline executor
- [ ] Step 1: Create DynamoDB record
- [ ] Step 2: Download from S3
- [ ] Step 3: Process payload (business logic)
- [ ] Step 4: Upload to S3
- [ ] Step 5: Callback to Upstream

### Phase 5: Infrastructure 📋
- [ ] Terraform: DynamoDB table
- [ ] Terraform: S3 buckets
- [ ] Terraform: IAM roles and policies
- [ ] Terraform: CloudWatch logs and metrics

### Phase 6: Testing & Observability 📋
- [ ] Unit tests for services
- [ ] Integration tests for full workflow
- [ ] Error handling tests
- [ ] Logging and tracing
- [ ] Metrics and monitoring

### Phase 7: Documentation & Deployment 📋
- [ ] API documentation (Swagger/OpenAPI)
- [ ] Deployment guide
- [ ] Environment configuration
- [ ] Local development setup

---

## Future Enhancements

### Potential Improvements
1. **Message Queue**: Replace HTTP callback with SQS for better reliability
2. **Dead Letter Queue**: Handle permanently failed transactions
3. **Priority Queue**: Support high-priority transactions
4. **Batch Processing**: Process multiple payloads in parallel
5. **Webhook Configuration**: Allow dynamic callback URLs
6. **API Gateway**: Add AWS API Gateway for rate limiting and authentication
7. **Monitoring Dashboard**: Real-time transaction monitoring
8. **Alerting**: CloudWatch alarms for failure rates
9. **Metrics**: Track processing duration, success rates, etc.

---

**Document Version**: 1.0
**Last Reviewed**: 2025-12-15
**Next Review**: After Phase 2 completion
