# Flight Log

A small mobile-first web app for logging flights across several aircraft.
Static frontend (Vite, plain JS) on Cloudflare; data and sign-in on Supabase (free tier).

## What it records per flight
Aircraft, date, description, pilot, passengers 2–4, Hobbs start/end, tacho start/end,
hours flown (Hobbs end − Hobbs start, calculated by the database), oil added, fuel remaining.
Start readings are pre-filled from that aircraft's previous flight. Flights can be exported to CSV.

## 1. Supabase
1. Create a free project at supabase.com.
2. SQL Editor → run `supabase/migrations/0001_flight_log.sql`.
3. Authentication → Sign In / Providers → turn **off** "Allow new users to sign up" (keeps it private).
4. Authentication → Users → Add user → email `scott@flightlog.local` (username + `@flightlog.local`),
   set a password, tick "Auto confirm". Signing in with `scott` uses that account.
5. Project Settings → API keys: copy the Project URL and the publishable key.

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

The publishable key is safe to ship in the browser; the database is protected by row level security.

## Settings (`.env`)
| Variable | Default | Meaning |
|---|---|---|
| `VITE_USERNAME_DOMAIN` | `flightlog.local` | Suffix added to usernames to make the login email |
| `VITE_FUEL_UNIT` | `L` | Label for fuel remaining |
| `VITE_OIL_UNIT` | `qt` | Label for oil added |
