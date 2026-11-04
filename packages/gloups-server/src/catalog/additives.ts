import type { AdditiveRisk } from '@mioum/contracts';

export interface AdditiveFacts {
  code: string;
  name: string;
  risk: AdditiveRisk;
  adi: string | null;
  sourceUrl: string | null;
}

interface TaxonomyEntry {
  name?: Record<string, string>;
  efsa_evaluation_overexposure_risk?: Record<string, string>;
  efsa_evaluation_adi?: Record<string, string>;
  efsa_evaluation_url?: Record<string, string>;
}

const TAXONOMY_URL = 'https://world.openfoodfacts.org/api/v2/taxonomy';

/**
 * The EFSA's own overexposure verdict per additive. A missing field is
 * "unknown", never "safe": most additives have simply not been re-evaluated.
 */
export async function fetchAdditives(
  codes: string[],
  userAgent: string,
): Promise<AdditiveFacts[]> {
  if (codes.length === 0) return [];

  const tags = codes.map((code) => `en:${code}`).join(',');
  const response = await fetch(`${TAXONOMY_URL}?tagtype=additives&tags=${tags}`, {
    headers: { 'user-agent': userAgent },
  });
  if (!response.ok) return [];

  const body = (await response.json()) as Record<string, TaxonomyEntry>;
  return Object.entries(body).map(([tag, entry]) => toFacts(tag, entry));
}

export function toFacts(tag: string, entry: TaxonomyEntry): AdditiveFacts {
  const code = tag.replace('en:', '');
  return {
    code,
    name: entry.name?.en?.replace(/^E\d+[a-z]* - /i, '') ?? code.toUpperCase(),
    risk: toRisk(entry.efsa_evaluation_overexposure_risk?.en),
    adi: entry.efsa_evaluation_adi?.en ?? null,
    sourceUrl: entry.efsa_evaluation_url?.en ?? null,
  };
}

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
