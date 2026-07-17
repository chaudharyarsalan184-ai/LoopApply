import { sql } from "drizzle-orm";
import {
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const matchStatuses = ["pending", "fit", "skip"] as const;
export type MatchStatus = (typeof matchStatuses)[number];

export const applyStatuses = [
  "not_applied",
  "applied",
  "failed",
  "manual_review",
] as const;
export type ApplyStatus = (typeof applyStatuses)[number];

export const applicationLogStatuses = ["success", "failed", "needs_manual"] as const;
export type ApplicationLogStatus = (typeof applicationLogStatuses)[number];

export const jobs = sqliteTable(
  "jobs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    source: text("source").notNull(),
    sourceJobId: text("source_job_id").notNull(),
    title: text("title").notNull(),
    company: text("company").notNull(),
    location: text("location").notNull(),
    description: text("description").notNull(),
    applyUrl: text("apply_url").notNull(),
    postedAt: text("posted_at"),
    scrapedAt: text("scraped_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    matchStatus: text("match_status").notNull().default("pending"),
    matchReason: text("match_reason"),
    applyStatus: text("apply_status").notNull().default("not_applied"),
    appliedAt: text("applied_at"),
  },
  (table) => [
    uniqueIndex("jobs_source_source_job_id_idx").on(
      table.source,
      table.sourceJobId,
    ),
  ],
);

export const applicationLog = sqliteTable("application_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  jobId: integer("job_id")
    .notNull()
    .references(() => jobs.id),
  attemptAt: text("attempt_at")
    .notNull()
    .default(sql`(datetime('now'))`),
  status: text("status").notNull(),
  errorMessage: text("error_message"),
  answersUsed: text("answers_used"),
});

export type Job = typeof jobs.$inferSelect;
export type NewJob = typeof jobs.$inferInsert;
export type ApplicationLogEntry = typeof applicationLog.$inferInsert;
