/**
 * @ezlogs/browser: tells EZLogs when a call from your app to its Supabase backend fails, so your
 * activity log shows "Task creation failed (it already exists)" or "Sign-in failed (wrong email or
 * password)" next to everything your database records.
 *
 *   // src/ezlogs.ts, imported on the first line of the file that loads first in the browser
 *   import { init } from "@ezlogs/browser";
 *   init({ key: "ezlpub_…", supabaseUrl: import.meta.env.VITE_SUPABASE_URL });
 *
 * What it sends, for a call to your Supabase project (database, files, accounts, functions) or to
 * your app's own server functions (`/_serverFn/…`) that failed (status 400 or more, or no answer;
 * a call your app cancelled is not a failure; `.single()` finding no row only for an insert or update of a
 * table, from supabase-js 2.100.1), for
 * an update of one row by its id that changed no row (Postgres reports no error when row-level security keeps
 * a row from the person, or it is gone; the answer's Content-Range says no row), for a successful sign-out, and for a click's call
 * (a GET only to an Edge Function, never HEAD) to your app's server code answered as wrapped by @ezlogs/server:
 * the method, the table, function or bucket the call was for, the status, Supabase's error code,
 * the time, the click's id (below) and the Supabase session id. Nothing else.
 *
 * Server code (0.4.0): during a click, the click's id also goes on your app's own server function
 * calls (same origin; never on an Edge Function, whose CORS could refuse it). @ezlogs/server passes
 * it on to the database and answers with the id its work used; for a click's write (not a read), the
 * module reports that id with the session, so the server's work reads as the person's.
 *
 * Who it was: the session id is the `session_id` field inside the call's own login token, read
 * here; the token itself never leaves. A session id is not a credential (nothing can be opened
 * with it), and EZLogs names the person only when your database recorded that session.
 *
 * What it never sends: login tokens or any other credential, passwords, error messages, request or
 * response bodies, query strings, file names. Two exceptions, so you see what a failure was about:
 * when a sign-in, sign-up, sign-in link or password reset call fails, the email typed into it (read
 * from that call's own JSON body, the `email` field only; never the password); and when a change to
 * one row by its id fails (PATCH, PUT or DELETE with `?id=eq.<id>`), that id when it is a database id
 * (UUID, number, ULID), so the failure shows on that record's page. Never another filter or a value.
 *
 * One click, one action: in the two seconds after a click, a form submit or Enter, it adds one
 * `x-correlation-id` header to your app's Supabase calls, so EZLogs groups that click's changes and
 * failures. Only after one request to your project's public settings endpoint (with your app's own
 * public API key, sent only to your own project) proved your Supabase accepts that header, so an
 * app call is never sent with a header it would refuse.
 *
 * Page views (only with `pages`, when the app's owner turned them on in EZLogs): which page a
 * signed-in person opened, named only by the route list you pass (`["/tasks", "/tasks/:taskId"]`):
 * a page not in it is sent as "a page", never its address. A record's id is sent only where the
 * route calls the part an id and its value is a database id (UUID, ULID, number). With it, the tables that page read in
 * its first 5 seconds (names only, never what was read). Never a query string, a fragment, a title
 * or anything on the page. Nothing for a person who isn't signed in. Nothing is stored on the device.
 *
 * Deploys (0.8.0): once per open tab, after the first call carrying a person's login, which build of
 * your app the tab runs: a short hash of the address of your app's own entry script (Vite names it after
 * its content, so a deploy changes it), the session id and how long the tab has been open. EZLogs uses it only
 * to see when you deployed, so it can say what each deploy changed. Never a script's address or content.
 *
 * It never throws, never changes or retries your app's calls, and does nothing on the server. If
 * EZLogs is down, slow or blocked, your app works exactly the same.
 */

export interface InitOptions {
  /** Your EZLogs browser key (`ezlpub_…`). Public by design: it can only send failure reports. */
  key: string;
  /** Your Supabase project URL, as your Supabase client uses it. */
  supabaseUrl: string;
  /**
   * Page views (version 0.3.0): your app's page routes, as patterns: fixed parts as written, each
   * changing part as `:name` (`$name` and `[name]` work too), a catch-all as `*`. Only these name a
   * page; leave it out and no page view is ever recorded. EZLogs records them only while the
   * app's owner has page views on.
   */
  pages?: string[];
  /** Where reports go. Only for tests. */
  endpoint?: string;
}

interface Report {
  kind: "failure" | "sign_out" | "server_call";
  method: string;
  path: string;
  status: number;
  code?: string;
  correlation_id?: string;
  session_id?: string;
  account?: string; // a failed account call: the email typed into it
  record_id?: string; // a failed change to one row by its id: that id, never another filter or value
  at: string;
}

// Which build of the app this tab runs (0.8.0): once per tab, from a signed-in person, so EZLogs can
// date a deploy. A short hash of the app's own script addresses, never anything a person typed or saw.
interface VersionReport {
  kind: "version";
  version: string;
  session_id: string;
  age: number; // ms since the tab loaded the build (the server dates it by its own clock), not since sign-in
}

interface PageViewReport {
  kind: "page_view";
  page: string | null;
  tables: string[];
  correlation_id: string;
  session_id: string;
  at: string;
}

// One route of the app: its segments, each a fixed word, a parameter or a final catch-all.
type Route = Array<{ word: string } | { param: true; id: boolean } | { rest: true }>;

interface Call {
  method: string;
  path: string;
  supabase: boolean;
  server: boolean; // the app's own server code: a server function, or an Edge Function
  sessionId?: string;
  account?: string;
  recordId?: string; // a change to one row named by its id (?id=eq.<id>): the record it was about
  oneRow?: boolean; // an update of one row by its id alone: an answer saying no row changed is a lost save
  single?: boolean; // a 406 PGRST116 can only be `.single()`: an insert or update by supabase-js 2.100.1 or later
  correlationId?: string;
  gesture?: { until: number; inflight: number };
  started: number; // when the call was made: its report's time, so it reads before the work it set off
}

const DEFAULT_ENDPOINT = "https://app.ezlogs.io/api/ingest/browser";
const SUPABASE_AREAS = /^\/(rest|storage|auth|functions)\/v1(\/|$)/;
const STAMPED_AREAS = /^\/(rest|storage|auth)\/v1(\/|$)/; // Edge Functions set their own CORS
const EDGE_FUNCTION = /^\/functions\/v1\/[^/]+$/;
const CLICK = /^ezl_\d{13}_[0-9a-f]{8}$/;
const SERVER_FUNCTION = /^\/_serverFn\//;
const STORAGE_PREFIXES = new Set(["public", "sign", "authenticated", "info", "list", "upload"]);
const GESTURE_MS = 2_000;
const GESTURE_AFTER_MS = 1_000; // a click's chain: the next call starts after the previous answered
const GESTURE_MAX_MS = 30_000; // never longer, even if a call of the click never answers
const GESTURE_CALLS = 10; // writes per click; reads are stamped too and never counted
const PROBE_TRIES = 3;
const REPEAT_MS = 10_000;
const PER_MINUTE = 20;
const MAX_BODY_BYTES = 15_000;
const STATE = Symbol.for("ezlogs.browser");
const PAGE_READS_MS = 5_000;
const PAGE_TABLES = 10;
const PAGE_VIEWS_PER_MINUTE = 30;
const MAX_ROUTES = 500;
const WORD = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const TABLE = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;
// A route parameter the app itself calls an id ("id", "taskId", "post_id", "uuid")...
const ID_PARAM = /^(?:id|uuid|[A-Za-z][A-Za-z0-9]*(?:Id|ID|Uuid|UUID)|[a-z][a-z0-9]*_(?:id|uuid))$/;
// ...whose value is a database id (UUID, number, ULID): only then is it sent, so the page names its
// record. A name, a slug or a phone number never passes both.
// A refused row's id worth sending: a UUID or a ULID, never a number.
const ROW_ID = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9A-HJKMNP-TV-Z]{26})$/i;
const RECORD_ID = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d{1,19}|[0-9A-HJKMNP-TV-Z]{26})$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Fetch = typeof fetch;

/** Starts reporting. Safe to call more than once and on the server (it does nothing there). */
export function init(options: InitOptions): void {
  try {
    const w = typeof window === "undefined" ? undefined : (window as Window & { [STATE]?: true });
    if (!w || typeof w.fetch !== "function" || w[STATE]) return;
    const key = String(options?.key ?? "");
    const supabase = new URL(String(options?.supabaseUrl ?? ""));
    if (!key.startsWith("ezlpub_") || !/^https?:$/.test(supabase.protocol)) return;
    w[STATE] = true;
    start(w, key, supabase.origin, options.endpoint || DEFAULT_ENDPOINT, routesOf(options.pages));
  } catch {
    // never break the app
  }
}

function start(w: Window, key: string, supabaseOrigin: string, endpoint: string, routes: Route[] | undefined): void {
  const original: Fetch = w.fetch;
  const send: Fetch = (...args) => original.apply(w, args);
  const queue: Array<Report | PageViewReport | VersionReport> = [];
  const build = buildOf(w);
  let buildSent = false;
  const recent = new Map<string, number>();
  let sentThisMinute = 0;
  let minuteStart = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let probe: "waiting" | "asking" | "yes" | "no" = "waiting";
  let probeTries = 0;
  let probeAgainAt = 0;
  // A click's id lasts 2 seconds, and while the calls it started are still waiting for an answer
  // (plus a second after each answer), so a chain of calls (save, then reload) stays one action.
  let gesture: { id: string; until: number; ends: number; writes: number; inflight: number } | undefined;


  // One correlation id per click, submit or Enter, for the app's next few Supabase calls.
  const onGesture = (event: Event) => {
    try {
      if (event.type === "keydown" && (event as KeyboardEvent).key !== "Enter") return;
      const now = Date.now();
      gesture = { id: correlationId(), until: now + GESTURE_MS, ends: now + GESTURE_MAX_MS, writes: 0, inflight: 0 };
    } catch {
      gesture = undefined;
    }
  };
  for (const type of ["click", "submit", "keydown"]) {
    try {
      w.document?.addEventListener(type, onGesture, { capture: true, passive: true });
    } catch {
      // no document: no gestures
    }
  }

  // Stamp only once a request proved this Supabase answers one carrying the header (its CORS
  // allows it), so an app call is never sent with it before that and none is ever lost. Asked
  // once, of the project's public settings endpoint (answers 200), with the app's own public key.
  // No answer at all (offline, a blocked network, or a refused CORS check, which looks the same)
  // is asked again later, at most 3 times; an answer decides for good.
  const askOnce = (apikey: string) => {
    probe = "asking";
    probeTries += 1;
    send(`${supabaseOrigin}/auth/v1/settings`, { method: "GET", headers: { apikey, "x-correlation-id": correlationId() } })
      .then((r) => { probe = r.ok ? "yes" : "no"; }, () => {
        probe = probeTries < PROBE_TRIES ? "waiting" : "no";
        probeAgainAt = Date.now() + 10_000 * probeTries;
      });
  };

  const flush = (all = false) => {
    timer = undefined;
    for (let posts = 0; queue.length > 0 && posts < (all ? 3 : 1); posts++) {
      const reports = queue.splice(0, 10);
      const body = JSON.stringify({ key, reports });
      if (body.length > MAX_BODY_BYTES) continue; // cannot happen with these fields; never send more
      send(endpoint, { method: "POST", body, keepalive: true, credentials: "omit", mode: "cors",
                       headers: { "Content-Type": "text/plain" } }).catch(() => undefined);
    }
    if (queue.length > 0) timer = setTimeout(flush, 1_000);
  };

  const report = (r: Report) => {
    const now = Date.now();
    // A retry loop within one click is one report; the same failure on another click is reported.
    // A retry may fail differently each time (no answer, then a 500): the status counts by class.
    // A change to another row is another failure.
    const repeat = `${r.kind} ${r.method} ${r.path} ${Math.floor(r.status / 100)} ${r.code ?? ""} ${r.correlation_id ?? ""} ${r.record_id ?? ""}`;
    if ((recent.get(repeat) ?? 0) > now - REPEAT_MS) return;
    recent.set(repeat, now);
    if (recent.size > 200) recent.clear();
    if (now - minuteStart > 60_000) { minuteStart = now; sentThisMinute = 0; }
    if (sentThisMinute >= PER_MINUTE) return;
    sentThisMinute += 1;
    queue.push(r);
    timer ??= setTimeout(flush, 1_000);
  };

  // Page views: the open view collects the tables read in its first seconds, then is queued.
  let view: { page: string | null; id: string; tables: Set<string>; session?: string; until: number; timer?: ReturnType<typeof setTimeout> } | undefined;
  let lastSession: string | undefined;
  let lastPage: string | null | undefined; // the page of the newest view, open or sent
  let viewsThisMinute = 0;
  let viewsMinuteStart = Date.now();
  const closeView = () => {
    const v = view;
    view = undefined;
    if (!v) return;
    if (v.timer) clearTimeout(v.timer);
    const session = v.session;
    if (!session) return; // not signed in, or unknown: never recorded
    const now = Date.now();
    if (now - viewsMinuteStart > 60_000) { viewsMinuteStart = now; viewsThisMinute = 0; }
    if (viewsThisMinute >= PAGE_VIEWS_PER_MINUTE) return;
    viewsThisMinute += 1;
    queue.push({ kind: "page_view", page: v.page, tables: [...v.tables], correlation_id: v.id, session_id: session,
                 at: new Date(v.until - PAGE_READS_MS).toISOString() });
    timer ??= setTimeout(flush, 1_000);
  };
  const openView = () => {
    if (!routes) return;
    const page = pageOf(routes, pathOf(w));
    if (page === lastPage) return; // the same page again (a filter, a replaceState, a hash)
    lastPage = page;
    closeView();
    const g = gesture && gesture.until > Date.now() ? gesture : undefined;
    const until = Date.now() + PAGE_READS_MS;
    // The person signed in while the page was open: who was at its start, or whose login its reads carried.
    view = { page, id: g ? g.id : correlationId(), tables: new Set(), until, session: lastSession };
    view.timer = setTimeout(() => { try { closeView(); } catch { /* never break the app */ } }, PAGE_READS_MS);
  };
  // Who is signed in now, from what Supabase last accepted: a call with a person's login sets it,
  // one without (signed out, anonymous) clears it, as do a sign-out and a refused login. A table
  // refusing a signed-in person (its access rules) is not the session ending.
  const onAnswer = (call: Call, status: number) => {
    if (call.path === "/auth/v1/logout" || (call.path.startsWith("/auth/v1/") && (status === 401 || status === 403))) {
      lastSession = undefined;
      return;
    }
    if (status < 200 || status >= 300) return;
    lastSession = call.sessionId;
    const age = build && call.sessionId && !buildSent ? tabAge(w) : undefined;
    if (build && call.sessionId && age !== undefined) {
      buildSent = true;
      queue.push({ kind: "version", version: build, session_id: call.sessionId, age });
      timer ??= setTimeout(flush, 1_000);
    }
    onRead(call);
  };
  const onRead = (call: Call) => {
    const v = view;
    if (!v || Date.now() > v.until) return;
    if (call.sessionId) v.session = call.sessionId;
    if (call.method !== "GET") return;
    const table = call.path.match(/^\/rest\/v1\/([^/]+)$/)?.[1];
    if (table && TABLE.test(table) && v.tables.size < PAGE_TABLES) v.tables.add(table);
  };
  if (routes) {
    try {
      const history = w.history;
      for (const name of ["pushState", "replaceState"] as const) {
        const originalMethod = history[name];
        history[name] = function (this: History, ...args: Parameters<History["pushState"]>) {
          const result = originalMethod.apply(this, args);
          try { openView(); } catch { /* never break the app */ }
          return result;
        };
      }
      w.addEventListener("popstate", () => { try { openView(); } catch { /* fine */ } });
      w.addEventListener("hashchange", () => { try { openView(); } catch { /* fine */ } });
      openView();
    } catch {
      // no history: no page views
    }
  }

  // Leaving or hiding the page (mobile browsers often never fire pagehide): send what waits.
  const leave = () => {
    try {
      closeView();
      if (timer) clearTimeout(timer);
      flush(true);
    } catch {
      // fine
    }
  };
  try {
    w.addEventListener("pagehide", leave);
    w.document?.addEventListener("visibilitychange", () => { if (w.document?.visibilityState === "hidden") leave(); });
  } catch {
    // fine without them
  }

  const watched: Fetch = function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
    let call: Call | undefined;
    let args: [RequestInfo | URL, RequestInit | undefined] = [input, init];
    try {
      call = describe(w, supabaseOrigin, input, init);
      if (call?.supabase && probe === "waiting" && Date.now() >= probeAgainAt) {
        const apikey = headersOf(input, init)?.get("apikey");
        if (apikey && apikey.length <= 2_000) askOnce(apikey);
      }
      const write = call !== undefined && call.method !== "GET" && call.method !== "HEAD";
      const now = Date.now();
      const g = gesture && now < gesture.ends && (gesture.until > now || gesture.inflight > 0) &&
                !(write && gesture.writes >= GESTURE_CALLS) ? gesture : undefined;
      if (call && g) {
        if (write) g.writes += 1;
        // Only the click's own work keeps its window open: a write, a call to the app's server code,
        // or a read started in the click's first GESTURE_MS (the data it loads before it saves). A
        // read started later (a poll every second, a background refetch) is stamped while the window
        // is open but never extends it, so an unrelated write made later never joins the click.
        const clickStart = g.ends - GESTURE_MAX_MS;
        if (write || call.server || now <= clickStart + GESTURE_MS) {
          g.inflight += 1;
          call.gesture = g;
        }
        call.correlationId = g.id;
        // The click's id goes on calls to the app's own server functions (same origin: nothing can
        // refuse it) and on Supabase once it proved it accepts the header. Never on an Edge Function:
        // its CORS could refuse it (its answer says which click its work belongs to instead).
        const stamp = (call.server && !call.supabase) || (call.supabase && probe === "yes" && STAMPED_AREAS.test(call.path));
        if (stamp && typeof input === "string" && plain(init)) {
          const headers = new Headers(init?.headers);
          if (!headers.has("x-correlation-id")) headers.set("x-correlation-id", g.id);
          args = [input, { ...init, headers }];
        }
      }
    } catch {
      call = undefined;
      args = [input, init];
    }
    const result = original.apply(w, args);
    if (call) {
      const c = call;
      const answered = () => {
        const g = c.gesture;
        if (!g) return;
        c.gesture = undefined;
        g.inflight -= 1;
        g.until = Math.max(g.until, Date.now() + GESTURE_AFTER_MS);
      };
      result.then(answered, answered).catch(() => undefined);
      result.then(
        (response) => {
          try {
            if (c.supabase) onAnswer(c, response.status);
            // A click's call to the app's server code, answered as wrapped by @ezlogs/server with the id
            // its work used: it names who did that work. EZLogs decides from what that work did. A GET only
            // when its work has an id of its own (an Edge Function's): a GET that shares the click's id
            // (a TanStack loader rerun after a save) is not this click's work of its own; never HEAD.
            const worked = response.headers?.get?.("x-ezlogs-correlation") ?? "";
            const read = c.method === "GET" || c.method === "HEAD";
            if (c.server && c.correlationId && response.status < 400 && (!read || (c.method === "GET" && worked !== c.correlationId)) &&
                response.headers?.get?.("x-ezlogs") === "1" && CLICK.test(worked)) {
              const session = c.sessionId ?? lastSession;
              if (session) report({ kind: "server_call", method: c.method, path: c.path, status: response.status,
                                    correlation_id: worked, session_id: session, at: new Date(c.started).toISOString() });
            }
            // A failure answered by that server code carries the id its work used too, so the failure and
            // its cause (an outside service that refused) are one action, never two.
            if (c.server && c.correlationId && response.status >= 400 && response.headers?.get?.("x-ezlogs") === "1" &&
                CLICK.test(worked)) {
              c.correlationId = worked;
            }
            onResponse(c, response, report);
          } catch {
            // never break the app
          }
        },
        (error: unknown) => {
          try {
            // A call the app cancelled (navigation, unmount, abortSignal) is not a failure.
            if ((error as { name?: string })?.name === "AbortError" || init?.signal?.aborted) return;
            report(failure(c, 0, undefined));
          } catch {
            // never break the app
          }
        }
      );
    }
    return result;
  } as Fetch;
  w.fetch = watched;
}

// Headers and init objects the module may read and copy without consuming or losing anything:
// none, a plain object, an array or a Headers instance. Anything else is left untouched.
function plain(init?: RequestInit): boolean {
  if (init === undefined) return true;
  if (Object.getPrototypeOf(init) !== Object.prototype) return false;
  const h = init.headers;
  return h === undefined || Array.isArray(h) || h instanceof Headers || Object.getPrototypeOf(h) === Object.prototype;
}

// The call's headers, read without consuming them (undefined for anything unusual). Used for two
// things only: the app's public `apikey`, for the one CORS check above to the app's own project,
// and the session id inside the login token. Neither the key nor the token is ever sent to EZLogs.
function headersOf(input: RequestInfo | URL, init?: RequestInit): Headers | undefined {
  if (!plain(init)) return undefined;
  return new Headers(init?.headers ?? (typeof input === "object" && "headers" in input ? (input as Request).headers : undefined));
}

// The `session_id` field of the call's login token (decoded here, never sent): Supabase's random
// id for this sign-in, which EZLogs matches with the session your database recorded.
function sessionIdOf(headers: Headers | undefined): string | undefined {
  const payload = headers?.get("authorization")?.match(/^Bearer\s+[\w-]+\.([\w-]+)\.[\w-]*$/)?.[1];
  if (!payload || payload.length > 8_000) return undefined;
  try {
    const sid = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")))?.session_id;
    return typeof sid === "string" && UUID.test(sid) ? sid.toLowerCase() : undefined;
  } catch {
    return undefined;
  }
}

function describe(w: Window, supabaseOrigin: string, input: RequestInfo | URL, init?: RequestInit): Call | undefined {
  const href = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
  const url = new URL(href, w.location?.href);
  const supabase = url.origin === supabaseOrigin && SUPABASE_AREAS.test(url.pathname);
  const serverFunction = url.origin === w.location?.origin && SERVER_FUNCTION.test(url.pathname);
  if (!supabase && !serverFunction) return undefined;
  // A refresh of an expired session failing is the session ending, not something the person did.
  if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "refresh_token") return undefined;

  const method = String(init?.method || (typeof input === "object" && "method" in input ? (input as Request).method : "GET")).toUpperCase();
  if (!/^[A-Z]{1,10}$/.test(method)) return undefined; // nothing odd ever goes into a report
  const path = serverFunction ? "/_serverFn" : shortPath(url.pathname);
  const call: Call = { method, path, supabase, server: serverFunction || (supabase && EDGE_FUNCTION.test(path)), started: Date.now() };
  // The login the call itself carries (a Supabase call; a server function the app sends it to).
  const sessionId = sessionIdOf(headersOf(input, init));
  if (sessionId) call.sessionId = sessionId;
  if (supabase && accountCall(url)) {
    const account = emailOf(init?.body);
    if (account) call.account = account;
  }
  const recordId = supabase ? rowIdOf(method, url) : undefined;
  if (recordId) call.recordId = recordId;
  if (supabase && oneRowChange(method, url)) call.oneRow = true;
  if (supabase && /^(?:POST|PATCH|PUT)$/.test(method) && /^\/rest\/v1\/[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(url.pathname) &&
      singleOnly(headersOf(input, init)?.get("x-client-info"))) call.single = true;
  return call;
}

// supabase-js up to 2.100.0 sends `.maybeSingle()` on a change as it sends `.single()` and turns "0 rows" into no
// error itself; from 2.100.1 `.maybeSingle()` asks for a list, so a change answered 406 PGRST116 was `.single()`,
// and the app was told it failed. Read from the client's own header (`supabase-js-web/2.100.1`); anything else
// (no header, another client, an older or a pre-release version) leaves it unknown.
function singleOnly(clientInfo: string | null | undefined): boolean {
  const v = clientInfo?.match(/^supabase-js-[a-z-]{0,20}\/(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/);
  if (!v) return false;
  const [major, minor, patch] = [Number(v[1]), Number(v[2]), Number(v[3])];
  return major > 2 || (major === 2 && (minor > 100 || (minor === 100 && patch >= 1)));
}

// An update of one row of a table by its id filter alone (any id: nothing of it is sent), so no row changed
// means the save was lost. Never a delete (a second click, a retry or another tab finds the row already
// gone: done, not failed), another filter (a guard like `deleted_at=is.null` rightly matches nothing the
// second time), a PUT (an upsert writes a row either way) or an RPC.
function oneRowChange(method: string, url: URL): boolean {
  if (method !== "PATCH" || !/^\/rest\/v1\/[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(url.pathname)) return false;
  const keys = [...url.searchParams.keys()];
  const ids = url.searchParams.getAll("id");
  return ids.length === 1 && /^eq\..+$/.test(ids[0]!) && keys.every((k) => k === "id" || k === "select");
}

// A change to one row of a table by its id (PATCH, PUT or DELETE on /rest/v1/<table>?id=eq.<id>):
// that id, when it is a UUID or a ULID (a number is never sent: anyone can count through numbers, so
// EZLogs would not keep it), so a refused change names the record it was about. Only the `id` filter,
// and only one; never another filter, a value or the body.
function rowIdOf(method: string, url: URL): string | undefined {
  if (!/^(?:PATCH|PUT|DELETE)$/.test(method) || !/^\/rest\/v1\/[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(url.pathname)) return undefined;
  const ids = url.searchParams.getAll("id");
  const id = ids.length === 1 ? ids[0]!.match(/^eq\.(.+)$/)?.[1] : undefined;
  if (!id || !ROW_ID.test(id)) return undefined;
  return UUID.test(id) ? id.toLowerCase() : id;
}

// Account calls whose failure names the account tried: a password sign-in, a sign-up, a sign-in link,
// a password reset. Never a refresh (no email in it) or anything else.
function accountCall(url: URL): boolean {
  const p = url.pathname;
  if (p === "/auth/v1/token") return url.searchParams.get("grant_type") === "password";
  return p === "/auth/v1/signup" || p === "/auth/v1/otp" || p === "/auth/v1/magiclink" || p === "/auth/v1/recover";
}

// The `email` field of the call's own JSON body, nothing else; only an address that looks like one.
// The charset EZLogs masks on shared links: anything else (a password typed into the email box) is dropped.
const EMAIL = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,}$/;
function emailOf(body: unknown): string | undefined {
  if (typeof body !== "string" || body.length > 4_000) return undefined;
  try {
    const email = JSON.parse(body)?.email;
    return typeof email === "string" && EMAIL.test(email.trim()) ? email.trim().toLowerCase() : undefined;
  } catch {
    return undefined;
  }
}

// The part of a Supabase path that names the call: /rest/v1/<table>, /rest/v1/rpc/<fn>,
// /functions/v1/<fn>, /auth/v1/<endpoint>, /storage/v1/object/<bucket>. Never a file name or an id.
function shortPath(pathname: string): string {
  const parts = pathname.split("/").filter(Boolean);
  if (parts[0] === "storage" && parts[2] === "object") {
    let rest = parts.slice(3);
    if (rest[0] && STORAGE_PREFIXES.has(rest[0])) rest = rest.slice(rest[0] === "upload" ? 2 : 1);
    return `/${["storage", "v1", "object", ...rest.slice(0, 1)].join("/")}`;
  }
  const keep = parts[0] === "rest" && parts[2] === "rpc" ? 4 : 3;
  return `/${parts.slice(0, keep).join("/")}`.slice(0, 200);
}

function onResponse(call: Call, response: Response, report: (r: Report) => void): void {
  if (call.path === "/auth/v1/logout" && response.ok) {
    if (call.sessionId) report({ ...failure(call, response.status, undefined), kind: "sign_out" });
    return;
  }
  // PostgREST answers a change that touched no row with a success and Content-Range "*/*" ("*/0" when
  // counted); one that touched a row with "0-0/…". No row for a change to one row by its id is a save
  // that did not happen, and the person was not told.
  if (call.oneRow && response.status >= 200 && response.status < 300 &&
      (response.headers?.get?.("content-range") ?? "").startsWith("*/")) {
    report(failure(call, response.status, NO_ROW));
    return;
  }
  if (response.status < 400) return;
  if (!call.supabase) {
    report(failure(call, response.status, undefined));
    return;
  }
  // Supabase's error code only ("23505", "invalid_credentials"): never its message, which can quote
  // what was typed.
  response.clone().text().then((text) => {
    let code: string | undefined;
    let details = "";
    try {
      const body = JSON.parse(text.slice(0, 4_000));
      code = [body?.error_code, body?.code].find((v) => typeof v === "string");
      if (typeof body?.details === "string") details = body.details; // read here only, never sent
    } catch {
      // not JSON: status only
    }
    // `.single()` that did not get exactly one row. On a read (or a database function) it is how many apps
    // ask "does it exist?", not a failure. On an insert or update of a table by a client where only `.single()`
    // can get it, nothing was saved (PostgREST changes no row, or rolls back the rows it changed) and the app was
    // told: reported, as `no_row` when PostgREST says it found no row. Never a delete: a row already gone is done.
    if (response.status === 406 && code === "PGRST116") {
      if (!call.single) return;
      if (/\b0 rows\b/.test(details)) code = NO_ROW;
    }
    report(failure(call, response.status, code));
  }).catch(() => report(failure(call, response.status, undefined)));
}

// Our own code for a change that touched no row (never a Supabase code): the server words it.
const NO_ROW = "no_row";

function failure(call: Call, status: number, code: string | undefined): Report {
  const safeCode = code && /^[A-Za-z0-9_]{1,60}$/.test(code) ? code : undefined;
  return { kind: "failure", method: call.method, path: call.path, status, code: safeCode, correlation_id: call.correlationId,
           session_id: call.sessionId, account: call.account, record_id: call.recordId, at: new Date(call.started).toISOString() };
}

// The build this tab runs: a hash of the addresses of the app's own entry scripts (`<script type="module"
// src>`, same origin, path only, sorted). Vite (a Vite SPA, TanStack Start) names the entry after its content
// and the content of everything it loads (index-BkX9aP2q.js), so a deploy changes it, a reload does not, and
// every page of one build has the same one. Never a preload or a route's chunk: those differ by the page a
// person opens first. Only names carrying such a hash count: a dev server (an editor's preview, localhost)
// serves /src/main.tsx and /@vite/client, so it has no build and sends nothing. Classic scripts (Next.js,
// webpack) send nothing: their route chunks are scripts too; a Next.js app dates deploys with its server agent.
function buildOf(w: Window): string | undefined {
  try {
    const origin = w.location.origin;
    const paths = new Set<string>();
    const doc = w.document;
    if (!doc) return undefined;
    const sources: string[] = [];
    for (const el of Array.from(doc.querySelectorAll('script[type="module"][src]'))) {
      const src = el.getAttribute("src");
      if (src) sources.push(src);
    }
    for (const src of sources) {
      const url = new URL(src, w.location.href);
      if (url.origin === origin && url.pathname.length <= 500 && builtName(url.pathname)) paths.add(url.pathname);
    }
    if (paths.size === 0) return undefined;
    const text = [...paths].sort().join("\n");
    return fnv(text, 0x811c9dc5) + fnv(text, 0x050c5d1f).slice(0, 4);
  } catch {
    return undefined;
  }
}

// A file named after its content: a run of 8 or more name characters with a digit or both cases, right
// before .js (index-BkX9aP2q.js, main-app-0f3a1b2c3d4e.js, app.3f9a1c2b.mjs), never a plain word (vendor-components.js).
const BUILT = /[.\-_]([A-Za-z0-9_-]{8,})\.m?js$/;
function builtName(path: string): boolean {
  const token = path.match(BUILT)?.[1];
  return !!token && (/\d/.test(token) || (/[a-z]/.test(token) && /[A-Z]/.test(token)));
}

// How long this tab has been open (ms), by the tab's own monotonic clock: never the device's wall clock,
// which may be off by hours. Undefined where the browser cannot say.
function tabAge(w: Window): number | undefined {
  const now = w.performance?.now?.();
  return typeof now === "number" && Number.isFinite(now) && now >= 0 ? Math.round(now) : undefined;
}

function fnv(text: string, seed: number): string {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

function correlationId(): string {
  const bytes = new Uint8Array(4);
  globalThis.crypto.getRandomValues(bytes);
  return `ezl_${Date.now()}_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

// The app's routes, as given in `pages`: anything odd in it is skipped, never guessed.
function routesOf(pages: unknown): Route[] | undefined {
  if (!Array.isArray(pages)) return undefined;
  const routes: Route[] = [];
  for (const page of pages.slice(0, MAX_ROUTES)) {
    if (typeof page !== "string" || !page.startsWith("/")) continue;
    const parts = page.split("/").filter(Boolean);
    const route: Route = [];
    let ok = parts.length <= 8;
    parts.forEach((part, i) => {
      const last = i === parts.length - 1;
      if (part === "*" || (part === "$" && last)) { if (last) route.push({ rest: true }); else ok = false; }
      else if (/^(?::|\$)([A-Za-z_]\w*)\??$/.test(part) || /^\[([A-Za-z_]\w*)\]$/.test(part)) {
        const name = part.replace(/^[:$[]|[\]?]$/g, "");
        route.push({ param: true, id: ID_PARAM.test(name) });
      }
      else if (WORD.test(part.toLowerCase())) route.push({ word: part.toLowerCase() });
      else ok = false;
    });
    if (ok) routes.push(route);
  }
  return routes;
}

// The route a path matches, as a pattern ("/tasks/:id"), the most specific when several do; null
// when none does. Only the route's own words leave, and a record's id where the route says it is
// one ("/tasks/b38a12a9-…"); never any other segment of the address.
function pageOf(routes: Route[], pathname: string): string | null {
  const raw = pathname.split("/").filter(Boolean);
  const parts = raw.map((p) => p.toLowerCase());
  let best: { pattern: string; score: number } | undefined;
  for (const route of routes) {
    let words = 0;
    let matched = true;
    let i = 0;
    for (; i < route.length; i++) {
      const seg = route[i]!;
      if ("rest" in seg) { i = parts.length; break; }
      const part = parts[i];
      if (part === undefined) { matched = false; break; }
      if ("word" in seg) {
        if (seg.word !== part) { matched = false; break; }
        words += 1;
      }
    }
    if (!matched || (i < parts.length)) continue;
    const pattern = "/" + route.map((seg, k) => {
      if ("word" in seg) return seg.word;
      if ("param" in seg) return seg.id && RECORD_ID.test(raw[k]!) ? raw[k]! : ":id";
      return "*";
    }).join("/");
    // The most specific: a word beats a parameter, which beats a catch-all; an exact route beats one
    // ending in a catch-all ("/" over "/*", "/tasks/new" over "/tasks/:id" over "/tasks/*").
    const params = route.filter((seg) => "param" in seg).length;
    const score = words * 4 + params * 2 + (route.some((seg) => "rest" in seg) ? 0 : 1);
    if (!best || score > best.score) best = { pattern, score };
  }
  return best ? best.pattern : null;
}

// The app's path: the URL's, or a hash router's ("/#/tasks/7" is "/tasks/7"). Never the query.
function pathOf(w: Window): string {
  const hash = w.location?.hash ?? "";
  if (hash.startsWith("#/")) return hash.slice(1).split("?")[0]!;
  return w.location?.pathname ?? "/";
}

const GROUP_STATE = Symbol.for("ezlogs.browser.groupClicks");

/**
 * One click, one action, for any web app (Rails, Next.js, anything with an EZLogs agent on its
 * server): during a click, a form submit or Enter, the requests the page makes to its own server
 * (same origin, fetch and XMLHttpRequest) carry one `x-correlation-id`, so the server agent groups
 * that click's requests into one action. Needs no key and sends nothing anywhere: it only adds that
 * header to the page's own same-origin requests (which nothing can refuse). Safe to call more than
 * once and on the server (it does nothing there).
 */
export function groupClicks(): void {
  try {
    const w = typeof window === "undefined" ? undefined : (window as Window & { [GROUP_STATE]?: true });
    if (!w || typeof w.fetch !== "function" || w[GROUP_STATE]) return;
    w[GROUP_STATE] = true;
    let gesture: { id: string; until: number; ends: number; inflight: number } | undefined;
    const active = () => {
      const now = Date.now();
      return gesture && now < gesture.ends && (gesture.until > now || gesture.inflight > 0) ? gesture : undefined;
    };
    const onGesture = (event: Event) => {
      try {
        if (event.type === "keydown" && (event as KeyboardEvent).key !== "Enter") return;
        const now = Date.now();
        gesture = { id: correlationId(), until: now + GESTURE_MS, ends: now + GESTURE_MAX_MS, inflight: 0 };
      } catch {
        gesture = undefined;
      }
    };
    for (const type of ["click", "submit", "keydown"]) {
      try { w.document?.addEventListener(type, onGesture, { capture: true, passive: true }); } catch { /* no document */ }
    }
    const sameOrigin = (href: string) => {
      try { return new URL(href, w.location?.href).origin === w.location?.origin; } catch { return false; }
    };
    const settle = (g: { until: number; inflight: number }) => {
      g.inflight -= 1;
      g.until = Math.max(g.until, Date.now() + GESTURE_AFTER_MS);
    };

    const original: Fetch = w.fetch;
    w.fetch = function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
      let args: [RequestInfo | URL, RequestInit | undefined] = [input, init];
      let g: ReturnType<typeof active>;
      try {
        g = active();
        const href = typeof input === "string" ? input : input instanceof URL ? input.href : undefined;
        if (g && href !== undefined && sameOrigin(href) && plain(init)) {
          const headers = new Headers(init?.headers);
          if (!headers.has("x-correlation-id")) headers.set("x-correlation-id", g.id);
          args = [input, { ...init, headers }];
          g.inflight += 1;
        } else {
          g = undefined;
        }
      } catch {
        g = undefined;
        args = [input, init];
      }
      const result = original.apply(w, args);
      if (g) { const s = g; result.then(() => settle(s), () => settle(s)).catch(() => undefined); }
      return result;
    } as Fetch;

    const XHR = (w as unknown as { XMLHttpRequest?: typeof XMLHttpRequest }).XMLHttpRequest;
    if (XHR?.prototype) {
      const open = XHR.prototype.open;
      const send = XHR.prototype.send;
      const setHeader = XHR.prototype.setRequestHeader;
      const marks = new WeakMap<XMLHttpRequest, { same: boolean; write: boolean; own: boolean }>();
      XHR.prototype.open = function (this: XMLHttpRequest, ...openArgs: unknown[]) {
        try {
          const method = String(openArgs[0] ?? "GET").toUpperCase();
          marks.set(this, { same: sameOrigin(String(openArgs[1])), write: method !== "GET" && method !== "HEAD", own: false });
        } catch { /* fine */ }
        return (open as (...a: unknown[]) => void).apply(this, openArgs);
      } as typeof XHR.prototype.open;
      // The app's own x-correlation-id on this request: ours is never appended to it.
      XHR.prototype.setRequestHeader = function (this: XMLHttpRequest, name: string, value: string) {
        try {
          const mark = marks.get(this);
          if (mark && String(name).toLowerCase() === "x-correlation-id") mark.own = true;
        } catch { /* fine */ }
        return setHeader.call(this, name, value);
      };
      XHR.prototype.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
        try {
          const mark = marks.get(this);
          const g = mark?.same ? active() : undefined;
          if (g && mark && !mark.own) {
            setHeader.call(this, "x-correlation-id", g.id);
            // A write, or a read started in the click's first GESTURE_MS, keeps the click's window
            // open; a later read (a poll) never extends it.
            if (mark.write || Date.now() <= g.ends - GESTURE_MAX_MS + GESTURE_MS) {
              g.inflight += 1;
              this.addEventListener("loadend", () => settle(g), { once: true });
            }
          }
        } catch { /* never break the request */ }
        return send.call(this, body);
      };
    }
  } catch {
    // never break the app
  }
}
