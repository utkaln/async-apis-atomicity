variable "aws_region" {
  description = "AWS region for resources"
  type        = string
  default     = "us-east-1"
}

variable "environment" {
  description = "Environment name (dev, staging, prod)"
  type        = string
  default     = "dev"
}

variable "dynamodb_table_name" {
  description = "Name of the DynamoDB table for transaction processing"
  type        = string
  default     = "async-transaction-status"
}

variable "enable_pitr" {
  description = "Enable point-in-time recovery for DynamoDB"
  type        = bool
  default     = true
}

variable "kms_key_arn" {
  description = "KMS key ARN for DynamoDB encryption (optional)"
  type        = string
  default     = null
}
