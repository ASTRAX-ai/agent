import "dotenv/config";
import Redis from "ioredis";

// Validasi environment variables
if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
  console.error("ERROR: Environment variables not set!");
  process.exit(1);
}

// Parse Upstash URL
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

async function checkQueue() {
  try {
    // Get queue length
    const queueLength = await redis.llen(QUEUE_KEY);
    
    console.log('\n' + '═'.repeat(60));
    console.log('📊 QUEUE STATUS');
    console.log('═'.repeat(60));
    console.log(`Queue Name:  ${QUEUE_KEY}`);
    console.log(`Jobs Pending: ${queueLength}`);
    console.log('═'.repeat(60));
    
    if (queueLength > 0) {
      console.log('\n📋 Pending Jobs (first 5):');
      console.log('─'.repeat(60));
      
      // Get first 5 jobs without removing them (LRANGE)
      const jobs = await redis.lrange(QUEUE_KEY, 0, 4);
      
      jobs.forEach((jobStr, index) => {
        try {
          const job = JSON.parse(jobStr);
          console.log(`\n${index + 1}. Job ID: ${job.id}`);
          console.log(`   Status: ${job.status}`);
          console.log(`   Description: ${job.payload?.payload?.description || 'N/A'}`);
          console.log(`   Created: ${job.metadata?.createdAt || 'N/A'}`);
        } catch (err) {
          console.log(`${index + 1}. [Parse Error] ${jobStr.substring(0, 50)}...`);
        }
      });
      
      console.log('\n─'.repeat(60));
      
      if (queueLength > 5) {
        console.log(`\n... and ${queueLength - 5} more jobs`);
      }
    } else {
      console.log('\n✓ Queue is empty - no pending jobs');
    }
    
    console.log('\n' + '═'.repeat(60) + '\n');
    
    await redis.quit();
  } catch (err) {
    console.error('Error checking queue:', err);
    await redis.quit();
    process.exit(1);
  }
}

checkQueue();