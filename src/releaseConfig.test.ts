import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const repositoryRoot = join(__dirname, '..');

const isUnknownArray = (value: unknown): value is unknown[] =>
  Array.isArray(value);

const readNpmPluginEntry = (): unknown => {
  const manifest: unknown = JSON.parse(
    readFileSync(join(repositoryRoot, 'package.json'), 'utf8'),
  );
  if (
    typeof manifest !== 'object' ||
    manifest === null ||
    !('release' in manifest) ||
    typeof manifest.release !== 'object' ||
    manifest.release === null ||
    !('plugins' in manifest.release)
  ) {
    throw new Error('package.json release.plugins is missing');
  }
  const plugins: unknown = manifest.release.plugins;
  if (!isUnknownArray(plugins)) {
    throw new Error('package.json release.plugins is not an array');
  }
  return plugins.find(
    (plugin) =>
      plugin === '@semantic-release/npm' ||
      (isUnknownArray(plugin) && plugin[0] === '@semantic-release/npm'),
  );
};

test('the release plugins include the npm publisher', () => {
  expect(readNpmPluginEntry()).toBeDefined();
});

test('the configured npm publisher does not run npm publish until NPM_TOKEN is registered', () => {
  const entry = readNpmPluginEntry();
  if (entry === undefined || !isUnknownArray(entry)) {
    throw new Error('npm publisher is not configured with options');
  }
  expect(entry[1]).toEqual({ npmPublish: false });
  const options: unknown = entry[1];
  const workdir = mkdtempSync(join(tmpdir(), 'release-config-'));
  try {
    writeFileSync(
      join(workdir, 'package.json'),
      JSON.stringify({ name: 'release-config-fixture', version: '0.0.0' }),
    );
    const binDirectory = join(workdir, 'bin');
    const invocationFile = join(workdir, 'npm-invocation');
    mkdirSync(binDirectory);
    writeFileSync(
      join(binDirectory, 'npm'),
      `#!/bin/sh\necho "$*" >> "${invocationFile}"\n`,
      { mode: 0o755 },
    );
    const script = `
      const { PassThrough } = await import('node:stream');
      const plugin = await import('@semantic-release/npm');
      await plugin.publish(${JSON.stringify(options)}, {
        cwd: ${JSON.stringify(workdir)},
        stdout: new PassThrough(),
        stderr: new PassThrough(),
        nextRelease: { version: '1.0.0', channel: undefined, type: 'minor' },
        env: { ...process.env, PATH: ${JSON.stringify(binDirectory)} + ':' + process.env.PATH },
        logger: { log() {}, error() {}, success() {}, warn() {} },
      });
    `;
    const result = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', script],
      { cwd: repositoryRoot, encoding: 'utf8', timeout: 60000 },
    );
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    const npmInvocations = existsSync(invocationFile)
      ? readFileSync(invocationFile, 'utf8').split('\n')
      : [];
    expect(npmInvocations.filter((line) => line.startsWith('publish'))).toEqual(
      [],
    );
  } finally {
    rmSync(workdir, { recursive: true, force: true });
  }
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const readManifest = (): Record<string, unknown> => {
  const manifest: unknown = JSON.parse(
    readFileSync(join(repositoryRoot, 'package.json'), 'utf8'),
  );
  if (!isRecord(manifest)) {
    throw new Error('package.json is not an object');
  }
  return manifest;
};

test('the package name is the repository name', () => {
  expect(readManifest().name).toBe('eslint-plugin-readonly-type-members');
});

test('the release plugins do not push a release commit with the git plugin', () => {
  const manifest = readManifest();
  const release = manifest.release;
  if (!isRecord(release) || !isUnknownArray(release.plugins)) {
    throw new Error('package.json release.plugins is not an array');
  }
  expect(release.plugins).not.toContain('@semantic-release/git');
});

test('the package repository metadata points at this repository', () => {
  const manifest = readManifest();
  const repository = manifest.repository;
  if (!isRecord(repository)) {
    throw new Error('package.json repository is not an object');
  }
  expect(repository.url).toBe(
    'git+https://github.com/HiromiShikata/eslint-plugin-readonly-type-members.git',
  );
  expect(manifest.bugs).toEqual({
    url: 'https://github.com/HiromiShikata/eslint-plugin-readonly-type-members/issues',
  });
  expect(manifest.homepage).toBe(
    'https://github.com/HiromiShikata/eslint-plugin-readonly-type-members#readme',
  );
});
