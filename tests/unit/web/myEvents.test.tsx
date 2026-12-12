// @vitest-environment jsdom
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { fakeApi, fakeAuth, renderApp } from './helpers.tsx';
import { profile } from './fixtures.ts';

it('shows a panelist their own archived scores and clears the report when access is lost', async () => {
  const auth = fakeAuth({
    signedInAs: profile('photographer'),
    events: [{ id: 'past', role: 'panelist', name: 'Autumn', is_active: false }],
  }).backend;
  const api = fakeApi();
  vi.mocked(api.staffArchiveSummary).mockResolvedValue({
    name: 'Autumn', published: true, registered: 12, attended: 7, interviewed: 5,
    selections: [{ full_name: 'Published name', reg_number: 'A01' }], criteria: { fit_dev: 'Dev' },
    evaluations: [{ interview_id: 'i1', name: 'My candidate', scores: { fit_dev: 4 }, comments: 'My feedback', recommendation: 'yes' }],
  });
  renderApp('/events', { api, auth });
  await userEvent.click(await screen.findByRole('link', { name: 'View results for Autumn' }));
  expect(await screen.findByText('Published name · A01')).toBeVisible();
  expect(screen.getByText('My feedback')).toBeVisible();
  expect(screen.getByText('Dev')).toBeVisible();
  expect(screen.queryByRole('button', { name: /submit|publish|save/i })).toBeNull();
  expect(api.archivedEventResults).not.toHaveBeenCalled();
  vi.mocked(api.staffArchiveSummary).mockRejectedValue(new Error('Access removed'));
  await act(async () => { window.dispatchEvent(new Event('focus')); });
  expect(await screen.findByText('Access removed')).toBeVisible();
  expect(screen.queryByText('My feedback')).toBeNull();
});
