import { describe, expect, it } from 'bun:test';
import { clientIp } from './rate-limit';

describe('clientIp', () => {
  it.each([
    ['an address as it is', '203.0.113.9', undefined, '203.0.113.9'],
    ['an IPv4 address wearing IPv6 clothes', '::ffff:203.0.113.9', undefined, '203.0.113.9'],
    ['the same, written in hex', '::ffff:cb00:7109', undefined, '203.0.113.9'],
    ['a local request', '127.0.0.1', undefined, '127.0.0.1'],
    ['a local IPv6 request', '::1', undefined, '::1'],
    ['a peer that is not an address', 'unknown', undefined, 'unknown'],
  ])('reads %s', (_, peer, forwarded, expected) => {
    expect(clientIp(peer, forwarded)).toBe(expected);
  });

  it.each([
    ['from a local proxy', '127.0.0.1', '203.0.113.9', '203.0.113.9'],
    ['from a local IPv6 proxy', '::1', '203.0.113.9', '203.0.113.9'],
    ['from a proxy seen as a mapped address', '::ffff:127.0.0.1', '203.0.113.9', '203.0.113.9'],
    ['through a second local proxy', '127.0.0.1', '203.0.113.9, 127.0.0.1', '203.0.113.9'],
  ])('believes a hop %s', (_, peer, forwarded, expected) => {
    expect(clientIp(peer, forwarded)).toBe(expected);
  });

  it.each([
    ['from anyone but a local proxy', '203.0.113.9', '198.51.100.1', '203.0.113.9'],
    ['written by the client, behind the hop the proxy added', '127.0.0.1', '198.51.100.1, 203.0.113.9', '203.0.113.9'],
    ['that is not an address', '127.0.0.1', 'nope', '127.0.0.1'],
    ['that is empty', '127.0.0.1', '', '127.0.0.1'],
  ])('ignores a hop %s', (_, peer, forwarded, expected) => {
    expect(clientIp(peer, forwarded)).toBe(expected);
  });

  it('counts a whole /64 as one client', () => {
    const one = clientIp('2001:db8:1:2:aaaa:bbbb:cccc:dddd', undefined);

    expect(clientIp('2001:db8:1:2::1', undefined)).toBe(one);
    expect(clientIp('2001:DB8:1:2:0:0:0:FFFF', undefined)).toBe(one);
    expect(clientIp('2001:db8:1:3::1', undefined)).not.toBe(one);
  });

  it('reads a peer that names its network interface', () => {
    expect(clientIp('fe80::1%en0', undefined)).toBe(clientIp('fe80::1', undefined));
  });

  it('reads an IPv6 address ending in an IPv4 one', () => {
    expect(clientIp('2001:db8::5:6:1.2.3.4', undefined)).toBe(clientIp('2001:db8::9', undefined));
  });
});
