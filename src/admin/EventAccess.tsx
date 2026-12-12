import { useEffect, useState } from 'react';
import { ROLE_LABELS } from '../app/homePath.ts';
import { buttonClasses } from '../components/ActionButton.tsx';
import { useToast } from '../components/Toasts.tsx';
import { errorMessage } from '../lib/api.ts';
import { useApi } from '../lib/ApiProvider.tsx';
import type { Account, Event, StaffRole } from '../lib/types.ts';

export function EventAccess({ event, close }: { event: Event; close: () => void }) {
  const api = useApi();
  const toast = useToast();
  const [accounts, setAccounts] = useState<Account[]>();
  const [roles, setRoles] = useState<Record<string, StaffRole | undefined>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let current = true;
    setError('');
    Promise.all([api.listAccounts(), api.listAssignments(event.id)]).then(([people, assigned]) => {
      if (!current) return;
      setRoles(Object.fromEntries(assigned.map(row => [row.profile_id, row.role])));
      setAccounts(people.filter(person => person.role !== 'admin'));
    }, cause => { if (current) setError(errorMessage(cause)); });
    return () => { current = false; };
  }, [api, event.id, revision]);
  async function assign(account: Account, value: StaffRole | '') {
    setBusy(true);
    setError('');
    try {
      await api.setEventAccess(event.id, account.id, value || null);
      setRoles(previous => ({ ...previous, [account.id]: value || undefined }));
      toast.show('Event access updated', 'success');
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }
  const search = query.trim().replace(/^@/, '').toLowerCase();
  const visible = accounts?.filter(account =>
    account.display_name.toLowerCase().includes(search) || account.username.toLowerCase().includes(search));

  return (
    <section id="event-access" aria-labelledby="event-access-title" className="w-full min-w-0 space-y-2 rounded-lg bg-slate-50 p-2.5 sm:p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 id="event-access-title" className="min-w-0 text-sm font-semibold [overflow-wrap:anywhere]">Staff access · {event.name}</h3>
        <button type="button" className={buttonClasses('ghost') + ' shrink-0'} onClick={close} disabled={busy}>Done</button>
      </div>
      {accounts && accounts.length > 6 && (
        <input type="search" aria-label="Find staff" placeholder="Find staff by name or username"
          className="h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 text-base focus-visible:outline-brand-600 sm:max-w-xs sm:text-sm"
          value={query} onChange={e => setQuery(e.target.value)} />
      )}
      {error && <div role="alert" className="rounded-md bg-red-50 px-2.5 py-2 text-sm text-red-800">
        {error}
        {!accounts && <button type="button" className="ml-2 font-medium underline" onClick={() => setRevision(value => value + 1)}>Try again</button>}
      </div>}
      {!accounts && !error && <p role="status" className="text-sm text-slate-600">Loading staff…</p>}
      {accounts?.length === 0 && <p className="text-sm text-slate-600">Create a staff account under Accounts to assign it to this event.</p>}
      {accounts && accounts.length > 0 && visible?.length === 0 && <p role="status" className="text-sm text-slate-600">No matching staff.</p>}
      {visible && visible.length > 0 && (
        <ul aria-label="Staff assignments" className="max-h-52 space-y-1 overflow-y-auto overscroll-contain pr-1 sm:max-h-60">
          {visible.map(account => (
            <li key={account.id} className="grid grid-cols-[minmax(0,1fr)_7.75rem] items-center gap-2 rounded-md bg-white px-2 py-1 sm:grid-cols-[minmax(0,1fr)_9rem]">
              <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
                <p className="font-medium leading-tight">{account.display_name}</p>
                <p className="text-xs text-slate-600">@{account.username}{account.is_active ? '' : ' · Disabled'}</p>
              </div>
              <select aria-label={`${account.display_name} (@${account.username})${account.is_active ? '' : ' · Disabled'}`}
                className="h-9 w-full min-w-0 rounded-md border border-slate-300 bg-white px-1.5 text-sm focus-visible:outline-brand-600 sm:w-36 sm:px-2"
                disabled={busy} value={roles[account.id] ?? ''} onChange={e => void assign(account, e.target.value as StaffRole | '')}>
                <option value="">No access</option>
                {(['panelist', 'queue_manager', 'photographer'] as const).map(role => <option value={role} key={role}>{ROLE_LABELS[role]}</option>)}
              </select>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
