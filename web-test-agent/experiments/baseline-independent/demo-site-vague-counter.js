module.exports = {
  id: 'demo-site-vague-counter',
  specId: 'demo-site-vague/counter',
  title: 'Counter (vague): initial value, increment, decrement, negative value',
  async run(page, h) {
    await page.getByLabel('Email').fill('admin@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await h.expectVisible(page.getByRole('heading', { name: 'Xin chào, Admin!' }));

    await h.expectVisible(page.getByText('0', { exact: true }));

    await page.getByRole('button', { name: '+' }).click();
    await page.getByRole('button', { name: '+' }).click();
    await h.expectVisible(page.getByText('2', { exact: true }));

    await page.getByRole('button', { name: '−' }).click();
    await h.expectVisible(page.getByText('1', { exact: true }));

    await page.getByRole('button', { name: '−' }).click();
    await page.getByRole('button', { name: '−' }).click();
    await h.expectVisible(page.getByText('-1', { exact: true }));
  },
};
