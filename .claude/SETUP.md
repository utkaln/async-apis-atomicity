# Quick Setup Guide

## 1. Install Dependencies

Both `package.json` files have been updated with all required AWS SDK and NestJS dependencies.

### Install for Both APIs
```bash
# From project root
cd upstream-api && pnpm install
cd ../downstream-api && pnpm install
cd ..
```

## 2. Configure Environment Variables

### Upstream API
```bash
cd upstream-api
cp .env.example .env
# Edit .env with your AWS credentials and configuration
```

### Downstream API
```bash
cd downstream-api
cp .env.example .env
# Edit .env with your AWS credentials and configuration
```

## 3. Dependencies Added

### Both APIs now include:

**AWS SDK v3:**
- `@aws-sdk/client-dynamodb@^3.689.0` - DynamoDB client
- `@aws-sdk/lib-dynamodb@^3.689.0` - DynamoDB document client (simplified API)
- `@aws-sdk/client-s3@^3.689.0` - S3 client

**NestJS Modules:**
- `@nestjs/axios@^3.1.2` - HTTP client module
- `@nestjs/config@^3.3.0` - Configuration management

**Validation & Transformation:**
- `class-validator@^0.14.1` - DTO validation
- `class-transformer@^0.5.1` - Object transformation

**Utilities:**
- `axios@^1.7.9` - HTTP client
- `uuid@^11.0.4` - UUID generation for transaction IDs

**Dev Dependencies:**
- `@types/uuid@^10.0.0` - TypeScript types for uuid

## 4. What's Next?

After running `pnpm install` in both directories:

1. **Set up AWS resources** (see DEPENDENCIES.md for local development with DynamoDB Local and LocalStack)
2. **Configure .env files** with your AWS credentials
3. **Review ARCHITECTURE.md** for system design details
4. **Start implementation** of core services:
   - DynamoDB service module
   - S3 service module
   - HTTP client with retry logic
   - API endpoints

## 5. Run the Applications

### Development Mode

**Terminal 1 - Upstream API:**
```bash
cd upstream-api
pnpm start:dev
# Runs on http://localhost:3000
```

**Terminal 2 - Downstream API:**
```bash
cd downstream-api
pnpm start:dev
# Runs on http://localhost:3001
```

## 6. Verify Installation

After running `pnpm install`, verify dependencies:

```bash
# Check upstream-api
cd upstream-api
pnpm list @aws-sdk/client-dynamodb @aws-sdk/client-s3 @nestjs/config

# Check downstream-api
cd downstream-api
pnpm list @aws-sdk/client-dynamodb @aws-sdk/client-s3 @nestjs/config
```

## 7. Documentation Reference

- **ARCHITECTURE.md** - Complete system design, workflows, and API specifications
- **DEPENDENCIES.md** - Detailed package information and local AWS setup
- **SETUP.md** - This file - quick start guide

## Next Steps for Implementation

See ARCHITECTURE.md section "Implementation Progress" for the full roadmap.

**Phase 2: Core Services** (Next)
- [ ] Implement DynamoDB service module
- [ ] Implement S3 service module
- [ ] Implement HTTP client with retry logic
- [ ] Create shared DTOs and interfaces
