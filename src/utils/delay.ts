import { config } from "../config.js";

export async function randomDelay(): Promise<void> {
  const min = config.scraper.minDelaySeconds * 1000;
  const max = config.scraper.maxDelaySeconds * 1000;
  const ms = min + Math.random() * (max - min);
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function delayMs(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}
