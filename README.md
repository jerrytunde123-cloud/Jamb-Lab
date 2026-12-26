# JAMB Lab

A browser-based UTME/JAMB practice quiz for Nigerian students.

- **Subject quizzes** from a 2,300-question bank (33 subjects)
- **Timed sessions** — 20 questions, 25 minutes, split equally across selected subjects
- **Question images** for diagram questions
- **Points** to start a quiz, earned from channels, daily shares, referrals, and quiz scores
- **Unlock** daily by joining both WhatsApp channels (a Telegram gateway follows the gate); a promoted **Share with Friends on WhatsApp** button sends a JAMB/WAEC mock-exam invite but is optional
- **Personal bests** stored per subject in `localStorage`

## Run it

```bash
npm install
cp .env.example .env.local   # then put your API key in .env.local
npm run dev                  # http://localhost:8000
```

`npm run build` outputs a static `dist/` (preview with `npm run preview`).
On Vercel, set `VITE_UTMELAB_API_KEY` plus the admin/ranking variables below in
the project dashboard — the API base is hardcoded in `js/api.js`. Vercel
auto-detects Vite, no extra config needed.

### Admin panel (`/admin`)

The admin panel lives in the same project:

- `/admin` — dashboard (traffic, users, questions, PINs, tasks)
- `/admin/share` — per-subject share links (`/?subject=<key>`) with WhatsApp / Telegram buttons
- `/admin/questions`, `/admin/pins`, `/admin/tasks`, `/admin/users`

Set these server-side env vars on Vercel:

| Variable | Purpose |
| --- | --- |
| `ADMIN_PASSWORD` | Required. Password for `/admin` login |
| `SESSION_SECRET` | Optional (recommended): long random string used to sign the admin session cookie; derived from `ADMIN_PASSWORD` if omitted |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Vercel KV / Upstash Redis (admin data, PINs, traffic, weekly ranking). The Upstash names `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` are accepted as fallbacks |
| `PIN_ADMIN_SECRET` | Optional legacy header secret still accepted by `/api/admin/pins` |

During local `npm run dev`, `/api/ping`, `/api/redeem-pin` and `/api/admin/*`
run through a dev shim with an in-memory KV store, so you can open
`http://<your-ip>:8000/admin` and log in with `ADMIN_PASSWORD` (defaults to
`admin` locally if unset).

Traffic tracking: `js/main.js` creates the visitor ID first, then POSTs it to
`/api/ping` once per load. The ping updates `jamb:traffic:total`,
`jamb:traffic:YYYY-MM-DD`, the daily unique-visitor set and `jamb:users`;
`/api/admin/stats` reads those same keys concurrently for the dashboard KPIs
and 14-day chart, and `/admin/users` lists the tracked visitors. If traffic
stays at zero in production, confirm the KV env vars are set for **Production**
and that you redeployed after adding them.

### Nickname + weekly ranking

On the first quiz the app asks for a nickname (stored in `localStorage` and
synced to the shared leaderboard). The weekly ranking averages quiz scores per
week (WAT Mon–Sun); the top 3 automatically claim 15 / 10 / 5 points when the
week ends.

### Subject share links

An admin-generated link such as `/?subject=mathematics` pre-selects that
subject and opens its quiz once the visitor has joined both compulsory
channels; the usual points cost still applies.

### Question source

All subjects and questions load live from the utmelab-api
(`js/subject-map.js` holds the subject keys, names come from the catalog,
icons from a static map). Key in `VITE_UTMELAB_API_KEY`; without one the
subject grid still renders once the keyless discovery surface
(`/api/v1/public/exams`) is deployed, but quizzes have no rows. There is
no local question bank — stale fallback rows are worse than an honest
load error.

Boot fetches the catalog and paints cached rows, but fetches **no
question rows**. A subject's rows are fetched when it is selected (at
most `MAX_SUBJECTS`), so traffic scales with what a visitor practises
instead of 25 requests per page view. The shared deployment key is
metered at 60 req/min, which is why this matters.

The API no longer publishes a `bank_version` (`/health` is plain liveness
text now), so each selected subject is cached per subject and revalidated
with the question endpoint's `ETag`: each cached page is re-requested with
`If-None-Match`, a `304` reuses it and a `200` replaces it. No TTL — a
content fix changes the response bytes, so the ETag changes and the next
selection picks it up. A keyed client reads `/api/v1/exams/JAMB/subjects`
directly; a keyless one uses `/api/v1/public/exams`, and each falls back
to the other. The keyed catalog serves a bare array on current
deployments and an `{ exam, subjects }` envelope on older ones. Passages
are keyed too and are fetched with the API key.

### Vercel

Vercel auto-detects Vite: push to GitHub and it runs `npm run build`, publishes
`dist/` (which includes `public/admin`, `public/css/admin.css`, `public/js/admin`,
the manifest and service worker), and serves the `api/` serverless functions.
`vercel.json` adds `cleanUrls` and clean `/admin` + `/share` rewrites.

In the Vercel project settings, confirm:

- Framework Preset: **Vite**
- Root Directory: **empty** (the repo root)
- Build Command: `npm run build`
- Output Directory: `dist`

Set `VITE_UTMELAB_API_KEY`, `ADMIN_PASSWORD`, `KV_REST_API_URL` and
`KV_REST_API_TOKEN` (or their `UPSTASH_REDIS_REST_*` aliases, plus optionally
`SESSION_SECRET`) in the project's Environment Variables — scoped to
**Production** — then trigger a redeploy; env changes only take effect on the
next deployment.

## Layout

```
Jamb-Lab/
├── index.html
├── css/app.css
├── js/
│   ├── state.js        # config + in-memory state
│   ├── utils.js        # dates, shuffle, toast, DOM helpers
│   ├── points.js       # balance, spend, start-button, daily top-up
│   ├── referrals.js    # user id + welcome bonus for ?ref=
│   ├── unlock.js       # daily 2-channel gate, promoted WhatsApp share button, Telegram gateway
│   ├── history.js      # best scores per subject
│   ├── api.js          # utmelab-api adapter (catalog + questions)
│   ├── subject-map.js  # subject keys, API slugs, icons
│   ├── questions.js    # subject grid, lazy row loading, quiz engine
│   ├── nickname.js     # first-run nickname prompt + edit sheet
│   ├── leaderboard.js  # weekly ranking UI/client
│   └── main.js         # wires the UI
├── api/                # Vercel serverless endpoints (leaderboard, pins, admin)
├── public/admin/       # merged admin panel HTML
├── public/js/admin/    # merged admin panel scripts
├── public/css/admin.css
├── public/share.html   # /share fallback page for the WhatsApp share button
├── assets/
│   ├── favicon.svg
│   └── jamb-crest.png
├── tests/
└── vercel.json
```

## Points Flow

- **Initial balance**: 0 points for new users.
- **Earning points**: Users earn **+10 points** each time they share (Friends, Groups, Class, or Invite link). Points are only earned from sharing, not from exams.
- **Starting an exam**: Costs **5 points** per selected subject. Points are deducted upon starting the exam and refreshed to 0 / spent balance.
- **Exam completion**: Exams do **not** award points. Once points are used up to take the exam, users must share again to earn points for their next quiz.
- **Invite welcome**: A friend who opens an invite link receives a +10 pt welcome bonus to try their first quiz.

## Tests

```bash
git add .
git commit -m "Add buy points + PIN activation + daily reset + JAMB assistance card"
git push
npm install
npm test
```

## Author

Jerry / Newton — JAMB prep tool for Nigerian students.
