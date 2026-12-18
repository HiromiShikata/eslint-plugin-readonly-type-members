import * as fs from 'fs';
import * as path from 'path';

const MINIMUM_SEMVER_VERSION_BY_MAJOR: Record<number, string> = {
  5: '5.7.3',
  6: '6.3.2',
  7: '7.8.6',
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const getStringProperty = (
  record: Record<string, unknown>,
  propertyName: string,
): string => {
  const value = record[propertyName];
  if (typeof value !== 'string') {
    throw new Error(`Expected property "${propertyName}" to be a string`);
  }
  return value;
};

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
  const [minimumMajor, minimumMinor, minimumPatch] =
    parseVersionComponents(minimumVersion);
  if (major !== minimumMajor) {
    return major > minimumMajor;
  }
  if (minor !== minimumMinor) {
    return minor > minimumMinor;
  }
  return patch >= minimumPatch;
};

type SemverLockEntry = {
  key: string;
  version: string;
};

const getSemverLockEntries = (packageLockJson: unknown): SemverLockEntry[] => {
  if (!isRecord(packageLockJson)) {
    throw new Error('package-lock.json root is not a JSON object');
  }
  const packagesValue = packageLockJson.packages;
  if (!isRecord(packagesValue)) {
    throw new Error('package-lock.json has no "packages" object');
  }
  return Object.keys(packagesValue)
    .filter(
      (key) =>
        key === 'node_modules/semver' || key.endsWith('/node_modules/semver'),
    )
    .map((key) => {
      const entryValue = packagesValue[key];
      if (!isRecord(entryValue)) {
        throw new Error(`semver lockfile entry "${key}" is not an object`);
      }
      return { key, version: getStringProperty(entryValue, 'version') };
    });
};

const getMinimumSemverVersion = (version: string): string => {
  const [major] = parseVersionComponents(version);
  const minimumVersion = MINIMUM_SEMVER_VERSION_BY_MAJOR[major];
  if (minimumVersion === undefined) {
    throw new Error(`No minimum semver version is defined for major ${major}`);
  }
  return minimumVersion;
};

describe('semver lockfile security', () => {
  const packageLockJson: unknown = JSON.parse(
    fs.readFileSync(path.join(__dirname, '..', 'package-lock.json'), 'utf8'),
  );

  const semverLockEntries = getSemverLockEntries(packageLockJson);

  test('package-lock.json contains at least one resolved semver entry', () => {
    expect(semverLockEntries.length).toBeGreaterThan(0);
  });

  it.each(semverLockEntries)(
    'resolved semver entry at $key ($version) is at a patched version',
    ({ version }) => {
      expect(
        isVersionAtLeastMinimum(version, getMinimumSemverVersion(version)),
      ).toBe(true);
    },
  );
});
