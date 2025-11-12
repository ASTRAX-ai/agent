# 🤖 Astrax Agent

> Autonomous AI reasoning and execution layer for decentralized portfolio management on Solana

[![Solana](https://img.shields.io/badge/Solana-14F195?style=for-the-badge&logo=solana&logoColor=white)](https://solana.com)
[![TypeScript](https://img.shields.io/badge/TypeScript-007ACC?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Redis](https://img.shields.io/badge/Redis-DC382D?style=for-the-badge&logo=redis&logoColor=white)](https://redis.io)
[![Node.js](https://img.shields.io/badge/Node.js-43853D?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org)

**Astrax Agent** is the autonomous reasoning engine of the [Astrax](https://github.com/ASTRAX-ai) ecosystem — a decentralized AI portfolio management platform built on Solana. This agent consumes portfolio adjustment jobs from a Redis queue, leverages OpenRouter AI models to generate execution plans, and safely executes blockchain transactions through the [Solana Agent Kit](https://github.com/sendaifun/solana-agent-kit).

Built for **Solana AI Agent Hackathon 2025** 🏆

---

## 📋 Table of Contents

- [Features](#-features)
- [System Architecture](#-system-architecture)
- [Tech Stack](#-tech-stack)
- [Prerequisites](#-prerequisites)
- [Installation](#-installation)
- [Configuration](#-configuration)
- [Usage](#-usage)
- [Project Structure](#-project-structure)
- [Integration](#-integration)
- [Development](#-development)
- [Troubleshooting](#-troubleshooting)
- [Contributing](#-contributing)
- [License](#-license)

---

## ✨ Features

- **🧠 AI-Powered Reasoning**: Leverages OpenRouter models to interpret portfolio adjustment intents and generate optimal execution strategies
- **⚡ Real-time Job Processing**: Uses Redis BRPOP for blocking, zero-latency job consumption
- **🔐 Secure Transaction Execution**: Built on Solana Agent Kit with keypair-based authentication
- **🔄 Automatic Retry Logic**: Handles transient failures with configurable retry mechanism (3 attempts by default)
- **📊 Job Tracking**: Full lifecycle management with status history (pending → processing → done/failed)
- **🔔 Event Publishing**: Publishes status updates to Redis channels for real-time backend/frontend synchronization
- **🛠️ CLI Utilities**: Debugging tools for queue inspection, job status checks, and manual job submission

---

## 🏗️ System Architecture
```
┌─────────────┐      ┌──────────────┐      ┌───────────────┐
│   Frontend  │─────▶│   Backend    │─────▶│  Redis Queue  │
│  (Next.js)  │      │  (Express)   │      │   (Upstash)   │
└─────────────┘      └──────────────┘      └───────┬───────┘
                                                    │
                                                    │ BRPOP
                                                    ▼
                                            ┌───────────────┐
                                            │ Astrax Agent  │
                                            │   (This Repo) │
                                            └───────┬───────┘
                                                    │
                        ┌───────────────────────────┼───────────────────┐
                        ▼                           ▼                   ▼
                ┌───────────────┐         ┌─────────────────┐  ┌──────────────┐
                │  OpenRouter   │         │  Solana Agent   │  │ Redis Pub/Sub│
                │  (AI Model)   │         │      Kit        │  │   (Events)   │
                └───────────────┘         └────────┬────────┘  └──────────────┘
                                                   │
                                                   ▼
                                           ┌───────────────┐
                                           │ Solana RPC    │
                                           │  (Devnet)     │
                                           └───────────────┘
```

**Flow:**
1. User submits portfolio adjustment request via frontend
2. Backend validates and pushes job to Redis queue (`agent:rebalance:request`)
3. Agent consumes job using BRPOP (blocking pop)
4. Agent sends user intent to OpenRouter for reasoning
5. AI generates execution plan (swap amounts, routes, etc.)
6. Agent constructs and signs Solana transactions via Solana Agent Kit
7. Transactions are executed on-chain via RPC
8. Agent publishes status updates to Redis channel (`agent:events`)
9. Backend subscribes to events and notifies frontend via WebSocket

---

## 🛠️ Tech Stack

| Layer | Technology |
|-------|-----------|
| **Runtime** | Node.js 18+ |
| **Language** | TypeScript |
| **Blockchain** | Solana (Devnet/Mainnet) |
| **AI Provider** | OpenRouter (GPT-4, Claude, etc.) |
| **Queue** | Redis (ioredis client, Upstash) |
| **Agent Framework** | Solana Agent Kit |
| **Package Manager** | pnpm |
| **Process Manager** | tsx (TypeScript executor) |

---

## 📦 Prerequisites

Before running the agent, ensure you have:

- **Node.js** >= 18.0.0
- **pnpm** >= 8.0.0
- **Upstash Redis** account (or any Redis instance with TCP support)
- **OpenRouter API Key** ([Get one here](https://openrouter.ai))
- **Solana Wallet** with private key in Base58 format

---

## 🚀 Installation
```bash
# Clone the repository
git clone https://github.com/ASTRAX-ai/agent.git
cd agent

# Install dependencies
pnpm install

# Copy environment template
cp .env.example .env
```

---

## ⚙️ Configuration

Edit `.env` with your credentials:
```bash
# Redis Configuration (Upstash)
UPSTASH_REDIS_REST_URL="https://your-redis-instance.upstash.io"
UPSTASH_REDIS_REST_TOKEN="your_redis_token_here"

# Solana Configuration
SOLANA_PRIVATE_KEY="your_base58_private_key_here"
RPC_URL="https://api.devnet.solana.com"  # or mainnet

# AI Provider
OPENAI_API_KEY="your_openrouter_api_key_here"
```

### Getting Your Credentials

**Upstash Redis:**
1. Create account at [console.upstash.com](https://console.upstash.com)
2. Create a new Redis database
3. Copy REST URL and token from the "Details" tab

**Solana Private Key:**
```bash
# Generate new keypair (for testing only!)
solana-keygen new --outfile ~/my-keypair.json

# Convert to Base58 (required format)
cat ~/my-keypair.json | jq -r '.[0:32] | @base64' | base58
```

**OpenRouter API Key:**
1. Sign up at [openrouter.ai](https://openrouter.ai)
2. Navigate to API Keys section
3. Create new key with credits

---

## 🎯 Usage

### Start the Agent Consumer
```bash
# Production mode (blocking BRPOP)
pnpm run start:consumer
```

**Expected Output:**
```
Agent Redis consumer starting...
Redis Host: your-redis.upstash.io
Redis Port: 6379 (TLS)
✓ Redis TCP connection successful: PONG
✓ Consumer is running with BRPOP (blocking mode)
✓ Listening on queue: agent:rebalance:request
✓ Publishing events to: agent:events
✓ Max retries per job: 3

Waiting for jobs...
```

### CLI Utilities

**Push a test job:**
```bash
pnpm run push:job
```

**Check job status:**
```bash
pnpm run check:job <job-id>

# Example:
pnpm run check:job 1762913165151
```

**Monitor queue:**
```bash
pnpm run check:queue
```

**Test Redis connection:**
```bash
pnpm run test:redis
```

---

## 📁 Project Structure
```
agent/
├── src/
│   ├── redis-consumer.ts      # Main job consumer (BRPOP loop)
│   ├── openrouter.ts          # AI completion routing
│   ├── routes/
│   │   └── job.ts             # REST API routes (optional)
│   └── ...                    # Solana Agent Kit core files
├── check-job.ts               # CLI: Check job status
├── check-queue.ts             # CLI: Monitor queue length
├── push-job.ts                # CLI: Submit test job
├── debug-consumer.ts          # Debug script for BRPOP testing
├── .env.example               # Environment template
├── package.json               # Dependencies & scripts
└── tsconfig.json              # TypeScript configuration
```

### Key Files

| File | Purpose |
|------|---------|
| `src/redis-consumer.ts` | Core agent loop: consumes jobs, calls AI, executes transactions, publishes events |
| `src/openrouter.ts` | Wrapper for OpenRouter API with error handling and retries |
| `check-job.ts` | Utility to inspect job status and history from Redis |
| `check-queue.ts` | Utility to see pending jobs count and preview queue |
| `push-job.ts` | Test script to manually submit jobs to the queue |

---

## 🔗 Integration

### Job Format (Backend → Agent)

Backend should push jobs to `agent:rebalance:request` queue using Redis `LPUSH`:
```typescript
const job = {
  id: "1762913165151",
  status: "pending",
  payload: {
    user: {
      id: "690fa3399ddac2e13ec82fbc",
      publicKey: "GXHEXYVepv5EQnhq9VYVWkvW6QDMRj4QZA2B2mmKpCzq"
    },
    payload: {
      description: "Rebalance 10SOL DEVNET to 90% TOKEN A",
      mode: "rebalance",
      from: { token: "SOL DEVNET", amount: "10" },
      to: { token: "TOKEN A", amount: "9" }
    },
    type: "rebalance",
    priority: "normal",
    requestMetadata: {
      clientIp: "127.0.0.1",
      userAgent: "Mozilla/5.0",
      timestamp: 1762913165151
    }
  },
  metadata: {
    timestamp: 1762913165151,
    createdAt: "2025-11-12T02:06:05.151Z",
    updatedAt: "2025-11-12T02:06:05.151Z",
    attempts: 0,
    lastError: null
  },
  history: [
    {
      status: "pending",
      timestamp: 1762913165151,
      details: "Job created"
    }
  ]
};

await redis.lpush('agent:rebalance:request', JSON.stringify(job));
```

### Event Format (Agent → Backend)

Agent publishes events to `agent:events` channel:

**Status: Processing**
```json
{
  "id": "1762913165151",
  "status": "processing",
  "payload": { ... },
  "metadata": {
    "attempts": 1,
    "updatedAt": "2025-11-12T02:06:05.728Z"
  },
  "history": [
    { "status": "pending", "timestamp": 1762913165152, "details": "Job created" },
    { "status": "processing", "timestamp": 1762913165728, "details": "Job processing started" }
  ]
}
```

**Status: Done**
```json
{
  "id": "1762913165151",
  "status": "Done",
  "payload": {
    "result": {
      "reasoning": "To rebalance your 10 SOL (Solana)...",
      "from": { "token": "SOL DEVNET", "amount": "10" },
      "to": { "token": "TOKEN A", "amount": "9" }
    }
  },
  "metadata": {
    "attempts": 1,
    "updatedAt": "2025-11-12T02:06:14.718Z"
  },
  "history": [
    { "status": "pending", ... },
    { "status": "processing", ... },
    { "status": "Done", "timestamp": 1762913174718, "details": "Job completed successfully" }
  ]
}
```

### Backend Subscription
```typescript
import Redis from 'ioredis';

const subscriber = new Redis({ /* config */ });

subscriber.subscribe('agent:events', (err) => {
  if (err) console.error('Subscribe error:', err);
});

subscriber.on('message', (channel, message) => {
  const event = JSON.parse(message);
  console.log('Job update:', event.id, event.status);
  
  // Forward to frontend via WebSocket
  io.to(event.payload.user.id).emit('job:update', event);
});
```

---

## 🧪 Development

### Run in Development Mode
```bash
# Start consumer with auto-reload
pnpm run start:consumer

# In another terminal, push test jobs
pnpm run push:job
```

### Debug Mode

Add debug logs to `src/redis-consumer.ts`:
```typescript
console.log('[DEBUG] BRPOP result:', result);
console.log('[DEBUG] Parsed job:', job);
console.log('[DEBUG] AI response:', aiResponse);
```

### Clear Redis Queue (Development)
```bash
pnpm tsx -e 'import Redis from "ioredis"; import "dotenv/config"; const host = process.env.UPSTASH_REDIS_REST_URL.replace("https://", ""); const r = new Redis({ host, port: 6379, password: process.env.UPSTASH_REDIS_REST_TOKEN, tls: {} }); r.del("agent:rebalance:request").then((n)=>console.log("Deleted", n, "jobs")).catch(console.error).finally(()=>r.quit())'
```

---

## 🐛 Troubleshooting

### Issue: "WRONGPASS invalid or missing auth token"

**Solution:** Regenerate your Upstash Redis token:
1. Go to Upstash console
2. Select your database
3. Click "Regenerate Token"
4. Update `.env` with new token

### Issue: Consumer not processing jobs

**Checklist:**
- [ ] Consumer is running (`pnpm run start:consumer`)
- [ ] Redis connection successful (check logs for "✓ Redis TCP connection successful")
- [ ] Queue name matches backend (`agent:rebalance:request`)
- [ ] Job format is valid JSON

**Debug:**
```bash
# Check queue length
pnpm run check:queue

# Manually inspect job
pnpm tsx -e 'import Redis from "ioredis"; import "dotenv/config"; const host = process.env.UPSTASH_REDIS_REST_URL.replace("https://", ""); const r = new Redis({ host, port: 6379, password: process.env.UPSTASH_REDIS_REST_TOKEN, tls: {} }); r.lrange("agent:rebalance:request", 0, 0).then(console.log).finally(()=>r.quit())'
```

### Issue: OpenRouter API errors

**Solution:** Check your API key and credits:
- Verify `OPENAI_API_KEY` in `.env`
- Check balance at [openrouter.ai/account](https://openrouter.ai/account)
- Test endpoint: `curl https://openrouter.ai/api/v1/models -H "Authorization: Bearer YOUR_KEY"`

---

## 🤝 Contributing

Contributions are welcome! Please follow these steps:

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

### Development Guidelines

- Use TypeScript strict mode
- Follow existing code style (ESLint + Prettier)
- Add tests for new features
- Update documentation for API changes

---

## 📄 License

This project is licensed under the **MIT License** - see the [LICENSE](LICENSE) file for details.

---

## 🙏 Credits

- Built on [Solana Agent Kit](https://github.com/sendaifun/solana-agent-kit) by SendAI
- Powered by [OpenRouter](https://openrouter.ai) for AI reasoning
- Uses [Upstash Redis](https://upstash.com) for queue management
- Created for **Solana AI Agent Hackathon 2025**

---

## 🔗 Ecosystem Links

- **Frontend**: [github.com/ASTRAX-ai/frontend](https://github.com/ASTRAX-ai/frontend)
- **Backend**: [github.com/ASTRAX-ai/backend](https://github.com/ASTRAX-ai/backend)
- **MCP Server**: [github.com/ASTRAX-ai/mcp-server](https://github.com/ASTRAX-ai/mcp-server)
- **Documentation**: [astrax.ai/docs](https://astrax.ai/docs)

---

## 📞 Support

- **Issues**: [GitHub Issues](https://github.com/ASTRAX-ai/agent/issues)
- **Discussions**: [GitHub Discussions](https://github.com/ASTRAX-ai/agent/discussions)
- **Twitter**: [@AstraxAI](https://twitter.com/AstraxAI)

---

<div align="center">
  <strong>Built with ❤️ for the Solana ecosystem</strong>
  <br/>
  <sub>Hackathon 2025 | Decentralized AI Portfolio Management</sub>
</div>