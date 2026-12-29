import { expect, test, type Page } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 } });

function problems(page: Page) {
  const list: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') list.push(m.text()); });
  page.on('pageerror', (e) => list.push(e.message));
  return list;
}

test('customer rates a completed visit with the stars', async ({ page }) => {
  const errors = problems(page);
  await page.goto('/app.html');
  await page.getByRole('button', { name: /Ahmed/ }).click();
  await expect(page.getByRole('heading', { name: 'My garage' }).first()).toBeVisible();
  // The seed's visit may already have a review: take it away so the form shows.
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => /^sala7ny-demo-v\d+$/.test(k))!;
    const db = JSON.parse(localStorage.getItem(key)!);
    db.reviews = db.reviews.filter((r: { booking_id: string }) => r.booking_id !== 'b-1001');
    localStorage.setItem(key, JSON.stringify(db));
  });
  await page.goto('/app.html#/app/bookings/b-1001');
  const send = page.getByRole('button', { name: 'Send review' });
  await expect(send).toBeDisabled();
  for (const star of await page.locator('.stars button').all()) {
    const box = (await star.boundingBox())!;
    expect(Math.round(Math.min(box.width, box.height))).toBeGreaterThanOrEqual(44);
  }
  await page.getByRole('button', { name: '5 / 5' }).click();
  await page.getByRole('button', { name: '4 / 5' }).press('Enter'); // the keyboard can change it
  await expect(page.locator('.stars button[aria-pressed="true"]')).toHaveCount(4);
  await page.getByRole('textbox', { name: 'Rate your visit' }).fill('Clear price');
  await send.click();
  await expect(page.getByText('Thanks. Your review is on the center’s page.')).toBeVisible();
  await page.goto('/app.html#/app/centers/c-elite?car=car-a3');
  await expect(page.getByText('Clear price')).toBeVisible();
  expect(errors).toEqual([]);
});

for (const [id, says, lands] of [['u-elite', 'a service center account', /\/index\.html#\/center$/], ['u-admin', 'an admin account', /\/index\.html#\/admin$/]] as const) {
  test(`${id} in the customer app is told where to go, and can sign out`, async ({ page }) => {
    const errors = problems(page);
    await page.goto('/app.html');
    await page.evaluate((user) => localStorage.setItem('sala7ny-demo-session-customer', user), id);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'This account belongs somewhere else' })).toBeVisible();
    await expect(page.getByText(says)).toBeVisible();
    await expect(page.locator('.bottomnav')).toHaveCount(0);
    expect(await page.locator('main a').evaluate((a: HTMLAnchorElement) => a.href)).toMatch(lands);
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    expect(errors).toEqual([]);
  });
}
