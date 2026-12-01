import { createReadStream } from 'node:fs';
import { Buffer } from 'node:buffer';
import { execFile } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { basename, dirname, extname, resolve, sep } from 'node:path';
import process from 'node:process';
import { URL } from 'node:url';
import { promisify } from 'node:util';

const requestedDirectory = process.argv[2];
if (requestedDirectory === undefined) {
  process.stderr.write('Usage: npm run report:serve -- <report-directory>\n');
  process.exit(1);
}

const root = resolve(requestedDirectory);
let indexFile = 'report.html';
try {
  if (!(await stat(resolve(root, indexFile))).isFile())
    throw new Error('not a file');
} catch {
  indexFile = 'dashboard.html';
  try {
    if (!(await stat(resolve(root, indexFile))).isFile())
      throw new Error('not a file');
  } catch {
    process.stderr.write(
      `report.html or dashboard.html was not found in ${root}\n`,
    );
    process.exit(1);
  }
}

const port = parsePort(process.env['REPORT_PORT']);
const executeFile = promisify(execFile);
const server = createServer(async (request, response) => {
  try {
    const requestUrl = new URL(request.url ?? '/', 'http://localhost');
    const pathname = decodeURIComponent(requestUrl.pathname);
    if (
      request.method === 'POST' &&
      /^\/api\/issues\/[^/]+\/effort$/.test(pathname)
    ) {
      await updateEngineeringEffort(request, response, pathname);
      return;
    }
    const relativePath = pathname === '/' ? indexFile : pathname.slice(1);
    const path = resolve(root, relativePath);
    if (path !== root && !path.startsWith(`${root}${sep}`)) {
      respond(response, 403, 'Forbidden');
      return;
    }
    const metadata = await stat(path);
    if (!metadata.isFile()) {
      respond(response, 404, 'Not found');
      return;
    }
    response.writeHead(200, {
      'content-type': mediaType(path),
      'content-length': metadata.size,
      'cache-control': 'no-store',
      'content-security-policy':
        "default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    });
    createReadStream(path).pipe(response);
  } catch {
    respond(response, 404, 'Not found');
  }
});

async function updateEngineeringEffort(request, response, pathname) {
  if (indexFile !== 'dashboard.html') {
    respond(response, 404, 'Not found');
    return;
  }
  const expectedOrigin = `http://127.0.0.1:${port}`;
  if (request.headers.origin !== expectedOrigin) {
    respond(response, 403, 'Forbidden');
    return;
  }
  const issueId = decodeURIComponent(pathname.split('/')[3] ?? '');
  if (!/^[A-Z0-9]+(?:-[A-Z0-9]+)*-A11Y-[0-9]{4,}$/.test(issueId)) {
    respond(response, 400, 'Invalid issue ID');
    return;
  }
  let body;
  try {
    body = JSON.parse(await readRequestBody(request, 4096));
  } catch {
    respond(response, 400, 'Invalid request body');
    return;
  }
  if (
    typeof body !== 'object' ||
    body === null ||
    ![1, 2, 3, 5, 8, 13, 21].includes(body.points) ||
    typeof body.actor !== 'string' ||
    body.actor.trim().length === 0 ||
    body.actor.length > 160
  ) {
    respond(response, 400, 'Invalid effort or actor');
    return;
  }
  const project = JSON.parse(
    await readFile(resolve(root, 'project.json'), 'utf8'),
  );
  if (project.id !== basename(root)) {
    respond(response, 400, 'Invalid project directory');
    return;
  }
  const cli = resolve(import.meta.dirname, '../dist/cli/run.js');
  try {
    await executeFile(process.execPath, [
      cli,
      'project',
      'effort',
      project.id,
      issueId,
      '--points',
      String(body.points),
      '--actor',
      body.actor.trim(),
      '--projects',
      dirname(root),
    ]);
    response.writeHead(200, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    });
    response.end(`${JSON.stringify({ issueId, points: body.points })}\n`);
  } catch {
    respond(response, 500, 'Unable to update engineering effort');
  }
}

function readRequestBody(request, maximumBytes) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = [];
    let bytes = 0;
    request.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > maximumBytes) {
        rejectBody(new Error('request too large'));
        request.destroy();
      } else {
        chunks.push(chunk);
      }
    });
    request.on('end', () =>
      resolveBody(Buffer.concat(chunks).toString('utf8')),
    );
    request.on('error', rejectBody);
  });
}

server.listen(port, '127.0.0.1', () => {
  process.stdout.write(`Accessibility report: http://127.0.0.1:${port}/\n`);
  process.stdout.write(`Serving ${root}\n`);
  process.stdout.write('Press Ctrl+C to stop.\n');
});

function parsePort(value) {
  if (value === undefined) return 4173;
  if (!/^\d+$/.test(value)) throw new Error('REPORT_PORT must be an integer');
  const parsed = Number(value);
  if (parsed < 1 || parsed > 65_535) {
    throw new Error('REPORT_PORT must be between 1 and 65535');
  }
  return parsed;
}

function respond(response, status, message) {
  response.writeHead(status, {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  response.end(`${message}\n`);
}

function mediaType(path) {
  switch (extname(path)) {
    case '.html':
      return 'text/html; charset=utf-8';
    case '.json':
    case '.sarif':
      return 'application/json; charset=utf-8';
    case '.md':
      return 'text/markdown; charset=utf-8';
    case '.png':
      return 'image/png';
    case '.js':
      return 'text/javascript; charset=utf-8';
    default:
      return 'application/octet-stream';
  }
}
