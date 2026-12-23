module.exports = {
  id: 'demo-site-vague-role-selection',
  specId: 'demo-site-vague/role-selection',
  title: 'Role selection (vague): initial state and switching roles',
  async run(page, h) {
    await page.getByLabel('Email').fill('admin@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: 'Đăng nhập' }).click();
    await h.expectVisible(page.getByRole('heading', { name: 'Xin chào, Admin!' }));

    const roleSelect = page.getByLabel('Chọn vai trò');
    await h.expectHidden(page.getByText(/Đã chọn vai trò:/));

    await roleSelect.selectOption({ label: 'Admin' });
    await h.expectVisible(page.getByText('Đã chọn vai trò: admin', { exact: true }));

    await roleSelect.selectOption({ label: 'Tester' });
    await h.expectVisible(page.getByText('Đã chọn vai trò: tester', { exact: true }));

    await roleSelect.selectOption({ label: 'Viewer' });
    await h.expectVisible(page.getByText('Đã chọn vai trò: viewer', { exact: true }));
  },
};
