// Isolated booking regression: every Supabase request is intercepted; nothing is persisted.
import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { atMinutes, teamDay, addDays } from '../supabase/functions/_shared/time.ts';

const origin = process.argv[2] ?? 'http://127.0.0.1:5173';
const output = process.env.LDGENX_QA_OUTPUT;
const hosts = ['Maeva Leitwein', 'Émilie Delpuech', 'Damien', 'Maxime'].map((name, i) => ({
  id: `host-${i}`, name, role: { fr: '', en: '' }, colour: '#03254b', bookable: true,
}));
const type = {
  id: 'discovery', label: { fr: 'Échange découverte', en: 'Discovery meeting' },
  description: { fr: 'Échange avec LDgenX', en: 'Meet LDgenX' }, minutes: 30,
  public: true, location: 'video', colour: '#03254b', active: true,
};
const config = {
  types: [type], hosts, bookingHostIds: [hosts[1].id], rules: [], blocks: [], bufferMinutes: 0,
  minNoticeHours: 0, horizonDays: 120, stepMinutes: 30, closedDays: [], approval: 'manual',
};
const day = addDays(teamDay(Date.now()), 2);
const slot = {
  start: atMinutes(day, 10 * 60).toISOString(),
  end: atMinutes(day, 10 * 60 + 30).toISOString(), hostIds: hosts.map((h) => h.id),
};
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const errors = [];
try {
  for (const [locale, viewport] of [
    ['fr', { width: 1440, height: 1000 }],
    ['en', { width: 390, height: 844 }],
  ]) {
    const context = await browser.newContext({ locale: locale === 'fr' ? 'fr-FR' : 'en-GB', viewport });
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    let failSlots = locale === 'en', holdSlots = false, releaseSlots, submitted;
    let requestCount = 0, releaseRequest;
    await page.route('**/*.supabase.co/**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const headers = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': '*' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (url.pathname.endsWith('/booking/config')) return route.fulfill({ json: config, headers });
      if (url.pathname.endsWith('/booking/slots')) {
        expect(url.searchParams.has('hostId')).toBe(false);
        if (holdSlots) await new Promise((resolve) => { releaseSlots = resolve; });
        return route.fulfill(failSlots
          ? { status: 503, json: { code: 'calendar_unavailable' }, headers }
          : { json: [slot], headers });
      }
      if (url.pathname.endsWith('/appointments/requests') && req.method() === 'POST') {
        requestCount++;
        submitted = req.postDataJSON();
        expect(submitted).not.toHaveProperty('hostId');
        await new Promise((resolve) => { releaseRequest = resolve; });
        return route.fulfill({ json: {
          id: 'fixture-appointment', typeId: type.id, hostId: hosts[0].id,
          ...submitted, end: slot.end, status: 'requested', clientId: null,
          meetingUrl: '', reply: '', change: null, createdBy: 'guest',
          createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
        }, headers });
      }
      throw new Error(`Unexpected Supabase request: ${req.method()} ${url.pathname}`);
    });
    await page.goto(`${origin}/espace/reserver?lang=${locale}`);
    const booking = page.locator('.p-booking');
    await expect(booking.getByText(locale === 'fr' ? 'avec LDgenX' : 'with LDgenX', { exact: true })).toBeVisible();
    for (const host of hosts) await expect(booking.getByText(host.name, { exact: true })).toHaveCount(0);
    await expect(booking.locator('select')).toHaveCount(0);
    if (failSlots) {
      await expect(booking.getByRole('alert')).toBeVisible();
      await expect(booking.locator('.p-calendar-day:not([disabled])')).toHaveCount(0);
      await expect(booking.locator('.p-slot')).toHaveCount(0);
      failSlots = false;
      await booking.getByRole('button', { name: 'Try again', exact: true }).click();
    }
    // The fixture date may fall in the next month at a month boundary.
    if (day.slice(0, 7) !== teamDay(Date.now()).slice(0, 7))
      await booking.locator('.p-calendar header button').last().click();
    await booking.locator('.p-calendar-day:not([disabled])').first().click();
    await booking.locator('.p-slot').first().click();
    if (locale === 'en') {
      // A month change must not show the previous month's slots during a pending/failed check.
      holdSlots = true;
      failSlots = true;
      await booking.locator('.p-calendar header button').last().click();
      await expect(booking.locator('.p-calendar')).toHaveAttribute('aria-busy', 'true');
      await expect(booking.locator('.p-slot')).toHaveCount(0);
      await expect(booking.locator('.p-calendar-day:not([disabled])')).toHaveCount(0);
      await expect.poll(() => typeof releaseSlots).toBe('function');
      releaseSlots();
      holdSlots = false;
      await expect(booking.getByRole('alert')).toBeVisible();
      await expect(booking.locator('.p-slot')).toHaveCount(0);
      if (output) {
        await mkdir(output, { recursive: true });
        await page.screenshot({ path: `${output}/booking-calendar-unavailable-mobile-en.png`, fullPage: true });
      }
    } else {
      await booking.getByRole('button', { name: /Continuer/ }).click();
      await expect(booking.getByText('avec LDgenX', { exact: true })).toBeVisible();
      await booking.getByLabel('Nom et prénom', { exact: true }).fill('Booking fixture');
      await booking.getByLabel('Adresse e-mail', { exact: true }).fill('booking-fixture@example.invalid');
      await booking.getByRole('checkbox').check();
      // Submit twice in the same event turn, then try a second click while the POST is pending.
      // This covers both the synchronous guard and the visible disabled/busy state.
      const submit = booking.getByRole('button', { name: 'Envoyer la demande', exact: true });
      await booking.locator('form').evaluate((form) => {
        form.requestSubmit();
        form.requestSubmit();
      });
      await expect.poll(() => requestCount).toBe(1);
      await expect(submit).toBeDisabled();
      await expect(submit).toHaveAttribute('aria-busy', 'true');
      await submit.evaluate((button) => button.click());
      expect(requestCount).toBe(1);
      releaseRequest();
      await expect(page.getByRole('heading', { name: 'Demande envoyée', exact: true })).toBeVisible();
      await expect(page.locator('.p-booked').getByText('avec LDgenX', { exact: true })).toBeVisible();
      expect(submitted.guest.email).toBe('booking-fixture@example.invalid');
      if (output) {
        await mkdir(output, { recursive: true });
        await page.screenshot({ path: `${output}/booking-ldgenx-confirmation-fr.png`, fullPage: true });
      }
    }
    await context.close();
  }
  expect(errors).toEqual([]);
  console.log('Passed isolated booking browser checks: LDgenX only, no person parameters, duplicate-submit protection, French desktop request, English mobile retry, no stale slots on pending or failed availability. No live data written.');
} finally {
  await browser.close();
}
