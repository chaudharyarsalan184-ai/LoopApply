import { mkdir } from "node:fs/promises";
import path from "node:path";
import { chromium, type Page } from "playwright";
import { config, getApplyModeForSource, type ApplyMode } from "../config.js";
import { logger } from "../logger.js";
import { randomDelay } from "../utils/delay.js";
import type { Job } from "../db/schema.js";
import { generateAnswersForQuestions } from "./generateAnswers.js";

export interface ApplyResult {
  status: "success" | "failed" | "needs_manual";
  errorMessage?: string;
  answersUsed?: Record<string, string>;
  screenshotPath?: string;
}

async function fillCommonFields(page: Page): Promise<void> {
  const { applicant } = config;

  const fieldMappings: Array<{ selectors: string[]; value: string }> = [
    {
      selectors: [
        'input[name="first_name"]',
        'input[id*="first"]',
        'input[placeholder*="First"]',
      ],
      value: applicant.name.split(" ")[0] ?? applicant.name,
    },
    {
      selectors: [
        'input[name="last_name"]',
        'input[id*="last"]',
        'input[placeholder*="Last"]',
      ],
      value: applicant.name.split(" ").slice(1).join(" ") || applicant.name,
    },
    {
      selectors: ['input[name="name"]', 'input[id*="name"]', 'input[type="text"]'],
      value: applicant.name,
    },
    {
      selectors: ['input[name="email"]', 'input[type="email"]', 'input[id*="email"]'],
      value: applicant.email,
    },
    {
      selectors: ['input[name="phone"]', 'input[type="tel"]', 'input[id*="phone"]'],
      value: applicant.phone,
    },
    {
      selectors: [
        'input[name*="linkedin"]',
        'input[id*="linkedin"]',
        'input[placeholder*="LinkedIn"]',
      ],
      value: applicant.linkedinUrl,
    },
  ];

  for (const { selectors, value } of fieldMappings) {
    if (!value) continue;
    for (const selector of selectors) {
      const el = page.locator(selector).first();
      if (await el.isVisible({ timeout: 500 }).catch(() => false)) {
        await el.fill(value);
        await randomDelay();
        break;
      }
    }
  }

  const resumeInput = page.locator('input[type="file"]').first();
  if (await resumeInput.isVisible({ timeout: 1000 }).catch(() => false)) {
    await resumeInput.setInputFiles(config.applicant.resumeFilePath);
    await randomDelay();
  }
}

async function fillCustomQuestions(
  page: Page,
  job: Job,
  preGenerated?: Record<string, string>,
): Promise<Record<string, string>> {
  const textareas = page.locator("textarea");
  const count = await textareas.count();
  const answers: Record<string, string> = { ...preGenerated };

  for (let i = 0; i < count; i++) {
    const textarea = textareas.nth(i);
    const label =
      (await textarea.getAttribute("aria-label")) ??
      (await textarea.getAttribute("name")) ??
      (await textarea.getAttribute("placeholder")) ??
      `Question ${i + 1}`;

    if (answers[label]) {
      await textarea.fill(answers[label]);
      await randomDelay();
      continue;
    }

    const answer = await generateAnswersForQuestions(
      [label],
      job.description,
      job.title,
      job.company,
    );
    answers[label] = answer[label] ?? "";
    await textarea.fill(answers[label]);
    await randomDelay();
  }

  return answers;
}

async function submitOrHold(
  page: Page,
  mode: ApplyMode,
  job: Job,
): Promise<Pick<ApplyResult, "status" | "screenshotPath">> {
  if (mode === "semi") {
    await mkdir(config.paths.screenshotsDir, { recursive: true });
    const screenshotPath = path.join(
      config.paths.screenshotsDir,
      `${job.source}-${job.id}-${Date.now()}.png`,
    );
    await page.screenshot({ path: screenshotPath, fullPage: true });
    logger.info({ jobId: job.id, screenshotPath }, "Semi mode — form filled, screenshot saved");
    return { status: "needs_manual", screenshotPath };
  }

  const submitSelectors = [
    'button[type="submit"]',
    'input[type="submit"]',
    'button:has-text("Submit")',
    'button:has-text("Apply")',
    'button:has-text("Send application")',
  ];

  for (const selector of submitSelectors) {
    const btn = page.locator(selector).first();
    if (await btn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await randomDelay();
      await btn.click();
      await page.waitForLoadState("networkidle", { timeout: 30000 }).catch(() => undefined);
      return { status: "success" };
    }
  }

  throw new Error("Submit button not found");
}

async function fillGreenhouseForm(page: Page, job: Job): Promise<Record<string, string>> {
  await fillCommonFields(page);
  return fillCustomQuestions(page, job);
}

async function fillLeverForm(page: Page, job: Job): Promise<Record<string, string>> {
  await fillCommonFields(page);
  return fillCustomQuestions(page, job);
}

async function fillLinkedInForm(page: Page, job: Job): Promise<Record<string, string>> {
  const easyApply = page.locator('button:has-text("Easy Apply")').first();
  if (await easyApply.isVisible({ timeout: 5000 }).catch(() => false)) {
    await randomDelay();
    await easyApply.click();
    await randomDelay();
  }
  await fillCommonFields(page);
  return fillCustomQuestions(page, job);
}

async function fillNaukriForm(page: Page, job: Job): Promise<Record<string, string>> {
  const applyBtn = page.locator('button:has-text("Apply"), .apply-button').first();
  if (await applyBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
    await randomDelay();
    await applyBtn.click();
    await randomDelay();
  }
  await fillCommonFields(page);
  return fillCustomQuestions(page, job);
}

async function fillFormForSource(page: Page, job: Job): Promise<Record<string, string>> {
  switch (job.source) {
    case "greenhouse":
      return fillGreenhouseForm(page, job);
    case "lever":
      return fillLeverForm(page, job);
    case "linkedin":
      return fillLinkedInForm(page, job);
    case "naukri":
      return fillNaukriForm(page, job);
    default:
      await fillCommonFields(page);
      return fillCustomQuestions(page, job);
  }
}

export async function applyToJob(job: Job): Promise<ApplyResult> {
  const mode = getApplyModeForSource(job.source);
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();

  try {
    logger.info({ jobId: job.id, url: job.applyUrl, mode }, "Applying to job");
    await page.goto(job.applyUrl, { waitUntil: "domcontentloaded", timeout: 60000 });
    await randomDelay();

    const answersUsed = await fillFormForSource(page, job);
    const outcome = await submitOrHold(page, mode, job);

    return {
      ...outcome,
      answersUsed,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error({ jobId: job.id, err: message }, "Apply failed");
    return { status: "failed", errorMessage: message };
  } finally {
    await context.close();
    await browser.close();
  }
}
