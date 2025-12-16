# Dependencies Guide

## Required AWS SDK v3 Packages

### Both APIs (Upstream & Downstream)

```json
{
  "dependencies": {
    "@aws-sdk/client-dynamodb": "^3.689.0",
    "@aws-sdk/lib-dynamodb": "^3.689.0",
    "@aws-sdk/client-s3": "^3.689.0",
    "@nestjs/axios": "^3.1.2",
    "@nestjs/config": "^3.3.0",
    "axios": "^1.7.9",
    "class-validator": "^0.14.1",
    "class-transformer": "^0.5.1",
    "uuid": "^11.0.4"
  },
  "devDependencies": {
    "@types/uuid": "^10.0.0"
  }
}
```

## Package Explanations

### AWS SDK v3
- **@aws-sdk/client-dynamodb**: DynamoDB client for low-level operations
- **@aws-sdk/lib-dynamodb**: Document client for simplified DynamoDB operations
- **@aws-sdk/client-s3**: S3 client for object storage operations

### NestJS
- **@nestjs/axios**: HTTP client module (wrapper around axios)
- **@nestjs/config**: Configuration management with environment variables

### Validation & Transformation
- **class-validator**: DTO validation with decorators
- **class-transformer**: Transform plain objects to class instances

### Utilities
- **uuid**: Generate unique transaction IDs (v4)

## Installation Commands (pnpm)

### Upstream API
```bash
cd upstream-api
pnpm install
```

### Downstream API
```bash
cd downstream-api
pnpm install
```

### Install Both APIs at Once
```bash
# From project root
cd upstream-api && pnpm install && cd ../downstream-api && pnpm install && cd ..
```

**Note**: The package.json files have been updated with all required dependencies. Simply run `pnpm install` in each directory.

## Environment Variables

### Upstream API (.env)
```env
# Server
PORT=3000
NODE_ENV=development

# AWS
AWS_REGION=us-east-1
AWS_ACCESS_KEY_ID=your-access-key
AWS_SECRET_ACCESS_KEY=your-secret-key

# DynamoDB
DYNAMODB_TABLE_NAME=AsyncApisTransactions-dev
DYNAMODB_ENDPOINT=http://localhost:8000  # For local development

# S3
S3_INPUT_BUCKET=async-apis-input-dev
S3_OUTPUT_BUCKET=async-apis-output-dev
S3_ENDPOINT=http://localhost:4566  # For local development (LocalStack)

# Downstream API
DOWNSTREAM_API_URL=http://localhost:3001
DOWNSTREAM_API_TIMEOUT=30000

# App
CALLBACK_BASE_URL=http://localhost:3000
```

### Downstream API (.env)
```env
# Server
PORT=3001
NODE_ENV=development

# AWS
AWS_REGION=us-east-1
AWS_ACCESS_KEY_ID=your-access-key
AWS_SECRET_ACCESS_KEY=your-secret-key

# DynamoDB
DYNAMODB_TABLE_NAME=AsyncApisTransactions-dev
DYNAMODB_ENDPOINT=http://localhost:8000

# S3
S3_INPUT_BUCKET=async-apis-input-dev
S3_OUTPUT_BUCKET=async-apis-output-dev
S3_ENDPOINT=http://localhost:4566

# HTTP Client
HTTP_TIMEOUT=30000
HTTP_MAX_RETRIES=3
HTTP_RETRY_DELAY=1000
```

## Local Development Setup (Optional)

### LocalStack for S3
```bash
# Install LocalStack
pip install localstack

# Run LocalStack
localstack start

# Create buckets
aws --endpoint-url=http://localhost:4566 s3 mb s3://async-apis-input-dev
aws --endpoint-url=http://localhost:4566 s3 mb s3://async-apis-output-dev
```

### DynamoDB Local
```bash
# Download DynamoDB Local
https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/DynamoDBLocal.html

# Run DynamoDB Local
java -Djava.library.path=./DynamoDBLocal_lib -jar DynamoDBLocal.jar -sharedDb

# Create table
aws dynamodb create-table \
  --endpoint-url http://localhost:8000 \
  --table-name AsyncApisTransactions-dev \
  --attribute-definitions \
    AttributeName=PK,AttributeType=S \
    AttributeName=SK,AttributeType=S \
    AttributeName=GSI1PK,AttributeType=S \
    AttributeName=GSI1SK,AttributeType=S \
  --key-schema \
    AttributeName=PK,KeyType=HASH \
    AttributeName=SK,KeyType=RANGE \
  --global-secondary-indexes \
    "[{\"IndexName\":\"GSI1\",\"KeySchema\":[{\"AttributeName\":\"GSI1PK\",\"KeyType\":\"HASH\"},{\"AttributeName\":\"GSI1SK\",\"KeyType\":\"RANGE\"}],\"Projection\":{\"ProjectionType\":\"ALL\"}}]" \
  --billing-mode PAY_PER_REQUEST
```
