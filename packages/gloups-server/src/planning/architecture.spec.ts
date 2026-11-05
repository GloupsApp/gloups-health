import { describe, expect, it } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const context = import.meta.dirname;
const source = resolve(context, '..');

function imports(folder: string) {
  return readdirSync(join(context, folder))
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts'))
    .flatMap((file) => {
      const path = join(context, folder, file);
      return [...readFileSync(path, 'utf8').matchAll(/from '([^']+)'/g)].map(([, target = '']) => ({
        file: `${folder}/${file}`,
        target: target.startsWith('.') ? relative(source, resolve(dirname(path), target)) : target,
      }));
    });
}

function outsideOf(folder: string, allowed: RegExp) {
  return imports(folder)
    .filter(({ target }) => !allowed.test(target))
    .map(({ file, target }) => `${file} imports ${target}`);
}

describe('the dependency rule', () => {
  it('keeps the domain free of everything but itself', () => {
    expect(outsideOf('domain', /^(effect|@mioum\/contracts|planning\/domain\/|shared\/domain\/)/)).toEqual([]);
  });

  it('keeps the application away from the database and HTTP', () => {
    expect(
      outsideOf(
        'application',
        /^(effect|@mioum\/contracts|planning\/domain\/|planning\/application\/|shared\/domain\/)/,
      ),
    ).toEqual([]);
  });
});
