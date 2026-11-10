import { Context } from 'effect';

/** The languages the app speaks. */
export type Language = 'en' | 'fr';

/** Spoken to anyone who says nothing, or nothing the app speaks. */
export const DEFAULT_LANGUAGE: Language = 'en';

function isLanguage(tag: string): tag is Language {
  return tag === 'en' || tag === 'fr';
}

/**
 * The language to answer in, read from an Accept-Language header: the most
 * wanted language the app speaks, region aside, so `fr-CA` is French. A range
 * refused with `q=0` never counts, and ties keep the header's order.
 */
export function parseAcceptLanguage(header: string | undefined): Language {
  if (header === undefined) return DEFAULT_LANGUAGE;
  const ranges = header
    .split(',')
    .map((part, order) => {
      const [range = '', ...params] = part.split(';');
      const q = params.map((param) => param.trim().toLowerCase()).find((param) => param.startsWith('q='));
      const weight = q === undefined ? 1 : Number(q.slice(2));
      return { tag: range.trim().toLowerCase().split('-')[0] ?? '', weight, order };
    })
    .filter(({ weight }) => Number.isFinite(weight) && weight > 0)
    .sort((a, b) => b.weight - a.weight || a.order - b.order);
  for (const { tag } of ranges) {
    if (isLanguage(tag)) return tag;
  }
  return DEFAULT_LANGUAGE;
}

/** The language of the request being answered, read once at the door. */
export class RequestLanguage extends Context.Service<RequestLanguage, Language>()('gloups/RequestLanguage') {}
