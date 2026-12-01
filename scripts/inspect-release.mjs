import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import process from 'node:process';

const expectedVersion = '1.1.0';
const packageMetadata = JSON.parse(readFileSync('package.json', 'utf8'));
const cliSource = readFileSync('src/cli/program.ts', 'utf8');
const releaseFiles = execFileSync('git', [
  'ls-files',
  '--cached',
  '--others',
  '--exclude-standard',
  '-z',
])
  .toString('utf8')
  .split('\0')
  .filter(Boolean);

const failures = [];
const sensitivePaths = [
  /^\.env(?:\..+)?$/u,
  /(^|\/)(cookies?|storage-state|auth-state)(\.|\/|$)/iu,
  /^(?:test-results?|playwright-report|blob-report)(?:\/|$)/iu,
  /^runs\/(?!\.gitkeep$)/u,
];

if (packageMetadata.version !== expectedVersion) {
  failures.push(`package.json version is ${packageMetadata.version}`);
}

if (!cliSource.includes(`.version('${expectedVersion}')`)) {
  failures.push('compiled CLI version source does not match package version');
}

for (const path of releaseFiles) {
  if (path === '.env.example') continue;
  if (sensitivePaths.some((pattern) => pattern.test(path))) {
    failures.push(`sensitive or generated path is tracked: ${path}`);
  }
}

const highConfidenceSecretPatterns = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/u,
  /\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}\b/u,
  /\bgh[opusr]_[A-Za-z0-9]{30,}\b/u,
];

for (const path of releaseFiles) {
  let content;
  try {
    content = readFileSync(path, 'utf8');
  } catch {
    continue;
  }

  if (highConfidenceSecretPatterns.some((pattern) => pattern.test(content))) {
    failures.push(`possible credential in tracked file: ${path}`);
  }
}

if (failures.length > 0) {
  process.stderr.write(
    `Release inspection failed:\n${failures.map((failure) => `- ${failure}`).join('\n')}\n`,
  );
  process.exitCode = 1;
} else {
  process.stdout.write(
    `Release inspection passed for ${expectedVersion}: ${releaseFiles.length} release files checked.\n`,
  );
}
