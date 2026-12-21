export type ExtractedFields = {
  title?: string; institution?: string; category?: string; country?: string; city?: string; department?: string;
  description?: string; requirements?: string; funding_info?: string; salary?: string; contact_email?: string;
  start_date?: string; deadline?: string; deadline_type?: string; application_url?: string; source_url?: string;
};
export type ExtractResult = { fields: ExtractedFields; confidence: Record<string, number>; method: Record<string, string>; missing: string[]; structured: boolean };
export function extractFromHtml(html: string, url?: string): ExtractResult;
export function canonicalUrl(raw: string): string;
export function parseDate(s: string): string;
export function guessCategory(text: string): string;
export function urlProblem(raw: string): string;
export function isPrivateAddress(ip: string): boolean;
export function htmlToText(html: string): string;
export function decodeEntities(s: string): string;
export function readMeta(html: string): Record<string, string>;
