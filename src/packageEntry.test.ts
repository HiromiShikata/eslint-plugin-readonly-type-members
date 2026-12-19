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

test('npm pack ships the built entry and no source or test files', () => {
  execFileSync('npx', ['tsc', '-p', './tsconfig.build.json'], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    timeout: 120000,
  });
  const packOutput = execFileSync('npm', ['pack', '--dry-run', '--json'], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    timeout: 120000,
  });
  const packed: unknown = JSON.parse(packOutput);
  const packedPackage: unknown = Array.isArray(packed) ? packed[0] : undefined;
  if (
    typeof packedPackage !== 'object' ||
    packedPackage === null ||
    !('files' in packedPackage)
  ) {
    throw new Error('npm pack --json did not return a package');
  }
  const files: unknown = packedPackage.files;
  if (!Array.isArray(files)) {
    throw new Error('npm pack --json has no files list');
  }
  const paths = files.map((file: unknown) =>
    typeof file === 'object' && file !== null && 'path' in file
      ? String(file.path)
      : '',
  );
  expect(paths).toContain('dist/index.js');
  expect(paths.filter((path) => path.startsWith('src/'))).toEqual([]);
}, 240000);
