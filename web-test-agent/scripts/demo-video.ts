/* eslint-disable no-console */
// ============================================================
// Backup video of the live demo – web-test-agent / scripts/demo-video.ts
//   npm run demo:video [-- <output.mp4>]        (needs ffmpeg on PATH)
//   npm run demo:check      same clicks and checks, no pauses and no video (about 1 minute)
// Follows docs/DEMO.md in the real dashboard: every run on screen is a real
// run made while recording, except the AI run, which was recorded earlier
// and is named as such on screen. No LLM call. Nothing is sped up or cut.
// The script fails when a run does not end as docs/DEMO.md says.
// ============================================================

import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import { chromium, Locator, Page } from 'playwright';
import { addRecordedAiRun, useDemoFolders } from '../src/server/demo-show';

const ROOT = path.resolve(__dirname, '..');
const CHECK_ONLY = process.argv.includes('--check');
const OUT = path.resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) ?? path.join(ROOT, 'tmp', 'demo-video', 'demo-du-phong.mp4'));
const WORK = path.join(path.dirname(OUT), 'frames');
/** Figures and model name of the results page: captions never carry numbers of their own */
const { rq1, rq2, rq3 } = JSON.parse(fs.readFileSync(path.join(ROOT, 'web', 'src', 'data', 'research.json'), 'utf8'));
const AI = (rq1.models as string[]).map((m) => (m.startsWith('claude') ? 'Claude' : m.startsWith('gemini') ? 'Gemini' : m)).join(', ');
const sum = (key: 'valid' | 'total'): number => (rq1.sets as Record<string, number>[]).reduce((n, s) => n + s[key]!, 0);
const SIZE = { width: 1920, height: 1080 };
const CAPTION_HEIGHT = 120;

/** Caption bar under the page and a visible mouse pointer; both live in the page only while recording */
function decorate({ captionHeight }: { captionHeight: number }): void {
  const add = (): void => {
    const style = document.createElement('style');
    style.textContent = `
      body { padding-bottom: ${captionHeight}px; }
      #v-caption { position: fixed; inset: auto 0 0 0; height: ${captionHeight}px; z-index: 99998; display: flex; align-items: center; justify-content: center;
        padding: 0 80px; background: #0b1428; color: #fff; font: 600 32px/1.3 "Segoe UI", sans-serif; text-align: center; }
      #v-pointer { position: fixed; left: 0; top: 0; z-index: 99999; pointer-events: none; transform: translate(960px, 540px); transition: transform .7s ease; }
      #v-pointer.down svg { transform: scale(.8); }
      #v-card { position: fixed; inset: 0; z-index: 99997; display: grid; place-content: center; gap: 24px; padding: 0 160px; background: #152547; color: #fff; text-align: center; font-family: "Segoe UI", sans-serif; }
      #v-card h1 { margin: 0; font-size: 64px; line-height: 1.25; color: #fff; text-wrap: balance; }
      #v-image { position: fixed; inset: 0 0 ${captionHeight}px; z-index: 99997; display: grid; place-items: center; background: rgba(11, 20, 40, .82); }
      #v-image img { height: 860px; border: 3px solid #fff; border-radius: 12px; } #v-card p { margin: 0; font-size: 34px; line-height: 1.5; }`;
    document.head.append(style);
    const caption = document.createElement('div');
    caption.id = 'v-caption';
    const pointer = document.createElement('div');
    pointer.id = 'v-pointer';
    pointer.innerHTML = '<svg width="36" height="36" viewBox="0 0 24 24"><path d="M4 2l15 11-7 1-4 7z" fill="#fff" stroke="#111" stroke-width="1.6"/></svg>';
    document.body.append(caption, pointer);
    document.addEventListener('mousemove', (e) => (pointer.style.transform = `translate(${e.clientX - 5}px, ${e.clientY - 3}px)`));
    document.addEventListener('mousedown', () => pointer.classList.add('down'));
    document.addEventListener('mouseup', () => setTimeout(() => pointer.classList.remove('down'), 200));
  };
  if (document.body) add();
  else document.addEventListener('DOMContentLoaded', add);
}

class Director {
  constructor(private readonly page: Page) {}

  async say(text: string, seconds?: number): Promise<void> {
    await this.page.evaluate((t) => (document.getElementById('v-caption')!.textContent = t), text);
    // Reading time: about 13 characters a second, at least 3.5 s
    await this.hold(seconds ?? Math.max(3.5, text.length / 13));
  }
  hold(seconds: number): Promise<void> {
    return this.page.waitForTimeout(seconds * (CHECK_ONLY ? 50 : 1000));
  }
  async card(title: string, lines: string[], seconds: number): Promise<void> {
    await this.page.evaluate(
      ({ title, lines }) => {
        const card = document.createElement('div');
        card.id = 'v-card';
        const h = document.createElement('h1');
        h.textContent = title;
        card.append(h, ...lines.map((l) => Object.assign(document.createElement('p'), { textContent: l })));
        document.body.append(card);
      },
      { title, lines }
    );
    await this.hold(seconds);
    await this.page.evaluate(() => document.getElementById('v-card')!.remove());
  }
  /** Enlarges a screenshot of the report; the viewer sees the same file the report links to */
  async enlarge(image: Locator, text: string): Promise<void> {
    await image.evaluate(async (el) => {
      const box = document.createElement('div');
      box.id = 'v-image';
      const img = new Image();
      img.src = (el as HTMLImageElement).src;
      await img.decode();
      box.append(img);
      document.body.append(box);
    });
    await this.say(text);
    await this.page.evaluate(() => document.getElementById('v-image')!.remove());
  }
  /** Scrolls so that the element sits `top` px under the top of the window */
  async show(target: Locator, top = 140): Promise<void> {
    await target.evaluate((el, t) => window.scrollBy({ top: el.getBoundingClientRect().top - t, behavior: 'smooth' }), top);
    await this.hold(1);
  }
  async click(target: Locator): Promise<void> {
    const seen = await target.evaluate((el, h) => {
      const r = el.getBoundingClientRect();
      return r.top > 80 && r.bottom < window.innerHeight - h;
    }, CAPTION_HEIGHT);
    if (!seen) await this.show(target, 300);
    const box = await target.boundingBox();
    if (!box) throw new Error(`Not on screen: ${target}`);
    await this.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await this.hold(0.9);
    await target.click();
    await this.hold(0.6);
  }
}

/** One run typed into the form; checks that it ends with the expected numbers */
async function run(d: Director, page: Page, version: string, command: string, expected: { passed: number; failed: number }, whileRunning: string): Promise<void> {
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  await d.click(page.getByRole('button', { name: version, exact: true }));
  const box = page.locator('#command-input');
  await d.click(box);
  await box.fill('');
  await box.pressSequentially(command, { delay: 60 });
  await d.hold(1);
  await d.click(page.getByRole('button', { name: 'Chạy kiểm thử' }));
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  await d.say(whileRunning, 0);
  await page.locator('.rd-cards').waitFor({ timeout: 90_000 });
  const count = async (kind: string): Promise<number> => Number(await page.locator(`.rd-card--${kind} b`).innerText());
  const got = { passed: await count('pass'), failed: await count('fail') };
  if (got.passed !== expected.passed || got.failed !== expected.failed) {
    throw new Error(`"${command}" on "${version}": expected ${JSON.stringify(expected)}, got ${JSON.stringify(got)}`);
  }
  await d.hold(1.5);
}

async function scenes(page: Page, d: Director): Promise<void> {
  await d.card('Nghiên cứu và xây dựng AI Agent hỗ trợ kiểm thử ứng dụng Web', ['Video dự phòng cho phần trình diễn', 'Quay trực tiếp từ phần mềm, không tua nhanh, không cắt ghép'], 6);

  // 1. What it is
  await d.say('Người dùng nhập một yêu cầu bằng tiếng Việt. Agent tự kiểm thử trang web và báo lại lỗi.');
  await d.say('Agent làm việc qua bảy bước, từ quan sát trang đến viết báo cáo.');

  // 2. The correct site passes
  await d.click(page.getByRole('tab', { name: 'Kiểm thử' }));
  await d.click(page.getByRole('button', { name: 'Chỉ thư viện' }));
  await d.say('Trước hết, kiểm thử chức năng đăng nhập sai trên trang mẫu đang chạy đúng.');
  await run(d, page, 'Bản gốc', 'Đăng nhập sai', { passed: 5, failed: 0 }, 'Agent chạy từng kịch bản trên trình duyệt thật.');
  await d.say('Trang đúng: cả 5 kịch bản đều đạt.');

  // 3. A seeded defect is found
  await d.say('Bây giờ dùng bản trang bị cài lỗi: sai mật khẩu vẫn đăng nhập được.');
  await run(d, page, 'Có lỗi: không kiểm tra mật khẩu', 'Đăng nhập sai', { passed: 3, failed: 2 }, 'Cùng một lệnh như lúc nãy, chỉ khác bản của trang.');
  await d.say('Agent báo lỗi ở 2 kịch bản: đúng hai trường hợp nhập sai mật khẩu.');
  const failed = page.locator('.rd-test--FAIL').first();
  await d.show(failed);
  await d.say('Mỗi lỗi có lý do: đáng lẽ phải hiện thông báo lỗi, nhưng thông báo không xuất hiện.');
  await d.show(failed.locator('.rd-final'), 200);
  await d.enlarge(failed.locator('.rd-final img'), 'Ảnh chụp trong báo cáo: trang báo đăng nhập thành công dù mật khẩu sai.');

  // 4. The interface changed, the site is still right
  await d.show(page.locator('#panel-run'));
  await d.say('Tình huống khác: trang vẫn đúng, nhưng mã của nút Đăng nhập đã bị đổi.');
  await run(d, page, 'Giao diện đổi: nút Đăng nhập', 'Đăng nhập thành công', { passed: 2, failed: 0 }, 'Agent chờ nút cũ khoảng 15 giây. Không thấy thì tự tìm lại nút theo luật, không cần AI.');
  await d.say('Kịch bản vẫn đạt, không phải sửa tay.');
  const healed = page.locator('.rd-test', { has: page.locator('.rd-heal-tag') }).first();
  if (!(await healed.evaluate((el) => (el as HTMLDetailsElement).open))) await d.click(healed.locator('summary').first());
  await d.show(healed.locator('.rd-heal-tag').first(), 420);
  await d.say('Báo cáo ghi rõ đã đổi từ nút nào sang nút nào, để người dùng kiểm tra lại.');

  // 5. Tests written by the AI, from the recorded run
  await d.click(page.getByRole('tab', { name: 'Lịch sử' }));
  await d.say('Phần AI viết kịch bản: đây là một lượt chạy thật đã ghi từ trước, không gọi AI lúc quay video.');
  await d.click(page.locator('tr', { hasText: 'ngay sau khi đăng nhập' }).getByRole('button', { name: 'Xem chi tiết' }));
  await page.locator('.run-details .rd-test').first().waitFor();
  await d.say('Từ một câu mô tả bộ đếm, Claude viết 4 kịch bản. Cả 4 chạy đạt trên trang mẫu.');
  const written = page.locator('.run-details .rd-test').last();
  await d.show(written);
  if (!(await written.evaluate((el) => (el as HTMLDetailsElement).open))) await d.click(written.locator('summary').first());
  await d.show(written);
  await d.say('Mỗi kịch bản có các bước thao tác và kết quả mong đợi do người dùng nêu trong yêu cầu.');

  // 6. Results
  await d.click(page.getByRole('tab', { name: 'Kết quả' }));
  await d.say(`Kết quả RQ1: ${sum('valid')} trên ${sum('total')} kịch bản do ${AI} viết chạy đạt trên trang không có lỗi.`);
  await d.click(page.getByRole('tab', { name: /RQ2/ }).or(page.getByRole('button', { name: /RQ2/ })).first());
  await d.say(`Kết quả RQ2: trong ${rq2.cases.length} thay đổi giao diện, dùng luật cứu được ${rq2.totals.heuristic}, thêm AI cứu được ${rq2.totals.llm}.`);
  await d.click(page.getByRole('tab', { name: /RQ3/ }).or(page.getByRole('button', { name: /RQ3/ })).first());
  await d.say(`Kết quả RQ3: trong ${rq3.defects.length} lỗi cài sẵn, agent tìm được ${rq3.sets.detailed.detected} với yêu cầu chi tiết và ${rq3.sets.vague.detected} với yêu cầu mơ hồ.`);
  await d.say('');
  await d.card('Phạm vi của kết luận', ['Đo trên một ứng dụng mẫu, với lỗi và thay đổi do tác giả thiết kế.', 'Kết quả mô tả dữ liệu đã đo, chưa suy rộng cho mọi trang web.'], 7);
}

/** Frames arrive only when the picture changes: each one is held until the next */
function encode(frames: { file: string; at: number }[], endedAt: number): void {
  const seconds = endedAt - frames[0]!.at;
  const list = frames.map((f, i) => `file '${path.basename(f.file)}'\nduration ${Math.max(0.001, (frames[i + 1]?.at ?? endedAt) - f.at).toFixed(4)}`);
  list.push(`file '${path.basename(frames[frames.length - 1]!.file)}'`);
  fs.writeFileSync(path.join(WORK, 'list.txt'), list.join('\n'));
  // H.264 yuv420p + faststart: plays in PowerPoint and Windows Media Player
  const res = spawnSync(
    'ffmpeg',
    ['-y', '-loglevel', 'error', '-f', 'concat', '-i', path.join(WORK, 'list.txt'), '-t', seconds.toFixed(2), '-vf', `fps=30,scale=${SIZE.width}:${SIZE.height}:in_range=pc:out_range=tv,format=yuv420p`,
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', OUT],
    { stdio: 'inherit' }
  );
  if (res.status !== 0) throw new Error('ffmpeg failed (is it installed and on PATH?)');
}

async function main(): Promise<void> {
  process.chdir(ROOT);
  if (!CHECK_ONLY && spawnSync('ffmpeg', ['-version']).status !== 0) throw new Error('ffmpeg is not on PATH');
  useDemoFolders(path.join(ROOT, 'tmp', 'demo-video', 'data'));
  await addRecordedAiRun();
  fs.rmSync(WORK, { recursive: true, force: true });
  fs.mkdirSync(WORK, { recursive: true });

  const { app } = await import('../src/server/app');
  const server: Server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: SIZE, colorScheme: 'light' });
    await context.addInitScript(decorate, { captionHeight: CAPTION_HEIGHT });
    const page = await context.newPage();
    await page.goto(`http://localhost:${(server.address() as AddressInfo).port}/`);
    await page.locator('.signal--online').waitFor({ timeout: 30_000 });
    // Larger type of "Trình chiếu", without its full-screen request
    await page.evaluate(() => document.documentElement.toggleAttribute('data-present', true));

    if (CHECK_ONLY) {
      await scenes(page, new Director(page));
      console.log('\nDemo OK: mọi cảnh chạy đúng như docs/DEMO.md.');
      return;
    }

    const frames: { file: string; at: number }[] = [];
    await page.screencast.start({
      size: SIZE,
      quality: 95,
      onFrame: ({ data, timestamp }) => {
        const file = path.join(WORK, `f${String(frames.length).padStart(6, '0')}.jpg`);
        fs.writeFileSync(file, data);
        frames.push({ file, at: timestamp / 1000 });
      },
    });
    const started = Date.now();
    await scenes(page, new Director(page));
    await page.screencast.stop();
    const seconds = (Date.now() - started) / 1000;
    if (!frames.length) throw new Error('No frame was captured');
    console.log(`${frames.length} frames over ${seconds.toFixed(1)} s (timestamps: ${(frames[frames.length - 1]!.at - frames[0]!.at).toFixed(1)} s)`);
    encode(frames, frames[0]!.at + seconds);
    fs.rmSync(WORK, { recursive: true, force: true });
    console.log(`saved ${OUT} (${(fs.statSync(OUT).size / 1e6).toFixed(1)} MB)`);
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
    (await import('../src/db/db')).closeDb();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
