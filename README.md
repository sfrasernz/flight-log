

# Flight Log

A small mobile-first web app for logging the flights of one aircraft, ZK-OFC, in its red and white colours.
It installs to a phone's home screen and opens full screen like a native app.
Static frontend (Vite, plain JS) on Cloudflare; data and sign-in on Supabase (free tier).

## What it records per flight
Aircraft, date, description, pilot, passengers 2–4, Hobbs start/end, tacho start/end,
hours flown (Hobbs end − Hobbs start, calculated by the database), oil added, fuel remaining.
Start readings are pre-filled from that aircraft's previous flight. Flights can be exported to CSV.

## Fill Hobbs and Tacho from an EIS photo
On the Log flight screen, tap **Choose photo** (the phone offers the camera or the photo library)
and pick a photo of the EIS "Aircraft Timers" page.
The app shrinks the photo and sends it to `/api/read-timers` (the Worker in `worker/index.js`),
which asks a Cloudflare Workers AI vision model (Llama 4 Scout, falling back to Mistral Small 3.1)
for the **Total** Hobbs and Tach hours. The readings appear in a sheet to check and edit, with
warnings if they are lower than the start readings, more than 15 hrs past them, or don't match the
EIS "Current Flight" Hobbs. Nothing is saved until you tap **Save flight**.

- No API key: the model is reached through the `AI` binding in `wrangler.jsonc`.
- Cost: Workers AI's free allowance (10,000 neurons a day) covers far more photos than a flight log needs.
- Only signed-in users can call it: the Worker checks the Supabase session token.
- Photos are not stored.

## 1. Supabase
1. Create a free project at supabase.com.
2. SQL Editor → run `supabase/migrations/0001_flight_log.sql`.
3. Authentication → Sign In / Providers → turn **off** "Allow new users to sign up" (keeps it private).
4. Authentication → Users → Add user → email `scott@flightlog.local` (username + `@flightlog.local`),
   set a password, tick "Auto confirm". Signing in with `scott` uses that account.
5. The live project URL and publishable key are already in `.env.production`.

Every signed-in user can see and edit every flight and aircraft.

## 2. Local run
```
cp .env.example .env    # fill in URL + publishable key
npm install
npm run dev
```

## 3. Deploy to Cloudflare (Workers static assets)
Connect the GitHub repo in Cloudflare → Workers & Pages → Create → Import a repository, with
build command `npm run build`, deploy command `npx wrangler deploy`, and the `VITE_*` variables
from `.env.example` set as build variables. Or from a laptop: `npm run build && npx wrangler deploy`.
The deploy includes a small Worker (`worker/index.js`) for the photo reading; Workers AI is enabled
for the account automatically on first use. `npm run dev` doesn't run the Worker, so to try the photo
feature locally use `npm run build && npx wrangler dev --remote`.

The publishable key is safe to ship in the browser; the database is protected by row level security.

## Statistics and account
- **Stats** tab: hours flown, average and longest flight, Tacho per Hobbs hour, hours per month (last 12),
  oil added and hours per quart, and hours by pilot, for this year, the last 12 months or all time.
- **Account** tab: shows who is signed in, lets each user change their own password (they re-enter the
  current one first), and signs out. Adding users and resetting forgotten passwords is done in Supabase
  (Authentication → Users).

## Install on a phone
- **iPhone (Safari):** Share → Add to Home Screen. The app shows these steps until it's installed.
- **Android (Chrome):** the app shows an **Install app** button (or use the browser menu → Install app).

`public/manifest.webmanifest`, the PNG icons and `public/sw.js` (a small service worker that caches the
app so it opens without signal; data still needs a connection) make this work.

## Settings (`.env`)
| Variable | Default | Meaning |
|---|---|---|
| `VITE_AIRCRAFT_REG` | `ZK-OFC` | The one aircraft this app logs (its row is created on first sign-in if missing) |
| `VITE_USERNAME_DOMAIN` | `flightlog.local` | Suffix added to usernames to make the login email |
| `VITE_FUEL_UNIT` | `L` | Label for fuel remaining |
| `VITE_OIL_UNIT` | `qt` | Label for oil added |
