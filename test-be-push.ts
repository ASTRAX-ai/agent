import "dotenv/config";
import Redis from "ioredis";

const host = process.env.UPSTASH_REDIS_REST_URL!.replace('https://', '');
const redis = new Redis({
  host, 
  port: 6379,
  password: process.env.UPSTASH_REDIS_REST_TOKEN!,
  tls: {},
});

const jobId = `${Date.now()}-${Math.random().toString(36).substr(2, 8)}`;
const job = {
  id: jobId,
  status: "pending",
  payload: {
    user: {
      publicKey: "GXHEXYVepv5EQnhq9VYVWkvW6QDMRj4QZA2B2mmKpCzq",
      id: "690fa3399ddac2e13ec82fbc"
    },
    payload: {
      description: "Rebalance 10SOL DEVNET to 90% TOKEN A",
      balance: { token: "SOL DEVNET", amount: "0" },
      mode: "rebalance"
    },
    type: "rebalance",
    priority: "normal",
    requestMetadata: {
      clientIp: "::ffff:100.64.0.2",
      userAgent: "PostmanRuntime/7.50.0",
      timestamp: Date.now()
    }
  },
  metadata: {
    timestamp: Date.now(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    attempts: 0,
    lastError: null
  },
  history: [{
    status: "pending",
    timestamp: Date.now(),
    details: "Job created"
  }]
};

async function push() {
  try {
    // Save job object with BE key format
    await redis.set(`agent:rebalance:job:${jobId}`, JSON.stringify(job));
    
    // Push ONLY jobId to queue (BE format!)
    await redis.lpush("agent:rebalance:request", jobId);
    
    console.log("✓ Job pushed (BE format)");
    console.log("  Job ID:", jobId);
    console.log("  Redis Key: agent:rebalance:job:" + jobId);
    console.log("  Queue: agent:rebalance:request");
    console.log("  Description:", job.payload.payload.description);
    
    await redis.quit();
  } catch (err) {
    console.error("✗ Failed to push job:", err);
    await redis.quit();
    process.exit(1);
  }
}

push();
