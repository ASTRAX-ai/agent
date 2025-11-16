import "dotenv/config";
import Redis from "ioredis";
import { SolanaAgentKit } from "solana-agent-kit";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import { KeypairWallet } from "solana-agent-kit";
import { openrouterCompletion } from "./openrouter";

if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
  console.error("ERROR: UPSTASH_REDIS_REST_URL or UPSTASH_REDIS_REST_TOKEN is missing!");
  process.exit(1);
}

const upstashUrl = process.env.UPSTASH_REDIS_REST_URL!;
const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN!;
const host = upstashUrl.replace('https://', '').replace('http://', '');

const redis = new Redis({
  host: host,
  port: 6379,
  password: upstashToken,
  tls: {},
  maxRetriesPerRequest: 3,
  retryStrategy: (times) => Math.min(times * 50, 2000),
  enableReadyCheck: true,
  lazyConnect: false,
});

const redisPub = new Redis({
  host: host,
  port: 6379,
  password: upstashToken,
  tls: {},
});

const QUEUE_KEY = "agent:rebalance:request";
const EVENT_CHANNEL = "agent:rebalance:event";
const MAX_RETRIES = 3;

async function testRedisConnection() {
  try {
    const result = await redis.ping();
    console.log("✓ Redis TCP connection successful:", result);
    return true;
  } catch (err) {
    console.error("✗ Redis TCP connection failed:", err);
    return false;
  }
}

const keyPair = Keypair.fromSecretKey(bs58.decode(process.env.SOLANA_PRIVATE_KEY!));
const wallet = new KeypairWallet(keyPair, process.env.RPC_URL!);
const agent = new SolanaAgentKit(wallet, process.env.RPC_URL!, {
  OPENAI_API_KEY: process.env.OPENAI_API_KEY!,
});

console.log("Agent Redis consumer starting...");
console.log("Redis Host:", host);
console.log("Redis Port: 6379 (TLS)");

async function processJob(jobItem: string) {
  let jobId: string;
  let job: any;

  try {
    const parsed = JSON.parse(jobItem);
    if (parsed.id) {
      job = parsed;
      jobId = job.id;
    } else {
      jobId = jobItem;
    }
  } catch (err) {
    jobId = jobItem;
  }

  try {
    const jobKey = `agent:rebalance:job:${jobId}`;
    const jobStr = await redis.get(jobKey);
    
    if (!jobStr) {
      console.error(`Job ${jobId} not found in Redis key ${jobKey}`);
      return;
    }
    
    job = JSON.parse(jobStr);
    console.log(`Fetched job from Redis: ${jobKey}`);
  } catch (err) {
    console.error(`Failed to fetch job ${jobId} from Redis:`, err);
    return;
  }

  const attempts = job.metadata?.attempts || 0;
  jobId = job.id;

  console.log(`\n[${new Date().toISOString()}] Processing job: ${jobId}`);
  console.log(`Attempt: ${attempts + 1}/${MAX_RETRIES}`);

  try {
    // Update status = processing (JANGAN UBAH payload.payload!)
    job.status = "processing";
    job.metadata.attempts = attempts + 1;
    job.metadata.updatedAt = new Date().toISOString();
    job.history.push({
      status: "processing",
      timestamp: Date.now(),
      details: "Worker started job"
    });
    
    await redis.set(`agent:rebalance:job:${jobId}`, JSON.stringify(job));
    
    // Publish event: processing
    const processingEvent = {
      event: "rebalance.job.processing",
      job: job
    };
    await redisPub.publish(EVENT_CHANNEL, JSON.stringify(processingEvent));

    console.log("Status updated: processing");
    console.log("Event published: rebalance.job.processing");

    // Extract prompt
    const prompt = job?.payload?.payload?.description || "No description provided";
    console.log(`Sending prompt to OpenRouter: "${prompt}"`);

    // Call OpenRouter
    const aiResult = await openrouterCompletion(prompt);
    console.log(`OpenRouter response: "${aiResult.substring(0, 100)}..."`);

    // Update status = success (result di ROOT, bukan di payload!)
    job.status = "success";
    job.metadata.updatedAt = new Date().toISOString();
    
    // CRITICAL: result di level root job, BUKAN di dalam payload
    job.result = {
      reasoning: aiResult,
      txHash: "SIMULATED_" + Date.now().toString(36).toUpperCase(),
      summary: "Portfolio rebalanced to target allocation"
    };
    
    // Add history entry
    job.history.push({
      status: "success",
      timestamp: Date.now(),
      details: "Job completed"
    });
    
    // Save updated job (payload.payload TIDAK BERUBAH!)
    await redis.set(`agent:rebalance:job:${jobId}`, JSON.stringify(job));
    
    // Publish event: success
    const successEvent = {
      event: "rebalance.job.success",
      job: job
    };
    await redisPub.publish(EVENT_CHANNEL, JSON.stringify(successEvent));

    console.log(`✓ Job ${jobId} completed successfully`);
    console.log("Event published: rebalance.job.success\n");
    
  } catch (err) {
    console.error(`✗ Error processing job ${jobId}:`, err);
    
    const errorMsg = err instanceof Error ? err.message : String(err);
    const newAttempts = attempts + 1;
    
    if (newAttempts < MAX_RETRIES) {
      console.log(`⟳ Retrying job ${jobId} (${newAttempts}/${MAX_RETRIES})...`);
      
      job.status = "retrying";
      job.metadata.attempts = newAttempts;
      job.metadata.lastError = errorMsg;
      job.metadata.updatedAt = new Date().toISOString();
      job.history.push({
        status: "retrying",
        timestamp: Date.now(),
        details: `Retry attempt ${newAttempts}: ${errorMsg}`
      });
      
      await redis.lpush(QUEUE_KEY, jobId);
      await redis.set(`agent:rebalance:job:${jobId}`, JSON.stringify(job));
      
      const retryEvent = {
        event: "rebalance.job.retrying",
        job: job
      };
      await redisPub.publish(EVENT_CHANNEL, JSON.stringify(retryEvent));
      
      console.log(`Job ${jobId} queued for retry\n`);
    } else {
      console.log(`✗ Job ${jobId} failed after ${MAX_RETRIES} attempts\n`);
      
      job.status = "failed";
      job.metadata.attempts = newAttempts;
      job.metadata.lastError = errorMsg;
      job.metadata.updatedAt = new Date().toISOString();
      job.history.push({
        status: "failed",
        timestamp: Date.now(),
        details: `Job failed after ${MAX_RETRIES} attempts: ${errorMsg}`
      });
      
      await redis.set(`agent:rebalance:job:${jobId}`, JSON.stringify(job));
      
      const failedEvent = {
        event: "rebalance.job.failed",
        job: job
      };
      await redisPub.publish(EVENT_CHANNEL, JSON.stringify(failedEvent));
    }
  }
}

async function consume() {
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
      console.log(`[DEBUG] Calling BRPOP on ${QUEUE_KEY}...`);
      const result = await redis.brpop(QUEUE_KEY, 5);
      console.log(`[DEBUG] BRPOP result:`, result ? 'GOT JOB' : 'TIMEOUT');

      if (!result) {
        continue;
      }

      const [queueName, jobItem] = result;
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
      
      console.log(`Waiting 3 seconds before retry...\n`);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

redis.on('error', (err) => console.error('Redis client error:', err));
redisPub.on('error', (err) => console.error('Redis pub client error:', err));
redis.on('connect', () => console.log('Redis client connected'));
redis.on('ready', () => console.log('Redis client ready'));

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

consume();