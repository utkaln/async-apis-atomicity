# Terraform Infrastructure for Async APIs

This Terraform configuration creates the DynamoDB table for transaction processing.

## DynamoDB Table Structure

### Design Pattern: Single Table Design with Composite Keys

**Primary Keys:**
- `PK` (Partition Key): `TXN#{transactionId}`
- `SK` (Sort Key): Supports multiple entity types:
  - Transaction metadata: `METADATA`
  - Slice records: `SLICE#{sliceId}`
  - Product records: `SLICE#{sliceId}#PRODUCT#{productId}`

### Data Hierarchy

```
Transaction (PK: TXN#123)
├── Metadata (SK: METADATA)
│   └── status: PENDING | COMPLETED
│
└── Slice (SK: SLICE#slice-1)
    ├── status: PENDING | COMPLETED
    ├── totalProducts: 3
    ├── completedProducts: 0
    │
    └── Products
        ├── Product 1 (SK: SLICE#slice-1#PRODUCT#prod-1)
        │   └── status: PENDING | COMPLETED
        ├── Product 2 (SK: SLICE#slice-1#PRODUCT#prod-2)
        │   └── status: PENDING | COMPLETED
        └── Product 3 (SK: SLICE#slice-1#PRODUCT#prod-3)
            └── status: PENDING | COMPLETED
```

### Status Flow

1. **Initial State (when Upstream API receives request):**
   - Transaction: `PENDING`
   - Slice: `PENDING`
   - All Products: `PENDING`

2. **Product Completion (when Downstream API sends pingback):**
   - Product: `PENDING` → `COMPLETED`
   - Slice: Remains `PENDING` until ALL products completed
   - Transaction: Remains `PENDING`

3. **Slice Completion (when last product completes):**
   - Last Product: `PENDING` → `COMPLETED`
   - Slice: `PENDING` → `COMPLETED` (automatically)
   - Transaction: Remains `PENDING`

4. **Transaction Completion (via future endpoint):**
   - Transaction: `PENDING` → `COMPLETED`

### Global Secondary Index

**SliceStatusIndex:**
- Hash Key: `sliceId`
- Range Key: `sliceStatus`
- Purpose: Query slices by status for monitoring and reporting

## Usage

### Prerequisites

- Terraform >= 1.0
- AWS CLI configured with appropriate credentials
- AWS account with DynamoDB permissions

### Deployment

```bash
# Navigate to terraform directory
cd terraform

# Copy and customize variables
cp terraform.tfvars.example terraform.tfvars
# Edit terraform.tfvars with your values

# Initialize Terraform
terraform init

# Preview changes
terraform plan

# Apply configuration
terraform apply

# For development with auto-approval
terraform apply -auto-approve
```

### Destroy Infrastructure

```bash
terraform destroy
```

## Local Development

For local development, you can use DynamoDB Local:

```bash
# Run DynamoDB Local with Docker
docker run -p 8000:8000 amazon/dynamodb-local

# Configure apps to use local endpoint
export AWS_DYNAMODB_ENDPOINT=http://localhost:8000
```

## Environment Variables for Applications

After deployment, configure your applications with:

```bash
# Upstream API
export DYNAMODB_TABLE_NAME=async-transaction-processing-dev
export AWS_REGION=us-east-1

# Downstream API (doesn't need DynamoDB access)
# Only needs to know Upstream callback URL
```

## Example DynamoDB Items

### Transaction Metadata
```json
{
  "PK": "TXN#abc-123",
  "SK": "METADATA",
  "transactionId": "abc-123",
  "status": "PENDING",
  "createdAt": "2025-12-15T10:00:00Z",
  "updatedAt": "2025-12-15T10:00:00Z"
}
```

### Slice Record
```json
{
  "PK": "TXN#abc-123",
  "SK": "SLICE#slice-1",
  "sliceId": "slice-1",
  "sliceStatus": "PENDING",
  "totalProducts": 3,
  "completedProducts": 0,
  "createdAt": "2025-12-15T10:00:00Z",
  "updatedAt": "2025-12-15T10:00:00Z"
}
```

### Product Record
```json
{
  "PK": "TXN#abc-123",
  "SK": "SLICE#slice-1#PRODUCT#prod-1",
  "productId": "prod-1",
  "sliceId": "slice-1",
  "status": "PENDING",
  "payloadObject": "input/slice-1/prod-1.json",
  "downstreamTransactionId": null,
  "s3OutputKey": null,
  "processingDuration": null,
  "createdAt": "2025-12-15T10:00:00Z",
  "updatedAt": "2025-12-15T10:00:00Z",
  "completedAt": null
}
```

### Product Record (After Completion)
```json
{
  "PK": "TXN#abc-123",
  "SK": "SLICE#slice-1#PRODUCT#prod-1",
  "productId": "prod-1",
  "sliceId": "slice-1",
  "status": "COMPLETED",
  "payloadObject": "input/slice-1/prod-1.json",
  "downstreamTransactionId": "downstream-xyz-789",
  "s3OutputKey": "output/downstream-xyz-789/1734260400000.json",
  "processingDuration": 2500,
  "createdAt": "2025-12-15T10:00:00Z",
  "updatedAt": "2025-12-15T10:00:45Z",
  "completedAt": "2025-12-15T10:00:45Z"
}
```

## Cost Estimation

Using PAY_PER_REQUEST billing mode:
- No minimum charges
- Pay only for actual read/write requests
- Ideal for development and variable workloads
- ~$1.25 per million write requests
- ~$0.25 per million read requests

For production with predictable traffic, consider switching to PROVISIONED billing mode.
