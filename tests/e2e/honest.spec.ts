// Numbers and errors that must never say something that is not true, not even for a moment.
import { expect, test, type Page } from '@playwright/test';

const demo = async (page: Page, name: string) => { await page.getByRole('button', { name: new RegExp(name) }).click(); };

/** Writes down every text that a number in a box ever had, from the first moment it is on the page. */
const watchNumbers = (page: Page) => page.addInitScript(() => {
  const seen: Record<string, string[]> = {}; (window as unknown as { seen: typeof seen }).seen = seen;
  const look = () => document.querySelectorAll('.figures b').forEach((b) => {
    const label = b.closest('.figures > *')?.querySelector(':scope > .small')?.textContent ?? '?', all = (seen[label] ??= []), text = b.textContent ?? '';
    if (all[all.length - 1] !== text) all.push(text);
  });
  new MutationObserver(look).observe(document, { subtree: true, childList: true, characterData: true });
});
const numbers = (page: Page) => page.evaluate(() => (window as unknown as { seen: Record<string, string[]> }).seen);

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`a number is right from the first moment, also below the fold (motion: ${motion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion });
    await page.setViewportSize({ width: 1280, height: 700 });
    await watchNumbers(page);
    await page.goto('/#/admin'); await demo(page, 'Sala7ny team');
    await expect(page.getByRole('heading', { name: 'Statistics' })).toBeAttached();
    await expect(page.locator('.figures b')).toHaveCount(5);
    const live = await page.locator('tr[data-center]').filter({ hasText: 'Live' }).count();
    expect(live).toBeGreaterThan(0);
    expect((await numbers(page))['Live centers']).toEqual([String(live)]); // before anybody scrolls down to it
    await page.getByRole('heading', { name: 'Statistics' }).scrollIntoViewIfNeeded(); await page.waitForTimeout(1200);
    for (const [label, texts] of Object.entries(await numbers(page))) expect(texts, label).toHaveLength(1);

    await page.goto('/#/signin'); await demo(page, 'Elite VAG');
    await expect(page.locator('.today-stats b')).toHaveCount(4); await page.waitForTimeout(1200);
    await page.goto('/#/center/insights'); await expect(page.locator('.results b')).toHaveCount(5); await page.waitForTimeout(1200);
    for (const [label, texts] of Object.entries(await numbers(page))) expect(texts, label).toHaveLength(1);
  });
}

test('an error goes away when the person corrects the field', async ({ page }) => {
  await page.goto('/#/admin'); await demo(page, 'Sala7ny team');
  const dialog = page.getByRole('dialog'), error = dialog.locator('.error');
  await page.getByRole('button', { name: 'Details Elite VAG Service' }).click();
  const details = page.locator('.detail-row').filter({ hasText: 'Plan and payments' }).first();

  await details.getByRole('button', { name: 'Record a payment' }).click();
  await dialog.getByLabel('Amount').fill('0'); await dialog.getByRole('button', { name: 'Save payment' }).click();
  await expect(error).toHaveText('Enter an amount above 0.');
  await dialog.getByLabel('Amount').fill('800');
  await expect(error).toHaveCount(0);
  await page.keyboard.press('Escape');

  await details.getByRole('button', { name: 'Change plan or fee' }).click();
  await dialog.getByRole('button', { name: 'Save change' }).click(); await expect(error).toHaveCount(1);
  await dialog.getByLabel('Reason').fill('Agreed by phone'); await expect(error).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Save change' }).click(); await expect(error).toHaveCount(1); // the same plan and fee
  await dialog.getByLabel('Monthly fee').fill('900'); await expect(error).toHaveCount(0);
  await page.keyboard.press('Escape');

  const support = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Support numbers' }) });
  for (const which of [/^WhatsApp/, /^Calls/]) {
    const box = support.getByRole('textbox', { name: which }), before = await box.inputValue();
    await box.fill('123'); await support.getByRole('button').click(); await expect(support.locator('.error')).toHaveCount(1);
    await box.fill('0100'); await expect(support.locator('.error')).toHaveCount(0); await box.fill(before);
  }
  const missed = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Clear missed visits' }) });
  await missed.getByRole('textbox').fill('123'); await missed.getByRole('button').click(); await expect(missed.locator('.error')).toHaveCount(1);
  await missed.getByRole('textbox').fill('0100'); await expect(missed.locator('.error')).toHaveCount(0);
});
