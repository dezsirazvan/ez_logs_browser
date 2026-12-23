# Changelog

## [0.8.0] — 2026-12-23

### Added
- **EZLogs sees when you deploy your app.** Once per open tab, after the first call that carries a person's
  login, the module sends which build the tab runs: a 12-character hash of the address of your app's own
  entry script (`<script type="module" src>`, same origin, path only), the session id and how long the tab has
  been open (EZLogs dates it by its own clock, never the device's). Vite (a Vite app, TanStack Start) names the
  entry after its content and everything it loads (`index-BkX9aP2q.js`), so a deploy changes the hash, a
  reload does not, and every page of one build has the same one. EZLogs
  then says what each deploy changed for real people ("Since the 15:10 deploy, saving a task works again"), in
  the Dashboard, the Timeline, the morning email and over MCP, as it already does for Rails and Next.js apps.
- Nothing for a person who isn't signed in; nothing from a dev server (an editor's preview) or from classic
  scripts (Next.js: its route chunks differ by page; a Next.js app dates deploys with its server agent). Never
  a script's address, its content, or anything on the page. EZLogs keeps only the build and when it was first
  and last seen; the report is never stored as an event, counts only from a session your database recorded,
  and a day's new builds are capped per app and per person.

## [0.7.0] — 2026-12-22

### Added
- **An insert or update made with `.single()` that saved nothing is reported.** When your app inserts or
  updates a table (`POST`, `PATCH` or `PUT` on `/rest/v1/<table>`) with `.single()` and the change did not touch
  exactly one row, Supabase answers `406` with the code `PGRST116` and saves nothing (it changes no row, or rolls
  back the rows it changed), and your app gets an error. The module now reports it as a failed call: with the
  code `no_row` when Supabase says it found no row, else with `PGRST116`. EZLogs shows "Couldn't update vote",
  why: "no row was changed (row-level security, a trigger, or the row is gone)". Before, every `406 PGRST116`
  was dropped, so a vote that was never saved left no trace. Nothing new is sent: the same fields as any
  failure. Supabase's `details` is read in the browser only to tell "no row" from "several rows"; it is never sent.
- Only from supabase-js 2.100.1 on, read from the call's own `X-Client-Info` header (`supabase-js-web/2.100.1`):
  up to 2.100.0, `.maybeSingle()` on a change sends the same request as `.single()` and the client itself turns
  "no row" into no error, so the module cannot tell a failure from a change your app accepts. With an older
  supabase-js, no header or another client, it is dropped as in 0.6.0.
- Not reported, as before: a delete (a row already gone is done, not failed), and a read or a database function
  (`.rpc()`) with `.single()` finding no row (that is how apps ask "does it exist?").

## [0.6.0] — 2026-12-10

### Added
- **A save the database silently skipped is reported.** When your app updates one row by its id alone
  (`PATCH` with `?id=eq.<id>`) and Supabase answers with a success but no row changed (its `Content-Range`
  is `*/…`), the module reports it as a failed call with the code `no_row`. Postgres reports no error when
  row-level security keeps a row from the person, a trigger skips it, or the row is gone, so these saves
  were lost without a trace; EZLogs now shows "Couldn't save job" for that person and that record. Nothing
  new is sent: the same fields as any failure. Not reported: a delete (a second click finds the row gone:
  done, not failed), an update with another filter, an answer without the header.

## [0.5.3] — 2026-12-07

### Fixed
- **A click never claims an unrelated write.** Calls made while a click's window was open kept it open,
  so a poll every second kept a click alive for up to 30 seconds, and an autosave or a heartbeat in that
  time joined the click's action. Now only the click's own work keeps it open: a write, a call to your
  server code, or a read started in the click's first 2 seconds (the data it loads before it saves).
- **Your own `x-correlation-id` is never changed.** With `groupClicks()`, an XHR that already carried the
  header got ours appended to it; it is now left as you set it.

## [0.5.2] — 2026-12-04

### Fixed
- **A click's call to your server code reads first, before the work it set off.** Its report (and a failed call's) is dated when the call was made, not when the answer came back, so the action page lists the request, then the outside calls and row changes it made, in the order they happened. Before, a server function that called an outside service and saved a row showed the request last.

## [0.5.1] — 2026-12-03

### Fixed
- **A failed call to your server code joins what that code did.** When a Supabase Edge Function or server function wrapped by `@ezlogs/server` fails, the failure report now carries the id the function's work used (its `x-ezlogs-correlation` answer), as a successful call's report already did. EZLogs then shows one action: the failed call and the outside service call behind it ("zenquotes.io: too many requests"), not two. A server that answers no EZLogs id keeps the click's own id.

### Changed
- **A click's `GET` to an Edge Function is reported too** (never `HEAD`; never a `GET` that shares the click's id, such as a TanStack loader rerun after a save). EZLogs decides from what the server's work did, never the method your app's code picked: work that wrote (a row, an email, a payment) reads as the person's; work that only read is tied to them only when you turned page views on.

## [0.5.0] — 2026-12-02

### Added
- **A refused change names the record it was about.** When a change to one row by its id fails (PATCH, PUT or DELETE to `/rest/v1/<table>?id=eq.<id>`), the report carries that id (`record_id`) when it is a UUID or a ULID (never a number), so EZLogs shows the failure on that record's page and can say what led to it ("It started when Elena marked booking 'Intro call' as cancelled"). Only the `id` filter, and only when there is exactly one; never another filter, a value or the body. EZLogs keeps it only for a UUID or ULID, from a signed-in person your database recorded, when your database already gave that id to that table (a number is never sent: anyone can count through numbers).
- Two refused changes to different rows in one click are two reports (a retry on the same row is still one).

## [0.4.1] — 2026-11-22

### Added
- **A failed sign-in names the account it tried.** When a sign-in, sign-up, sign-in link or password reset call fails, the report carries the email typed into it (the `email` field of that call's JSON body only; never the password), so the activity log reads "tried to sign in as ana@example.com but it failed". Nothing else changes: other calls, successful calls and other bodies are never read.

## [0.4.0]

Shipped on npm as part of 0.4.1.


- **`groupClicks()`** for any app with an EZLogs agent on its server (Rails, Next.js): a click's
  requests to the app's own server (same origin, fetch and XMLHttpRequest) carry one
  `x-correlation-id`, so the agent groups them into one action. No key, sends nothing.
- With **@ezlogs/server** in the app's server code, the work a click makes the server do reads as
  that person's ("Ana archived 3 tasks", not "App server"). During a click, the click's id also goes
  on the app's own server function calls (same origin; never on an Edge Function, whose CORS could
  refuse it). For a click's write (POST, PUT, PATCH, DELETE; never a read) that the server answered
  as wrapped, the module reports the id the server's work used (`x-ezlogs-correlation`) with the
  method, path, status, time and session id: the same fields as a failure. EZLogs keeps it only once
  that work's changes are recorded.
- A failing server function call now carries the session of the login the call itself sends.
- One click stays one action through a chain of calls: a click's id lasts while the calls it
  started wait for an answer (and a second after each answer, so "save, then reload" stays
  together), at most 30 seconds. Only writes count toward the 10 calls a click may stamp.
- A call that is retried and fails differently each time (no answer, then a 500) is one report: the
  status counts by class (none, 4xx, 5xx) in the once-every-10-seconds check.
- The one check that your Supabase accepts the click header is asked again (after 10 and 20
  seconds) when it got no answer at all (offline, a blocked network); an answer still decides.
- The same failure on two different clicks is two reports; a retry loop within one click is
  still one.

## 0.3.1 (2026-11-21)

- Page views name the record a page shows. Where your route calls a part an id (`:id`, `$taskId`,
  `[post_id]`, `:uuid`) and its value is a database id (a UUID, a ULID or a number), that id is
  sent (`/tasks/b38a12a9-…`), so EZLogs reads "Ana viewed task 'Launch plan'". Any other part
  (`/u/$username`, `/blog/[slug]`, an id-named part holding a name) stays `:id`. A different
  record on the same route is a new page view.

## 0.3.0 (2026-11-21)

- Added: **page views**, only with the new `pages` option (your app's routes) and only while the
  app's owner has page views on in EZLogs. For a signed-in person: the page they opened as the
  matching route (`/tasks/:id`; an address no route matches is "a page"), and the tables it read in
  its first 5 seconds (names only). No query string, title or content; nothing for visitors who
  aren't signed in; nothing stored on the device. At most 30 a minute. Without `pages`, nothing
  changes from 0.2.0.

## 0.2.0 (2026-11-21)

Sends no credential and nothing typed. **Upgrade from 0.1.0.**

- Removed: the login token. 0.1.0 sent it so EZLogs could name the person; a live token is a
  credential, and no app should have to trust a third party with it. Now only the token's
  `session_id` field is sent (read in the browser; not a credential), and EZLogs names the person
  only when your database recorded that session (EZLogs database install 1.3.0).
- Removed: the email typed into a failed sign-in, and Supabase's error message (it can quote what
  was typed). Only Supabase's error code is sent.
- A sign-out is reported only with a session id.

## 0.1.0 (2026-11-21)

First release.

- Reports a failed call from your app to its Supabase backend (database, files, accounts,
  functions) or to its own server functions, and a successful sign-out, to EZLogs.
- Sends the method, path, status, Supabase's error code and message, the call's login token
  (checked by EZLogs against your own project, never stored) and, for a failed sign-in, the
  email that was typed. Never bodies, query strings or passwords.
- One `x-correlation-id` per click on your Supabase calls, once a first call proved your project
  accepts it, so one click shows as one action.
- Never throws, never changes or retries your app's calls; nothing on the server.
