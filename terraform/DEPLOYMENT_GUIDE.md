# DynamoDB Deployment Guide

## Prerequisites

1. **Terraform installed** ✅ (You have this)
2. **AWS CLI installed**
3. **AWS Account with credentials**

## Option 1: Deploy to AWS (Production)

### Step 1: Install AWS CLI (if not installed)

```bash
# macOS
brew install awscli

# Or download from: https://aws.amazon.com/cli/
```

### Step 2: Configure AWS Credentials

```bash
aws configure
```

You'll be prompted for:
- AWS Access Key ID
- AWS Secret Access Key
- Default region (e.g., us-east-1)
- Default output format (json)

### Step 3: Initialize Terraform

```bash
cd /Users/utkalnayak/Documents/code/local/async-apis/terraform
terraform init
```

### Step 4: Review the Plan

```bash
terraform plan
```

This shows you what resources will be created.

### Step 5: Deploy DynamoDB Table

```bash
terraform apply
```

Type `yes` when prompted.

### Step 6: Verify Deployment

```bash
aws dynamodb describe-table --table-name async-transaction-status
```

---

## Option 2: Use DynamoDB Local (Development)

For local development without AWS account:

### Step 1: Run DynamoDB Local with Docker

```bash
docker run -p 8000:8000 amazon/dynamodb-local
```

Keep this terminal running.

### Step 2: Create Table Manually with AWS CLI

```bash
# Install AWS CLI first (if not installed)
brew install awscli

# Create the table on local DynamoDB
aws dynamodb create-table \
    --table-name async-transaction-status \
    --attribute-definitions \
        AttributeName=PK,AttributeType=S \
        AttributeName=SK,AttributeType=S \
        AttributeName=sliceId,AttributeType=S \
        AttributeName=sliceStatus,AttributeType=S \
    --key-schema \
        AttributeName=PK,KeyType=HASH \
        AttributeName=SK,KeyType=RANGE \
    --global-secondary-indexes \
        "IndexName=SliceStatusIndex,KeySchema=[{AttributeName=sliceId,KeyType=HASH},{AttributeName=sliceStatus,KeyType=RANGE}],Projection={ProjectionType=ALL}" \
    --billing-mode PAY_PER_REQUEST \
    --endpoint-url http://localhost:8000 \
    --region us-east-1
```

### Step 3: Set Environment Variable for Upstream API

```bash
# In the terminal running Upstream API
export AWS_DYNAMODB_ENDPOINT=http://localhost:8000
export AWS_REGION=us-east-1
export DYNAMODB_TABLE_NAME=async-transaction-status
export AWS_ACCESS_KEY_ID=fakeAccessKeyId
export AWS_SECRET_ACCESS_KEY=fakeSecretAccessKey
```

Then restart the Upstream API.

### Step 4: Verify Table Exists

```bash
aws dynamodb list-tables \
    --endpoint-url http://localhost:8000 \
    --region us-east-1
```

---

## Option 3: Skip DynamoDB (Testing Without State)

You can test the routing and callbacks without DynamoDB:

1. **Comment out DynamoDB calls** in Upstream API
2. APIs will still route products correctly
3. Callbacks will work but won't update state
4. Good for testing the HTTP routing logic

To do this temporarily:

```bash
cd /Users/utkalnayak/Documents/code/local/async-apis/upstream-api
```

In `src/modules/process/process.service.ts`, comment out the DynamoDB persistence:

```typescript
// Temporarily disable DynamoDB for testing
/*
this.dynamoDBService
  .createTransaction(transactionId, dto.sliceId, dto.products)
  .then(() => {
    this.logger.log(`Transaction ${transactionId} persisted to DynamoDB`);
  })
  .catch((error) => {
    this.logger.error(
      `Failed to persist transaction ${transactionId} to DynamoDB`,
      error.stack || error.message,
    );
  });
*/
```

---

## Recommended for Quick Testing: Option 2 (DynamoDB Local)

The easiest way to get started is Option 2 - DynamoDB Local:

**Quick Start:**

```bash
# Terminal 1: Start DynamoDB Local
docker run -p 8000:8000 amazon/dynamodb-local

# Terminal 2: Create table
aws dynamodb create-table \
    --table-name async-transaction-status \
    --attribute-definitions \
        AttributeName=PK,AttributeType=S \
        AttributeName=SK,AttributeType=S \
        AttributeName=sliceId,AttributeType=S \
        AttributeName=sliceStatus,AttributeType=S \
    --key-schema \
        AttributeName=PK,KeyType=HASH \
        AttributeName=SK,KeyType=RANGE \
    --global-secondary-indexes \
        "IndexName=SliceStatusIndex,KeySchema=[{AttributeName=sliceId,KeyType=HASH},{AttributeName=sliceStatus,KeyType=RANGE}],Projection={ProjectionType=ALL}" \
    --billing-mode PAY_PER_REQUEST \
    --endpoint-url http://localhost:8000 \
    --region us-east-1

# Terminal 3: Set env vars and run Upstream API
cd /Users/utkalnayak/Documents/code/local/async-apis/upstream-api
export AWS_DYNAMODB_ENDPOINT=http://localhost:8000
export AWS_REGION=us-east-1
export AWS_ACCESS_KEY_ID=fakeKey
export AWS_SECRET_ACCESS_KEY=fakeSecret
npm run start:dev
```

---

## Troubleshooting

### Error: "Unable to locate credentials"

You need to either:
1. Configure AWS CLI: `aws configure`
2. Or use DynamoDB Local with fake credentials (see Option 2)

### Error: "Could not connect to the endpoint URL"

- For AWS: Check your internet connection and AWS credentials
- For Local: Make sure Docker container is running on port 8000

### Error: "Table already exists"

The table was created successfully before. You can:
- Skip creation
- Or delete and recreate: `aws dynamodb delete-table --table-name async-transaction-status`

### Verify Table Structure

```bash
# AWS
aws dynamodb describe-table --table-name async-transaction-status

# Local
aws dynamodb describe-table \
    --table-name async-transaction-status \
    --endpoint-url http://localhost:8000
```

---

## Next Steps After Deployment

Once DynamoDB is set up:

1. ✅ Restart Upstream API with proper environment variables
2. ✅ Test the full flow with curl command
3. ✅ Check DynamoDB for state updates
4. ✅ Verify slice completion logic

## Query DynamoDB After Testing

```bash
# List all transactions
aws dynamodb scan \
    --table-name async-transaction-status \
    --endpoint-url http://localhost:8000

# Get specific transaction
aws dynamodb query \
    --table-name async-transaction-status \
    --key-condition-expression "PK = :pk" \
    --expression-attribute-values '{":pk":{"S":"TXN#your-transaction-id"}}' \
    --endpoint-url http://localhost:8000
```
