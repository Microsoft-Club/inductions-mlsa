import { expect, test } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import Papa from 'papaparse';
import { localEnv } from '../../scripts/lib/local-env.ts';
import { createApi } from '../../src/lib/api.ts';
import { usernameToEmail } from '../../supabase/functions/_shared/accounts.ts';

test('activate a prepared induction and check in its first candidate', async ({ page }) => {
  const env = localEnv();
  const client = createClient(env.url, env.anonKey, { auth: { persistSession: false } });
  const login = await client.auth.signInWithPassword({ email: usernameToEmail('admin'), password: 'induction-dev' });
  if (login.error) throw login.error;
  const api = createApi(client);
  let original = await api.induction();
  const seats = (await api.listAccounts()).filter(account => account.current_panel_id);
  const service = createClient(env.url, env.serviceKey);
  const name = 'Browser test ' + crypto.randomUUID();
  await page.goto('/admin');
  await page.getByLabel('Username').fill('admin');
  await page.getByLabel('Password').fill('induction-dev');
  await page.getByRole('button', { name: 'Sign in' }).click();
  const queue = await page.context().newPage();
  await queue.goto('/queue');
  await expect(queue.getByRole('group', { name: 'Candidate counts' })).toBeVisible();
  try {
    await page.getByLabel('Event name', { exact: true }).fill(name);
    await page.getByRole('button', { name: 'Create inactive event' }).click();
    await page.getByRole('button', { name: 'Activate ' + name }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth)).toBe(true);
    original = await api.induction();
    const activations: string[] = [];
    page.on('request', request => {
      if (new URL(request.url()).pathname.endsWith('/rpc/admin_activate_event')) activations.push(request.method());
    });
    await dialog.getByRole('button', { name: 'No', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect((await api.induction()).id).toBe(original.id);
    expect(activations).toEqual([]);
    expect((await api.listEvents()).find(event => event.name === name)?.is_active).toBe(false);
    await page.getByRole('button', { name: 'Activate ' + name }).click();
    await dialog.getByRole('button', { name: 'Yes', exact: true }).click();
    await expect(page.getByLabel('Induction name')).toHaveValue(name);
    expect((await api.induction()).name).toBe(name);
    expect(activations).toEqual(['POST']);
    await page.getByRole('button', { name: 'Archive ' + name }).click();
    await dialog.getByRole('button', { name: 'No', exact: true }).click();
    expect((await api.induction()).name).toBe(name);
    await page.getByRole('button', { name: 'Archive ' + name }).click();
    await dialog.getByRole('button', { name: 'Yes', exact: true }).click();
    await expect(page.getByText('No active event.', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Accounts' })).toBeVisible();
    await expect(page.getByLabel('Induction name')).toHaveCount(0);
    await page.getByRole('link', { name: 'View results for ' + name }).click();
    await expect(page.getByText('Read-only results')).toBeVisible();
    await page.goto('/admin');
    await page.getByRole('button', { name: 'Activate ' + name }).click();
    await dialog.getByRole('button', { name: 'Yes', exact: true }).click();
    await expect(page.getByLabel('Induction name')).toHaveValue(name);
    await queue.goto('/queue');
    await expect(queue.getByRole('button', { name: 'Registered 0', exact: true })).toBeVisible();
    await expect(queue.getByText('Nobody is waiting.', { exact: false })).toBeVisible();
    const [header, row] = Papa.parse<string[]>(readFileSync('fixtures/form-export-fake.csv', 'utf8'), { skipEmptyLines: true }).data;
    await queue.getByRole('button', { name: 'Import CSV' }).click();
    await queue.getByLabel('CSV file').setInputFiles({ name: 'test.csv', mimeType: 'text/csv', buffer: Buffer.from(Papa.unparse([header, row])) });
    await queue.getByRole('button', { name: 'Import 1 response' }).click();
    await queue.getByRole('button', { name: 'Done' }).click();
    await queue.getByRole('searchbox', { name: 'Search candidates' }).fill(row[4]);
    await queue.getByRole('button', { name: 'Check in #1', exact: true }).click();
    await expect(queue.getByRole('button', { name: 'Waiting 1', exact: true })).toBeVisible();
  } finally {
    const created = (await api.listEvents()).find(event => event.name === name);
    if (created?.is_active || !(await api.listEvents()).some(item => item.is_active)) {
      for (const candidate of created?.is_active ? await api.listCandidates(created.id) : []) {
        if (candidate.status === 'waiting') await api.undoCheckIn(candidate.id);
      }
      await api.activateEvent(original.id);
      for (const account of seats) {
        await service.from('profiles').update({ current_panel_id: account.current_panel_id }).eq('id', account.id).throwOnError();
      }
    }
    if (created) await service.from('inductions').delete().eq('id', created.id).throwOnError();
  }
});
