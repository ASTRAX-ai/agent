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

async function checkJob(jobId: string) {
  try {
    // Get job from BE format: agent:rebalance:job:<jobId>
    const jobStr = await redis.get(`agent:rebalance:job:${jobId}`);
    
    if (!jobStr) {
      console.log(`\n❌ Job ${jobId} not found in Redis`);
      await redis.quit();
      return;
    }

    const job = JSON.parse(jobStr);

    console.log('\n' + '═'.repeat(60));
    console.log('📋 JOB STATUS');
    console.log('═'.repeat(60));
    console.log(`Job ID:      ${job.id}`);
    console.log(`Status:      ${job.status || 'unknown'}`);
    console.log(`Attempts:    ${job.metadata?.attempts || 0}`);
    console.log(`Created:     ${job.metadata?.createdAt || 'N/A'}`);
    console.log(`Updated:     ${job.metadata?.updatedAt || 'N/A'}`);
    
    if (job.metadata?.lastError) {
      console.log('\n⚠️  Last Error:');
      console.log(job.metadata.lastError);
    }
    
    if (job.payload?.result?.reasoning) {
      console.log('\n💬 AI Reasoning:');
      console.log('─'.repeat(60));
      console.log(job.payload.result.reasoning);
      console.log('─'.repeat(60));
    }
    
    if (job.history && job.history.length > 0) {
      console.log('\n📜 History:');
      console.log('─'.repeat(60));
      job.history.forEach((h: any, i: number) => {
        console.log(`${i + 1}. [${h.status}] ${new Date(h.timestamp).toISOString()}`);
        console.log(`   ${h.details}`);
      });
      console.log('─'.repeat(60));
    }
    
    console.log('═'.repeat(60) + '\n');
    
    await redis.quit();
  } catch (err) {
    console.error('Error checking job:', err);
    await redis.quit();
    process.exit(1);
  }
}

const jobId = process.argv[2];

if (!jobId) {
  console.log('\n📖 Usage:');
  console.log('  pnpm tsx check-job.ts <job-id>');
  console.log('\n📝 Example:');
  console.log('  pnpm tsx check-job.ts 1762903986623');
  console.log('');
  process.exit(1);
}

checkJob(jobId);