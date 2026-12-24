// ============================================================
// Screenshots of the README – web-test-agent / scripts/ui-shots-readme.ts
//   npm run web:build && npx ts-node scripts/ui-screenshots.ts readme
// One real run typed into the UI (library tests on the demo site, no LLM).
// ============================================================

import { Ctx, registerPhase } from './ui-screenshots';

registerPhase('readme', async (ctx: Ctx) => {
  const p = await ctx.page(1280, 'light');
  await p.goto(`${ctx.base}/#home`);
  await p.locator('.signal--online').waitFor({ timeout: 30_000 });
  await ctx.shot(p, 'readme-home');

  await p.getByRole('tab', { name: 'Kết quả' }).click();
  await p.waitForTimeout(800);
  await ctx.shot(p, 'readme-results');

  await p.getByRole('tab', { name: 'Kiểm thử' }).click();
  await p.getByRole('button', { name: 'Chỉ thư viện' }).click();
  await p.getByPlaceholder(/Ví dụ/).first().fill('Đăng nhập sai mật khẩu');
  await p.getByRole('button', { name: 'Chạy kiểm thử' }).click();
  await p.getByRole('heading', { name: 'Báo cáo chi tiết' }).waitFor({ timeout: 90_000 });
  await p.evaluate(() => {
    document.querySelector('.run-main')?.scrollIntoView();
    window.scrollBy(0, -130);
  });
  await p.waitForTimeout(500);
  await ctx.shot(p, 'readme-run');
  await p.close();
});
