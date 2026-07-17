import "dotenv/config";

function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

function optionalEnv(key: string, fallback: string): string {
  return process.env[key] ?? fallback;
}

function parseCommaList(value: string): string[] {
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseIntEnv(key: string, fallback: number): number {
  const raw = process.env[key];
  if (!raw) return fallback;
  const n = parseInt(raw, 10);
  if (Number.isNaN(n)) {
    throw new Error(`Invalid integer for ${key}: ${raw}`);
  }
  return n;
}

export type ApplyMode = "auto" | "semi";

export const config = {
  turso: {
    url: requireEnv("TURSO_DATABASE_URL"),
    authToken: process.env.TURSO_AUTH_TOKEN,
  },
  anthropic: {
    apiKey: requireEnv("ANTHROPIC_API_KEY"),
    model: optionalEnv("ANTHROPIC_MODEL", "claude-sonnet-4-20250514"),
  },
  applicant: {
    name: requireEnv("APPLICANT_NAME"),
    email: requireEnv("APPLICANT_EMAIL"),
    phone: optionalEnv("APPLICANT_PHONE", ""),
    linkedinUrl: optionalEnv("APPLICANT_LINKEDIN_URL", ""),
    resumeText: requireEnv("RESUME_TEXT"),
    resumeFilePath: optionalEnv("RESUME_FILE_PATH", "./resume.pdf"),
  },
  preferences: {
    roleKeywords: parseCommaList(optionalEnv("ROLE_KEYWORDS", "")),
    experienceYears: parseIntEnv("EXPERIENCE_YEARS", 0),
    preferredLocations: parseCommaList(optionalEnv("PREFERRED_LOCATIONS", "")),
    salaryFloorInr: parseIntEnv("SALARY_FLOOR_INR", 0),
  },
  scraper: {
    greenhouseCompanies: parseCommaList(optionalEnv("GREENHOUSE_COMPANIES", "")),
    leverCompanies: parseCommaList(optionalEnv("LEVER_COMPANIES", "")),
    linkedinSearchUrl: optionalEnv("LINKEDIN_SEARCH_URL", ""),
    naukriSearchUrl: optionalEnv("NAUKRI_SEARCH_URL", ""),
    linkedinEmail: optionalEnv("LINKEDIN_EMAIL", ""),
    linkedinPassword: optionalEnv("LINKEDIN_PASSWORD", ""),
    naukriEmail: optionalEnv("NAUKRI_EMAIL", ""),
    naukriPassword: optionalEnv("NAUKRI_PASSWORD", ""),
    minDelaySeconds: parseIntEnv("MIN_DELAY_SECONDS", 2),
    maxDelaySeconds: parseIntEnv("MAX_DELAY_SECONDS", 6),
    maxJobsPerRun: parseIntEnv("MAX_JOBS_PER_SCRAPE_RUN", 50),
  },
  apply: {
    maxApplicationsPerDay: parseIntEnv("MAX_APPLICATIONS_PER_DAY", 10),
    modeCompanyPages: optionalEnv("AUTO_APPLY_MODE_COMPANY_PAGES", "auto") as ApplyMode,
    modeLinkedin: optionalEnv("AUTO_APPLY_MODE_LINKEDIN", "semi") as ApplyMode,
    modeNaukri: optionalEnv("AUTO_APPLY_MODE_NAUKRI", "semi") as ApplyMode,
  },
  scheduler: {
    scraperCron: optionalEnv("SCRAPER_CRON", "0 */6 * * *"),
  },
  paths: {
    playwrightStorageDir: optionalEnv("PLAYWRIGHT_STORAGE_DIR", "./.playwright-sessions"),
    screenshotsDir: optionalEnv("SCREENSHOTS_DIR", "./screenshots"),
  },
  logLevel: optionalEnv("LOG_LEVEL", "info"),
} as const;

export function getApplyModeForSource(source: string): ApplyMode {
  switch (source) {
    case "linkedin":
      return config.apply.modeLinkedin;
    case "naukri":
      return config.apply.modeNaukri;
    case "greenhouse":
    case "lever":
      return config.apply.modeCompanyPages;
    default:
      return "semi";
  }
}
