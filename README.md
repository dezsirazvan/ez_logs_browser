# @ezlogs/browser

Tells [EZLogs](https://ezlogs.io) when a call from your app to its Supabase backend fails, and when
someone signs out. Your EZLogs activity log then shows what failed for whom, next to every change
your database records:

- "Sign-in failed (wrong email or password)"
- "Task creation failed (it already exists)"
- "Attachment upload failed (the file is too large)"

It works with any app on Supabase, including apps built with Lovable, Bolt and v0. Use it together
with the EZLogs database install, which records what your app changed and who did it.

## What it sends, and what it never sends

| Sent, only for a call that failed (or an update of one row that changed no row, below), a sign-out, or a click's write to your server code (below) | Never sent |
|---|---|
| the method (`POST`, `PATCH`, …) | login tokens or any other credential |
| the table, function or bucket the call was for | passwords, names, any other id or email |
| the status (`409`, or `0` when there was no answer) | error messages (they can quote what was typed) |
| Supabase's error code (`23505`, `invalid_credentials`) | request or response bodies, query strings (except the one id below), file names |
| the time, and the id of the click it belongs to | your Supabase API key |
| the Supabase session id (below) | |
| for a failed sign-in, sign-up, sign-in link or password reset: the email typed into it, so you see which account was tried | |
| for a failed change to one row by its id (`PATCH`/`PUT`/`DELETE` with `?id=eq.<id>`): that database id when it is a UUID or a ULID (never a number), so the failure shows on that record's page | |

An update of one row by its id alone (`PATCH` with `?id=eq.<id>`, no other filter) that Supabase answered
with a success but no row changed (its `Content-Range` says `*/…`: row-level security kept the row from the
person, a trigger skipped it, or the row is gone) counts as a call that failed (0.6.0): Postgres reports no
error there, so without it the save was lost without a trace. Same fields as any failure, with the code
`no_row`. Not reported: a delete (a second click or a retry finds the row already gone, which is done, not
failed), an update with another filter (a guard such as `deleted_at=is.null` rightly matches nothing the
second time), and an answer without the header.

An insert or update of a table made with `.single()` (`POST`, `PATCH` or `PUT` on `/rest/v1/<table>`) that
Supabase answered `406` with the code `PGRST116` saved nothing, and counts as a call that failed (0.7.0): with the
code `no_row` when Supabase says it found no row, else `PGRST116`. Supabase's `details` is read in the browser only
to tell those apart, never sent. Only when the call's own `X-Client-Info` header says supabase-js 2.100.1 or later:
up to 2.100.0, `.maybeSingle()` on a change sends the same request and the client accepts "no row" itself, so with an
older supabase-js (or no header) it is dropped as before. A delete is never reported this way (a row already gone is done).

It reads no request body, except the `email` field of a failed account call (never its password).
Successful calls are not reported, except a sign-out and one more: a click's call to your app's own
server code (`/_serverFn/…`, or an Edge Function; a `GET` only to an Edge Function, never `HEAD`)
that @ezlogs/server answered as wrapped. For that one it sends the method, the path (`/_serverFn`, never which function; an Edge
Function's name), the status, the time, the id the server's work used and the session id. EZLogs
decides from what that work did, never from the method: a write (a row changed, an email sent, a
payment made) reads as that person's; work that only read is tied to them only when you turned page
views on. A failed call to that server code carries the same id (0.5.1), so the failure and the
outside call behind it read as one action. A call your
app cancelled (navigation, unmount, an abort signal) is not a failure, and a session refresh failing
and a read (or a database function) with `.single()` finding no row are not reported either.

**Who it was.** Supabase puts a random `session_id` inside each login token. The module reads that
one field from the call's token, in the browser, and sends only it; the token never leaves. A
session id is not a credential: nothing can be signed in to or opened with it. The EZLogs database
install records each new session's id and user (`auth.sessions`: those two columns only), so EZLogs
names the person only when your own database recorded that session. Otherwise the failure shows as
"Someone", as does a failed sign-in (there is no session yet).

**One click, one action.** In the two seconds after a click, a form submit or Enter, it adds one
`x-correlation-id` header to your app's Supabase calls (at most 10, never to Edge Functions, which
set their own CORS rules), so EZLogs groups everything that click changed and what failed. It does
so only after one request to your project's public settings endpoint, with your app's own public
API key and to your own project only, proved your Supabase accepts that header.

## Install

```sh
npm install @ezlogs/browser
```

Put `init` in its own file, and import that file on the first line of the file that loads first in
the browser, so it runs before your Supabase client is created (some supabase-js versions keep the
`fetch` they find at that moment):

```ts
// src/ezlogs.ts
import { init } from "@ezlogs/browser";

init({ key: "ezlpub_…", supabaseUrl: import.meta.env.VITE_SUPABASE_URL });
```

| App | First line of |
|---|---|
| TanStack Start (Lovable's current template) | `src/routes/__root.tsx`: `import "../ezlogs";` |
| Vite with `src/main.tsx` | `src/main.tsx`: `import "./ezlogs";` |
| Next.js | a `"use client"` component rendered first in the root layout (use `process.env.NEXT_PUBLIC_SUPABASE_URL`) |

If your `package.json` has `"sideEffects": false` (Lovable's template does), list that file instead,
for example `"sideEffects": ["./src/ezlogs.ts"]`. Otherwise the build drops `import "./ezlogs";`
because it imports no names. To check, search the built JavaScript for your key.

So that later edits (yours or your AI builder's) keep it working, add a note to `AGENTS.md`, which
Lovable, Cursor and Codex read:

```md
## EZLogs
- `src/ezlogs.ts` and its import on the first line of `src/routes/__root.tsx` report failed calls to EZLogs.
  Keep both, and keep that import first.
- Keep `./src/ezlogs.ts` listed in package.json "sideEffects", if that field exists.
- The database's `ezlogs` schema records the activity log: never drop or change it in a migration (a
  migration calling `ezlogs.name_records` is fine).
- When you add a table people will read about that has no name, title, number or label column, propose
  its name with `ezlogs.name_records` and add it only once approved.
```

Your browser key is on the EZLogs install page. It is public by design (it sits in your app's
JavaScript): it can only send failure reports, never read anything.

## Turn it off

- **Now, without a deploy:** revoke this app's browser key on EZLogs' **Install & keys** page. From that moment
  EZLogs refuses and keeps nothing it sends.
- **Remove it:** delete the `init` file and its import, then `npm uninstall @ezlogs/browser` (an AI builder does
  it when asked to "remove EZLogs").

## Page views (optional, 0.3.0; records 0.3.1)

Off unless you turn on **Page views** for the app in EZLogs (Install & keys →
Lovable · Bolt · v0) and pass your app's routes:

```ts
init({ key: "ezlpub_…", supabaseUrl: import.meta.env.VITE_SUPABASE_URL,
       pages: ["/", "/tasks", "/tasks/:taskId", "/settings", "/u/:username"] });
```

Then, for a signed-in person, it sends which page they opened, as the matching route (`/tasks/:taskId`),
and the tables that page read in its first 5 seconds (names only). They read in EZLogs as
"Ana viewed task 'Launch plan'".

- A page is named **only** by your route list: fixed parts as written, each changing part as
  `:name` with your router's own parameter name (`$name` and `[name]` work too), a catch-all as
  `*`. An address that matches no route is sent as "a page", never as itself. The most specific
  route wins (`/tasks/new` over `/tasks/:id`).
- The record a page shows: where your route calls a part an id (`:id`, `$taskId`, `[post_id]`,
  `:uuid`) and its value is a database id (a UUID, a ULID or a number), that id is sent
  (`/tasks/b38a12a9-…`), and EZLogs names the record as your database named it then: "Ana viewed
  task 'Launch plan'". EZLogs keeps the id only when it is a record your database sent it, or of a
  table the page read; any other part (`/u/$username`, `/blog/[slug]`) is never sent.
- Never a query string, a fragment, the page title or anything on the page; never what a read
  returned. Nothing for a person who isn't signed in. Nothing is stored on the device.
- A route change is `pushState`, `replaceState`, the back button or a hash change (hash routers,
  `/#/tasks`, are read by the path after `#`); the same route again (a filter changing the query
  string) is not a new view. At most 30 page views a minute.
- The person is whoever was signed in while the page was open, from the login your app's own
  Supabase calls carry. After a sign-out, or once calls carry no login, nobody is named and nothing
  is sent.
- EZLogs records them only while page views are on for the app: turning them off stops them at once.

Mention it in your privacy notice, for example: "We record which pages signed-in users open, to
keep an activity log of who did what in our app. EZLogs processes it for us, hosted in the EU." In
the EU, sending what a person opens may need their consent unless it is needed for the service you
give them: you decide, as the controller.

## Deploys

From 0.8.0, once per open tab, after the first call that carries a person's login, the module sends which
build of your app the tab runs: a 12-character hash of the address of your app's own entry script (the
`<script type="module" src>` Vite writes, same origin, path only), the session id and how long the tab has
been open. Vite names the entry after its content and everything it loads, so a deploy changes the hash, a
reload does not, and every page of one build has the same one. EZLogs uses it only to date your deploys and
say what each one changed for real people. Never a script's address or content; nothing for a person who
isn't signed in; nothing from a dev server (an editor's preview) or from classic scripts (a Next.js app
dates its deploys with its EZLogs server agent).

## One click, one action, for any app (0.4.0)

For a Rails or Next.js app with an EZLogs agent on its server (no Supabase needed): a click that
makes several requests (a save and a reload, a Turbo form and its follow-up) is one action.

```js
import { groupClicks } from "@ezlogs/browser";
groupClicks();
```

During a click, a form submit or Enter, the page's requests to its own server (same origin, `fetch`
and `XMLHttpRequest`) carry one `x-correlation-id`, which the agents group by. It needs no key,
sends nothing anywhere, and never touches a request to another site.

## What it never does

- Track clicks. Page views and the tables a page read only with `pages`, as above.
- Change what your app's calls return, or retry them.
- Throw. If EZLogs is down, slow or blocked by an ad blocker, your app works exactly the same.
- Run on the server: `init` does nothing outside a browser.

A call that keeps failing in a retry loop is reported once every 10 seconds, and a page sends at
most 20 reports a minute.

## License

MIT
