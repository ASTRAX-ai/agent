// src/routes/jobs.ts
import express from "express";
import "dotenv/config";
import { Redis } from "@upstash/redis";

const app = express();
app.use(express.json());

const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL!,
  token: process.env.UPSTASH_REDIS_REST_TOKEN!,
});

app.post("/jobs", async (req, res) => {
  try {
    const jobId = `job:${Date.now()}`;
    const jobData = { id: jobId, status: "pending", payload: req.body };

    // simpan detail job di hash
    await redis.hset(jobId, jobData);

    // push ke queue
    await redis.lpush("agent:rebalance:jobs", jobId);

    // publish event ke channel
    await redis.publish("agent:events", JSON.stringify({ type: "jobCreated", jobId }));

    res.json({ jobId });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to create job" });
  }
});

export default app;
