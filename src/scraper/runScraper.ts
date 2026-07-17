import { db } from "../db/client.js";
import { jobs } from "../db/schema.js";
import { logger } from "../logger.js";
import { config } from "../config.js";
import { scrapeGreenhouse } from "./sources/greenhouse.js";
import { scrapeLever } from "./sources/lever.js";
import { scrapeLinkedIn } from "./sources/linkedin.js";
import { scrapeNaukri } from "./sources/naukri.js";
import type { RawJob } from "./normalizeJob.js";

async function insertJobs(rawJobs: RawJob[]): Promise<number> {
  if (rawJobs.length === 0) return 0;

  const capped = rawJobs.slice(0, config.scraper.maxJobsPerRun);
  let inserted = 0;

  for (const job of capped) {
    const result = await db
      .insert(jobs)
      .values({
        source: job.source,
        sourceJobId: job.sourceJobId,
        title: job.title,
        company: job.company,
        location: job.location,
        description: job.description,
        applyUrl: job.applyUrl,
        postedAt: job.postedAt,
      })
      .onConflictDoNothing()
      .returning({ id: jobs.id });

    if (result.length > 0) inserted++;
  }

  return inserted;
}

export async function runScraper(): Promise<void> {
  logger.info("Starting scraper run");

  const summary: Record<string, { found: number; inserted: number }> = {};

  const [greenhouseJobs, leverJobs] = await Promise.all([
    scrapeGreenhouse(),
    scrapeLever(),
  ]);

  summary.greenhouse = {
    found: greenhouseJobs.length,
    inserted: await insertJobs(greenhouseJobs),
  };
  summary.lever = {
    found: leverJobs.length,
    inserted: await insertJobs(leverJobs),
  };

  const linkedinJobs = await scrapeLinkedIn();
  summary.linkedin = {
    found: linkedinJobs.length,
    inserted: await insertJobs(linkedinJobs),
  };

  const naukriJobs = await scrapeNaukri();
  summary.naukri = {
    found: naukriJobs.length,
    inserted: await insertJobs(naukriJobs),
  };

  logger.info({ summary }, "Scraper run complete");
}

const isDirectRun = process.argv[1]?.includes("runScraper");
if (isDirectRun) {
  runScraper()
    .then(() => process.exit(0))
    .catch((err) => {
      logger.error(err, "Scraper failed");
      process.exit(1);
    });
}
