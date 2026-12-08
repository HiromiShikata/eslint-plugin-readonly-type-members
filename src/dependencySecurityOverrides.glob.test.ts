import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { createRequire } from 'module';

const requireFromTestFile = createRequire(__filename);

const MINIMUM_GLOB_VERSION = '14.0.6';
const NPM_BUNDLED_PATH_PREFIX = 'node_modules/npm/';
const GLOB_PATH_SUFFIX = 'node_modules/glob';

type FlatCacheInstance = {
  setKey: (key: string, value: unknown) => void;
  save: (noPrune?: boolean) => void;
  removeCacheFile: () => boolean;
};

type FlatCacheModule = {
  load: (cacheId: string, cacheDir: string) => FlatCacheInstance;
  clearCacheById: (cacheId: string, cacheDir: string) => boolean;
  clearAll: (cacheDir: string) => void;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isFlatCacheModule = (value: unknown): value is FlatCacheModule =>
  isRecord(value) &&
  typeof value.load === 'function' &&
  typeof value.clearCacheById === 'function' &&
  typeof value.clearAll === 'function';

const loadFlatCacheUsedByEslint = (): FlatCacheModule => {
  const eslintEntry = requireFromTestFile.resolve('eslint');
  const loaded: unknown = requireFromTestFile(
    requireFromTestFile.resolve('flat-cache', { paths: [eslintEntry] }),
  );
  if (!isFlatCacheModule(loaded)) {
    throw new Error('flat-cache export does not have the expected functions');
  }
  return loaded;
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

type FlatCacheDeletionCase = {
  label: string;
  cacheId: string;
  delete: (
    flatCache: FlatCacheModule,
    cache: FlatCacheInstance,
    dir: string,
  ) => void;
  expectedDeletedFileNames: string[];
};

const SIBLING_CACHE_ID = 'sibling-cache';

const FLAT_CACHE_DELETION_CASES: readonly FlatCacheDeletionCase[] = [
  {
    label: 'cache.removeCacheFile',
    cacheId: 'plain-cache',
    delete: (_flatCache, cache) => {
      expect(cache.removeCacheFile()).toBe(true);
    },
    expectedDeletedFileNames: ['plain-cache'],
  },
  {
    label: 'flatCache.clearCacheById',
    cacheId: 'plain-cache',
    delete: (flatCache, _cache, dir) => {
      expect(flatCache.clearCacheById('plain-cache', dir)).toBe(true);
    },
    expectedDeletedFileNames: ['plain-cache'],
  },
  {
    label: 'flatCache.clearAll',
    cacheId: 'plain-cache',
    delete: (flatCache, _cache, dir) => {
      flatCache.clearAll(dir);
    },
    expectedDeletedFileNames: ['plain-cache', SIBLING_CACHE_ID],
  },
  {
    label: 'cache.removeCacheFile with glob metacharacters in the cache id',
    cacheId: '[a-z]*',
    delete: (_flatCache, cache) => {
      expect(cache.removeCacheFile()).toBe(true);
    },
    expectedDeletedFileNames: ['[a-z]*'],
  },
];

const listFileNames = (directory: string): string[] =>
  fs.existsSync(directory) ? fs.readdirSync(directory).sort() : [];

describe('flat-cache file deletion as used by eslint', () => {
  let cacheDirectory = '';

  beforeEach(() => {
    cacheDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'flat-cache-'));
  });

  afterEach(() => {
    fs.rmSync(cacheDirectory, { recursive: true, force: true });
  });

  it.each(FLAT_CACHE_DELETION_CASES)(
    'deletes only the expected cache files using $label',
    ({ cacheId, delete: deleteCache, expectedDeletedFileNames }) => {
      const flatCache = loadFlatCacheUsedByEslint();
      const cache = flatCache.load(cacheId, cacheDirectory);
      cache.setKey('key', 'value');
      cache.save(true);
      const siblingCache = flatCache.load(SIBLING_CACHE_ID, cacheDirectory);
      siblingCache.setKey('key', 'value');
      siblingCache.save(true);
      const savedFileNames = fs.readdirSync(cacheDirectory).sort();
      expect(savedFileNames).toEqual([cacheId, SIBLING_CACHE_ID].sort());

      deleteCache(flatCache, cache, cacheDirectory);

      const expectedRemainingFileNames = savedFileNames.filter(
        (fileName) => !expectedDeletedFileNames.includes(fileName),
      );
      expect(listFileNames(cacheDirectory)).toEqual(expectedRemainingFileNames);
    },
  );
});
