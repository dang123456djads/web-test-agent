// ============================================================
// UI screenshots, phase "complete" – scripts/ui-shots-complete.ts
//   npm run web:build && npx ts-node scripts/ui-screenshots.ts complete
// Review screen of "Tự sinh (heuristic)" on the booking fixture
// (tests/fixtures/booking-app, local HTTP): the success-path case is not
// runnable until the user types the data and the expected outcome; then it
// is selected and "Lưu & chạy" runs it. No LLM, temp DB, temp records.
// ============================================================

import * as path from 'path';
import { registerPhase, Ctx } from './ui-screenshots';
import { serveFolder } from '../tests/helpers/static-server';

const ROOT = path.resolve(__dirname, '..');

registerPhase('complete', async (ctx: Ctx) => {
  const site = await serveFolder(path.join(ROOT, 'tests', 'fixtures'));
  try {
    const p = await ctx.page(1280, 'light');
    await p.goto(ctx.base + '/');
    await p.locator('#url-input').fill(`${site.base}/booking-app/index.html`);
    await p.getByRole('button', { name: 'Tự sinh (heuristic, không cần AI)' }).click();
    console.log(`command field visible in heuristic mode: ${await p.locator('#command-input').count()}`);
    console.log(`note: ${await p.locator('#command-hidden-note').innerText()}`);
    await p.getByRole('button', { name: 'SINH TEST', exact: true }).click();
    await p.locator('.gen-case, .gen-case--off').first().waitFor({ timeout: 120_000 });
    const item = p.locator('li', { has: p.getByText('Điền dữ liệu hợp lệ rồi gửi') }).first();
    console.log(`before: checkbox disabled = ${await item.locator('input[type=checkbox]').isDisabled()}`);
    await item.getByText('Bổ sung dữ liệu để chạy ca này').click();
    await ctx.shot(p, 'generate-complete-form', { element: '.new-run-panel' });

    // 1. Only the expected outcome: refused, the missing fields are named
    await item.getByLabel('Phần tử (CSS selector, ví dụ #ket-qua)').fill('#booking-result');
    await item.getByLabel('Nội dung mong đợi').fill('Đã đặt Phòng B cho Nguyễn An (3 người)');
    await item.getByRole('button', { name: 'Áp dụng và kiểm tra lại' }).click();
    console.log(`refused: ${await item.locator('[role=alert]').innerText()}`);

    // 2. The user's values (one suggestion accepted explicitly), then apply
    await item.getByLabel('Giá trị cho Nhập "Họ tên"').fill('Nguyễn An');
    await item.getByLabel('Giá trị cho Nhập "Số người"').fill('3');
    await item.getByLabel('Giá trị cho Chọn "Phòng"').fill('b');
    await item.getByRole('button', { name: 'Áp dụng và kiểm tra lại' }).click();
    const done = p.locator('li', { has: p.getByText('Đã bổ sung dữ liệu và kết quả mong đợi của bạn') }).first();
    await done.waitFor();
    console.log(`after: checkbox disabled = ${await done.locator('input[type=checkbox]').isDisabled()}, checked = ${await done.locator('input[type=checkbox]').isChecked()}`);
    await ctx.shot(p, 'generate-complete-done', { element: '.new-run-panel' });

    // 3. Only the completed case selected -> Save & Run
    const checked = p.locator('.gen-cases input[type=checkbox]:checked');
    while ((await checked.count()) > 0) await checked.first().uncheck();
    await done.locator('input[type=checkbox]').check();
    await p.getByRole('button', { name: /Lưu & chạy \(1\)/ }).click();
    await p.locator('.run-details').waitFor({ timeout: 180_000 });
    await p.getByText(/^(ĐẠT|PASS)$/).first().waitFor({ timeout: 180_000 }).catch(() => {});
    await ctx.shot(p, 'generate-complete-run', { element: '.main-layout' });
    console.log(`run details: ${(await p.locator('.run-details').innerText()).split('\n').slice(0, 12).join(' | ')}`);
    await p.close();
  } finally {
    await site.close();
  }
});
