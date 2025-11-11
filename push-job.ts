import "dotenv/config";
import Redis from "ioredis";

// Validasi environment variables
if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
  console.error("ERROR: UPSTASH_REDIS_REST_URL or UPSTASH_REDIS_REST_TOKEN is missing!");
  process.exit(1);
}

// Parse Upstash URL untuk ioredis
const upstashUrl = process.env.UPSTASH_REDIS_REST_URL!;
const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN!;
const host = upstashUrl.replace('https://', '').replace('http://', '');

const redis = new Redis({
  host: host,
  port: 6379,
  password: upstashToken,
  tls: {},
});

const QUEUE_KEY = 'agent:rebalance:request';

const job = {
  id: Date.now().toString(),
  status: 'pending',
  payload: {
    user: { 
      id: '123', 
      publicKey: 'GXHEXYVepv5EQnhq9VYVWkvW6QDMRj4QZA2B2mmKpCzq' 
    },
    payload: { 
      description: 'Rebalance 10SOL DEVNET to 90% TOKEN A', 
      mode: 'rebalance' 
    },
    type: 'rebalance',
    priority: 'normal',
    requestMetadata: { 
      clientIp: '127.0.0.1', 
      userAgent: 'test', 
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
  history: [
    { 
      status: 'pending', 
      timestamp: Date.now(), 
      details: 'Job created' 
    }
  ]
};

async function pushJob() {
  try {
    // Test connection
    await redis.ping();
    
    // Push job ke queue (LPUSH = push ke kiri/depan queue)
    await redis.lpush(QUEUE_KEY, JSON.stringify(job));
    
    // Juga simpan job detail di hash untuk tracking
    await redis.hset(
      job.id,
      'status', job.status,
      'createdAt', job.metadata.createdAt,
      'updatedAt', job.metadata.updatedAt,
      'attempts', '0'
    );
    
    console.log('✓ Job pushed:', job.id);
    console.log('  Description:', job.payload.payload.description);
    console.log('  Queue:', QUEUE_KEY);
    
    await redis.quit();
  } catch (err) {
    console.error('✗ Failed to push job:', err);
    process.exit(1);
  }
}

pushJob();