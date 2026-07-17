import { mkdir } from "node:fs/promises";
import path from "node:path";
import { chromium, type BrowserContext } from "playwright";
import { config } from "../../config.js";
import { logger } from "../../logger.js";
import { randomDelay } from "../../utils/delay.js";
import { normalizeJob, type RawJob } from "../normalizeJob.js";

const STORAGE_PATH = path.join(
  config.paths.playwrightStorageDir,
  "linkedin-storage.json",
);

async function ensureStorageDir(): Promise<void> {
  await mkdir(config.paths.playwrightStorageDir, { recursive: true });
}

async function loginIfNeeded(context: BrowserContext, needsLogin: boolean): Promise<void> {
  if (!needsLogin) {
    logger.info("Reusing LinkedIn session from storageState");
    return;
  }

  const email = config.scraper.linkedinEmail;
  const password = config.scraper.linkedinPassword;
  if (!email || !password) {
    throw new Error("LINKEDIN_EMAIL and LINKEDIN_PASSWORD required for first login");
  }

  const page = await context.newPage();
  logger.info("Logging into LinkedIn (first run — session will be saved)");

  await page.goto("https://www.linkedin.com/login", { waitUntil: "domcontentloaded" });
  await randomDelay();
  await page.fill("#username", email);
  await randomDelay();
  await page.fill("#password", password);
  await randomDelay();
  await page.click('button[type="submit"]');
  await page.waitForURL(/linkedin\.com\/feed|linkedin\.com\/jobs/, { timeout: 60000 });
  await randomDelay();

  await context.storageState({ path: STORAGE_PATH });
  await page.close();
  logger.info("LinkedIn session saved");
}

function matchesKeywordFilter(title: string): boolean {
  const keywords = config.preferences.roleKeywords;
  if (keywords.length === 0) return true;
  const lower = title.toLowerCase();
  return keywords.some((kw) => lower.includes(kw.toLowerCase()));
}

export async function scrapeLinkedIn(): Promise<RawJob[]> {
  const searchUrl = config.scraper.linkedinSearchUrl;
  if (!searchUrl) {
    logger.info("No LINKEDIN_SEARCH_URL configured, skipping");
    return [];
  }

  const browser = await chromium.launch({ headless: true });
  let context: BrowserContext | null = null;

  try {
    await ensureStorageDir();
    const hasStorage = await import("node:fs/promises")
      .then((fs) => fs.access(STORAGE_PATH).then(() => true))
      .catch(() => false);

    context = await browser.newContext(
      hasStorage ? { storageState: STORAGE_PATH } : {},
    );

    await loginIfNeeded(context, !hasStorage);

    const page = await context.newPage();
    await page.goto(searchUrl, { waitUntil: "domcontentloaded" });
    await randomDelay();

    const maxJobs = config.scraper.maxJobsPerRun;
    const jobs: RawJob[] = [];
    let scrollAttempts = 0;

    while (jobs.length < maxJobs && scrollAttempts < 10) {
      const cards = page.locator(".job-card-container, .jobs-search-results__list-item");
      const count = await cards.count();

      for (let i = 0; i < count && jobs.length < maxJobs; i++) {
        const card = cards.nth(i);
        const title = (await card.locator(".job-card-list__title, .base-search-card__title").textContent())?.trim() ?? "";
        if (!title || !matchesKeywordFilter(title)) continue;

        const company = (await card.locator(".job-card-container__company-name, .base-search-card__subtitle").textContent())?.trim() ?? "Unknown";
        const location = (await card.locator(".job-card-container__metadata-item, .job-search-card__location").textContent())?.trim() ?? "Unknown";

        const linkEl = card.locator("a[href*='/jobs/view/']").first();
        const href = await linkEl.getAttribute("href");
        if (!href) continue;

        const applyUrl = href.startsWith("http") ? href : `https://www.linkedin.com${href}`;
        const sourceJobId = applyUrl.match(/jobs\/view\/(\d+)/)?.[1] ?? applyUrl;

        if (jobs.some((j) => j.sourceJobId === sourceJobId)) continue;

        jobs.push(
          normalizeJob({
            source: "linkedin",
            sourceJobId,
            title,
            company,
            location,
            description: title,
            applyUrl,
            postedAt: null,
          }),
        );
      }

      await page.mouse.wheel(0, 800);
      await randomDelay();
      scrollAttempts++;
    }

    await context.storageState({ path: STORAGE_PATH });
    logger.info({ count: jobs.length }, "LinkedIn scrape complete");
    return jobs;
  } finally {
    await context?.close();
    await browser.close();
  }
}

export async function fetchLinkedInJobDescription(
  applyUrl: string,
  context: BrowserContext,
): Promise<string> {
  const page = await context.newPage();
  try {
    await page.goto(applyUrl, { waitUntil: "domcontentloaded" });
    await randomDelay();
    const description =
      (await page.locator(".jobs-description-content__text, .jobs-box__html-content").textContent())?.trim() ?? "";
    return description;
  } finally {
    await page.close();
  }
}
