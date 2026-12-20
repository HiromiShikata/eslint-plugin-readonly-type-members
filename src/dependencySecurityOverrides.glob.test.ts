import * as fs from 'fs';
import * as path from 'path';

const MINIMUM_GLOB_VERSION = '14.0.6';
const NPM_BUNDLED_PATH_PREFIX = 'node_modules/npm/';
const GLOB_PATH_SUFFIX = 'node_modules/glob';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const parseVersionComponents = (version: string): [number, number, number] => {
  const match = version.match(/^(\d+)\.(\d+)\.(\d+)/);
  if (match === null) {
    throw new Error(`Unable to parse semver-like version from "${version}"`);
  }
  const [, majorText, minorText, patchText] = match;
  return [Number(majorText), Number(minorText), Number(patchText)];
};

const isVersionAtLeastMinimum = (
  version: string,
  minimumVersion: string,
): boolean => {
  const [major, minor, patch] = parseVersionComponents(version);
  const [minMajor, minMinor, minPatch] = parseVersionComponents(minimumVersion);
  if (major !== minMajor) {
    return major > minMajor;
  }
  if (minor !== minMinor) {
    return minor > minMinor;
  }
  return patch >= minPatch;
};

const readLockfilePackages = (): Record<string, unknown> => {
  const packageLockJson: unknown = JSON.parse(
    fs.readFileSync(path.join(__dirname, '..', 'package-lock.json'), 'utf8'),
  );
  if (!isRecord(packageLockJson) || !isRecord(packageLockJson.packages)) {
    throw new Error('package-lock.json has no "packages" object');
  }
  return packageLockJson.packages;
};

type GlobLockEntry = { key: string; version: string };

const getGlobLockEntriesOutsideNpm = (): GlobLockEntry[] =>
  Object.entries(readLockfilePackages())
    .filter(
      ([key]) =>
        (key === GLOB_PATH_SUFFIX || key.endsWith(`/${GLOB_PATH_SUFFIX}`)) &&
        !key.startsWith(NPM_BUNDLED_PATH_PREFIX),
    )
    .map(([key, entry]) => {
      if (!isRecord(entry) || typeof entry.version !== 'string') {
        throw new Error(`glob lockfile entry "${key}" has no version`);
      }
      return { key, version: entry.version };
    });

describe('glob advisory GHSA-c6wh-w8c3-cv3g in package-lock.json', () => {
  it('has at least one glob entry outside the npm bundle to check', () => {
    expect(getGlobLockEntriesOutsideNpm().length).toBeGreaterThan(0);
  });

  it(`locks every glob outside node_modules/npm/ at ${MINIMUM_GLOB_VERSION} or later`, () => {
    const vulnerableEntries = getGlobLockEntriesOutsideNpm().filter(
      ({ version }) => !isVersionAtLeastMinimum(version, MINIMUM_GLOB_VERSION),
    );
    expect(vulnerableEntries).toEqual([]);
  });
});
