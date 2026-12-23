module.exports = {
  id: 'demo-site-role-selection',
  specId: 'demo-site/role-selection',
  title: 'Role selection: initial empty, Admin/Tester/Viewer, switch role, persists across navigation',
  async run(page, h) {
    await page.getByLabel('Email').fill('admin@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await h.expectVisible(page.getByRole('heading', { name: 'Xin chào, Admin!' }));

    const roleSelect = page.getByLabel('Chọn vai trò');

    // 1. No role message before selecting
    await h.expectHidden(page.getByText(/Đã chọn vai trò:/));

    // 2. Select Admin
    await roleSelect.selectOption({ label: 'Admin' });
    await h.expectVisible(page.getByText('Đã chọn vai trò: admin', { exact: true }));

    // 3. Select Tester
    await roleSelect.selectOption({ label: 'Tester' });
    await h.expectVisible(page.getByText('Đã chọn vai trò: tester', { exact: true }));

    // 4. Select Viewer
    await roleSelect.selectOption({ label: 'Viewer' });
    await h.expectVisible(page.getByText('Đã chọn vai trò: viewer', { exact: true }));

    // 5. Select Admin then change to Viewer
    await roleSelect.selectOption({ label: 'Admin' });
    await h.expectVisible(page.getByText('Đã chọn vai trò: admin', { exact: true }));
    await roleSelect.selectOption({ label: 'Viewer' });
    await h.expectVisible(page.getByText('Đã chọn vai trò: viewer', { exact: true }));

    // 6. Select Tester, open About, return to Dashboard -> still shows tester
    await roleSelect.selectOption({ label: 'Tester' });
    await h.expectVisible(page.getByText('Đã chọn vai trò: tester', { exact: true }));
    await page.getByRole('link', { name: 'About' }).click();
    await h.expectVisible(page.getByRole('heading', { name: 'Về chúng tôi' }));
    await page.getByRole('button', { name: 'Quay lại Dashboard' }).click();
    await h.expectVisible(page.getByText('Đã chọn vai trò: tester', { exact: true }));
  },
};
