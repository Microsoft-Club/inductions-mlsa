import type { ReactNode } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider.tsx';
import { FullPageMessage } from '../components/FullPageMessage.tsx';
import type { Role } from '../lib/types.ts';


/** Inside StaffLayout (which handles loading and signed-out): shows the page only to these roles. */
export function RequireRole({ roles, children, needsLive = true }: { roles: Role[]; needsLive?: boolean; children: ReactNode }) {
  const { state } = useAuth();
  const [params] = useSearchParams();
  if (state.status !== 'signed_in') return null;
  const { profile } = state;
  const live = profile.events.find(event => event.is_active);
  const requested = params.get('event');
  if (requested && requested !== live?.id) {
    const past = profile.events.find(event => event.id === requested);
    return <Navigate replace to={past ? `/events/${past.id}/results` : '/events'} />;
  }
  if (!live && needsLive && profile.role === 'admin') return <Navigate replace to="/admin" />;
  const role = profile.role === 'admin' ? 'admin' : live?.role;
  if (!role || !roles.includes(role)) {
    return (
      <FullPageMessage title="You don't have access to this page">
        <Link className="font-medium text-brand-600 underline" to="/events">
          My Events
        </Link>
      </FullPageMessage>
    );
  }
  return <>{children}</>;
}
