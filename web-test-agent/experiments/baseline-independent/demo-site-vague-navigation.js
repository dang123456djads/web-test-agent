module.exports = {
  id: 'demo-site-vague-navigation',
  specId: 'demo-site-vague/navigation',
  title: 'Navigation (vague): About, Settings, Profile and back',
  async run(page, h) {
    await page.getByLabel('Email').fill('admin@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await h.expectVisible(page.getByRole('heading', { name: 'Xin chào, Admin!' }));

    await page.getByRole('link', { name: 'About' }).click();
    await h.expectUrlContains(page, '#about');
    await h.expectVisible(page.getByRole('heading', { name: 'Về chúng tôi' }));

    await page.getByRole('button', { name: 'Quay lại Dashboard' }).click();
    await h.expectUrlContains(page, '#dashboard');

    await page.getByRole('link', { name: 'Settings' }).click();
    await h.expectUrlContains(page, '#settings');
    await h.expectVisible(page.getByRole('heading', { name: 'Cài đặt hệ thống' }));

    await page.getByRole('link', { name: 'Xem thông tin Profile' }).click();
    await h.expectUrlContains(page, '#profile');
    await h.expectVisible(page.getByRole('heading', { name: 'Thông tin Profile' }));

    await page.getByRole('button', { name: 'Quay lại Settings' }).click();
    await h.expectUrlContains(page, '#settings');

    await page.getByRole('button', { name: 'Quay lại Dashboard' }).click();
    await h.expectUrlContains(page, '#dashboard');
  },
};
