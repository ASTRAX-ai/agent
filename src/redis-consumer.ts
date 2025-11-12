import "dotenv/config";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import Redis from "ioredis";
import { SolanaAgentKit } from "solana-agent-kit";
import { KeypairWallet } from "solana-agent-kit";
import { openrouterCompletion } from "./openrouter";

// Validate environment variables
if (
  !process.env.UPSTASH_REDIS_REST_URL ||
  !process.env.UPSTASH_REDIS_REST_TOKEN
) {
  console.error(
    "ERROR: UPSTASH_REDIS_REST_URL or UPSTASH_REDIS_REST_TOKEN is missing!",
  );
  console.error("Please check your .env file");
  process.exit(1);
}

// Parse Upstash URL for ioredis
const upstashUrl = process.env.UPSTASH_REDIS_REST_URL!;
const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN!;
const host = upstashUrl.replace("https://", "").replace("http://", "");

// Redis client for consumer (BRPOP)
const redis = new Redis({
  host: host,
  port: 6379,
  password: upstashToken,
  tls: {},
  maxRetriesPerRequest: 3,
  retryStrategy: (times) => {
    const delay = Math.min(times * 50, 2000);
    return delay;
  },
  enableReadyCheck: true,
  lazyConnect: false,
});

// Redis client for publishing (recommended separate connection)
const redisPub = new Redis({
  host: host,
  port: 6379,
  password: upstashToken,
  tls: {},
});

const QUEUE_KEY = "agent:rebalance:request";
const EVENT_CHANNEL = "agent:events";
const MAX_RETRIES = 3;

// Test Redis connection
async function testRedisConnection() {
  try {
    const result = await redis.ping();
    console.log("Redis TCP connection successful:", result);
    return true;
  } catch (err) {
    console.error("Redis TCP connection failed:", err);
    console.error("\nTroubleshooting:");
    console.error(
      "1. Ensure Upstash database allows TCP connections (port 6379)",
    );
    console.error(
      "2. Verify firewall rules allow outbound connections to port 6379",
    );
    console.error("3. Verify UPSTASH_REDIS_REST_TOKEN is correct");
    return false;
  }
}

// Initialize wallet and agent
const keyPair = Keypair.fromSecretKey(
  bs58.decode(process.env.SOLANA_PRIVATE_KEY!),
);
const wallet = new KeypairWallet(keyPair, process.env.RPC_URL!);

const agent = new SolanaAgentKit(wallet, process.env.RPC_URL!, {
  OPENAI_API_KEY: process.env.OPENAI_API_KEY!,
});

console.log("Agent Redis consumer starting...");
console.log("Redis Host:", host);
console.log("Redis Port: 6379 (TLS)");

async function processJob(jobItem: string) {
  let job;

  try {
    job = JSON.parse(jobItem);
  } catch (err) {
    console.error("Failed to parse payload JSON:", err);
    console.error("Raw payload:", jobItem);
    return;
  }

  const attempts = job.metadata?.attempts || 0;
  const jobId = job.id;

  console.log(`\n[${new Date().toISOString()}] Processing job: ${jobId}`);
  console.log(`Attempt: ${attempts + 1}/${MAX_RETRIES}`);

  try {
    // Update job to status "processing"
    job.status = "processing";
    job.metadata.attempts = attempts + 1;
    job.metadata.updatedAt = new Date().toISOString();
    job.history.push({
      status: "processing",
      timestamp: Date.now(),
      details: "Job processing started",
    });

    // Save full job object
    await redis.set(`job:${jobId}`, JSON.stringify(job));

    // Publish processing event
    await redisPub.publish(EVENT_CHANNEL, JSON.stringify(job));

    console.log("Status updated: processing");

    // Extract prompt
    const prompt =
      job?.payload?.payload?.description || "No description provided";
    console.log(`Sending prompt to OpenRouter: "${prompt}"`);

    // Call OpenRouter
    const aiResult = await openrouterCompletion(prompt);
    console.log(`OpenRouter response: "${aiResult.substring(0, 100)}..."`);

    // Update job to status "Done"
    job.status = "Done";
    job.metadata.updatedAt = new Date().toISOString();

    // Attach AI reasoning result
    job.payload.result = {
      reasoning: aiResult,
      from: job.payload.payload?.from || { token: "SOL DEVNET", amount: "10" },
      to: job.payload.payload?.to || { token: "TOKEN A", amount: "9" },
    };

    // Add history entry
    job.history.push({
      status: "Done",
      timestamp: Date.now(),
      details: "Job completed successfully",
    });

    // Save updated job
    await redis.set(`job:${jobId}`, JSON.stringify(job));

    // Publish completion event
    await redisPub.publish(EVENT_CHANNEL, JSON.stringify(job));

    console.log(`Job ${jobId} completed successfully\n`);
  } catch (err) {
    console.error(`Error processing job ${jobId}:`, err);

    const errorMsg = err instanceof Error ? err.message : String(err);
    const newAttempts = attempts + 1;

    // Retry logic
    if (newAttempts < MAX_RETRIES) {
      console.log(`Retrying job ${jobId} (${newAttempts}/${MAX_RETRIES})...`);

      job.status = "retrying";
      job.metadata.attempts = newAttempts;
      job.metadata.lastError = errorMsg;
      job.metadata.updatedAt = new Date().toISOString();
      job.history.push({
        status: "retrying",
        timestamp: Date.now(),
        details: `Retry attempt ${newAttempts}: ${errorMsg}`,
      });

      await redis.lpush(QUEUE_KEY, JSON.stringify(job));
      await redis.set(`job:${jobId}`, JSON.stringify(job));
      await redisPub.publish(EVENT_CHANNEL, JSON.stringify(job));

      console.log(`Job ${jobId} queued for retry\n`);
    } else {
      // Mark as failed
      console.log(`Job ${jobId} failed after ${MAX_RETRIES} attempts\n`);

      job.status = "failed";
      job.metadata.attempts = newAttempts;
      job.metadata.lastError = errorMsg;
      job.metadata.updatedAt = new Date().toISOString();
      job.history.push({
        status: "failed",
        timestamp: Date.now(),
        details: `Job failed after ${MAX_RETRIES} attempts: ${errorMsg}`,
      });

      await redis.set(`job:${jobId}`, JSON.stringify(job));
      await redisPub.publish(EVENT_CHANNEL, JSON.stringify(job));
    }
  }
}

async function consume() {
  const isConnected = await testRedisConnection();
  if (!isConnected) {
    console.error("Cannot start consumer: Redis connection failed");
    process.exit(1);
  }

  console.log("\nConsumer is running in BRPOP (blocking) mode");
  console.log(`Listening on queue: ${QUEUE_KEY}`);
  console.log(`Publishing events to: ${EVENT_CHANNEL}`);
  console.log(`Max retries per job: ${MAX_RETRIES}`);
  console.log("\nWaiting for jobs...\n");

  let errorCount = 0;
  const MAX_CONSECUTIVE_ERRORS = 10;

  while (true) {
    try {
      console.log(`[DEBUG] Calling BRPOP on ${QUEUE_KEY}...`);
      const result = await redis.brpop(QUEUE_KEY, 5);
      console.log(`[DEBUG] BRPOP result:`, result ? "GOT JOB" : "TIMEOUT");

      if (!result) continue;

      const [queueName, jobItem] = result;
      errorCount = 0;

      console.log(
        `------------------------------------------------------------`,
      );
      console.log(`Job received from queue: ${queueName}`);

      await processJob(jobItem);
    } catch (err) {
      errorCount++;
      console.error(
        `\nConsumer loop error (${errorCount}/${MAX_CONSECUTIVE_ERRORS}):`,
        err,
      );

      if (errorCount >= MAX_CONSECUTIVE_ERRORS) {
        console.error("Too many consecutive errors. Shutting down...");
        await redis.quit();
        await redisPub.quit();
        process.exit(1);
      }

      console.log(`Waiting 3 seconds before retry...\n`);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

// Handle Redis connection events
redis.on("error", (err) => {
  console.error("Redis client error:", err);
});

redisPub.on("error", (err) => {
  console.error("Redis pub client error:", err);
});

redis.on("connect", () => {
  console.log("Redis client connected");
});

redis.on("ready", () => {
  console.log("Redis client ready");
});

// Graceful shutdown
process.on("SIGINT", async () => {
  console.log("\nShutting down consumer gracefully...");
  try {
    await redis.quit();
    await redisPub.quit();
    console.log("Redis connections closed");
  } catch (err) {
    console.error("Error closing Redis connections:", err);
  }
  process.exit(0);
});

process.on("SIGTERM", async () => {
  console.log("\nShutting down consumer gracefully...");
  try {
    await redis.quit();
    await redisPub.quit();
    console.log("Redis connections closed");
  } catch (err) {
    console.error("Error closing Redis connections:", err);
  }
  process.exit(0);
});

// Start consumer
consume();
