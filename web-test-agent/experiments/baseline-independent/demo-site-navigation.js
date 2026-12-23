module.exports = {
  id: 'demo-site-navigation',
  specId: 'demo-site/navigation',
  title: 'Navigation: About, Settings, Profile and back buttons',
  async run(page, h) {
    await page.getByLabel('Email').fill('admin@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await h.expectVisible(page.getByRole('heading', { name: 'Xin chào, Admin!' }));

    // 1. Open About
    await page.getByRole('link', { name: 'About' }).click();
    await h.expectUrlContains(page, '#about');
    await h.expectVisible(page.getByRole('heading', { name: 'Về chúng tôi' }));
    await h.expectVisible(page.getByText('Hệ thống AI Agent hỗ trợ kiểm thử ứng dụng Web.'));
    await h.expectVisible(page.getByText('Trang hiện tại: about', { exact: true }));

    // 2. Back to Dashboard from About
    await page.getByRole('button', { name: 'Quay lại Dashboard' }).click();
    await h.expectUrlContains(page, '#dashboard');
    await h.expectVisible(page.getByText('Trang hiện tại: dashboard', { exact: true }));
    await h.expectHidden(page.getByRole('heading', { name: 'Về chúng tôi' }));

    // 3. Open Settings
    await page.getByRole('link', { name: 'Settings' }).click();
    await h.expectUrlContains(page, '#settings');
    await h.expectVisible(page.getByRole('heading', { name: 'Cài đặt hệ thống' }));
    await h.expectVisible(page.getByText('Trang hiện tại: settings', { exact: true }));

    // 4. Open Profile from Settings
    await page.getByRole('link', { name: 'Xem thông tin Profile' }).click();
    await h.expectUrlContains(page, '#profile');
    await h.expectVisible(page.getByRole('heading', { name: 'Thông tin Profile' }));
    await h.expectVisible(page.getByText('User: admin@example.com (Administrator)'));
    await h.expectVisible(page.getByText('Trang hiện tại: profile', { exact: true }));

    // 5. Back to Settings from Profile
    await page.getByRole('button', { name: 'Quay lại Settings' }).click();
    await h.expectUrlContains(page, '#settings');
    await h.expectVisible(page.getByRole('heading', { name: 'Cài đặt hệ thống' }));
    await h.expectVisible(page.getByText('Trang hiện tại: settings', { exact: true }));

    // 6. Back to Dashboard from Settings
    await page.getByRole('button', { name: 'Quay lại Dashboard' }).click();
    await h.expectUrlContains(page, '#dashboard');
    await h.expectVisible(page.getByText('Trang hiện tại: dashboard', { exact: true }));
    await h.expectHidden(page.getByRole('heading', { name: 'Cài đặt hệ thống' }));
  },
};
