import { config } from "../../config.js";
import { logger } from "../../logger.js";
import { normalizeJob, type RawJob } from "../normalizeJob.js";

interface LeverJob {
  id: string;
  text: string;
  hostedUrl: string;
  categories: {
    location?: string;
    team?: string;
    commitment?: string;
  };
  createdAt?: number;
  descriptionPlain?: string;
  description?: string;
}

async function fetchCompanyJobs(companySlug: string): Promise<RawJob[]> {
  const url = `https://api.lever.co/v0/postings/${companySlug}?mode=json`;
  logger.info({ companySlug, url }, "Fetching Lever jobs");

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(
      `Lever API error for ${companySlug}: ${response.status} ${response.statusText}`,
    );
  }

  const data = (await response.json()) as LeverJob[];

  return data.map((job) =>
    normalizeJob({
      source: "lever",
      sourceJobId: job.id,
      title: job.text,
      company: companySlug,
      location: job.categories?.location ?? "Unknown",
      description: job.descriptionPlain ?? job.description ?? job.text,
      applyUrl: job.hostedUrl,
      postedAt: job.createdAt ? new Date(job.createdAt).toISOString() : null,
    }),
  );
}

export async function scrapeLever(): Promise<RawJob[]> {
  const companies = config.scraper.leverCompanies;
  if (companies.length === 0) {
    logger.info("No Lever companies configured, skipping");
    return [];
  }

  const results = await Promise.allSettled(
    companies.map((slug) => fetchCompanyJobs(slug)),
  );

  const jobs: RawJob[] = [];
  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    const slug = companies[i];
    if (result.status === "fulfilled") {
      jobs.push(...result.value);
      logger.info({ company: slug, count: result.value.length }, "Lever jobs fetched");
    } else {
      logger.error({ company: slug, err: result.reason }, "Lever fetch failed");
    }
  }

  return jobs;
}
