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
    const job = await redis.hgetall(jobId);
    
    if (!job || Object.keys(job).length === 0) {
      console.log(`\n❌ Job ${jobId} not found in Redis`);
      await redis.quit();
      return;
    }

    console.log('\n' + '═'.repeat(60));
    console.log('📋 JOB STATUS');
    console.log('═'.repeat(60));
    console.log(`Job ID:      ${jobId}`);
    console.log(`Status:      ${job.status || 'unknown'}`);
    console.log(`Attempts:    ${job.attempts || 0}`);
    console.log(`Created:     ${job.createdAt || 'N/A'}`);
    console.log(`Updated:     ${job.updatedAt ? new Date(Number(job.updatedAt)).toISOString() : 'N/A'}`);
    
    if (job.lastError) {
      console.log('\n⚠️  Last Error:');
      console.log(job.lastError);
    }
    
    if (job.result) {
      console.log('\n💬 Result:');
      console.log('─'.repeat(60));
      console.log(job.result);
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