import { expect, test, type Page } from '@playwright/test';

function collectProblems(page: Page, problems: string[]) {
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
}

test('customer books in one tab, center accepts in another, and both stay signed in', async ({ context }) => {
  const problems: string[] = [];
  const customer = await context.newPage();
  const center = await context.newPage();
  collectProblems(customer, problems);
  collectProblems(center, problems);

  await customer.goto('/app.html');
  await customer.getByRole('button', { name: /Ahmed/ }).click();
  await expect(customer.getByRole('heading', { name: 'My garage' }).first()).toBeVisible();
  await center.goto('/#/signin');
  await center.getByRole('button', { name: /Elite VAG/ }).click();
  await expect(center.getByRole('heading', { name: /^Today/ })).toBeVisible();
  const card = center.locator('.panel', { hasText: 'Audi A3' }).filter({ has: center.getByRole('button', { name: 'Accept' }) });
  await expect(card).toHaveCount(0);

  // The next open day after today, so the test works at any hour and on Fridays.
  await customer.goto('/app.html#/app/book/c-elite/c-elite-sched?car=car-a3');
  await customer.locator('.day:not(:first-child):not(:disabled)').first().click();
  await customer.locator('.choice:not(:disabled)').first().click();
  await customer.getByRole('button', { name: 'Review booking' }).click();
  await customer.getByRole('button', { name: 'Send request' }).click();
  await expect(customer.getByRole('heading', { name: 'Request sent' })).toBeVisible();
  await customer.locator('.success').getByRole('link', { name: 'View booking' }).click();
  await expect(customer.locator('.band .status')).toHaveText('Waiting for reply');

  // No reloads: each tab has to notice the other one's change.
  await card.getByRole('button', { name: 'Accept' }).click();
  await expect(card).toHaveCount(0);
  await expect(customer.locator('.band .status')).toHaveText('Confirmed');

  await Promise.all([customer.reload(), center.reload()]);
  await expect(customer.locator('.band .status')).toHaveText('Confirmed');
  await expect(center.getByRole('heading', { name: /^Today/ })).toBeVisible();
  expect(problems).toEqual([]);
});
