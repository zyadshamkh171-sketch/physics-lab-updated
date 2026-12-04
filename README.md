# Physics Lab — Practical Physics Experiments Site

A static, dependency-free study site (three files: `index.html`, `style.css`, `script.js`) for the
assigned second-year practical physics experiments. English UI (LTR), charcoal/warm-white theme
with emerald, violet and amber accents, inline SVG atom logo, hash routing, per-experiment PDF
links, transcribed recorded readings, a results-check calculator, optional Supabase sign-in for
existing accounts, and an optional AI explanation served only through a secure backend endpoint.

## Files

```
index.html                     main page (links style.css, loads script.js with defer)
style.css                      all styling (new palette, logo styles, table styles)
script.js                      site logic: data, calculators, routing, auth, AI hook
assets/
  lab-manual-first-term.pdf    the full experiments manual (from «تجارب الترم الاول.pdf»)
  experiment-em1.pdf … wa7.pdf per-experiment PDF extracts (only that experiment's pages)
  lab-recorded-readings.pdf    the scanned handwritten record sheets (from «جداول.pdf») — data source, NOT the manual
  em1.jpg, em2.jpg, …          figures extracted from the manual
README.md                      this file (setup notes)
```

Deploy: upload the whole folder to a GitHub Pages repository. All asset references are **relative**
(`assets/...`) and internal navigation uses **hash links** (`#/experiment/em1`), so the site works at
any sub-path, e.g. `https://<user>.github.io/my-project/`.

## 1) Experiments and sources

| ID | Experiment | Manual pages | PDF extract | Recorded sheet (جداول.pdf) |
|----|------------|--------------|-------------|------------------------------|
| em1 | Magnetic field of a Helmholtz coil | pp. 5–8 | `assets/experiment-em1.pdf` | page 4 |
| em2 | Determination of the Earth's magnetic field | pp. 9–15 | `assets/experiment-em2.pdf` | page 2 |
| em6 | The tangent galvanometer (TG) | pp. 37–40 | `assets/experiment-em6.pdf` | page 5 |
| wa1 | The physical (compound) pendulum | pp. 42–51 | `assets/experiment-wa1.pdf` | page 7 |
| wa3 | Diffraction of light at a single slit | pp. 69–76 | `assets/experiment-wa3.pdf` | page 6 |
| wa4 | Diffraction grating | pp. 77–83 | `assets/experiment-wa4.pdf` | page 1 |
| wa6 | Newton's rings | pp. 90–95 | `assets/experiment-wa6.pdf` | page 8 |
| wa7 | Michelson interferometer | pp. 96–101 | `assets/experiment-wa7.pdf` | page 3 |

Manual page numbers are the **printed** page numbers in the manual. Each experiment page links to
its own PDF extract (only that experiment's pages) and to the full manual.

### About the recorded readings

The "Recorded lab readings" tables on each experiment page were transcribed from the scanned
handwritten sheets «جداول.pdf» (matched to experiments by the handwritten sheet titles; the
Newton's rings sheet has no title and was matched by its content). Policy followed strictly:

- Only values actually written on the sheets are shown — **nothing was invented, estimated or
  silently corrected**.
- Cells that could not be read reliably in the scan are shown as `unclear` (tooltip:
  "Unclear in the scanned source") with the PDF page number cited; blank sheet cells show `—`.
- Columns computed on the sheet from measured values (tanθ, cotθ, sinθ, D², means, …) are marked
  "(calculated)".
- The original scanned sheet is one click away ("View the scanned sheet (PDF)") for verification.

## 2) Sign-in for existing accounts (Supabase) — account creation removed

**Registration (sign-up) has been removed from this site**: there is no sign-up form, no sign-up
button, no sign-up route and no sign-up *action* in the browser code (`grep -c signUp script.js`
returns 0). Public visitors can browse, search, read and check results without an account. Only
already-existing accounts can sign in (email + password); password reset is kept for existing users.

To enable sign-in, edit `CONFIG` at the top of `script.js`:

```js
SUPABASE_URL: 'https://YOUR-PROJECT.supabase.co',
SUPABASE_ANON_KEY: 'YOUR-PUBLIC-ANON-KEY',
```

Only the **public anon key** belongs in browser code (it is designed to be public). Never put the
service_role key or any AI provider key in `script.js` or any other browser-accessible file.

**Important — the front end alone does not fully disable sign-up.** Hiding the form removes the
sign-up *user interface and action* from this site, but the Supabase auth endpoints still exist at
the backend. To block public account creation completely, the project owner must also, in the
Supabase dashboard:

1. Turn **off** "Allow new users to sign up" (Authentication → Sign In / Up → Allow new users to
   sign up), and/or restrict sign-ups to an allow-list / invite-only.
2. Disable any OAuth providers (e.g. Google) and the Phone provider, or limit them to an allow-list
   — otherwise those flows can still create accounts server-side even though their buttons were
   removed here.
3. Optionally add an RLS policy so only pre-existing rows in `auth.users` can insert rows into
   app tables.

Until those backend settings are changed, describe the site accurately as "sign-up removed from the
front end", not "registration fully disabled".

### Database table for the saved results log (optional)

```sql
create table if not exists results (
  id bigint generated by default as identity primary key,
  created_at timestamptz not null default now(),
  user_id uuid not null default auth.uid(),
  experiment_id text not null,
  experiment_name text not null,
  inputs jsonb,
  computed jsonb,
  verdict text,
  error_pct numeric,
  notes text
);
alter table results enable row level security;
create policy "own rows: select" on results for select using (auth.uid() = user_id);
create policy "own rows: insert" on results for insert with check (auth.uid() = user_id);
create policy "own rows: delete" on results for delete using (auth.uid() = user_id);
```

## 3) AI explanation (optional, secure backend only)

The "Explain this review with AI" button sends the current experiment's equations, the user's
entered readings and the computed outputs to `CONFIG.AI_PROXY_URL` — a backend endpoint you run
(e.g. a Supabase Edge Function). **No AI key is ever placed in the browser**, and no personal data
(email/phone) is sent.

```js
AI_PROXY_URL: 'https://YOUR-PROJECT.supabase.co/functions/v1/ai-review',
```

Example Edge Function sketch (`supabase/functions/ai-review/index.ts`): read the JSON body, call
your AI provider using a server-side secret, and return `{ "text": "…" }` (fields `explanation` or
`message` are also accepted). Keep the provider key in the function's secrets
(`supabase secrets set ...`), never in this repository.

**Behaviour when AI is not configured or fails** (this is intentional and honest):

- The button is disabled until a calculation succeeds; clicking it with no data asks the user to
  enter readings and calculate first.
- With no `AI_PROXY_URL`, the panel states plainly that no AI request was made and **no AI reply is
  shown**, and offers a clearly-labelled **non-AI fallback summary** ("NOT AI — site calculator")
  generated deterministically from the site's own calculator.
- On network/timeout errors it reports the failure and never fabricates a reply.

## 4) Quality checklist (verified before delivery)

- No console or page errors on every route.
- English LTR on desktop and mobile; wide tables scroll horizontally.
- All 8 experiment hash routes and calculators preserved (same IDs, same equations).
- Recorded-reading tables appear on the correct experiment pages; unclear cells flagged, nothing invented.
- Sign-up UI and action removed; sign-in/reset kept for existing users.
- AI button explains status honestly and scrolls to the explanation panel below the results.
- Full-manual and per-experiment PDF links open the correct files; scanned-sheets PDF is labelled
  as data, not as the manual.
- Relative paths verified under a `/my-project/`-style sub-path.
