import { mkdir } from "node:fs/promises";
import path from "node:path";
import { chromium, type BrowserContext } from "playwright";
import { config } from "../../config.js";
import { logger } from "../../logger.js";
import { randomDelay } from "../../utils/delay.js";
import { normalizeJob, type RawJob } from "../normalizeJob.js";

const STORAGE_PATH = path.join(
  config.paths.playwrightStorageDir,
  "naukri-storage.json",
);

async function ensureStorageDir(): Promise<void> {
  await mkdir(config.paths.playwrightStorageDir, { recursive: true });
}

async function loginIfNeeded(context: BrowserContext, needsLogin: boolean): Promise<void> {
  if (!needsLogin) {
    logger.info("Reusing Naukri session from storageState");
    return;
  }

  const email = config.scraper.naukriEmail;
  const password = config.scraper.naukriPassword;
  if (!email || !password) {
    throw new Error("NAUKRI_EMAIL and NAUKRI_PASSWORD required for first login");
  }

  const page = await context.newPage();
  logger.info("Logging into Naukri (first run — session will be saved)");

  await page.goto("https://www.naukri.com/nlogin/login", { waitUntil: "domcontentloaded" });
  await randomDelay();
  await page.fill('input[placeholder="Enter your active Email ID / Username"]', email);
  await randomDelay();
  await page.fill('input[placeholder="Enter your password"]', password);
  await randomDelay();
  await page.click('button[type="submit"]');
  await page.waitForURL(/naukri\.com/, { timeout: 60000 });
  await randomDelay();

  await context.storageState({ path: STORAGE_PATH });
  await page.close();
  logger.info("Naukri session saved");
}

function matchesKeywordFilter(title: string): boolean {
  const keywords = config.preferences.roleKeywords;
  if (keywords.length === 0) return true;
  const lower = title.toLowerCase();
  return keywords.some((kw) => lower.includes(kw.toLowerCase()));
}

export async function scrapeNaukri(): Promise<RawJob[]> {
  const searchUrl = config.scraper.naukriSearchUrl;
  if (!searchUrl) {
    logger.info("No NAUKRI_SEARCH_URL configured, skipping");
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
      const cards = page.locator(".srp-jobtuple-wrapper, article.jobTuple");
      const count = await cards.count();

      for (let i = 0; i < count && jobs.length < maxJobs; i++) {
        const card = cards.nth(i);
        const title = (await card.locator(".title, a.title").textContent())?.trim() ?? "";
        if (!title || !matchesKeywordFilter(title)) continue;

        const company = (await card.locator(".comp-name, a.comp-name").textContent())?.trim() ?? "Unknown";
        const location = (await card.locator(".locWdth, .loc").textContent())?.trim() ?? "Unknown";

        const linkEl = card.locator("a.title, a.jcpt-link").first();
        const href = await linkEl.getAttribute("href");
        if (!href) continue;

        const applyUrl = href.startsWith("http") ? href : `https://www.naukri.com${href}`;
        const sourceJobId = applyUrl.split("-").pop()?.replace(".html", "") ?? applyUrl;

        if (jobs.some((j) => j.sourceJobId === sourceJobId)) continue;

        jobs.push(
          normalizeJob({
            source: "naukri",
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
    logger.info({ count: jobs.length }, "Naukri scrape complete");
    return jobs;
  } finally {
    await context?.close();
    await browser.close();
  }
}
