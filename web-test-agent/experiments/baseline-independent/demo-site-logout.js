module.exports = {
  id: 'demo-site-logout',
  specId: 'demo-site/logout',
  title: 'Logout: returns to login, clears inputs, allows re-login, resets counter',
  async run(page, h) {
    const login = async () => {
      await page.getByLabel('Email').fill('admin@example.com');
      await page.getByLabel('Password').fill('password123');
      await page.getByRole('button', { name: 'Đăng nhập' }).click();
      await h.expectUrlContains(page, '#dashboard');
      await h.expectVisible(page.getByRole('heading', { name: 'Xin chào, Admin!' }));
    };

    // 1. Logout returns to login screen
    await login();
    await page.getByRole('button', { name: 'Đăng xuất' }).click();
    await h.expectVisible(page.getByRole('heading', { name: 'Demo Site – Login' }));
    await h.expectVisible(page.getByText('Trang hiện tại: login', { exact: true }));
    h.expect(page.url().includes('#dashboard')).toBeFalsy();

    // 2. Email and Password inputs are empty after logout
    h.expect(await page.getByLabel('Email').inputValue()).toBe('');
    h.expect(await page.getByLabel('Password').inputValue()).toBe('');

    // 3. Re-login after logout succeeds
    await login();

    // 4. Increment counter, logout, login again -> counter is reset to 0
    await page.getByRole('button', { name: '+' }).click();
    await page.getByRole('button', { name: '+' }).click();
    await h.expectVisible(page.getByText('2', { exact: true }));
    await page.getByRole('button', { name: 'Đăng xuất' }).click();
    await h.expectVisible(page.getByRole('heading', { name: 'Demo Site – Login' }));
    await login();
    await h.expectVisible(page.getByText('0', { exact: true }));
  },
};
