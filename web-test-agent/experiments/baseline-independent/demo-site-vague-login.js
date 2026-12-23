module.exports = {
  id: 'demo-site-vague-login',
  specId: 'demo-site-vague/login',
  title: 'Login (vague): empty submit, invalid credentials, valid login',
  async run(page, h) {
    // Empty submit stays on login and shows validation message
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await h.expectVisible(page.getByRole('heading', { name: 'Demo Site – Login' }));
    h.expect(page.url().includes('#dashboard')).toBeFalsy();
    await h.expectVisible(page.getByRole('alert'));

    // Wrong credentials stay on login and show error message
    await page.getByLabel('Email').fill('wrong@example.com');
    await page.getByLabel('Password').fill('wrongpass');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await h.expectVisible(page.getByRole('heading', { name: 'Demo Site – Login' }));
    h.expect(page.url().includes('#dashboard')).toBeFalsy();
    await h.expectVisible(page.getByText('Email hoặc mật khẩu không đúng.'));

    // Valid credentials log in to dashboard
    await page.getByLabel('Email').fill('admin@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await h.expectUrlContains(page, '#dashboard');
    await h.expectVisible(page.getByRole('heading', { name: 'Xin chào, Admin!' }));
  },
};
