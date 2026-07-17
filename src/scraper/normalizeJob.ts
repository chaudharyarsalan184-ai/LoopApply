export interface RawJob {
  source: string;
  sourceJobId: string;
  title: string;
  company: string;
  location: string;
  description: string;
  applyUrl: string;
  postedAt?: string | null;
}

export function normalizeJob(raw: RawJob): RawJob {
  return {
    source: raw.source.trim().toLowerCase(),
    sourceJobId: raw.sourceJobId.trim(),
    title: raw.title.trim(),
    company: raw.company.trim(),
    location: raw.location.trim() || "Unknown",
    description: raw.description.trim() || raw.title.trim(),
    applyUrl: raw.applyUrl.trim(),
    postedAt: raw.postedAt ?? null,
  };
}
