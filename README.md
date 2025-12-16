# Async APIs - Upstream & Downstream Communication

Enterprise-grade asynchronous API communication pattern built with NestJS, TypeScript, AWS DynamoDB, and S3.

## 🏗️ Architecture Overview

This project implements a **fire-and-forget async processing pattern** between two NestJS applications:

- **Upstream API** (Port 3000): Receives client requests, stores payloads in S3, returns immediate 202 response
- **Downstream API** (Port 3001): Processes payloads asynchronously, uploads results to S3, callbacks Upstream

### Workflow
```
Client → Upstream (202) → S3 → Downstream (202) → Process → S3 → Callback → Upstream
```

### Key Features
- ✅ **Async Fire-and-Forget**: Non-blocking request processing
- ✅ **Transaction Tracking**: DynamoDB single-table design
- ✅ **S3 Storage**: Scalable payload and response storage
- ✅ **Sequential Pipeline**: Downstream processes steps in order
- ✅ **Callback Notification**: Push-based completion updates
- ✅ **Idempotent Operations**: Safe retries with transaction IDs
- ✅ **Error Handling**: Exponential backoff with retry logic

## 📚 Documentation

Comprehensive documentation is available in the `.claude/` directory:

- **[ARCHITECTURE.md](.claude/ARCHITECTURE.md)** - Complete system design, sequence diagrams, API specs, data models
- **[DEPENDENCIES.md](.claude/DEPENDENCIES.md)** - Package details and local AWS setup (DynamoDB Local, LocalStack)
- **[SETUP.md](.claude/SETUP.md)** - Quick start installation guide

## 🚀 Quick Start

### 1. Install Dependencies

```bash
# Upstream API
cd upstream-api
pnpm install

# Downstream API
cd downstream-api
pnpm install
```

### 2. Configure Environment

```bash
# Upstream API
cd upstream-api
cp .env.example .env
# Edit .env with your AWS credentials

# Downstream API
cd downstream-api
cp .env.example .env
# Edit .env with your AWS credentials
```

### 3. Run Applications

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

## 🛠️ Technology Stack

- **Framework**: NestJS (Node.js with TypeScript)
- **Database**: AWS DynamoDB (NoSQL, Single-Table Design)
- **Storage**: AWS S3 (Object Storage)
- **Infrastructure**: Terraform (IaC)
- **Runtime**: Node.js 20.x
- **Package Manager**: pnpm

## 📦 Project Structure

```
async-apis/
├── .claude/                    # Architecture documentation
│   ├── ARCHITECTURE.md         # Complete system design
│   ├── DEPENDENCIES.md         # Package and AWS setup guide
│   └── SETUP.md                # Quick start guide
├── upstream-api/               # Upstream NestJS application
│   ├── src/
│   └── package.json
├── downstream-api/             # Downstream NestJS application
│   ├── src/
│   └── package.json
└── README.md                   # This file
```

## 🔄 API Endpoints

### Upstream API (Port 3000)

- **POST** `/api/v1/process` - Submit payload for async processing (returns 202)
- **POST** `/api/v1/callback` - Receive completion notification from Downstream
- **GET** `/api/v1/status/:transactionId` - Query transaction status

### Downstream API (Port 3001)

- **POST** `/api/v1/process` - Receive and process payload (returns 202)
- **GET** `/api/v1/status/:transactionId` - Query processing status (optional)

## 📊 Sequence Flow

```
1. Client → POST /process → Upstream API (202 with transactionId)
2. Upstream uploads payload to S3
3. Upstream creates DynamoDB record (status: PENDING)
4. Upstream calls Downstream API (fire-and-forget)
5. Downstream returns 202, starts async processing:
   a. Create DynamoDB record (status: PROCESSING)
   b. Download payload from S3
   c. Process payload (business logic)
   d. Upload response to S3
   e. Update DynamoDB (status: COMPLETED)
   f. Callback to Upstream
6. Upstream receives callback (202)
7. Upstream downloads response from S3
8. Upstream updates DynamoDB (status: COMPLETED)
```

## 🗄️ AWS Resources

### DynamoDB Table
- **Name**: `AsyncApisTransactions-{env}`
- **Design**: Single-table with GSI for status queries
- **Billing**: Pay-per-request (on-demand)

### S3 Buckets
- **Input Bucket**: `async-apis-input-{env}`
- **Output Bucket**: `async-apis-output-{env}`
- **Features**: Versioning, KMS encryption, lifecycle policies

## 🔐 Environment Variables

See `.env.example` files in each API directory for required configuration:

- AWS credentials and region
- DynamoDB table name
- S3 bucket names
- Service URLs and timeouts

## 🧪 Development

### Local AWS Services (Optional)

Use **DynamoDB Local** and **LocalStack** for local development:

```bash
# DynamoDB Local
java -Djava.library.path=./DynamoDBLocal_lib -jar DynamoDBLocal.jar -sharedDb

# LocalStack (for S3)
localstack start
```

See [DEPENDENCIES.md](.claude/DEPENDENCIES.md) for detailed setup instructions.

## 📈 Implementation Progress

- [x] Architecture design and documentation
- [x] Dependencies setup
- [x] Environment configuration
- [ ] DynamoDB service module
- [ ] S3 service module
- [ ] HTTP client with retry logic
- [ ] Upstream API implementation
- [ ] Downstream API pipeline
- [ ] Terraform infrastructure
- [ ] Testing suite

## 🎯 Design Decisions

Key architectural choices with rationale:

1. **Fire-and-Forget Pattern** - Immediate response, decoupled services
2. **DynamoDB** - Low latency, serverless, single-table design
3. **S3 for Payloads** - Handles large data, immutable audit trail
4. **Sequential Processing** - Clear dependencies, simple error handling
5. **Callback Mechanism** - Push-based, faster than polling

See [ARCHITECTURE.md](.claude/ARCHITECTURE.md) for detailed trade-off analysis.

## 📝 License

UNLICENSED - Private project

## 🤝 Contributing

This is an internal project. See ARCHITECTURE.md for implementation guidelines.

---

**For detailed system design, API specifications, and implementation guide, see [.claude/ARCHITECTURE.md](.claude/ARCHITECTURE.md)**
