const { readFileSync } = require('fs');
const { join } = require('path');

/**
 * Feature flags that are allowed to remain enabled in CI.
 *
 * To release a feature on purpose, add its exported constant name here
 * (e.g. ['NEWS_ENABLED']) and document the release in the PR description.
 * The default empty list keeps all flags disabled on CI so unfinished
 * features do not leak into production builds.
 */
const ALLOWED_ENABLED: string[] = [];

const FLAG_FILES = [
  {
    path: 'src/features/news/config.ts',
    flag: 'NEWS_ENABLED',
  },
  {
    path: 'src/features/calls/config.ts',
    flag: 'GROUP_CALLS_ENABLED',
  },
  {
    path: 'src/features/legal/config.ts',
    flag: 'LEGAL_GATE_ENABLED',
  },
];

function readFlag(filePath: string, flagName: string): boolean {
  const fullPath = join(process.cwd(), filePath);
  const content = readFileSync(fullPath, 'utf8');
  const regex = new RegExp(`export const ${flagName} = (true|false)`);
  const match = content.match(regex);
  if (!match) {
    throw new Error(`Could not find ${flagName} declaration in ${filePath}`);
  }
  return match[1] === 'true';
}

const isCI = Boolean(process.env.CI);

(isCI ? describe : describe.skip)('release feature flags', () => {
  test.each(FLAG_FILES)(
    '$flag in $path must be disabled on CI unless explicitly allowed',
    ({ path, flag }) => {
      const enabled = readFlag(path, flag);
      if (ALLOWED_ENABLED.includes(flag)) {
        // Flag is intentionally allowed for release; only verify it exists.
        expect(typeof enabled).toBe('boolean');
      } else {
        expect(enabled).toBe(false);
      }
    }
  );
});
