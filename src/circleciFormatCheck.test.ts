import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const repositoryRoot = join(__dirname, '..');

const formatCommand = (() => {
  const matches = readFileSync(
    join(repositoryRoot, '.circleci', 'config.yml'),
    'utf8',
  )
    .split('\n')
    .map((line) => /^\s*- run:\s+(npm run format.*)$/.exec(line))
    .filter((match): match is RegExpExecArray => match !== null);
  if (matches.length !== 1) {
    throw new Error('expected exactly one npm run format step in CircleCI');
  }
  return matches[0][1];
})();

const git = (cwd: string, args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8' });

type FormatCase = {
  name: string;
  addedLineCount: number;
  expectNonZeroExit: boolean;
};

const formatCases: FormatCase[] = [
  { name: 'no formatting change', addedLineCount: 0, expectNonZeroExit: false },
  { name: 'one changed line', addedLineCount: 1, expectNonZeroExit: true },
  {
    name: 'diff output of exactly 256 lines',
    addedLineCount: 251,
    expectNonZeroExit: true,
  },
  {
    name: 'diff output of 300 lines',
    addedLineCount: 295,
    expectNonZeroExit: true,
  },
];

test.each(formatCases)(
  'CircleCI format check exit status for $name',
  ({ addedLineCount, expectNonZeroExit }) => {
    const workdir = mkdtempSync(join(tmpdir(), 'circleci-format-'));
    try {
      const binDirectory = join(workdir, 'bin');
      mkdirSync(binDirectory);
      const contentSource = join(workdir, 'formatted.txt');
      writeFileSync(
        join(binDirectory, 'npm'),
        '#!/bin/sh\ncat "$FORMATTED_SOURCE" > tracked.txt\n',
        { mode: 0o755 },
      );
      writeFileSync(
        contentSource,
        Array.from({ length: addedLineCount }, (_, i) => `line-${i}`)
          .map((line) => `${line}\n`)
          .join(''),
      );
      git(workdir, ['init', '-q']);
      writeFileSync(join(workdir, 'tracked.txt'), '');
      git(workdir, ['add', 'tracked.txt']);
      git(workdir, [
        '-c',
        'user.name=test',
        '-c',
        'user.email=test@example.com',
        'commit',
        '-q',
        '-m',
        'base',
      ]);

      const result = spawnSync('bash', ['-c', formatCommand], {
        cwd: workdir,
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${binDirectory}:${process.env.PATH ?? ''}`,
          FORMATTED_SOURCE: contentSource,
        },
      });

      if (addedLineCount === 0) {
        expect(git(workdir, ['diff'])).toBe('');
      } else {
        expect(git(workdir, ['diff']).split('\n').length - 1).toBe(
          addedLineCount + 5,
        );
      }
      expect(result.status !== 0).toBe(expectNonZeroExit);
    } finally {
      rmSync(workdir, { recursive: true, force: true });
    }
  },
);
