/**
 * E2E – dashboard runs go through the safety layer (src/server/runner.ts)
 * Hand-written (library) test cases run with a real browser in 'library'
 * mode, so no LLM is ever built. Targets: the project demo site from disk
 * and a local HTTP server; nothing leaves this machine.
 */

import * as http from 'http';
import * as path from 'path';
import type { AddressInfo } from 'net';
import { pathToFileURL } from 'url';
import { createRunGuard, runTestCase } from '../../src/server/runner';
import { loadOriginPolicy } from '../../src/safety/origin-policy';
import { TestCase } from '../../src/generator/types';

const ROOT = path.resolve(__dirname, '../..');
const DEMO_URL = pathToFileURL(path.join(ROOT, 'demo-site/index.html')).href;
const policy = loadOriginPolicy(ROOT, {});

function testCase(startUrl: string, steps: Array<{ type: string; target: string; value?: string }>): TestCase {
  return {
    id: '7e570000-0000-4000-8000-000000000000',
    name: 'safety wiring',
    description: 'dashboard safety wiring',
    startUrl,
    preconditions: [],
    steps: steps.map((s, i) => ({
      order: i + 1,
      action: { id: `7e570000-0000-4000-8000-00000000000${i + 1}`, type: s.type, target_description: s.target, value: s.value },
      locator: s.target,
      value: s.value,
    })),
    assertions: [],
    metadata: { generatedAt: new Date().toISOString(), agentGoal: 'safety wiring', sourceRunId: 'safety-e2e' },
  } as unknown as TestCase;
}

describe('dashboard runs use the safety layer', () => {
  it('library tests run through GuardedExecutor: a navigation off the allowed origin is refused', async () => {
    const guard = createRunGuard(DEMO_URL, policy);
    const result = await runTestCase(
      'safety-e2e-nav',
      testCase(DEMO_URL, [{ type: 'navigate', target: 'https://example.com/', value: 'https://example.com/' }]),
      1,
      1,
      'library',
      guard
    );
    expect(result.status).toBe('failed');
    expect(JSON.stringify(result)).toContain('Blocked by safety policy: navigation outside allowed origins: https://example.com/');
    expect(guard.report().violations.map((v) => v.kind)).toContain('blocked_navigation');
    expect(guard.report().usage.llmCalls).toBe(0);
  });

  describe('on a target that is not the project demo site', () => {
    let server: http.Server;
    let url: string;
    let posts = 0;

    beforeAll(async () => {
      server = http.createServer((req, res) => {
        if (req.method === 'POST') posts++;
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<form method="post" action="/submit"><input name="q" value="x"><button id="go" type="submit">Go</button></form>');
      });
      server.listen(0, '127.0.0.1');
      await new Promise((resolve) => server.once('listening', resolve));
      url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    });

    afterAll(async () => {
      await new Promise((resolve) => server.close(resolve));
    });

    it('the network is read-only: a same-origin form POST never reaches the server', async () => {
      const guard = createRunGuard(url, policy);
      expect(guard.readOnlyNetwork).toBe(true);
      await runTestCase('safety-e2e-post', testCase(url, [{ type: 'click', target: '#go' }]), 1, 1, 'library', guard);
      expect(posts).toBe(0);
      expect(guard.report().violations.some((v) => v.kind === 'blocked_request' && v.detail.includes('read-only network'))).toBe(true);
    });
  });
});
