# RQ3 hand-written baseline: freeze table

- Written by `tools/baseline-runner/freeze.js` at 2026-12-23T07:35:07.194Z, from `baseline-kit/specs`.
- Rules: plan addendum v1.4 (`docs/rq3-analysis-plan-v1.4-addendum.md`), section 3. The modules must not change after this file is committed;
  a fix becomes a new version with its own freeze file, and both results are reported.
- SHA-256 on the file content with CRLF -> LF; paths are relative to `web-test-agent/`; `node tools/check-frozen.js` checks these rows.
- **Not an independent hand-written baseline:** written by the study author and edited with AI (plan addendum v1.9, `docs/rq3-addendum-v1.9-baseline.md`). The title and the folder name come from the tool.
- Clean app check before the freeze: 10 modules x 3 repeats, 30 of 30 runs passed.

| File | SHA-256 |
|---|---|
| `experiments/baseline-independent/demo-site-counter.js` (module demo-site-counter, spec demo-site/counter) | `b3c37eedbfeb2ac1cb6fca2f3299eb2abdec637d8c58988521dbd1a4d26240f3` |
| `experiments/baseline-independent/demo-site-login.js` (module demo-site-login, spec demo-site/login) | `d870be5910e25848d2977fcde214c439ddd5336aa1d4c3eabdb77ddd0c1eab1e` |
| `experiments/baseline-independent/demo-site-logout.js` (module demo-site-logout, spec demo-site/logout) | `705689e85cb60fca6e5340d3df226f0b6aef7ba667a9365a195af0ef6851d914` |
| `experiments/baseline-independent/demo-site-navigation.js` (module demo-site-navigation, spec demo-site/navigation) | `994e10ad1857d3427c94ad912943088a23a7085d57c02ee2c782c52413d305fe` |
| `experiments/baseline-independent/demo-site-role-selection.js` (module demo-site-role-selection, spec demo-site/role-selection) | `db92fd230b6b2df771194725804cb02bbfed1e7e2b10bc54170a065db97cfce7` |
| `experiments/baseline-independent/demo-site-vague-counter.js` (module demo-site-vague-counter, spec demo-site-vague/counter) | `275f41c183479a37af57d6773dde64670816649ccee20f2169e479378ef1194e` |
| `experiments/baseline-independent/demo-site-vague-login.js` (module demo-site-vague-login, spec demo-site-vague/login) | `f4a218db6ec16b472fa12f2ad40894c23c3a252fd36065933bf42270fb83ff88` |
| `experiments/baseline-independent/demo-site-vague-logout.js` (module demo-site-vague-logout, spec demo-site-vague/logout) | `8bef1258670e833e5b3e346ace6469ffc22a44dbf864024a21c8f8be39795cde` |
| `experiments/baseline-independent/demo-site-vague-navigation.js` (module demo-site-vague-navigation, spec demo-site-vague/navigation) | `ab7ef4355f1ad2bd9a701d77cf55de474270cc425520a2a6fc392d3355b6cde6` |
| `experiments/baseline-independent/demo-site-vague-role-selection.js` (module demo-site-vague-role-selection, spec demo-site-vague/role-selection) | `9874649f85f2ee3c40c2bd7943edec95333a7c934406b3fd3e50a66bd61a883d` |
