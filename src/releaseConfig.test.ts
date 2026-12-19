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

test('the configured npm publisher does not run npm publish', () => {
  const entry = readNpmPluginEntry();
  if (entry === undefined) {
    throw new Error('npm publisher is not configured in release.plugins');
  }
  const options: unknown = isUnknownArray(entry) ? entry[1] : {};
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
      ? readFileSync(invocationFile, 'utf8')
          .split('\n')
          .filter((line) => line.startsWith('publish'))
      : [];
    expect(npmInvocations).toEqual([]);
  } finally {
    rmSync(workdir, { recursive: true, force: true });
  }
});

test('the package repository metadata points at this repository', () => {
  const manifest: unknown = JSON.parse(
    readFileSync(join(repositoryRoot, 'package.json'), 'utf8'),
  );
  if (
    typeof manifest !== 'object' ||
    manifest === null ||
    !('repository' in manifest) ||
    typeof manifest.repository !== 'object' ||
    manifest.repository === null ||
    !('url' in manifest.repository)
  ) {
    throw new Error('package.json repository.url is missing');
  }
  expect(manifest.repository.url).toBe(
    'git+https://github.com/HiromiShikata/eslint-plugin-readonly-type-members.git',
  );
});
