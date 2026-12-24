/**
 * Unit Tests – one-command start (src/server/start.ts)
 * No build, no browser and no dashboard process: only the checks made before starting.
 */

import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import type { AddressInfo } from 'net';
import { missingSetup, portState } from '../../src/server/start';

async function withServer<T>(body: string, fn: (port: number) => Promise<T>): Promise<T> {
  const server = http.createServer((_req, res) => res.end(body));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try {
    return await fn((server.address() as AddressInfo).port);
  } finally {
    await new Promise((r) => server.close(r));
  }
}

describe('missingSetup', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'start-test-'));
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  it('names the install command of each missing part, and nothing when all is there', () => {
    const chromium = path.join(root, 'chrome.exe');
    expect(missingSetup(root, chromium)).toEqual(['npm ci --prefix web', 'npx playwright install chromium']);
    fs.mkdirSync(path.join(root, 'web', 'node_modules', 'vite', 'bin'), { recursive: true });
    fs.writeFileSync(path.join(root, 'web', 'node_modules', 'vite', 'bin', 'vite.js'), '');
    fs.writeFileSync(chromium, '');
    expect(missingSetup(root, chromium)).toEqual([]);
  });
});

describe('portState', () => {
  it('recognises this dashboard, another program and a free port', async () => {
    expect(await withServer('{"options":[]}', (p) => portState(p))).toBe('ours');
    expect(await withServer('<html>another app</html>', (p) => portState(p))).toBe('other');
    const freed = await withServer('', async (p) => p);
    expect(await portState(freed)).toBe('free');
  });
});
