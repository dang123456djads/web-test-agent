module.exports = {
  id: 'demo-site-counter',
  specId: 'demo-site/counter',
  title: 'Counter: initial 0, increment, decrement, negative, persists across navigation',
  async run(page, h) {
    const freshLogin = async () => {
      await page.goto('about:blank');
      await page.goto(h.startUrl);
      await page.getByLabel('Email').fill('admin@example.com');
      await page.getByLabel('Password').fill('password123');
      await page.getByRole('button', { name: 'Đăng nhập' }).click();
      await h.expectVisible(page.getByRole('heading', { name: 'Xin chào, Admin!' }));
    };

    // 1. Initial value is 0
    await freshLogin();
    await h.expectVisible(page.getByText('0', { exact: true }));

    // 2. Click + once from 0 -> 1
    await page.getByRole('button', { name: '+' }).click();
    await h.expectVisible(page.getByText('1', { exact: true }));

    // 3. Click + three times from 0 -> 3
    await freshLogin();
    await page.getByRole('button', { name: '+' }).click();
    await page.getByRole('button', { name: '+' }).click();
    await page.getByRole('button', { name: '+' }).click();
    await h.expectVisible(page.getByText('3', { exact: true }));

    // 4. From 3, click − once -> 2
    await page.getByRole('button', { name: '−' }).click();
    await h.expectVisible(page.getByText('2', { exact: true }));

    // 5. Click − once from 0 -> -1
    await freshLogin();
    await page.getByRole('button', { name: '−' }).click();
    await h.expectVisible(page.getByText('-1', { exact: true }));

    // 6. Click + twice, navigate to About and back -> still 2
    await freshLogin();
    await page.getByRole('button', { name: '+' }).click();
    await page.getByRole('button', { name: '+' }).click();
    await h.expectVisible(page.getByText('2', { exact: true }));
    await page.getByRole('link', { name: 'About' }).click();
    await h.expectVisible(page.getByRole('heading', { name: 'Về chúng tôi' }));
    await page.getByRole('button', { name: 'Quay lại Dashboard' }).click();
    await h.expectVisible(page.getByText('2', { exact: true }));
  },
};
