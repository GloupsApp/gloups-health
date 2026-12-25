/**
 * The day these pages are published. It is also `POLICY` in the app's
 * policy-notice.ts, which tells of this policy whoever agreed to an earlier
 * one: a test of the app holds the two together.
 */
export const PUBLISHED = "2026-12-25";

/** The same day, as a page says it. */
export const publishedOn = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "long",
  timeZone: "UTC",
}).format(new Date(PUBLISHED));

/** One numbered section of a legal or help page: paragraphs, then a table, then paragraphs. */
export interface LegalSection {
  after?: readonly string[];
  before?: readonly string[];
  id: string;
  table?: { head: readonly string[]; rows: readonly (readonly string[])[] };
  title: string;
}
