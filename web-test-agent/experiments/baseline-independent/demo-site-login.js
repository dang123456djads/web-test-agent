module.exports = {
  id: 'demo-site-login',
  specId: 'demo-site/login',
  title: 'Login: valid click/Enter, wrong email/password, empty fields',
  async run(page, h) {
    const reset = async () => {
      await page.goto('about:blank');
      await page.goto(h.startUrl);
      await h.expectVisible(page.getByRole('heading', { name: 'Demo Site – Login' }));
    };

    // 1. Valid login via button click
    await page.getByLabel('Email').fill('admin@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await h.expectUrlContains(page, '#dashboard');
    await h.expectVisible(page.getByRole('heading', { name: 'Xin chào, Admin!' }));
    await h.expectVisible(page.getByText('Bạn đã đăng nhập thành công.'));

    // 2. Valid login via Enter key on password field
    await reset();
    await page.getByLabel('Email').fill('admin@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByLabel('Password').press('Enter');
    await h.expectUrlContains(page, '#dashboard');
    await h.expectVisible(page.getByRole('heading', { name: 'Xin chào, Admin!' }));

    // 3. Wrong password
    await reset();
    await page.getByLabel('Email').fill('admin@example.com');
    await page.getByLabel('Password').fill('wrongpass');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await h.expectVisible(page.getByRole('heading', { name: 'Demo Site – Login' }));
    h.expect(page.url().includes('#dashboard')).toBeFalsy();
    await h.expectVisible(page.getByText('Email hoặc mật khẩu không đúng.'));

    // 4. Wrong email
    await reset();
    await page.getByLabel('Email').fill('wrong@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await h.expectVisible(page.getByRole('heading', { name: 'Demo Site – Login' }));
    h.expect(page.url().includes('#dashboard')).toBeFalsy();
    await h.expectVisible(page.getByText('Email hoặc mật khẩu không đúng.'));

    // 5. Both fields empty
    await reset();
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await h.expectVisible(page.getByRole('heading', { name: 'Demo Site – Login' }));
    h.expect(page.url().includes('#dashboard')).toBeFalsy();
    await h.expectVisible(page.getByText('Vui lòng nhập đầy đủ email và mật khẩu.'));

    // 6. Password empty
    await reset();
    await page.getByLabel('Email').fill('admin@example.com');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await h.expectVisible(page.getByRole('heading', { name: 'Demo Site – Login' }));
    h.expect(page.url().includes('#dashboard')).toBeFalsy();
    await h.expectVisible(page.getByText('Vui lòng nhập đầy đủ email và mật khẩu.'));

    // 7. Email empty
    await reset();
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await h.expectVisible(page.getByRole('heading', { name: 'Demo Site – Login' }));
    h.expect(page.url().includes('#dashboard')).toBeFalsy();
    await h.expectVisible(page.getByText('Vui lòng nhập đầy đủ email và mật khẩu.'));
  },
};
