import cron from "node-cron";
import { config } from "./config.js";
import { logger } from "./logger.js";
import { runScraper } from "./scraper/runScraper.js";
import { matchJobs } from "./matcher/matchJobs.js";
import { runApplyAgent } from "./apply-agent/runApplyAgent.js";

export async function runPipeline(): Promise<void> {
  logger.info("Starting full pipeline");
  await runScraper();
  await matchJobs();
  await runApplyAgent();
  logger.info("Full pipeline complete");
}

const runOnce = process.argv.includes("--once");

if (runOnce) {
  runPipeline()
    .then(() => process.exit(0))
    .catch((err) => {
      logger.error(err, "Pipeline failed");
      process.exit(1);
    });
} else {
  logger.info({ cron: config.scheduler.scraperCron }, "Scheduler starting");

  cron.schedule(config.scheduler.scraperCron, () => {
    runPipeline().catch((err) => {
      logger.error(err, "Scheduled pipeline failed");
    });
  });
}
