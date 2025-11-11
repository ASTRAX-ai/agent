import "dotenv/config";
import Redis from "ioredis";
import { SolanaAgentKit } from "solana-agent-kit";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import { KeypairWallet } from "solana-agent-kit";
import { openrouterCompletion } from "./openrouter";

// Validasi environment variables
if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
  console.error("ERROR: UPSTASH_REDIS_REST_URL or UPSTASH_REDIS_REST_TOKEN is missing!");
  console.error("Please check your .env file");
  process.exit(1);
}

// Parse Upstash URL untuk ioredis
// Format: https://next-pika-34244.upstash.io
const upstashUrl = process.env.UPSTASH_REDIS_REST_URL!;
const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN!;

// Extract host dari URL
const host = upstashUrl.replace('https://', '').replace('http://', '');

// Redis client untuk consumer (BRPOP)
const redis = new Redis({
  host: host,
  port: 6379,
  password: upstashToken,
  tls: {}, // Upstash butuh TLS/SSL
  maxRetriesPerRequest: 3,
  retryStrategy: (times) => {
    const delay = Math.min(times * 50, 2000);
    return delay;
  },
  enableReadyCheck: true,
  lazyConnect: false,
});

// Redis client untuk publish (separate connection recommended)
const redisPub = new Redis({
  host: host,
  port: 6379,
  password: upstashToken,
  tls: {},
});

const QUEUE_KEY = "agent:rebalance:request";
const EVENT_CHANNEL = "agent:events";
const MAX_RETRIES = 3;

// Test koneksi Redis
async function testRedisConnection() {
  try {
    const result = await redis.ping();
    console.log("✓ Redis TCP connection successful:", result);
    return true;
  } catch (err) {
    console.error("✗ Redis TCP connection failed:", err);
    console.error("\nTroubleshooting:");
    console.error("1. Make sure Upstash database allows TCP connections (port 6379)");
    console.error("2. Check if your firewall allows outbound connection to port 6379");
    console.error("3. Verify your UPSTASH_REDIS_REST_TOKEN is correct");
    return false;
  }
}

// Init wallet + agent
const keyPair = Keypair.fromSecretKey(
  bs58.decode(process.env.SOLANA_PRIVATE_KEY!)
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
    // Update status ke processing
    await redis.hset(
      jobId, 
      "status", "processing",
      "attempts", attempts + 1,
      "updatedAt", Date.now().toString()
    );
    
    // Publish event ke backend
    await redisPub.publish(
      EVENT_CHANNEL,
      JSON.stringify({ 
        jobId: jobId, 
        status: "processing",
        attempts: attempts + 1,
        timestamp: Date.now()
      })
    );

    console.log("Status updated: processing");

    // Extract prompt
    const prompt = job?.payload?.payload?.description || "No description provided";
    console.log(`Sending prompt to OpenRouter: "${prompt}"`);

    // Call OpenRouter
    const result = await openrouterCompletion(prompt);
    console.log(`OpenRouter response: "${result.substring(0, 100)}..."`);

    // Update status ke done
    await redis.hset(
      jobId, 
      "status", "done",
      "result", result,
      "updatedAt", Date.now().toString()
    );
    
    // Publish event success ke backend
    await redisPub.publish(
      EVENT_CHANNEL,
      JSON.stringify({ 
        jobId: jobId, 
        status: "done", 
        result,
        timestamp: Date.now()
      })
    );

    console.log(`✓ Job ${jobId} completed successfully\n`);
    
  } catch (err) {
    console.error(`✗ Error processing job ${jobId}:`, err);
    
    const errorMsg = err instanceof Error ? err.message : String(err);
    const newAttempts = attempts + 1;
    
    // Cek apakah masih bisa retry
    if (newAttempts < MAX_RETRIES) {
      console.log(`⟳ Retrying job ${jobId} (${newAttempts}/${MAX_RETRIES})...`);
      
      // Update job dengan attempt counter
      job.metadata = {
        ...job.metadata,
        attempts: newAttempts,
        lastError: errorMsg,
        lastAttempt: Date.now()
      };
      
      // Push kembali ke queue untuk retry (ke depan queue dengan LPUSH)
      await redis.lpush(QUEUE_KEY, JSON.stringify(job));
      
      // Update status di hash
      await redis.hset(
        jobId,
        "status", "retrying",
        "attempts", newAttempts.toString(),
        "lastError", errorMsg,
        "updatedAt", Date.now().toString()
      );
      
      // Publish event retry
      await redisPub.publish(
        EVENT_CHANNEL,
        JSON.stringify({ 
          jobId: jobId, 
          status: "retrying",
          attempts: newAttempts,
          error: errorMsg,
          timestamp: Date.now()
        })
      );
      
      console.log(`Job ${jobId} queued for retry\n`);
    } else {
      // Max retries exceeded - mark as failed
      console.log(`✗ Job ${jobId} failed after ${MAX_RETRIES} attempts\n`);
      
      await redis.hset(
        jobId,
        "status", "failed",
        "result", `Job failed after ${MAX_RETRIES} attempts: ${errorMsg}`,
        "attempts", newAttempts.toString(),
        "updatedAt", Date.now().toString()
      );
      
      // Publish event failed
      await redisPub.publish(
        EVENT_CHANNEL,
        JSON.stringify({ 
          jobId: jobId, 
          status: "failed",
          error: errorMsg,
          attempts: newAttempts,
          timestamp: Date.now()
        })
      );
    }
  }
}

async function consume() {
  // Test koneksi dulu
  const isConnected = await testRedisConnection();
  if (!isConnected) {
    console.error("Cannot start consumer: Redis connection failed");
    process.exit(1);
  }

  console.log("\n✓ Consumer is running with BRPOP (blocking mode)");
  console.log(`✓ Listening on queue: ${QUEUE_KEY}`);
  console.log(`✓ Publishing events to: ${EVENT_CHANNEL}`);
  console.log(`✓ Max retries per job: ${MAX_RETRIES}`);
  console.log("\nWaiting for jobs...\n");

  let errorCount = 0;
  const MAX_CONSECUTIVE_ERRORS = 10;

  while (true) {
    try {
      // BRPOP: blocking pop dengan timeout 5 detik
      // Returns: [queueName, jobItem] atau null jika timeout
      const result = await redis.brpop(QUEUE_KEY, 5);

      if (!result) {
        // Timeout, tidak ada job dalam 5 detik - normal
        continue;
      }

      const [queueName, jobItem] = result;
      
      // Reset error count karena berhasil ambil job
      errorCount = 0;

      console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
      console.log(`📥 Job received from queue: ${queueName}`);
      
      await processJob(jobItem);
      
    } catch (err) {
      errorCount++;
      console.error(`\n❌ Consumer loop error (${errorCount}/${MAX_CONSECUTIVE_ERRORS}):`, err);
      
      if (errorCount >= MAX_CONSECUTIVE_ERRORS) {
        console.error("Too many consecutive errors. Shutting down...");
        await redis.quit();
        await redisPub.quit();
        process.exit(1);
      }
      
      // Tunggu sebentar sebelum retry
      console.log(`Waiting 3 seconds before retry...\n`);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

// Handle Redis connection errors
redis.on('error', (err) => {
  console.error('Redis client error:', err);
});

redisPub.on('error', (err) => {
  console.error('Redis pub client error:', err);
});

redis.on('connect', () => {
  console.log('Redis client connected');
});

redis.on('ready', () => {
  console.log('Redis client ready');
});

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('\n\nShutting down consumer gracefully...');
  try {
    await redis.quit();
    await redisPub.quit();
    console.log('Redis connections closed');
  } catch (err) {
    console.error('Error closing Redis connections:', err);
  }
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('\n\nShutting down consumer gracefully...');
  try {
    await redis.quit();
    await redisPub.quit();
    console.log('Redis connections closed');
  } catch (err) {
    console.error('Error closing Redis connections:', err);
  }
  process.exit(0);
});

// Start consumer
consume();