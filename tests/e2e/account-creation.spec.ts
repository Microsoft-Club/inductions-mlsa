import { expect, test } from '@playwright/test';
import { service, TEST_PASSWORD, uniqueName } from '../integration/support.ts';

test('admin creates a staff account that can sign in to My Events', async ({ page }) => {
  const username = uniqueName('browser_staff');
  await page.goto('/admin');
  await page.getByLabel('Username').fill('admin');
  await page.getByLabel('Password').fill('induction-dev');
  await page.getByRole('button', { name: 'Sign in' }).click();
  const form = page.getByRole('form', { name: 'New account' });
  await form.getByLabel('Username').fill(username);
  await form.getByLabel('Name', { exact: true }).fill(username);
  await form.getByLabel('Password').fill(TEST_PASSWORD);
  try {
    await form.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText('Account created for ' + username, { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByLabel('Username').fill(username);
    await page.getByLabel('Password').fill(TEST_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'My Events' })).toBeVisible();
    await expect(page.getByText(/No event assignments yet/)).toBeVisible();
  } finally {
    const { data } = await service.from('profiles').select('id').eq('username', username).maybeSingle().throwOnError();
    if (data) {
      const { error } = await service.auth.admin.deleteUser(data.id);
      if (error) throw error;
    }
  }
});
