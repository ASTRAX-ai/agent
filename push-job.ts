import "dotenv/config";
import Redis from "ioredis";

// Validate environment variables
if (
  !process.env.UPSTASH_REDIS_REST_URL ||
  !process.env.UPSTASH_REDIS_REST_TOKEN
) {
  console.error(
    "ERROR: UPSTASH_REDIS_REST_URL or UPSTASH_REDIS_REST_TOKEN is missing!",
  );
  process.exit(1);
}

// Parse Upstash URL for ioredis
const upstashUrl = process.env.UPSTASH_REDIS_REST_URL!;
const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN!;
const host = upstashUrl.replace("https://", "").replace("http://", "");

const redis = new Redis({
  host: host,
  port: 6379,
  password: upstashToken,
  tls: {},
});

const QUEUE_KEY = "agent:rebalance:request";

const job = {
  id: Date.now().toString(),
  status: "pending",
  payload: {
    user: {
      id: "690fa3399ddac2e13ec82fbc",
      publicKey: "GXHEXYVepv5EQnhq9VYVWkvW6QDMRj4QZA2B2mmKpCzq",
    },
    payload: {
      description: "Rebalance 10SOL DEVNET to 90% TOKEN A",
      mode: "rebalance",
      from: { token: "SOL DEVNET", amount: "10" },
      to: { token: "TOKEN A", amount: "9" },
    },
    type: "rebalance",
    priority: "normal",
    requestMetadata: {
      clientIp: "::ffff:100.64.0.3",
      userAgent: "PostmanRuntime/7.50.0",
      timestamp: Date.now(),
    },
  },
  metadata: {
    timestamp: Date.now(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    attempts: 0,
    lastError: null,
  },
  history: [
    {
      status: "pending",
      timestamp: Date.now(),
      details: "Job created",
    },
  ],
};

async function pushJob() {
  try {
    // Test Redis connection
    await redis.ping();

    // Push job to queue (LPUSH = push to the left/front of the queue)
    await redis.lpush(QUEUE_KEY, JSON.stringify(job));

    // Also store job details in a hash for tracking
    await redis.hset(
      job.id,
      "status",
      job.status,
      "createdAt",
      job.metadata.createdAt,
      "updatedAt",
      job.metadata.updatedAt,
      "attempts",
      "0",
    );

    console.log("Job pushed:", job.id);
    console.log("Description:", job.payload.payload.description);
    console.log("Queue:", QUEUE_KEY);

    await redis.quit();
  } catch (err) {
    console.error("Failed to push job:", err);
    process.exit(1);
  }
}

pushJob();
