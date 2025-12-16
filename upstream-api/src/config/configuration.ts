export default () => ({
  app: {
    port: parseInt(process.env.PORT || '3000', 10),
    nodeEnv: process.env.NODE_ENV || 'development',
  },
  downstream: {
    // Multiple downstream API instances
    instances: {
      A: process.env.DOWNSTREAM_API_A_URL || 'http://localhost:3001',
      B: process.env.DOWNSTREAM_API_B_URL || 'http://localhost:3002',
      C: process.env.DOWNSTREAM_API_C_URL || 'http://localhost:3003',
    },
    timeout: parseInt(process.env.DOWNSTREAM_TIMEOUT || '30000', 10),

    // Product routing: productId pattern -> downstream instance
    // Example: "prod-A" routes to instance A, "prod-B" to instance B, etc.
    // If no match, use round-robin or first available
    routingStrategy: process.env.DOWNSTREAM_ROUTING_STRATEGY || 'pattern', // 'pattern' or 'round-robin'
  },
  aws: {
    region: process.env.AWS_REGION || 'us-east-1',
    dynamodbTableName: process.env.DYNAMODB_TABLE_NAME, // REQUIRED - no default for security
    dynamodbEndpoint: process.env.AWS_DYNAMODB_ENDPOINT || undefined, // For local DynamoDB
  },
});
