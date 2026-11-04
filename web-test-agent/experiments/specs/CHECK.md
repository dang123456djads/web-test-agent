# Spec check against the clean demo-site

- Date: 2026-11-04T07:12:24.632Z
- HEAD: `0747cff30ef4531ddf5628d1f51a2c6c06e5dda8`
- Command: `npm run specs:check -- --md experiments/specs/CHECK.md`
- Build: demo-site/index.html with no defect applied (fresh page per case)
- Sets: demo-site-v1, demo-site-vague-v1 · result 79/79 checks PASS
- A spec without expected outcomes is only checked for its testData: the valid account logs in and the dashboard opens.

## demo-site-v1 (`experiments/specs/demo-site`)

- Spec files committed at HEAD
- Result: 64/64 checks PASS, 29 outcome(s) checked

| Spec | File | sha256 |
|---|---|---|
| counter | `counter.json` | `868c6fa3a46703415abc9c06a1b0594370c1bead62997e66620143e86c3f2195` |
| login | `login.json` | `962367e6724824e722fde5d71e66719ced04c3233dab56538f719b34a99072c5` |
| logout | `logout.json` | `009d44b8040bb52341e565934e70a93d3dbf94ecc1ec10b2d35030f3c1ac0e3a` |
| navigation | `navigation.json` | `d6e61e1ed6d5d2aaec0df71661eac8c41cc1db4363e6526dcd22ff9aae13f2ca` |
| role-selection | `role-selection.json` | `f058797bf161936595d10cac51f9ea6d8839e8445368769b8389ad62d303de0d` |

### counter

| # | Expected outcome | Result | Checks (observed) |
|---|---|---|---|
| 1 | Ngay sau khi đăng nhập, bộ đếm hiển thị 0 | PASS | ✓ #counter-value = "0" ("0") |
| 2 | Bấm + một lần từ 0 -> bộ đếm hiển thị 1 | PASS | ✓ #counter-value = "1" ("1") |
| 3 | Bấm + ba lần từ 0 -> bộ đếm hiển thị 3 | PASS | ✓ #counter-value = "3" ("3") |
| 4 | Bấm + ba lần rồi bấm − một lần -> bộ đếm hiển thị 2 | PASS | ✓ #counter-value = "2" ("2") |
| 5 | Bấm − một lần từ 0 -> bộ đếm hiển thị -1 | PASS | ✓ #counter-value = "-1" ("-1") |
| 6 | Bấm + hai lần, mở About rồi bấm Quay lại Dashboard -> bộ đếm vẫn hiển thị 2 | PASS | ✓ hash = #dashboard ("#dashboard")<br>✓ #counter-value = "2" ("2") |

### login

| # | Expected outcome | Result | Checks (observed) |
|---|---|---|---|
| 1 | Đăng nhập hợp lệ bằng nút Đăng nhập -> URL chứa #dashboard, hiển thị "Xin chào, Admin!" và "Bạn đã đăng nhập thành công." | PASS | ✓ hash = #dashboard ("#dashboard")<br>✓ #dashboard-page ∋ "Xin chào, Admin!" ("🎉 Dashboard Xin chào, Admin! Bạn đã đăng nhập thành công. Counter (để test click) − 0 + C…")<br>✓ #dashboard-page ∋ "Bạn đã đăng nhập thành công." ("🎉 Dashboard Xin chào, Admin! Bạn đã đăng nhập thành công. Counter (để test click) − 0 + C…") |
| 2 | Đăng nhập hợp lệ bằng phím Enter ở ô mật khẩu -> URL chứa #dashboard, hiển thị "Xin chào, Admin!" | PASS | ✓ hash = #dashboard ("#dashboard")<br>✓ #dashboard-page ∋ "Xin chào, Admin!" ("🎉 Dashboard Xin chào, Admin! Bạn đã đăng nhập thành công. Counter (để test click) − 0 + C…") |
| 3 | Sai mật khẩu -> vẫn ở trang đăng nhập, hiển thị thông báo "Email hoặc mật khẩu không đúng." | PASS | ✓ #login-page visible (visible)<br>✓ #dashboard-page hidden (hidden)<br>✓ #error-message = "Email hoặc mật khẩu không đúng." ("Email hoặc mật khẩu không đúng.") |
| 4 | Sai email -> vẫn ở trang đăng nhập, hiển thị thông báo "Email hoặc mật khẩu không đúng." | PASS | ✓ #login-page visible (visible)<br>✓ #dashboard-page hidden (hidden)<br>✓ #error-message = "Email hoặc mật khẩu không đúng." ("Email hoặc mật khẩu không đúng.") |
| 5 | Bỏ trống cả email và mật khẩu -> vẫn ở trang đăng nhập, hiển thị thông báo "Vui lòng nhập đầy đủ email và mật khẩu." | PASS | ✓ #login-page visible (visible)<br>✓ #error-message = "Vui lòng nhập đầy đủ email và mật khẩu." ("Vui lòng nhập đầy đủ email và mật khẩu.") |
| 6 | Bỏ trống mật khẩu -> vẫn ở trang đăng nhập, hiển thị thông báo "Vui lòng nhập đầy đủ email và mật khẩu." | PASS | ✓ #login-page visible (visible)<br>✓ #error-message = "Vui lòng nhập đầy đủ email và mật khẩu." ("Vui lòng nhập đầy đủ email và mật khẩu.") |
| 7 | Bỏ trống email -> vẫn ở trang đăng nhập, hiển thị thông báo "Vui lòng nhập đầy đủ email và mật khẩu." | PASS | ✓ #login-page visible (visible)<br>✓ #error-message = "Vui lòng nhập đầy đủ email và mật khẩu." ("Vui lòng nhập đầy đủ email và mật khẩu.") |

### logout

| # | Expected outcome | Result | Checks (observed) |
|---|---|---|---|
| 1 | Bấm Đăng xuất -> quay về trang đăng nhập ("Demo Site – Login"), dòng trạng thái hiển thị "Trang hiện tại: login", URL không còn chứa #dashboard | PASS | ✓ #login-page visible (visible)<br>✓ #dashboard-page hidden (hidden)<br>✓ #login-page ∋ "Demo Site – Login" ("🤖 Web Test Agent Demo Site – Login Email Password Đăng nhập")<br>✓ #page-indicator = "Trang hiện tại: login" ("Trang hiện tại: login")<br>✓ hash ≠ #dashboard ("") |
| 2 | Sau khi đăng xuất, ô Email và ô Password đều trống | PASS | ✓ #email value = "" ("")<br>✓ #password value = "" ("") |
| 3 | Đăng nhập lại sau khi đăng xuất -> URL chứa #dashboard, hiển thị "Xin chào, Admin!" | PASS | ✓ hash = #dashboard ("#dashboard")<br>✓ #dashboard-page ∋ "Xin chào, Admin!" ("🎉 Dashboard Xin chào, Admin! Bạn đã đăng nhập thành công. Counter (để test click) − 0 + C…") |
| 4 | Tăng bộ đếm rồi đăng xuất và đăng nhập lại -> bộ đếm hiển thị 0 | PASS | ✓ #counter-value = "0" ("0") |

### navigation

| # | Expected outcome | Result | Checks (observed) |
|---|---|---|---|
| 1 | Bấm About -> URL chứa #about, hiển thị "Về chúng tôi" và "Hệ thống AI Agent hỗ trợ kiểm thử ứng dụng Web.", dòng trạng thái "Trang hiện tại: about" | PASS | ✓ hash = #about ("#about")<br>✓ #about-section visible (visible)<br>✓ #about-section ∋ "Về chúng tôi" ("Về chúng tôi Hệ thống AI Agent hỗ trợ kiểm thử ứng dụng Web. Quay lại Dashboard")<br>✓ #about-section ∋ "Hệ thống AI Agent hỗ trợ kiểm thử ứng dụng Web." ("Về chúng tôi Hệ thống AI Agent hỗ trợ kiểm thử ứng dụng Web. Quay lại Dashboard")<br>✓ #page-indicator = "Trang hiện tại: about" ("Trang hiện tại: about") |
| 2 | Trên trang About bấm Quay lại Dashboard -> URL chứa #dashboard, dòng trạng thái "Trang hiện tại: dashboard", phần About không còn hiển thị | PASS | ✓ hash = #dashboard ("#dashboard")<br>✓ #page-indicator = "Trang hiện tại: dashboard" ("Trang hiện tại: dashboard")<br>✓ #about-section hidden (hidden) |
| 3 | Bấm Settings -> URL chứa #settings, hiển thị "Cài đặt hệ thống", dòng trạng thái "Trang hiện tại: settings" | PASS | ✓ hash = #settings ("#settings")<br>✓ #settings-section visible (visible)<br>✓ #settings-section ∋ "Cài đặt hệ thống" ("Cài đặt hệ thống Xem thông tin Profile Quay lại Dashboard")<br>✓ #page-indicator = "Trang hiện tại: settings" ("Trang hiện tại: settings") |
| 4 | Trên trang Settings bấm Xem thông tin Profile -> URL chứa #profile, hiển thị "Thông tin Profile" và "User: admin@example.com (Administrator)", dòng trạng thái "Trang hiện tại: profile" | PASS | ✓ hash = #profile ("#profile")<br>✓ #profile-section visible (visible)<br>✓ #profile-section ∋ "Thông tin Profile" ("Thông tin Profile User: admin@example.com (Administrator) Quay lại Settings")<br>✓ #profile-section ∋ "User: admin@example.com (Administrator)" ("Thông tin Profile User: admin@example.com (Administrator) Quay lại Settings")<br>✓ #page-indicator = "Trang hiện tại: profile" ("Trang hiện tại: profile") |
| 5 | Trên trang Profile bấm Quay lại Settings -> URL chứa #settings, hiển thị "Cài đặt hệ thống", dòng trạng thái "Trang hiện tại: settings" | PASS | ✓ hash = #settings ("#settings")<br>✓ #settings-section ∋ "Cài đặt hệ thống" ("Cài đặt hệ thống Xem thông tin Profile Quay lại Dashboard")<br>✓ #page-indicator = "Trang hiện tại: settings" ("Trang hiện tại: settings") |
| 6 | Trên trang Settings bấm Quay lại Dashboard -> URL chứa #dashboard, dòng trạng thái "Trang hiện tại: dashboard", phần Settings không còn hiển thị | PASS | ✓ hash = #dashboard ("#dashboard")<br>✓ #page-indicator = "Trang hiện tại: dashboard" ("Trang hiện tại: dashboard")<br>✓ #settings-section hidden (hidden) |

### role-selection

| # | Expected outcome | Result | Checks (observed) |
|---|---|---|---|
| 1 | Chưa chọn vai trò -> không có thông báo vai trò | PASS | ✓ #role-message hidden (hidden) |
| 2 | Chọn Admin -> hiển thị "Đã chọn vai trò: admin" | PASS | ✓ #role-message = "Đã chọn vai trò: admin" ("Đã chọn vai trò: admin") |
| 3 | Chọn Tester -> hiển thị "Đã chọn vai trò: tester" | PASS | ✓ #role-message = "Đã chọn vai trò: tester" ("Đã chọn vai trò: tester") |
| 4 | Chọn Viewer -> hiển thị "Đã chọn vai trò: viewer" | PASS | ✓ #role-message = "Đã chọn vai trò: viewer" ("Đã chọn vai trò: viewer") |
| 5 | Chọn Admin rồi đổi sang Viewer -> hiển thị "Đã chọn vai trò: viewer" | PASS | ✓ #role-message = "Đã chọn vai trò: viewer" ("Đã chọn vai trò: viewer") |
| 6 | Chọn Tester, mở About rồi bấm Quay lại Dashboard -> vẫn hiển thị "Đã chọn vai trò: tester" | PASS | ✓ hash = #dashboard ("#dashboard")<br>✓ #role-message = "Đã chọn vai trò: tester" ("Đã chọn vai trò: tester") |

## demo-site-vague-v1 (`experiments/specs/demo-site-vague`)

- Spec files not yet committed at HEAD (pinned by the hashes below)
- Result: 15/15 checks PASS, 5 outcome(s) checked

| Spec | File | sha256 |
|---|---|---|
| counter | `counter.json` | `24055660dbf075e9a86ece901f7d1a64d58333147489d2538593232db8d37040` |
| login | `login.json` | `9eda875e6cff30266685e58850f6ee0992520d8a5267c38bed7df39fece7bb4f` |
| logout | `logout.json` | `bb6b0b934b81546a8a15bc6943f11388ff696c6aa4f5c9a3af297b530949d1da` |
| navigation | `navigation.json` | `9bf9bb84699199034e53e6f3d9143ee289a0d95ff71cfd0c4f1e8667f100c106` |
| role-selection | `role-selection.json` | `ec8cb2dd604c95ec7bfa86334a4e20a6886b4cfa18e2ea188da6722e14829dc3` |

### counter

| # | Expected outcome | Result | Checks (observed) |
|---|---|---|---|
| – | testData: đăng nhập bằng tài khoản hợp lệ mở được Dashboard | PASS | ✓ hash = #dashboard ("#dashboard")<br>✓ #dashboard-page visible (visible)<br>✓ #error-message hidden (hidden) |

### login

| # | Expected outcome | Result | Checks (observed) |
|---|---|---|---|
| – | testData: đăng nhập bằng tài khoản hợp lệ mở được Dashboard | PASS | ✓ hash = #dashboard ("#dashboard")<br>✓ #dashboard-page visible (visible)<br>✓ #error-message hidden (hidden) |

### logout

| # | Expected outcome | Result | Checks (observed) |
|---|---|---|---|
| – | testData: đăng nhập bằng tài khoản hợp lệ mở được Dashboard | PASS | ✓ hash = #dashboard ("#dashboard")<br>✓ #dashboard-page visible (visible)<br>✓ #error-message hidden (hidden) |

### navigation

| # | Expected outcome | Result | Checks (observed) |
|---|---|---|---|
| – | testData: đăng nhập bằng tài khoản hợp lệ mở được Dashboard | PASS | ✓ hash = #dashboard ("#dashboard")<br>✓ #dashboard-page visible (visible)<br>✓ #error-message hidden (hidden) |

### role-selection

| # | Expected outcome | Result | Checks (observed) |
|---|---|---|---|
| – | testData: đăng nhập bằng tài khoản hợp lệ mở được Dashboard | PASS | ✓ hash = #dashboard ("#dashboard")<br>✓ #dashboard-page visible (visible)<br>✓ #error-message hidden (hidden) |

