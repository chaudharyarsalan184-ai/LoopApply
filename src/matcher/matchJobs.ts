import Anthropic from "@anthropic-ai/sdk";
import { eq } from "drizzle-orm";
import { config } from "../config.js";
import { db } from "../db/client.js";
import { jobs, type Job } from "../db/schema.js";
import { logger } from "../logger.js";

const BATCH_SIZE = 5;
const MAX_RETRIES = 3;

const anthropic = new Anthropic({ apiKey: config.anthropic.apiKey });

interface MatchResult {
  fit: boolean;
  reason: string;
}

function buildMatchPrompt(job: Job): string {
  const prefs = config.preferences;
  return `You are a job-fit evaluator. Analyze whether this job is a good match for the candidate.

## Candidate Resume
${config.applicant.resumeText}

## Candidate Preferences
- Role keywords: ${prefs.roleKeywords.join(", ") || "any"}
- Years of experience: ${prefs.experienceYears}
- Preferred locations: ${prefs.preferredLocations.join(", ") || "any"}
- Salary floor (INR): ${prefs.salaryFloorInr || "not specified"}

## Job
Title: ${job.title}
Company: ${job.company}
Location: ${job.location}

Description:
${job.description.slice(0, 8000)}

Respond with ONLY valid JSON (no markdown):
{"fit": true or false, "reason": "short explanation under 200 chars"}`;
}

async function scoreJob(job: Job): Promise<MatchResult> {
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const response = await anthropic.messages.create({
        model: config.anthropic.model,
        max_tokens: 256,
        messages: [{ role: "user", content: buildMatchPrompt(job) }],
      });

      const text =
        response.content[0]?.type === "text" ? response.content[0].text : "";
      const parsed = JSON.parse(text.trim()) as MatchResult;

      if (typeof parsed.fit !== "boolean" || typeof parsed.reason !== "string") {
        throw new Error("Invalid match response shape");
      }

      return parsed;
    } catch (err) {
      logger.warn({ jobId: job.id, attempt, err }, "Match API retry");
      if (attempt === MAX_RETRIES) throw err;
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }

  throw new Error("Unreachable");
}

export async function matchJobs(): Promise<void> {
  logger.info("Starting job matcher");

  const pending = await db
    .select()
    .from(jobs)
    .where(eq(jobs.matchStatus, "pending"));

  logger.info({ count: pending.length }, "Pending jobs to match");

  for (let i = 0; i < pending.length; i += BATCH_SIZE) {
    const batch = pending.slice(i, i + BATCH_SIZE);

    for (const job of batch) {
      try {
        const result = await scoreJob(job);
        await db
          .update(jobs)
          .set({
            matchStatus: result.fit ? "fit" : "skip",
            matchReason: result.reason,
          })
          .where(eq(jobs.id, job.id));

        logger.info(
          { jobId: job.id, title: job.title, fit: result.fit, reason: result.reason },
          "Job scored",
        );
      } catch (err) {
        logger.error({ jobId: job.id, err }, "Failed to score job");
      }
    }
  }

  logger.info("Matcher run complete");
}

const isDirectRun = process.argv[1]?.includes("matchJobs");
if (isDirectRun) {
  matchJobs()
    .then(() => process.exit(0))
    .catch((err) => {
      logger.error(err, "Matcher failed");
      process.exit(1);
    });
}
