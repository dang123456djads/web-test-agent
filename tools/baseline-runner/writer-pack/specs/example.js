// Example of the test format. Delete this file before you hand in.
// One file = one test. Each file exports { id, specId, title, run(page, h) }.
//   id      short unique id: letters, digits, . _ -
//   specId  the requirement it covers: demo-site/login, demo-site-vague/counter, ...
//           exactly one file per requirement, 10 in all
//   run     `page` is a Playwright Page already open on the start page
module.exports = {
  id: 'example-login-heading',
  specId: 'demo-site/login',
  title: 'Example: the login page shows its heading',
  async run(page, h) {
    // Actions: locator.fill / click / selectOption / press ... (each waits up to 3 s)
    // Checks (each waits up to 3 s):
    //   h.expectVisible(locator), h.expectHidden(locator), h.expectText(locator, text),
    //   h.expectTextContains(locator, text), h.expectUrlContains(page, part),
    //   h.expect(value).toBe(x) / toEqual / toContain / toMatch / toBeTruthy / toBeFalsy, h.assert(cond, msg)
    // To start again from a fresh page inside one test: await page.goto('about:blank'); await page.goto(h.startUrl);
    await h.expectVisible(page.getByRole('heading', { name: 'Demo Site – Login' }));
  },
};
