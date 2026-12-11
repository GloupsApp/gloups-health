import { Array as Arr, Effect, Record as Rec, Schema, String as Str } from 'effect';
import { dual } from 'effect/Function';
import type { HttpClient } from 'effect/http';
import { openFoodFactsJson } from './openfoodfacts';
import type { AdditiveRisk } from '@gloups/contracts';
import type { AdditiveFacts } from '../domain/product';

const language = Schema.optionalKey(Schema.Record(Schema.String, Schema.String));

const taxonomyEntrySchema = Schema.Struct({
  name: language,
  efsa_evaluation_overexposure_risk: language,
  efsa_evaluation_adi: language,
  efsa_evaluation_url: language,
});

type TaxonomyEntry = typeof taxonomyEntrySchema.Type;

export const taxonomySchema = Schema.Record(Schema.String, taxonomyEntrySchema);

const TAXONOMY_URL = 'https://world.openfoodfacts.org/api/v2/taxonomy';

/**
 * The EFSA's own overexposure verdict per additive. A missing field is
 * "unknown", never "safe": most additives have simply not been re-evaluated.
 */
export const fetchAdditives = Effect.fn('fetchAdditives')(function* (
  codes: string[],
  client: HttpClient.HttpClient,
) {
  if (codes.length === 0) return [];

  const tags = Arr.join(
    Arr.map(codes, (code) => `en:${code}`),
    ',',
  );
  const body = yield* openFoodFactsJson(client, `${TAXONOMY_URL}?tagtype=additives&tags=${tags}`, taxonomySchema, 'additives');
  return Arr.map(Rec.toEntries(body ?? {}), ([tag, entry]) => toFacts(tag, entry));
});

export const toFacts: {
  (entry: TaxonomyEntry): (tag: string) => AdditiveFacts;
  (tag: string, entry: TaxonomyEntry): AdditiveFacts;
} = dual(2, (tag: string, entry: TaxonomyEntry): AdditiveFacts => {
  const code = Str.replace(tag, 'en:', '');
  const name = entry.name?.en;
  return {
    code,
    name: name === undefined ? Str.toUpperCase(code) : Str.replace(name, /^E\d+[a-z]* - /i, ''),
    risk: toRisk(entry.efsa_evaluation_overexposure_risk?.en),
    adi: entry.efsa_evaluation_adi?.en ?? null,
    sourceUrl: entry.efsa_evaluation_url?.en ?? null,
  };
});

function toRisk(value: string | undefined): AdditiveRisk {
  switch (value) {
    case 'en:high':
      return 'high';
    case 'en:moderate':
      return 'moderate';
    case 'en:no':
      return 'none';
    default:
      return 'unknown';
  }
}
