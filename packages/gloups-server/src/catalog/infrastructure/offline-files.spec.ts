import { describe, expect, it } from 'bun:test';
import { readOfflineCountry } from '../domain/offline-country';
import { countryArgument, offlineFiles, soldIn } from './offline-files';

describe('the countries a catalogue is built for', () => {
  it('reads France when none is asked for, and refuses one we do not build', () => {
    expect(readOfflineCountry(undefined)).toBe('fr');
    expect(readOfflineCountry('us')).toBe('us');
    expect(readOfflineCountry('FR')).toBeNull();
    expect(readOfflineCountry('de')).toBeNull();
  });

  it('keeps the French file names and gives the United States its own', () => {
    expect(offlineFiles('fr')).toEqual({
      catalog: 'catalog-fr.sqlite.gz',
      delta: 'catalog-fr.delta.json.gz',
      manifest: 'catalog-fr.json',
    });
    expect(offlineFiles('us').manifest).toBe('catalog-us.json');
  });

  it('takes the products the export lists as sold in the country, tag by tag', () => {
    expect(soldIn('en:belgium,en:france', 'fr')).toBe(true);
    expect(soldIn('en:france', 'us')).toBe(false);
    expect(soldIn('en:canada,en:united-states', 'us')).toBe(true);
    // A tag that only starts with the country's is another place.
    expect(soldIn('en:united-states-minor-outlying-islands', 'us')).toBe(false);
    expect(soldIn('', 'fr')).toBe(false);
  });

  it.each([
    [[], 'fr'],
    [['--country', 'us'], 'us'],
    [['--country=us'], 'us'],
    [['--country', 'fr'], 'fr'],
  ] as const)('builds for %p as %s', (argv, country) => {
    expect(countryArgument(argv)).toBe(country);
  });

  it.each([[['--country', 'de']], [['--country']], [['--country=']]])('stops a build asked for %p', (argv) => {
    expect(() => countryArgument(argv)).toThrow(/^unknown_country_/);
  });
});
