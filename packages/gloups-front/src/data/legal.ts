/** One numbered section of a legal or help page: paragraphs, then a table, then paragraphs. */
export interface LegalSection {
  after?: readonly string[];
  before?: readonly string[];
  id: string;
  table?: { head: readonly string[]; rows: readonly (readonly string[])[] };
  title: string;
}
