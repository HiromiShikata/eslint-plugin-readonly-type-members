import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const repositoryRoot = join(__dirname, '..');

type HelloModule = { hello: (name: string) => string };

const isHelloModule = (value: unknown): value is HelloModule =>
  typeof value === 'object' &&
  value !== null &&
  'hello' in value &&
  typeof value.hello === 'function' &&
  value.hello.length === 1;

test('the package main entry exists after build and exposes hello', () => {
  execFileSync('npx', ['tsc', '-p', './tsconfig.build.json'], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    timeout: 120000,
  });
  const manifest: unknown = JSON.parse(
    readFileSync(join(repositoryRoot, 'package.json'), 'utf8'),
  );
  if (
    typeof manifest !== 'object' ||
    manifest === null ||
    !('main' in manifest) ||
    typeof manifest.main !== 'string'
  ) {
    throw new Error('package.json main is not a string');
  }
  const entry: unknown = createRequire(__filename)(
    resolve(repositoryRoot, manifest.main),
  );
  if (!isHelloModule(entry)) {
    throw new Error('package main does not export hello');
  }
  expect(entry.hello('test')).toBe('hello test');
}, 120000);
