terraform {
  required_version = ">= 1.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region = var.aws_region
}

# DynamoDB Table for Transaction Processing
# Structure: Transaction -> Slices -> Products
resource "aws_dynamodb_table" "transaction_status" {
  name           = var.dynamodb_table_name
  billing_mode   = "PAY_PER_REQUEST"
  hash_key       = "PK"  # Partition Key: TXN#{transactionId}
  range_key      = "SK"  # Sort Key: SLICE#{sliceId}#PRODUCT#{productId}

  attribute {
    name = "PK"
    type = "S"
  }

  attribute {
    name = "SK"
    type = "S"
  }

  # GSI for querying by slice status
  attribute {
    name = "sliceId"
    type = "S"
  }

  attribute {
    name = "sliceStatus"
    type = "S"
  }

  global_secondary_index {
    name            = "SliceStatusIndex"
    hash_key        = "sliceId"
    range_key       = "sliceStatus"
    projection_type = "ALL"
  }

  # Enable point-in-time recovery
  point_in_time_recovery {
    enabled = var.enable_pitr
  }

  # Enable encryption at rest
  server_side_encryption {
    enabled     = true
    kms_key_arn = var.kms_key_arn
  }

  # TTL configuration (optional - for automatic cleanup)
  ttl {
    attribute_name = "ttl"
    enabled        = true
  }

  tags = {
    Name        = var.dynamodb_table_name
    Environment = var.environment
    Project     = "async-apis"
    ManagedBy   = "terraform"
  }
}

# Output the table details
output "dynamodb_table_name" {
  description = "Name of the DynamoDB table"
  value       = aws_dynamodb_table.transaction_status.name
}

output "dynamodb_table_arn" {
  description = "ARN of the DynamoDB table"
  value       = aws_dynamodb_table.transaction_status.arn
}

output "dynamodb_table_stream_arn" {
  description = "ARN of the DynamoDB table stream"
  value       = aws_dynamodb_table.transaction_status.stream_arn
}
