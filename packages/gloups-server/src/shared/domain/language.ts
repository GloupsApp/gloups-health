import { Array as Arr, Context, Number as Num, Option, Order, pipe, String as Str } from 'effect';

/** The languages the app speaks. */
export type Language = 'en' | 'fr';

/** Spoken to anyone who says nothing, or nothing the app speaks. */
export const DEFAULT_LANGUAGE: Language = 'en';

function isLanguage(tag: string): tag is Language {
  return tag === 'en' || tag === 'fr';
}

interface Range {
  readonly tag: string;
  readonly weight: number;
  readonly order: number;
}

/** The most wanted first; ties keep the header's order. */
const byPreference: Order.Order<Range> = Order.combine(
  Order.mapInput(Order.flip(Num.Order), ({ weight }: Range) => weight),
  Order.mapInput(Num.Order, ({ order }: Range) => order),
);

function readRange(part: string, order: number): Range {
  const [range, ...params] = Str.split(part, ';');
  const weight = pipe(
    params,
    Arr.map((param) => pipe(param, Str.trim, Str.toLowerCase)),
    Arr.findFirst(Str.startsWith('q=')),
    Option.match({ onNone: () => 1, onSome: (q) => Number(Str.slice(q, 2)) }),
  );
  return { tag: pipe(range, Str.trim, Str.toLowerCase, Str.split('-'), Arr.headNonEmpty), weight, order };
}

/**
 * The language to answer in, read from an Accept-Language header: the most
 * wanted language the app speaks, region aside, so `fr-CA` is French. A range
 * refused with `q=0` never counts, and ties keep the header's order.
 */
export function parseAcceptLanguage(header: string | undefined): Language {
  if (header === undefined) return DEFAULT_LANGUAGE;
  const ranges = pipe(
    header,
    Str.split(','),
    Arr.map(readRange),
    Arr.filter(({ weight }) => Number.isFinite(weight) && weight > 0),
    Arr.sort(byPreference),
  );
  for (const { tag } of ranges) {
    if (isLanguage(tag)) return tag;
  }
  return DEFAULT_LANGUAGE;
}

/** The language of the request being answered, read once at the door. */
export class RequestLanguage extends Context.Service<RequestLanguage, Language>()(
  '@gloups/server/shared/domain/language/RequestLanguage',
) {}
