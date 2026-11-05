import { describe, expect, it } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const source = import.meta.dirname;
/** Every context that follows the layers. A new one joins this list as it moves. */
const CONTEXTS = ['planning', 'catalog', 'progress', 'account', 'logging', 'coaching'];

function imports(context: string, folder: string) {
  return readdirSync(join(source, context, folder))
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts'))
    .flatMap((file) => {
      const path = join(source, context, folder, file);
      return [...readFileSync(path, 'utf8').matchAll(/from '([^']+)'/g)].map(([, target = '']) => ({
        file: `${context}/${folder}/${file}`,
        target: target.startsWith('.') ? relative(source, resolve(dirname(path), target)) : target,
      }));
    });
}

function outsideOf(context: string, folder: string, allowed: string[]) {
  return imports(context, folder)
    .filter(({ target }) => !allowed.some((prefix) => target.startsWith(prefix)))
    .map(({ file, target }) => `${file} imports ${target}`);
}

describe.each(CONTEXTS)('the dependency rule in %s', (context) => {
  const domain = ['effect', '@gloups/contracts', `${context}/domain/`, 'shared/domain/'];

  it('keeps the domain free of everything but itself', () => {
    expect(outsideOf(context, 'domain', domain)).toEqual([]);
  });

  it('keeps the application away from the database and HTTP', () => {
    expect(outsideOf(context, 'application', [...domain, `${context}/application/`])).toEqual([]);
  });

  it('keeps the routes away from the adapters', () => {
    const adapters = imports(context, 'http').filter(({ target }) => target.includes('/infrastructure/'));
    expect(adapters).toEqual([]);
  });

  it('leaves HTTP to the routes', () => {
    const http = imports(context, 'infrastructure').filter(({ target }) => /(^|\/)http\//.test(target));
    expect(http).toEqual([]);
  });
});
