import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import process from 'node:process';
import { URL } from 'node:url';

const fixture = await readFile(
  new URL('../tests/fixtures/demo/store.html', import.meta.url),
  'utf8',
);
const server = createServer((_request, response) => {
  response.setHeader('content-type', 'text/html; charset=utf-8');
  response.end(fixture);
});
await new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolve);
});
const address = server.address();
if (address === null || typeof address === 'string') {
  server.close();
  throw new Error('Unable to start the local demo server');
}
const url = `http://127.0.0.1:${address.port}`;
const output = `runs/demo-${Date.now()}`;
const child = spawn(
  process.execPath,
  [
    '--import',
    'tsx',
    'src/cli/run.ts',
    'run',
    '--url',
    url,
    '--protocol',
    'protocols/demo.yaml',
    '--output',
    output,
    '--timeout',
    '5000',
  ],
  { stdio: 'inherit' },
);
const exitCode = await new Promise((resolve) => child.once('exit', resolve));
await new Promise((resolve) => server.close(resolve));
if (exitCode !== 0)
  process.exitCode = typeof exitCode === 'number' ? exitCode : 1;
else process.stdout.write(`Demo generated at ${output}\n`);
