import express from "express";
import "dotenv/config";
import { Redis } from "@upstash/redis";

const app = express();
app.use(express.json());

// Initialize Redis connection using Upstash credentials
const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL!,
  token: process.env.UPSTASH_REDIS_REST_TOKEN!,
});

app.post("/jobs", async (req, res) => {
  try {
    // Generate a unique job ID based on the current timestamp
    const jobId = `job:${Date.now()}`;
    const jobData = { id: jobId, status: "pending", payload: req.body };

    // Store job details in a Redis hash
    await redis.hset(jobId, jobData);

    // Push the job ID into the processing queue
    await redis.lpush("agent:rebalance:jobs", jobId);

    // Publish a notification event to the Redis channel
    await redis.publish(
      "agent:events",
      JSON.stringify({ type: "jobCreated", jobId }),
    );

    // Respond with the created job ID
    res.json({ jobId });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to create job" });
  }
});

export default app;
