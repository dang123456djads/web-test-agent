import 'dotenv/config';
import { spawn, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { PROJECT_ROOT } from '../experiment/project-paths';
import { addRecordedAiRun, useDemoFolders } from './demo-show';

// ============================================================
// One-command start – web-test-agent / src/server/start.ts
//   npm start [-- --no-open]      (or start.cmd at the repo root)
//   npm run demo                  the same on port 3002 with the data of the live demo (demo-show.ts)
// Builds the UI, then serves UI and API from one process on one port,
// reachable from this computer only, and opens the browser.
// Development with hot reload stays `npm run dashboard` + `npm run web`.
// ============================================================

const HOST = '127.0.0.1';

/** What is not installed yet, as the commands that install it (empty = ready) */
export function missingSetup(root: string, chromiumPath: string): string[] {
  const has = (...p: string[]): boolean => fs.existsSync(path.join(root, ...p));
  const missing: string[] = [];
  if (!has('web', 'node_modules', 'vite', 'bin', 'vite.js')) missing.push('npm ci --prefix web');
  if (!fs.existsSync(chromiumPath)) missing.push('npx playwright install chromium');
  return missing;
}

export type PortState = 'free' | 'ours' | 'other';

/** Who answers on the port: nobody, this dashboard (already started), or another program */
export async function portState(port: number, timeoutMs = 2000): Promise<PortState> {
  try {
    const res = await fetch(`http://${HOST}:${port}/api/llm`, { signal: AbortSignal.timeout(timeoutMs) });
    const body = (await res.json().catch(() => null)) as { options?: unknown } | null;
    return res.ok && Array.isArray(body?.options) ? 'ours' : 'other';
  } catch (err) {
    const code = (err as { cause?: { code?: string } }).cause?.code;
    return code === 'ECONNREFUSED' ? 'free' : 'other';
  }
}

function buildUi(root: string): void {
  const web = path.join(root, 'web');
  const res = spawnSync(process.execPath, [path.join(web, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'warn'], {
    cwd: web,
    stdio: 'inherit',
  });
  if (res.status !== 0) throw new Error('Không build được giao diện. Xem lỗi phía trên.');
}

function openBrowser(url: string): void {
  const [cmd, args] =
    process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  const child = spawn(cmd as string, args as string[], { stdio: 'ignore', detached: true });
  child.on('error', () => console.log(`Không tự mở được trình duyệt. Hãy mở: ${url}`));
  child.unref();
}

async function main(): Promise<void> {
  // The database, reports and generated records are resolved from the working directory
  process.chdir(PROJECT_ROOT);
  const demo = process.argv.includes('--demo');
  const port = process.env['PORT'] ? parseInt(process.env['PORT'], 10) : demo ? 3002 : 3001;
  const url = `http://localhost:${port}`;
  const open = !process.argv.includes('--no-open');

  const { chromium } = await import('playwright');
  const missing = missingSetup(PROJECT_ROOT, chromium.executablePath());
  if (missing.length) {
    throw new Error(`Chưa cài đủ. Trong thư mục web-test-agent, chạy:\n${missing.map((c) => `  ${c}`).join('\n')}`);
  }

  const state = await portState(port);
  if (state === 'other') {
    throw new Error(`Cổng ${port} đang được chương trình khác dùng. Tắt chương trình đó, hoặc đặt biến môi trường PORT thành số khác.`);
  }

  console.log('Đang chuẩn bị giao diện…');
  buildUi(PROJECT_ROOT);

  if (state === 'ours') {
    console.log(`Web Test Agent đang chạy sẵn tại ${url}`);
    if (open) openBrowser(url);
    return;
  }

  if (demo) {
    useDemoFolders();
    await addRecordedAiRun();
  }
  const { app } = await import('./app');
  const server = app.listen(port, HOST);
  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  console.log(`\nWeb Test Agent đang chạy tại ${url}\nNhấn Ctrl+C để dừng.\n`);
  if (open) openBrowser(url);
}

if (require.main === module) {
  main().catch((err: unknown) => {
    console.error(`\n${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}
