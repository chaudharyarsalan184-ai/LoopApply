import { and, eq, gte, sql } from "drizzle-orm";
import { config } from "../config.js";
import { db } from "../db/client.js";
import { applicationLog, jobs } from "../db/schema.js";
import { logger } from "../logger.js";
import { applyToJob } from "./fillForm.js";

function todayStartIso(): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

async function countApplicationsToday(): Promise<number> {
  const start = todayStartIso();
  const result = await db
    .select({ count: sql<number>`count(*)` })
    .from(jobs)
    .where(
      and(
        eq(jobs.applyStatus, "applied"),
        gte(jobs.appliedAt, start),
      ),
    );

  return Number(result[0]?.count ?? 0);
}

export async function runApplyAgent(): Promise<void> {
  logger.info("Starting apply agent");

  const appliedToday = await countApplicationsToday();
  const remaining = config.apply.maxApplicationsPerDay - appliedToday;

  if (remaining <= 0) {
    logger.info(
      { appliedToday, cap: config.apply.maxApplicationsPerDay },
      "Daily application cap reached — stopping",
    );
    return;
  }

  const candidates = await db
    .select()
    .from(jobs)
    .where(and(eq(jobs.matchStatus, "fit"), eq(jobs.applyStatus, "not_applied")))
    .limit(remaining);

  logger.info({ count: candidates.length, remaining }, "Jobs to apply");

  for (const job of candidates) {
    const currentCount = await countApplicationsToday();
    if (currentCount >= config.apply.maxApplicationsPerDay) {
      logger.info("Daily cap hit mid-run — stopping");
      break;
    }

    let result;
    try {
      result = await applyToJob(job);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      result = { status: "failed" as const, errorMessage: message };
    }

    const logStatus =
      result.status === "success"
        ? "success"
        : result.status === "needs_manual"
          ? "needs_manual"
          : "failed";

    await db.insert(applicationLog).values({
      jobId: job.id,
      status: logStatus,
      errorMessage: result.errorMessage ?? null,
      answersUsed: result.answersUsed ? JSON.stringify(result.answersUsed) : null,
    });

    const applyStatus =
      result.status === "success"
        ? "applied"
        : result.status === "needs_manual"
          ? "manual_review"
          : "failed";

    await db
      .update(jobs)
      .set({
        applyStatus,
        appliedAt: applyStatus === "applied" ? new Date().toISOString() : null,
      })
      .where(eq(jobs.id, job.id));

    logger.info({ jobId: job.id, applyStatus }, "Apply attempt logged");
  }

  logger.info("Apply agent run complete");
}

const isDirectRun = process.argv[1]?.includes("runApplyAgent");
if (isDirectRun) {
  runApplyAgent()
    .then(() => process.exit(0))
    .catch((err) => {
      logger.error(err, "Apply agent failed");
      process.exit(1);
    });
}
