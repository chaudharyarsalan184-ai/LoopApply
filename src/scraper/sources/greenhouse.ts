import { config } from "../../config.js";
import { logger } from "../../logger.js";
import { normalizeJob, type RawJob } from "../normalizeJob.js";

interface GreenhouseJob {
  id: number;
  title: string;
  absolute_url: string;
  location: { name: string };
  updated_at?: string;
  content?: string;
}

interface GreenhouseResponse {
  jobs: GreenhouseJob[];
}

async function fetchCompanyJobs(companySlug: string): Promise<RawJob[]> {
  const url = `https://boards-api.greenhouse.io/v1/boards/${companySlug}/jobs?content=true`;
  logger.info({ companySlug, url }, "Fetching Greenhouse jobs");

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(
      `Greenhouse API error for ${companySlug}: ${response.status} ${response.statusText}`,
    );
  }

  const data = (await response.json()) as GreenhouseResponse;

  return data.jobs.map((job) =>
    normalizeJob({
      source: "greenhouse",
      sourceJobId: String(job.id),
      title: job.title,
      company: companySlug,
      location: job.location?.name ?? "Unknown",
      description: job.content ?? job.title,
      applyUrl: job.absolute_url,
      postedAt: job.updated_at ?? null,
    }),
  );
}

export async function scrapeGreenhouse(): Promise<RawJob[]> {
  const companies = config.scraper.greenhouseCompanies;
  if (companies.length === 0) {
    logger.info("No Greenhouse companies configured, skipping");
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
      logger.info({ company: slug, count: result.value.length }, "Greenhouse jobs fetched");
    } else {
      logger.error({ company: slug, err: result.reason }, "Greenhouse fetch failed");
    }
  }

  return jobs;
}
