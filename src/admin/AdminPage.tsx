import { useCallback, useEffect, useMemo } from 'react';
import { useApi } from '../lib/ApiProvider.tsx';
import { STAFF_RESYNC_MS, useLiveSnapshot } from '../lib/useLiveSnapshot.ts';
import { Link } from 'react-router';
import { useAuth } from '../auth/AuthProvider.tsx';
import { buttonClasses } from '../components/ActionButton.tsx';
import { EventsSection } from './EventsSection.tsx';
import { AccountsSection } from './AccountsSection.tsx';
import { PanelsSection } from './PanelsSection.tsx';
import { PhotosSection } from './PhotosSection.tsx';
import { ProjectorLinkSection, SettingsSection } from './SettingsSection.tsx';

const LISTS: Array<[string, string]> = [
  ['registered', 'Registered'],
  ['waiting', 'Waiting'],
  ['interviewing', 'Interviewing'],
  ['interviewed', 'Interviewed'],
  ['all', 'Everyone'],
];

/** /admin: accounts, panels, settings, the projector link and shortcuts to candidates and results. */
export function AdminPage() {
  const { state, refreshAccess } = useAuth();
  const api = useApi();
  const subscribe = useMemo(() => api.subscribeBoard(), [api]);
  const live = state.status === 'signed_in' && state.profile.events.find(item => item.is_active)?.id;
  const load = useCallback(async () => {
    if (!live) {
      // Another admin can activate an event while this dashboard is open.
      await refreshAccess();
      return undefined;
    }
    try {
      const snapshot = await api.boardSnapshot();
      if (snapshot.induction.id !== live) await refreshAccess();
      return snapshot;
    } catch (error) {
      if (error instanceof Error && error.message === 'No active induction') await refreshAccess();
      throw error;
    }
  }, [api, live, refreshAccess]);
  const board = useLiveSnapshot(load, subscribe, STAFF_RESYNC_MS);
  const event = board.data?.induction;

  useEffect(() => {
    document.title = 'Admin · MLSA Induction';
  }, []);

  if (state.status !== 'signed_in') return null;
  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Admin</h1>
        {live && <Link className={buttonClasses('primary', 'md')} to="/results">
          Results
        </Link>}
      </div>
      {live && <section aria-labelledby="admin-candidates-title" className="space-y-2 rounded-xl border border-slate-200 bg-white p-4">
        <h2 id="admin-candidates-title" className="font-semibold">Candidates</h2>
        <p className="text-sm text-slate-600">See everyone who registered, and where each person is on the day.</p>
        <div className="flex flex-wrap gap-2">
          {LISTS.map(([filter, label]) => (
            <Link key={filter} className={buttonClasses('secondary')} to={`/queue?list=${filter}`}>
              {label}
            </Link>
          ))}
        </div>
      </section>}
      <EventsSection board={live ? board.data : undefined} onActivated={() => { void refreshAccess(); board.reload(); }} />
      <AccountsSection me={state.profile} />
      {live && <>
        <PanelsSection {...board} />
        <SettingsSection eventId={event?.id} />
        <PhotosSection />
        <ProjectorLinkSection eventId={event?.id} />
      </>}
    </main>
  );
}
