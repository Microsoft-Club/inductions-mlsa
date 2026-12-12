// @vitest-environment jsdom
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { fakeApi, fakeAuth, renderApp } from './helpers.tsx';
import { board, profile } from './fixtures.ts';

it('keeps admin management available with zero events, including from a saved live link', async () => {
  const api = fakeApi();
  renderApp('/queue', { api, auth: fakeAuth({ signedInAs: profile('admin'), events: [] }).backend });
  expect(await screen.findByText('No active event.')).toBeVisible();
  expect(screen.getByRole('form', { name: 'New account' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Create inactive event' })).toBeEnabled();
  expect(screen.queryByLabelText('Induction name')).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Panels' })).toBeNull();
  expect(api.boardSnapshot).not.toHaveBeenCalled();
  expect(api.getDisplayKey).not.toHaveBeenCalled();
});

it('lists events, validates a new name and offers Yes or No and blocks activation while candidates wait', async () => {
  // jsdom does not implement native modal opening; Playwright exercises it in a browser.
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) { this.open = true; },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    },
  });
  const user = userEvent.setup();
  const event = { id: 'next', name: 'Spring', created_at: '2026-12-01', is_active: false, results_published: false };
  const snapshot = board();
  snapshot.counts.waiting = 0;
  snapshot.counts.interviewing = 0;
  const api = fakeApi({ boardSnapshot: async () => ({ ...snapshot, counts: { ...snapshot.counts } }), listEvents: async () => [event, { ...event, id: snapshot.induction.id, name: 'Fall', is_active: true }] });
  renderApp('/admin', { api, auth: fakeAuth({ signedInAs: profile('admin') }).backend });
  const section = within(await screen.findByRole('region', { name: 'Events' }));
  expect(await section.findByText('Fall')).toBeVisible();
  await user.click(section.getByText('Create inactive event'));
  expect(section.getByRole('alert')).toHaveTextContent('Name must');
  expect(api.createEvent).not.toHaveBeenCalled();
  await user.type(section.getByLabelText('Event name'), 'Winter');
  await user.click(section.getByText('Create inactive event'));
  expect(api.createEvent).toHaveBeenCalledWith('Winter', 15);
  await user.click(section.getByRole('button', { name: 'Activate Spring' }));
  await user.click(within(section.getByRole('dialog')).getByRole('button', { name: 'No' }));
  expect(section.queryByRole('dialog')).toBeNull();
  expect(api.activateEvent).not.toHaveBeenCalled();
  await user.click(section.getByRole('button', { name: 'Activate Spring' }));
  const modal = within(section.getByRole('dialog', { name: 'Activate Spring?' }));
  const confirm = modal.getByRole('button', { name: 'Yes' });
  expect(modal.getByRole('button', { name: 'No' })).toBeEnabled();
  expect(modal.queryByRole('textbox')).toBeNull();
  expect(api.activateEvent).not.toHaveBeenCalled();
  expect(confirm).toBeEnabled();
  snapshot.counts.waiting = 1;
  await act(async () => api.topics.board.event());
  expect(await section.findByText(/Activation is paused/)).toBeVisible();
  expect(confirm).toBeDisabled();
  snapshot.counts.waiting = 0;
  await act(async () => api.topics.board.event());
  await user.click(confirm);
  expect(api.activateEvent).toHaveBeenCalledWith(event.id, snapshot.induction.id);
});

