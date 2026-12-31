import { describe, expect, it } from 'bun:test';
import { Option } from 'effect';
import { Headers } from 'effect/http';
import { isFromWeb, sharedCookieDomain } from './WebCookie.ts';

const web = new URL('https://my.gloups.app');

describe('whose cookie counts', () => {
  const sent = (method: string, headers: Record<string, string> = {}) =>
    isFromWeb({ request: { method, headers: Headers.fromInput(headers) }, web: Option.some(web) });
  const upgrade = { upgrade: 'websocket' };
  const elsewhere = { origin: 'https://elsewhere.example' };

  it('takes it from the web, whatever is asked', () => {
    expect(sent('GET', { origin: web.origin })).toBe(true);
    expect(sent('POST', { origin: web.origin })).toBe(true);
    expect(sent('GET', { origin: web.origin, ...upgrade })).toBe(true);
  });

  it('refuses it from another site, even to read', () => {
    expect(sent('GET', elsewhere)).toBe(false);
    expect(sent('POST', elsewhere)).toBe(false);
    expect(sent('GET', { ...elsewhere, ...upgrade })).toBe(false);
    expect(sent('POST', { origin: 'null' })).toBe(false);
    expect(sent('POST', { origin: 'https://my.gloups.app.elsewhere.example' })).toBe(false);
  });

  it('reads without an origin, as a page does on its own site, and does nothing else', () => {
    expect(sent('GET')).toBe(true);
    expect(sent('HEAD')).toBe(true);
    expect(sent('POST')).toBe(false);
    expect(sent('DELETE')).toBe(false);
    expect(sent('GET', upgrade)).toBe(false);
  });

  it('takes none where no web address is known', () => {
    const request = { method: 'GET', headers: Headers.fromInput({ origin: web.origin }) };
    expect(isFromWeb({ request, web: Option.none() })).toBe(false);
  });
});

describe('the cookie both sites read', () => {
  const shared = (api: string, site: string) => sharedCookieDomain({ api: new URL(api), web: new URL(site) });

  it('is set for the domain the web and the API share', () => {
    expect(shared('https://api.gloups.app', 'https://my.gloups.app')).toEqual(Option.some('gloups.app'));
  });

  it('stays on one host in development, and never covers a public suffix', () => {
    expect(shared('http://localhost:3000', 'http://localhost:3001')).toEqual(Option.none());
    expect(shared('https://api.example', 'https://my.example')).toEqual(Option.none());
    expect(shared('https://api.gloups.app', 'https://my.elsewhere.example')).toEqual(Option.none());
  });
});
