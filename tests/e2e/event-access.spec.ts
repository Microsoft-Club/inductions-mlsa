import { expect, test, type Page } from '@playwright/test';
import { createApi } from '../../src/lib/api.ts';
import { homePath, ROLE_LABELS } from '../../src/app/homePath.ts';
import { makeAccount, service, signIn, TEST_PASSWORD, uniqueName } from '../integration/support.ts';

async function login(page: Page, username: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'My Events' })).toBeVisible();
}

for (const [role, archiveRole] of [
  ['queue_manager', 'photographer'],
  ['photographer', 'panelist'],
  ['panelist', 'queue_manager'],
] as const) {
  test(`My Events scopes the ${role} workspace and read-only ${archiveRole} archive`, async ({ page }) => {
    const admin = createApi(await signIn('admin', 'induction-dev'));
    const live = await admin.induction();
    const archive = uniqueName('Archive');
    const other = uniqueName('Unassigned');
    const username = uniqueName('staff');
    const events: string[] = [];
    const userId = await makeAccount(username, role);
    const displayName = 'A staff member with a deliberately long display name';
    try {
      await service.from('profiles').update({ display_name: displayName }).eq('id', userId).throwOnError();
      const oldId = await admin.createEvent(archive, 15);
      events.push(oldId);
      const otherId = await admin.createEvent(other, 15);
      events.push(otherId);
      await service.from('candidates').insert({
        induction_id: oldId, number: 1, reg_number: 'ARCH1', full_name: 'Archived selection',
        submitted_at: new Date().toISOString(), decision: 'selected',
      }).throwOnError();

      await login(page, 'admin', 'induction-dev');
      await expect(page.getByRole('link', { name: 'View results for ' + other })).toBeVisible();
      await page.getByRole('link', { name: 'View results for ' + archive }).click();
      await expect(page.getByText('Archived selection', { exact: true })).toBeVisible();
      await expect(page.getByText('Read-only results')).toBeVisible();
      await expect(page.getByRole('button', { name: /Publish results|Unpublish/ })).toHaveCount(0);
      await expect(page.getByRole('combobox', { name: /Decision for/ })).toHaveCount(0);
      await page.getByRole('link', { name: 'My Events' }).click();
      await page.getByRole('link', { name: 'Manage events' }).click();
      const manage = page.getByRole('button', { name: 'Manage access for ' + archive });
      await manage.click();
      const panel = page.getByRole('region', { name: 'Staff access · ' + archive });
      const select = panel.getByRole('combobox', { name: displayName + ' (@' + username + ')' });
      await expect(select).toHaveValue('');
      const listFits = await panel.getByRole('list', { name: 'Staff assignments' })
        .evaluate(list => list.scrollWidth <= list.clientWidth && list.clientHeight <= 240);
      expect(listFits).toBe(true);
      await select.selectOption(archiveRole);
      await expect(select).toHaveValue(archiveRole);
      await panel.getByRole('button', { name: 'Done' }).click();
      await expect(manage).toBeFocused();
      await page.getByRole('button', { name: 'Sign out' }).click();
      await expect(page.getByLabel('Username')).toBeVisible();

      await login(page, username, TEST_PASSWORD);
      const list = page.getByRole('main').getByRole('list');
      await expect(list.getByRole('listitem')).toHaveCount(2);
      await expect(list).toContainText('Active · ' + ROLE_LABELS[role]);
      await expect(list).toContainText('Read-only · ' + ROLE_LABELS[archiveRole]);
      await expect(list).not.toContainText(other);
      await page.getByRole('link', { name: 'Open workspace for ' + live.name }).click();
      await expect(page).toHaveURL(url => url.pathname === homePath(role));
      const liveScreen = role === 'queue_manager' ? page.getByRole('group', { name: 'Candidate counts' })
        : page.getByRole('heading', { name: role === 'panelist' ? 'Which panel are you sitting in?' : 'Photos', exact: true });
      await expect(liveScreen).toBeVisible();
      await page.getByRole('link', { name: 'My Events' }).click();
      await page.getByRole('link', { name: 'View results for ' + archive }).click();
      await expect(page.getByRole('heading', { name: 'Results · ' + archive })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Published selections' })).toBeVisible();
      await expect(page.getByText('Selections have not been published.')).toBeVisible();
      await expect(page.getByText('Archived selection', { exact: true })).toHaveCount(0);
      await expect(page.getByRole('heading', { name: 'My submitted evaluations' })).toHaveCount(archiveRole === 'panelist' ? 1 : 0);
      await expect(page.getByRole('navigation', { name: 'Screens' })).toHaveCount(0);
      await expect(page.getByRole('main').getByRole('button')).toHaveCount(0);
      await expect(page.getByRole('main').getByRole('combobox')).toHaveCount(0);
      await page.goto('/events/' + otherId + '/results');
      await expect(page.getByText('This archive is unavailable')).toBeVisible();
      await page.goto(homePath(role) + '?event=' + oldId);
      await expect(page.getByRole('heading', { name: 'Results · ' + archive })).toBeVisible();

      await admin.setEventAccess(live.id, userId, null);
      await page.goto(homePath(role));
      await expect(page.getByText("You don't have access to this page")).toBeVisible();
      await admin.setEventAccess(oldId, userId, null);
      await page.goto('/events');
      await expect(page.getByText(/No event assignments yet/)).toBeVisible();
    } finally {
      for (const id of events) await service.from('inductions').delete().eq('id', id).throwOnError();
      const removed = await service.auth.admin.deleteUser(userId);
      if (removed.error) throw removed.error;
    }
  });
}
