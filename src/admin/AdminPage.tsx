import { useEffect, useMemo } from 'react';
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
  const { state } = useAuth();
  const api = useApi();
  const subscribe = useMemo(() => api.subscribeBoard(), [api]);
  const board = useLiveSnapshot(api.boardSnapshot, subscribe, STAFF_RESYNC_MS);
  const event = board.data?.induction;

  useEffect(() => {
    document.title = 'Admin · MLSA Induction';
  }, []);

  if (state.status !== 'signed_in') return null;
  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Admin</h1>
        <Link className={buttonClasses('primary', 'md')} to="/results">
          Results
        </Link>
      </div>
      <section aria-labelledby="admin-candidates-title" className="space-y-2 rounded-xl border border-slate-200 bg-white p-4">
        <h2 id="admin-candidates-title" className="font-semibold">Candidates</h2>
        <p className="text-sm text-slate-600">See everyone who registered, and where each person is on the day.</p>
        <div className="flex flex-wrap gap-2">
          {LISTS.map(([filter, label]) => (
            <Link key={filter} className={buttonClasses('secondary')} to={`/queue?list=${filter}`}>
              {label}
            </Link>
          ))}
        </div>
      </section>
      <EventsSection board={board.data} onActivated={board.reload} />
      <AccountsSection me={state.profile} />
      <PanelsSection {...board} />
      <SettingsSection eventId={event?.id} />
      <PhotosSection />
      <ProjectorLinkSection eventId={event?.id} />
    </main>
  );
}
