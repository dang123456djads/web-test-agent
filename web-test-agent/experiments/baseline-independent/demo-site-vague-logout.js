module.exports = {
  id: 'demo-site-vague-logout',
  specId: 'demo-site-vague/logout',
  title: 'Logout (vague): returns to login, clears inputs, resets counter on re-login',
  async run(page, h) {
    await page.getByLabel('Email').fill('admin@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await h.expectUrlContains(page, '#dashboard');

    await page.getByRole('button', { name: '+' }).click();
    await h.expectVisible(page.getByText('1', { exact: true }));

    await page.getByRole('button', { name: 'Đăng xuất' }).click();
    await h.expectVisible(page.getByRole('heading', { name: 'Demo Site – Login' }));
    h.expect(page.url().includes('#dashboard')).toBeFalsy();
    h.expect(await page.getByLabel('Email').inputValue()).toBe('');
    h.expect(await page.getByLabel('Password').inputValue()).toBe('');

    await page.getByLabel('Email').fill('admin@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await h.expectUrlContains(page, '#dashboard');
    await h.expectVisible(page.getByText('0', { exact: true }));
  },
};
