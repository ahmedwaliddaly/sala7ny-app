import { expect, test } from '@playwright/test';

test('the full story: book, new time, arrive, extra work, complete, stamp and review', async ({ context }) => {
  test.setTimeout(90_000);
  const problems: string[] = [];
  const customer = await context.newPage();
  const center = await context.newPage();
  for (const page of [customer, center]) {
    page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
    page.on('pageerror', (e) => problems.push(e.message));
  }
  await customer.setViewportSize({ width: 390, height: 844 });
  const status = customer.locator('.band .status');

  await customer.goto('/app.html');
  await customer.getByRole('button', { name: /Ahmed/ }).click();
  await expect(customer.getByRole('heading', { name: 'My garage' }).first()).toBeVisible();
  await center.goto('/#/signin');
  await center.getByRole('button', { name: /Elite VAG/ }).click();
  await expect(center.getByRole('heading', { name: /^Today/ })).toBeVisible();

  // The customer books the next open day after today, so the hour and the weekday don't matter.
  await customer.goto('/app.html#/app/book/c-elite/c-elite-sched?car=car-a3');
  await customer.locator('.day:not(:first-child):not(:disabled)').first().click();
  await customer.locator('.choice:not(:disabled)').first().click();
  await customer.getByRole('button', { name: 'Review booking' }).click();
  await customer.getByRole('button', { name: 'Send request' }).click();
  await expect(customer.getByRole('heading', { name: 'Request sent' })).toBeVisible();
  await customer.locator('.success').getByRole('link', { name: 'View booking' }).click();
  await expect(status).toHaveText('Waiting for reply');
  const bookingId = customer.url().split('/').pop()!;

  // The center suggests another time. The dialog opens on a later day.
  const card = center.locator('.request-card', { hasText: 'Audi A3' });
  await card.getByRole('button', { name: 'Suggest another time' }).click();
  const suggest = center.getByRole('dialog');
  const slot = suggest.locator('.choice:not(:disabled)').last();
  await slot.click();
  await expect(slot).toHaveAttribute('aria-pressed', 'true');
  await suggest.getByRole('button', { name: 'Suggest another time' }).click();
  await expect(suggest).toHaveCount(0);
  await expect(card).toHaveCount(0);

  await expect(customer.locator('.now')).toContainText('suggested');
  await customer.getByRole('button', { name: 'Accept new time' }).click();
  await expect(status).toHaveText('Confirmed');

  await center.goto(`/#/center/bookings/${bookingId}`);
  await center.getByRole('button', { name: 'Mark arrived' }).click();
  await expect(status).toHaveText('Car arrived');
  await center.getByRole('button', { name: 'Start service' }).click();
  await expect(status).toHaveText('In service');

  await center.getByRole('button', { name: 'Ask approval for extra work' }).click();
  await center.getByLabel('What did you find?').fill('Worn front brake pads');
  await center.getByLabel('Extra price (EGP)').fill('1500');
  await center.getByRole('button', { name: 'Send to customer' }).click();
  const complete = center.getByRole('button', { name: 'Complete', exact: true });
  await expect(complete).toBeDisabled(); // the customer has to answer first
  await customer.getByRole('button', { name: 'Approve EGP 1,500' }).click();
  await expect(customer.locator('.now')).toContainText('The center is working on your car');
  const total = await customer.locator('.ruled .price-big').innerText();

  await complete.click();
  await center.getByLabel('Mileage today (km)').fill('90000');
  await center.getByRole('button', { name: 'Complete and stamp service book' }).click();
  await expect(center.getByRole('dialog')).toHaveCount(0);
  await expect(status).toHaveText('Completed');
  await expect(customer.locator('.now')).toContainText(total);

  await customer.getByRole('button', { name: '5 / 5' }).click();
  await customer.getByRole('textbox', { name: 'Rate your visit' }).fill('Clear price and quick work');
  await customer.getByRole('button', { name: 'Send review' }).click();
  await expect(customer.locator('.now')).toContainText('Thanks. Your review is on the center’s page.');

  await customer.goto('/app.html#/app/history?car=car-a3');
  const entry = customer.locator('.book-entry', { hasText: total });
  await expect(entry).toContainText('90,000');
  await expect(entry.locator('.stamp')).toBeVisible();
  await customer.goto('/app.html#/app/centers/c-elite');
  await expect(customer.getByText('Clear price and quick work')).toBeVisible();
  expect(problems).toEqual([]);
});
