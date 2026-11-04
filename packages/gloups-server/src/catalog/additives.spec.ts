import { describe, expect, it } from 'bun:test';
import { toFacts } from './additives';

describe('toFacts', () => {
  it('reads the EFSA verdict and strips the code out of the name', () => {
    const facts = toFacts('en:e250', {
      name: { en: 'E250 - Sodium nitrite' },
      efsa_evaluation_overexposure_risk: { en: 'en:high' },
      efsa_evaluation_adi: { en: '0.07' },
      efsa_evaluation_url: { en: 'https://efsa.example/e250' },
    });

    expect(facts).toEqual({
      code: 'e250',
      name: 'Sodium nitrite',
      risk: 'high',
      adi: '0.07',
      sourceUrl: 'https://efsa.example/e250',
    });
  });

  it('calls an additive the EFSA never re-evaluated unknown, not safe', () => {
    expect(toFacts('en:e171', { name: { en: 'E171 - Titanium dioxide' } }).risk).toBe('unknown');
  });

  it('keeps an explicit absence of risk apart from an absence of data', () => {
    expect(
      toFacts('en:e951', { efsa_evaluation_overexposure_risk: { en: 'en:no' } }).risk,
    ).toBe('none');
  });
});
