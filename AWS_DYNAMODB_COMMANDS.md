# AWS DynamoDB CLI Commands

## View Table Information

### 1. Describe the Table (Full Details)

```bash
aws dynamodb describe-table --table-name async-transaction-status
```

This shows:
- Table status
- Keys (PK, SK)
- Global Secondary Indexes
- Billing mode
- Item count
- Table size
- Created timestamp

### 2. List All Tables

```bash
aws dynamodb list-tables
```

### 3. Get Table Status Only

```bash
aws dynamodb describe-table \
    --table-name async-transaction-status \
    --query 'Table.TableStatus'
```

### 4. Get Table ARN

```bash
aws dynamodb describe-table \
    --table-name async-transaction-status \
    --query 'Table.TableArn' \
    --output text
```

---

## Query and Scan Data

### 5. Scan All Items (View All Data)

```bash
aws dynamodb scan --table-name async-transaction-status
```

**Warning:** Expensive operation on large tables. Use sparingly.

### 6. Scan with Limit

```bash
aws dynamodb scan \
    --table-name async-transaction-status \
    --max-items 10
```

### 7. Get Specific Transaction

```bash
aws dynamodb query \
    --table-name async-transaction-status \
    --key-condition-expression "PK = :pk" \
    --expression-attribute-values '{":pk":{"S":"TXN#your-transaction-id-here"}}'
```

**Replace** `your-transaction-id-here` with actual transaction ID from your curl test.

### 8. Get Single Item (Transaction Metadata)

```bash
aws dynamodb get-item \
    --table-name async-transaction-status \
    --key '{
        "PK": {"S": "TXN#your-transaction-id"},
        "SK": {"S": "METADATA"}
    }'
```

### 9. Count Items in Table

```bash
aws dynamodb scan \
    --table-name async-transaction-status \
    --select COUNT
```

---

## Query Specific Data

### 10. Get All Items for a Transaction (with better formatting)

```bash
aws dynamodb query \
    --table-name async-transaction-status \
    --key-condition-expression "PK = :pk" \
    --expression-attribute-values '{":pk":{"S":"TXN#your-transaction-id"}}' \
    --output json | jq
```

Requires `jq` for pretty printing. Install with: `brew install jq`

### 11. Get Only Slice Records for a Transaction

```bash
aws dynamodb query \
    --table-name async-transaction-status \
    --key-condition-expression "PK = :pk AND begins_with(SK, :sk)" \
    --expression-attribute-values '{
        ":pk":{"S":"TXN#your-transaction-id"},
        ":sk":{"S":"SLICE#"}
    }'
```

### 12. Get Only Product Records for a Transaction

```bash
aws dynamodb query \
    --table-name async-transaction-status \
    --key-condition-expression "PK = :pk AND contains(SK, :product)" \
    --expression-attribute-values '{
        ":pk":{"S":"TXN#your-transaction-id"},
        ":product":{"S":"#PRODUCT#"}
    }'
```

### 13. Query by Slice Status (Using GSI)

```bash
aws dynamodb query \
    --table-name async-transaction-status \
    --index-name SliceStatusIndex \
    --key-condition-expression "sliceId = :sliceId AND sliceStatus = :status" \
    --expression-attribute-values '{
        ":sliceId":{"S":"slice-1"},
        ":status":{"S":"COMPLETED"}
    }'
```

---

## Table Management

### 14. Delete the Table (Careful!)

```bash
aws dynamodb delete-table --table-name async-transaction-status
```

### 15. Create Backup

```bash
aws dynamodb create-backup \
    --table-name async-transaction-status \
    --backup-name async-transaction-status-backup-$(date +%Y%m%d)
```

### 16. List Backups

```bash
aws dynamodb list-backups --table-name async-transaction-status
```

---

## Real-Time Monitoring

### 17. Watch for Changes (Scan every 5 seconds)

```bash
watch -n 5 'aws dynamodb scan --table-name async-transaction-status --select COUNT'
```

Press `Ctrl+C` to stop.

### 18. Get Latest Items (Sort by creation time)

```bash
aws dynamodb scan \
    --table-name async-transaction-status \
    --projection-expression "PK,SK,#s,createdAt" \
    --expression-attribute-names '{"#s":"status"}' \
    | jq '.Items | sort_by(.createdAt.S) | reverse | .[0:5]'
```

---

## Testing After Curl Command

After you run the test curl command:

```bash
curl -X POST http://localhost:3000/api/v1/process -H "Content-Type: application/json" -d '{"sliceId":"slice-1","products":[{"productId":"prod-A","payloadObject":"input/prod-A.json"},{"productId":"prod-B","payloadObject":"input/prod-B.json"},{"productId":"prod-C","payloadObject":"input/prod-C.json"}]}'
```

You'll get a response like:
```json
{"transactionId":"abc-123-xyz","status":"PENDING","message":"Request accepted for processing"}
```

Then query DynamoDB with that transaction ID:

```bash
# Replace abc-123-xyz with your actual transaction ID
aws dynamodb query \
    --table-name async-transaction-status \
    --key-condition-expression "PK = :pk" \
    --expression-attribute-values '{":pk":{"S":"TXN#abc-123-xyz"}}' \
    | jq
```

---

## Expected DynamoDB Structure After Test

After running the curl test, you should see items like:

### Transaction Metadata
```json
{
  "PK": "TXN#abc-123-xyz",
  "SK": "METADATA",
  "transactionId": "abc-123-xyz",
  "status": "PENDING",
  "createdAt": "2025-12-15T...",
  "updatedAt": "2025-12-15T..."
}
```

### Slice Record
```json
{
  "PK": "TXN#abc-123-xyz",
  "SK": "SLICE#slice-1",
  "sliceId": "slice-1",
  "sliceStatus": "PENDING",
  "totalProducts": 3,
  "completedProducts": 0,
  "createdAt": "2025-12-15T...",
  "updatedAt": "2025-12-15T..."
}
```

### Product Records (3 items)
```json
{
  "PK": "TXN#abc-123-xyz",
  "SK": "SLICE#slice-1#PRODUCT#prod-A",
  "productId": "prod-A",
  "sliceId": "slice-1",
  "status": "PENDING",
  "payloadObject": "input/prod-A.json",
  ...
}
```

---

## Useful One-Liners

### Count total items
```bash
aws dynamodb describe-table --table-name async-transaction-status --query 'Table.ItemCount'
```

### Get table size in bytes
```bash
aws dynamodb describe-table --table-name async-transaction-status --query 'Table.TableSizeBytes'
```

### Check if table exists
```bash
aws dynamodb describe-table --table-name async-transaction-status 2>&1 | grep -q "ACTIVE" && echo "Table exists" || echo "Table not found"
```

### Get all slice IDs
```bash
aws dynamodb scan \
    --table-name async-transaction-status \
    --filter-expression "attribute_exists(sliceId)" \
    --projection-expression "sliceId" \
    | jq -r '.Items[].sliceId.S' | sort -u
```

---

## Cleanup Commands

### Delete all test data (careful!)

```bash
# Scan and delete each item
aws dynamodb scan --table-name async-transaction-status --attributes-to-get PK SK | \
jq -r '.Items[] | @json' | \
while read item; do
    PK=$(echo $item | jq -r '.PK.S')
    SK=$(echo $item | jq -r '.SK.S')
    aws dynamodb delete-item \
        --table-name async-transaction-status \
        --key "{\"PK\":{\"S\":\"$PK\"},\"SK\":{\"S\":\"$SK\"}}"
done
```

---

## Pro Tips

1. **Use jq for readability**: Pipe AWS output to `jq` for pretty JSON
2. **Save queries**: Create shell aliases for frequently used queries
3. **Watch mode**: Use `watch` command to monitor changes in real-time
4. **Export data**: Use `--output json > data.json` to save results
5. **Count before scan**: Always check item count before full scans

## Install jq (if needed)

```bash
brew install jq
```

## Set AWS Region (if needed)

```bash
export AWS_REGION=us-east-1
```

Or add `--region us-east-1` to each command.
