import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider.tsx';
import { buttonClasses } from '../components/ActionButton.tsx';
import { FullPageMessage } from '../components/FullPageMessage.tsx';
import { errorMessage } from '../lib/api.ts';
import { useApi } from '../lib/ApiProvider.tsx';
import type { ArchiveSummary, AssignedEvent } from '../lib/types.ts';
import { ArchivedResultsPage } from '../results/ResultsPage.tsx';
import { homePath, ROLE_LABELS } from './homePath.ts';

function eventPath(event: AssignedEvent) {
  if (!event.is_active) return `/events/${event.id}/results`;
  if (event.role === 'admin') return '/admin';
  return `${homePath(event.role)}?event=${event.id}`;
}

export function MyEventsPage() {
  const { state, refreshAccess } = useAuth();
  useEffect(() => {
    document.title = 'My Events · MLSA Induction';
    void refreshAccess();
  }, [refreshAccess]);
  if (state.status !== 'signed_in') return null;
  const { profile } = state;
  return <main className="mx-auto max-w-3xl space-y-4 p-4 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-xl font-semibold">My Events</h1>
      {profile.role === 'admin' && <Link className={buttonClasses('secondary')} to="/admin">Manage events</Link>}
    </div>
    {profile.events.length === 0 ? <p className="rounded-xl border border-slate-200 bg-white p-4">
      {profile.role === 'admin' ? 'No events yet. Open Manage events to create your first induction.' : 'No event assignments yet. Ask a club admin for access.'}
    </p> :
      <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white px-4">
        {profile.events.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
          <div className="min-w-0 [overflow-wrap:anywhere]"><strong>{item.name}</strong><p className="text-sm text-slate-600">
            {item.is_active ? 'Active' : 'Inactive · Read-only'} · {ROLE_LABELS[item.role]}
          </p></div>
          <Link className={buttonClasses(item.is_active ? 'primary' : 'secondary')}
            aria-label={`${item.is_active ? 'Open workspace' : 'View results'} for ${item.name}`}
            to={eventPath(item)}>
            {item.is_active ? 'Open workspace' : 'View results'}
          </Link>
        </li>)}
      </ul>}
  </main>;
}

export function EventArchive() {
  const { state } = useAuth();
  const { eventId } = useParams();
  if (state.status !== 'signed_in' || !eventId) return null;
  if (state.profile.role === 'admin') return <ArchivedResultsPage />;
  const assignment = state.profile.events.find(item => item.id === eventId && !item.is_active);
  if (!assignment) return <FullPageMessage title="This archive is unavailable"><Link to="/events">My Events</Link></FullPageMessage>;
  return <StaffArchive key={eventId + assignment.role} id={eventId} panelist={assignment.role === 'panelist'} />;
}

function StaffArchive({ id, panelist }: { id: string; panelist: boolean }) {
  const api = useApi();
  const [report, setReport] = useState<ArchiveSummary>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let generation = 0;
    const load = async () => {
      const current = ++generation;
      try {
        const next = await api.staffArchiveSummary(id);
        if (current === generation) { setReport(next); setError(''); }
      } catch (e) {
        if (current === generation) { setReport(undefined); setError(errorMessage(e)); }
      }
    };
    void load();
    window.addEventListener('focus', load);
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 30_000);
    return () => { generation++; window.removeEventListener('focus', load); clearInterval(timer); };
  }, [api, id, revision]);
  if (!report) return <FullPageMessage title={error || 'Loading event results…'}>
    {error && <button type="button" className={buttonClasses('secondary')} onClick={() => {
      setError('');
      setRevision(value => value + 1);
    }}>Try again</button>}
  </FullPageMessage>;
  return <main className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6">
    <header>
      <p className="text-sm text-slate-600">Inactive event · Read-only</p>
    <h1 className="text-xl font-semibold [overflow-wrap:anywhere]">Results · {report.name}</h1>
    </header>
    <dl className="grid grid-cols-3 divide-x rounded-xl border border-slate-200 bg-white py-3 text-center">
      {Object.entries({ Registered: report.registered, Attended: report.attended, Interviewed: report.interviewed }).map(([label, count]) =>
        <div key={label}><dt className="text-sm text-slate-600">{label}</dt><dd className="text-xl font-semibold tabular-nums">{count}</dd></div>)}
    </dl>
    <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 [overflow-wrap:anywhere]">
      <h2 className="font-semibold">Published selections</h2>
      {!report.published ? <p>Selections have not been published.</p> : report.selections.length === 0 ? <p>No published selections.</p> :
        <ul>{report.selections.map(person => <li key={person.reg_number}>{person.full_name} · {person.reg_number}</li>)}</ul>}
    </section>
    {panelist && <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 [overflow-wrap:anywhere]">
      <h2 className="font-semibold">My submitted evaluations</h2>
      {report.evaluations.length === 0 ? <p>You have no submitted evaluations for this event.</p> :
        <ul className="divide-y">{report.evaluations.map(row => <li key={row.interview_id} className="space-y-1 py-2">
          <strong>{row.name}</strong><p>Recommendation · {row.recommendation.replaceAll('_', ' ')}</p>
          <dl>{Object.entries(row.scores).map(([key, score]) => <div className="flex gap-2" key={key}><dt>{report.criteria[key] ?? key}</dt><dd>{score ?? '—'}</dd></div>)}</dl>
          {row.comments && <p className="whitespace-pre-wrap">{row.comments}</p>}
        </li>)}</ul>}
    </section>}
  </main>;
}
