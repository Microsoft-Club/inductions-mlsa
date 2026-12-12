import { FunctionsHttpError, type SupabaseClient } from '@supabase/supabase-js';
import type { AdminUsersCommand } from '../../supabase/functions/admin-users/validate.ts';
import { notAllowed } from './notAllowed.ts';
import { broadcastSubscriber, type Subscribe } from './realtime.ts';
import type {
  Account,
  Event,
  ArchiveSummary,
  StaffRole,
  BoardSnapshot,
  Candidate,
  CandidateRecord,
  CandidateSummary,
  ChatMessage,
  Criterion,
  Decision,
  DisplaySnapshot,
  EvaluationExportRow,
  ImportResult,
  ImportRow,
  InductionSettings,
  InterviewWithPanel,
  MyEvaluationWithInterview,
  PanelInterview,
  PhotoQueueEntry,
  PublishedResult,
  Recommendation,
  ResultRow,
  Scores,
} from './types.ts';

const CANDIDATE_COLUMNS =
  'id, number, reg_number, full_name, email, account_email, phone, department, batch, submitted_at, preferences, answers, status, checked_in_at, decision, photo_taken_at';

export const NETWORK_ERROR = "Can't reach the server. Check the connection and try again.";
export const TIMEOUT_ERROR = 'The server took too long to answer. Check the board before trying again.';
export const PHOTO_TIMEOUT_ERROR = 'The connection is too slow right now. Try again.';
export const NOT_ALLOWED = 'Not allowed';
/**
 * A request went out without a valid sign-in (HTTP 401). After a long connection drop the login token
 * can't be renewed for up to a minute (supabase-js waits that long before retrying a failed renewal),
 * and requests meanwhile go out signed out. It is not a refusal: the next try after renewal works. A
 * session that is really gone (account disabled, deleted) ends with Supabase's own sign-out event.
 */
export const SESSION_ERROR = 'Your sign-in is reconnecting. Try again in a moment.';

/** An action or read failed; `message` is safe to show (usually the database's own short message). */
export class ApiError extends Error {}

export function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'Something went wrong';
}

/** Turns a PostgREST/Postgres error into the message a person should see. */
export function friendlyMessage(error: { message?: string; code?: string }, status?: number): string {
  // Sent without a valid sign-in. Only a signed-in refusal (403) is "Not allowed", which makes the
  // screen check whether the account was just disabled and sign out if so.
  if (status === 401) return SESSION_ERROR;
  if (error.code === '42501') return NOT_ALLOWED; // require_role() and RLS both use this code
  if (status === 0 || /failed to fetch|fetch failed|networkerror/i.test(error.message ?? '')) return NETWORK_ERROR;
  return error.message?.trim() || 'Something went wrong';
}

/** Every call the screens make. One object per client; its methods are stable for React deps. */
export interface Api {
  boardSnapshot(): Promise<BoardSnapshot>;
  /** null for a wrong or regenerated projector key. */
  displaySnapshot(key: string): Promise<DisplaySnapshot | null>;
  serverNow(): Promise<string>;
  listCandidates(inductionId: string): Promise<CandidateSummary[]>;
  getDisplayKey(): Promise<string>;
  checkIn(candidateId: string): Promise<void>;
  undoCheckIn(candidateId: string): Promise<void>;
  /** panelId null = the waiting pool; position null = end of the lane. */
  moveCandidate(candidateId: string, panelId: string | null, position: number | null): Promise<void>;
  skipCandidate(candidateId: string): Promise<void>;
  /** Returns the new interview's id, or null when nobody is sitting in that panel and the person was lined up for it instead. */
  sendIn(candidateId: string, panelId: string): Promise<string | null>;
  undoSendIn(interviewId: string): Promise<void>;
  endInterview(interviewId: string): Promise<void>;
  reopenInterview(interviewId: string): Promise<void>;
  /** After End: tells the queue desk the panel is ready for the next person (15 seconds after End at the earliest). */
  markPanelReady(interviewId: string): Promise<void>;
  /** Returns the new panel's id. */
  addPanel(): Promise<string>;
  deletePanel(panelId: string): Promise<void>;
  importCandidates(rows: ImportRow[]): Promise<ImportResult>;
  /** Takes a Google Form sync warning off the board. */
  dismissFormWarning(warningId: string): Promise<void>;
  subscribeBoard(): Subscribe;
  subscribeDisplay(key: string): Subscribe;

  // Panelists (and admins on /panel)
  /** null = not sitting in any panel. */
  setMyPanel(panelId: string | null): Promise<void>;
  candidate(candidateId: string): Promise<Candidate>;
  /** The panel's latest 30 interviews, newest first (cancelled ones left out). */
  panelInterviews(panelId: string): Promise<PanelInterview[]>;
  /** The panel's ended interviews the signed-in person hasn't evaluated, however long ago; newest first. */
  pendingInterviews(panelId: string): Promise<PanelInterview[]>;
  /** These interviews with their panel, if they are in the induction and weren't cancelled. */
  interviewsById(ids: string[], inductionId: string): Promise<InterviewWithPanel[]>;
  criteria(inductionId: string): Promise<Criterion[]>;
  interviewMessages(interviewId: string): Promise<ChatMessage[]>;
  /** `id` comes from the browser so a retry after a failed send can't post twice. */
  postMessage(interviewId: string, body: string, id: string): Promise<ChatMessage>;
  evaluationCount(interviewId: string): Promise<number>;
  /**
   * This person's own evaluations in the induction, with their interviews (cancelled ones left out).
   * Admins can read everyone's, hence the explicit user id.
   */
  myEvaluations(userId: string, inductionId: string): Promise<MyEvaluationWithInterview[]>;
  submitEvaluation(interviewId: string, scores: Scores, recommendation: Recommendation, comments: string): Promise<void>;
  subscribeInterview(interviewId: string): Subscribe;

  // Admins
  staffArchiveSummary(id: string): Promise<ArchiveSummary>;
  listAssignments(id: string): Promise<Array<{ profile_id: string; role: StaffRole }>>;
  setEventAccess(eventId: string, profileId: string, role: StaffRole | null): Promise<void>;
  archivedEventResults(id: string): Promise<{ event: InductionSettings; rows: ResultRow[]; criteria: Criterion[] }>;
  listEvents(): Promise<Event[]>;
  createEvent(name: string, minutes: number): Promise<string>;
  deactivateEvent(id: string): Promise<void>;
  activateEvent(id: string, expectedActiveId?: string | null): Promise<void>;
  listAccounts(): Promise<Account[]>;
  /** Create, reset a password, disable or enable, through the admin-users edge function. */
  manageAccount(command: AdminUsersCommand): Promise<void>;
  induction(): Promise<InductionSettings>;
  updateSettings(name: string, targetMinutes: number): Promise<void>;
  /** Returns the new projector key; old links stop working at once. */
  regenerateDisplayKey(): Promise<string>;
  resultsTable(): Promise<ResultRow[]>;
  candidateRecord(candidateId: string): Promise<CandidateRecord>;
  evaluationsExport(): Promise<EvaluationExportRow[]>;
  setDecision(candidateId: string, decision: Decision): Promise<void>;
  setResultsPublished(published: boolean): Promise<void>;
  /** Takes someone out of the panel they are sitting in (for people who forgot to leave). */
  removeFromPanel(userId: string): Promise<void>;

  // Anyone
  publishedResults(): Promise<PublishedResult[]>;

  // Photos (photographer, queue manager, admin; panelists view)
  /** Everyone waiting, for the photographer's screen. */
  photoQueue(): Promise<PhotoQueueEntry[]>;
  /** Saves the photo (already shrunk to a JPEG); resolves to its photo_taken_at. */
  uploadPhoto(candidateId: string, jpeg: Blob): Promise<string>;
  /** The photo for this version (photo_taken_at); null when there is none. */
  photoBlob(candidateId: string, version: string): Promise<Blob | null>;
  /** Admins: how many candidates have a photo. */
  photoCount(): Promise<number>;
  /** Admins: deletes every photo file and record; resolves to how many records were cleared. */
  deleteAllPhotos(): Promise<number>;
}

/** How photo requests reach /api/photos. The browser uses fetch; tests route them to the handler. */
export type PhotoFetch = (url: string, init: RequestInit) => Promise<Response>;

export interface ApiOptions {
  /** Give up on a call after this long, so one stalled request can't hold up every later reload. */
  timeoutMs?: number;
  /** import_candidates handles hundreds of rows in one transaction; it gets longer. Deleting all photos too. */
  importTimeoutMs?: number;
  photoFetch?: PhotoFetch;
}

type QueryResponse = { data: unknown; error: { message?: string; code?: string } | null; status: number };

export function createApi(
  client: SupabaseClient,
  { timeoutMs = 15_000, importTimeoutMs = 60_000, photoFetch = (url, init) => fetch(url, init) }: ApiOptions = {},
): Api {
  function fail(error: { message?: string; code?: string }, status?: number): ApiError {
    const message = friendlyMessage(error, status);
    if (message === NOT_ALLOWED) notAllowed.emit();
    return new ApiError(message);
  }

  /** Runs one query with a deadline. An action that times out may still have gone through, hence the message. */
  async function send<T>(query: (signal: AbortSignal) => PromiseLike<QueryResponse>, limitMs = timeoutMs): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), limitMs);
    let response: QueryResponse;
    try {
      response = await query(controller.signal);
    } catch {
      throw new ApiError(controller.signal.aborted ? TIMEOUT_ERROR : NETWORK_ERROR);
    } finally {
      clearTimeout(timer);
    }
    if (controller.signal.aborted) throw new ApiError(TIMEOUT_ERROR);
    if (response.error) throw fail(response.error, response.status);
    return response.data as T;
  }

  const rpc = <T,>(fn: string, args?: Record<string, unknown>, limitMs?: number) =>
    send<T>((signal) => client.rpc(fn, args).abortSignal(signal), limitMs);

  /** One request to the photo API with the signed-in user's token and a deadline. */
  async function photoRequest(path: string, init: RequestInit = {}, limitMs = timeoutMs): Promise<Response> {
    const { data } = await client.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new ApiError(SESSION_ERROR); // the token is being renewed (see SESSION_ERROR)
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), limitMs);
    let response: Response;
    try {
      response = await photoFetch(`/api/photos${path}`, {
        ...init,
        headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });
    } catch {
      throw new ApiError(controller.signal.aborted ? PHOTO_TIMEOUT_ERROR : NETWORK_ERROR);
    } finally {
      clearTimeout(timer);
    }
    if (response.ok || (response.status === 404 && !init.method)) return response;
    if (response.status === 401) throw new ApiError(SESSION_ERROR);
    if (response.status === 403) throw fail({ message: NOT_ALLOWED, code: '42501' }, 403);
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(body?.error?.trim() || 'Something went wrong');
  }

  return {
    boardSnapshot: () => rpc<BoardSnapshot>('board_snapshot'),
    displaySnapshot: (key) => rpc<DisplaySnapshot | null>('display_snapshot', { p_key: key }),
    serverNow: () => rpc<string>('server_now'),
    listCandidates: (inductionId) =>
      send<CandidateSummary[]>((signal) =>
        client
          .from('candidates')
          .select('id, number, full_name, reg_number, status')
          .eq('induction_id', inductionId)
          .order('number')
          .abortSignal(signal),
      ),
    getDisplayKey: () => rpc<string>('get_display_key'),
    checkIn: (candidateId) => rpc<void>('check_in', { p_candidate_id: candidateId }),
    undoCheckIn: (candidateId) => rpc<void>('undo_check_in', { p_candidate_id: candidateId }),
    moveCandidate: (candidateId, panelId, position) =>
      rpc<void>('move_candidate', { p_candidate_id: candidateId, p_panel_id: panelId, p_position: position }),
    skipCandidate: (candidateId) => rpc<void>('skip_candidate', { p_candidate_id: candidateId }),
    sendIn: (candidateId, panelId) => rpc<string | null>('send_in', { p_candidate_id: candidateId, p_panel_id: panelId }),
    undoSendIn: (interviewId) => rpc<void>('undo_send_in', { p_interview_id: interviewId }),
    endInterview: (interviewId) => rpc<void>('end_interview', { p_interview_id: interviewId }),
    reopenInterview: (interviewId) => rpc<void>('reopen_interview', { p_interview_id: interviewId }),
    markPanelReady: (interviewId) => rpc<void>('mark_panel_ready', { p_interview_id: interviewId }),
    addPanel: () => rpc<string>('add_panel'),
    deletePanel: (panelId) => rpc<void>('delete_panel', { p_panel_id: panelId }),
    importCandidates: (rows) => rpc<ImportResult>('import_candidates', { p_rows: rows }, importTimeoutMs),
    dismissFormWarning: (warningId) => rpc<void>('dismiss_form_warning', { p_id: warningId }),
    subscribeBoard: () => broadcastSubscriber(client, 'board', true),
    subscribeDisplay: (key) => broadcastSubscriber(client, `display:${key}`, false),

    setMyPanel: (panelId) => rpc<void>('set_my_panel', { p_panel_id: panelId }),
    removeFromPanel: (userId) => rpc<void>('remove_from_panel', { p_user_id: userId }),
    async candidate(candidateId) {
      const row = await send<Candidate | null>((signal) =>
        client.from('candidates').select(CANDIDATE_COLUMNS).eq('id', candidateId).abortSignal(signal).maybeSingle(),
      );
      if (!row) throw new ApiError('Candidate not found');
      return row;
    },
    panelInterviews: (panelId) =>
      send<PanelInterview[]>((signal) =>
        client
          .from('interviews')
          .select('id, status, started_at, ended_at, candidate:candidates(id, number, full_name)')
          .eq('panel_id', panelId)
          .neq('status', 'cancelled')
          .order('started_at', { ascending: false })
          .limit(30)
          .abortSignal(signal),
      ),
    pendingInterviews: (panelId) => rpc<PanelInterview[]>('my_pending_interviews', { p_panel_id: panelId }),
    interviewsById: (ids, inductionId) =>
      send<InterviewWithPanel[]>((signal) =>
        client
          .from('interviews')
          .select('id, status, started_at, ended_at, panel_id, panel:panels(name), candidate:candidates(id, number, full_name)')
          .in('id', ids)
          .eq('induction_id', inductionId)
          .neq('status', 'cancelled')
          .abortSignal(signal),
      ),
    criteria: (inductionId) =>
      send<Criterion[]>((signal) =>
        client
          .from('evaluation_criteria')
          .select('key, label, category, sort_order')
          .eq('induction_id', inductionId)
          .order('sort_order')
          .abortSignal(signal),
      ),
    interviewMessages: (interviewId) => rpc<ChatMessage[]>('interview_messages', { p_interview_id: interviewId }),
    postMessage: (interviewId, body, id) =>
      rpc<ChatMessage>('post_message', { p_interview_id: interviewId, p_body: body, p_id: id }),
    evaluationCount: (interviewId) => rpc<number>('evaluation_count', { p_interview_id: interviewId }),
    myEvaluations: (userId, inductionId) =>
      send<MyEvaluationWithInterview[]>((signal) =>
        client
          .from('evaluations')
          .select(
            'interview_id, scores, recommendation, comments, updated_at, ' +
              'interview:interviews!inner(id, status, started_at, ended_at, panel:panels(name), candidate:candidates(id, number, full_name))',
          )
          .eq('panelist_id', userId)
          .eq('interview.induction_id', inductionId)
          .neq('interview.status', 'cancelled')
          .abortSignal(signal),
      ),
    submitEvaluation: (interviewId, scores, recommendation, comments) =>
      rpc<void>('submit_evaluation', {
        p_interview_id: interviewId,
        p_scores: scores,
        p_recommendation: recommendation,
        p_comments: comments,
      }),
    subscribeInterview: (interviewId) => broadcastSubscriber(client, `interview:${interviewId}`, true),

    staffArchiveSummary: id => rpc('staff_archive_summary', { p_event_id: id }),
    listAssignments: id => send(signal => client.from('event_memberships').select('profile_id,role').eq('event_id', id).abortSignal(signal)),
    setEventAccess: (eventId, profileId, role) => rpc('set_event_access', { p_event_id: eventId, p_profile_id: profileId, p_role: role }),
    archivedEventResults: id => rpc('archived_event_results', { p_event_id: id }),
    listEvents: () => send<Event[]>(signal => client.from('inductions')
      .select('id,name,is_active,created_at,results_published').order('created_at', { ascending: false }).abortSignal(signal)),
    createEvent: (name, minutes) => rpc<string>('admin_create_event', { p_name: name, p_target_interview_minutes: minutes }),
    deactivateEvent: id => rpc<void>('admin_deactivate_event', { p_event_id: id }),
    activateEvent: (id, expectedActiveId) => rpc<void>('admin_activate_event', {
      p_event_id: id, p_expected_active_id: expectedActiveId,
    }),
    listAccounts: () =>
      send<Account[]>((signal) =>
        client
          .from('profiles')
          .select('id, username, display_name, role, is_active, current_panel_id')
          .order('username')
          .abortSignal(signal),
      ),
    async manageAccount(command) {
      let result;
      try {
        result = await client.functions.invoke('admin-users', { body: command, timeout: timeoutMs });
      } catch {
        throw new ApiError(NETWORK_ERROR);
      }
      const { error } = result;
      if (!error) return;
      if (error instanceof FunctionsHttpError) {
        const response = error.context as Response;
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        const message =
          response.status === 401 ? SESSION_ERROR : response.status === 403 ? NOT_ALLOWED : body?.error?.trim() || 'Something went wrong';
        if (message === NOT_ALLOWED) notAllowed.emit();
        throw new ApiError(message);
      }
      const cause = (error as { context?: { name?: string } }).context;
      throw new ApiError(cause?.name === 'AbortError' || cause?.name === 'TimeoutError' ? TIMEOUT_ERROR : NETWORK_ERROR);
    },
    async induction() {
      const row = await send<InductionSettings | null>((signal) =>
        client
          .from('inductions')
          .select('id, name, target_interview_minutes, results_published')
          .eq('is_active', true)
          .abortSignal(signal)
          .maybeSingle(),
      );
      if (!row) throw new ApiError('No active induction');
      return row;
    },
    updateSettings: (name, targetMinutes) =>
      rpc<void>('update_settings', { p_name: name, p_target_minutes: targetMinutes }),
    regenerateDisplayKey: () => rpc<string>('regenerate_display_key'),
    resultsTable: () => rpc<ResultRow[]>('results_table'),
    candidateRecord: (candidateId) => rpc<CandidateRecord>('candidate_record', { p_candidate_id: candidateId }),
    evaluationsExport: () => rpc<EvaluationExportRow[]>('evaluations_export'),
    setDecision: (candidateId, decision) => rpc<void>('set_decision', { p_candidate_id: candidateId, p_decision: decision }),
    setResultsPublished: (published) => rpc<void>('set_results_published', { p_published: published }),

    publishedResults: () => rpc<PublishedResult[]>('published_results'),

    photoQueue: () => rpc<PhotoQueueEntry[]>('photo_queue'),
    async uploadPhoto(candidateId, jpeg) {
      const response = await photoRequest(`/${candidateId}`, { method: 'PUT', body: jpeg, headers: { 'Content-Type': 'image/jpeg' } });
      return ((await response.json()) as { photo_taken_at: string }).photo_taken_at;
    },
    async photoBlob(candidateId, version) {
      const response = await photoRequest(`/${candidateId}?v=${encodeURIComponent(version)}`);
      return response.status === 404 ? null : await response.blob();
    },
    photoCount: () => rpc<number>('photo_count'),
    async deleteAllPhotos() {
      const response = await photoRequest('', { method: 'DELETE' }, importTimeoutMs);
      return ((await response.json()) as { deleted: number }).deleted;
    },
  };
}
