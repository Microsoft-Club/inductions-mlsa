import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { buttonClasses } from '../components/ActionButton.tsx';
import { useToast } from '../components/Toasts.tsx';
import { errorMessage } from '../lib/api.ts';
import { useApi } from '../lib/ApiProvider.tsx';
import type { BoardSnapshot, Event } from '../lib/types.ts';
import { EventAccess } from './EventAccess.tsx';
import { settingsProblem } from './SettingsSection.tsx';

const field = 'mt-1 block h-10 w-full rounded-md border border-slate-300 px-3 font-normal focus:border-brand-600 focus:ring-2 focus:ring-brand-100 focus:outline-none';
const alertStyle = 'rounded-md bg-red-50 px-3 py-2 text-sm text-red-800';
const dateFormat = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

export function EventsSection({ board, onActivated }: { board?: BoardSnapshot; onActivated: () => void }) {
  const api = useApi();
  const toast = useToast();
  const [events, setEvents] = useState<Event[]>();
  const [revision, setRevision] = useState(0);
  const [listError, setListError] = useState('');
  const [name, setName] = useState('');
  const [minutes, setMinutes] = useState('15');
  const [access, setAccess] = useState<Event | null>(null);
  const [selected, setSelected] = useState<Event | null>(null);
  const [expectedActiveId, setExpectedActiveId] = useState<string | null>(null);
  const [pending, setPending] = useState<'create' | 'activate' | null>(null);
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const event = board?.induction;
  const active = events?.find(item => item.is_active);
  const blocked = Boolean(board && active?.id === board.induction.id && (board.counts.waiting || board.counts.interviewing));
  const activityChanged = selected !== null && (active?.id ?? null) !== expectedActiveId;
  const refresh = () => setRevision(value => value + 1);

  useEffect(() => {
    let current = true;
    setListError('');
    api.listEvents().then(
      list => { if (current) setEvents(list); },
      cause => { if (current) setListError(errorMessage(cause)); },
    );
    return () => { current = false; };
  }, [api, revision, event?.id, event?.name, event?.results_published]);

  useEffect(() => {
    if (selected && !dialog.current?.open) dialog.current?.showModal();
  }, [selected]);

  function confirmChange(item: Event) {
    setExpectedActiveId(active?.id ?? null);
    setSelected(item);
    setError('');
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    const problem = settingsProblem(name, minutes);
    if (problem) { setError(problem); return; }
    setPending('create');
    setError('');
    try {
      await api.createEvent(name.trim(), Number(minutes));
      toast.show(`${name.trim()} created as an inactive event`, 'success');
      setName('');
      refresh();
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setPending(null); }
  }

  async function activate(e: FormEvent) {
    e.preventDefault();
    if (!selected || blocked || activityChanged || pending) return;
    setPending('activate');
    setError('');
    try {
      if (selected.is_active) {
        await api.deactivateEvent(selected.id);
        toast.show(`${selected.name} archived`, 'success');
      } else {
        await api.activateEvent(selected.id, expectedActiveId);
        toast.show(`${selected.name} is now active. Copy the new projector link below.`, 'success');
      }
      dialog.current?.close();
      onActivated();
      refresh();
    } catch (cause) { setError(errorMessage(cause)); refresh(); }
    finally { setPending(null); }
  }

  return (
    <section aria-labelledby="events-title" className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
      <h2 id="events-title" className="font-semibold">Events</h2>
      {listError && <div role="alert" className={alertStyle}>
        {listError} <button type="button" className="ml-2 font-medium underline" onClick={refresh}>Try again</button>
      </div>}
      {!events && !listError && <p role="status" className="text-sm text-slate-600">Loading events…</p>}
      {events && !active && <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700"><strong>No active event.</strong> Manage access, review past results, or activate an event when interviews are ready to begin.</p>}
      {events?.length === 0 && <p className="text-sm text-slate-600">Create your first induction event below.</p>}
      {events && events.length > 0 && <ul aria-label="Induction events" className="divide-y divide-slate-200">
        {[...events].sort((a, b) => Number(b.is_active) - Number(a.is_active)).map(item => (
          <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <p className="text-sm font-medium">{item.name}</p>
              <p className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <span className={`rounded-full px-2 py-0.5 font-medium ${item.is_active ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-700'}`}>{item.is_active ? 'Active' : 'Inactive'}</span>
                <span>Created <time dateTime={item.created_at}>{dateFormat.format(new Date(item.created_at))}</time></span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
            <button id={`manage-access-${item.id}`} type="button" className={buttonClasses('secondary')} aria-expanded={access?.id === item.id}
              aria-controls={access?.id === item.id ? 'event-access' : undefined}
              onClick={() => setAccess(access?.id === item.id ? null : item)} aria-label={`Manage access for ${item.name}`}>Manage access</button>
            {!item.is_active && <Link className={buttonClasses('ghost')} to={`/events/${item.id}/results`} aria-label={`View results for ${item.name}`}>Results</Link>}
            {item.is_active
              ? <button type="button" aria-label={`Archive ${item.name}`} className={buttonClasses('secondary')} disabled={!!pending} onClick={() => confirmChange(item)}>Archive</button>
              : <button type="button" aria-label={`Activate ${item.name}`} className={buttonClasses('secondary')} disabled={!!pending}
                  onClick={() => confirmChange(item)}>Activate</button>}
            </div>
            {access?.id === item.id && <EventAccess event={item} close={() => {
              document.getElementById(`manage-access-${item.id}`)?.focus();
              setAccess(null);
            }} />}
          </li>
        ))}
      </ul>}
      <form noValidate onSubmit={create} className="space-y-3 border-t border-slate-200 pt-4">
        <div>
          <h3 className="text-sm font-semibold">Create an event</h3>
          <p className="text-sm text-slate-600">New events start inactive. {active ? 'Panels and scoring criteria are copied from the active event.' : 'With no active event, the default panels and scoring criteria are used.'}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem_auto] sm:items-end">
          <label className="text-sm font-medium">Event name
            <input className={field} placeholder="Spring 2027" value={name} disabled={!!pending} onChange={e => { setName(e.target.value); setError(''); }} />
          </label>
          <label className="text-sm font-medium">Interview minutes
            <input className={field} type="number" min="1" max="180" value={minutes} disabled={!!pending} onChange={e => { setMinutes(e.target.value); setError(''); }} />
          </label>
          <button className={buttonClasses('primary', 'md')} disabled={!!pending}>{pending === 'create' ? 'Creating…' : 'Create inactive event'}</button>
        </div>
        {error && !selected && <p role="alert" className={alertStyle}>{error}</p>}
      </form>
      {selected && <dialog ref={dialog} aria-labelledby="activate-title" onCancel={e => { if (pending) e.preventDefault(); }}
        onClose={() => { setSelected(null); setError(''); }}
        className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-xl p-5 text-slate-900 shadow-xl backdrop:bg-slate-900/50">
        <form onSubmit={activate} className="space-y-4 text-sm">
          <h3 id="activate-title" className="break-words text-lg font-semibold">{selected.is_active ? 'Archive' : 'Activate'} {selected.name}?</h3>
          {selected.is_active ? <p>The live queue, panels, photo workspace and projector will close. CSV imports and Google Form sync need an active event. Results and staff assignments are kept. You can activate this event again.</p> : <ul className="list-disc space-y-1 pl-5 text-slate-700">
            <li>The queue, panel, projector and results screens switch to this event. Past event data is kept.</li>
            <li>Staff assigned to this event can open their workspace. Panelists choose their panels again. Copy the new projector link from Admin.</li>
            <li>Google Form responses and CSV imports go to this event.</li>
          </ul>}
          {active && !active.results_published && <p className="break-words rounded-md bg-amber-50 px-3 py-2 text-amber-900">
            <strong>{active.name}</strong> has unpublished results. Review or export them before switching.
          </p>}
          {blocked && board && <p role="status" className={alertStyle}>
            {selected.is_active ? 'Archiving' : 'Activation'} is paused. Finish the current queue ({board.counts.waiting} waiting, {board.counts.interviewing} interviewing) to continue.
          </p>}
          {error && <p role="alert" className={alertStyle}>{error}</p>}
          {activityChanged && !error && <p role="status" className={alertStyle}>The active event changed. Close this dialog and review the events list.</p>}
          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-3">
            <button type="button" autoFocus className={buttonClasses('secondary', 'md')} disabled={!!pending} onClick={() => dialog.current?.close()}>No</button>
            <button className={buttonClasses('primary', 'md')} disabled={!!pending || blocked || activityChanged}>
              {pending === 'activate' ? 'Saving…' : 'Yes'}
            </button>
          </div>
        </form>
      </dialog>}
    </section>
  );
}
