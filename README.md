# necromunda-battlereport
Basic tool for generating a N26 battle report leveraging the mundamanager API to import gang information.

## Using it

The site is plain HTML, CSS and JavaScript modules with no build step and no
server-side code. Serve the folder with any static web server (ES modules do
not load from `file://`), e.g.

    python3 -m http.server 8000

and open <http://localhost:8000/>. GitHub Pages or any other static host works
the same way.

1. **Setup**: pick the scenario, import both gangs from Mundamanager (or add
   fighters by hand), tick the starting crew and add each gang's Side Jobs.
2. **Battle**: add a round, then use the buttons next to each fighter to record
   Serious Injuries, Out of Action (with cause, attacker and Lasting Injury),
   Recovery tests and arriving Reinforcements. In the End phase section record
   who holds each objective and which Side Jobs were completed.
3. **Report**: set the result, then copy or download the round-by-round report
   as Markdown, or export the battle as JSON to share or back it up.

## Design

- `js/battle.js`: a battle is setup data plus an ordered event log per round.
  Fighter status, VP, Bottle checks and rule hints are always derived by
  replaying the log, so deleting or reordering an event never leaves stale
  state. Hints are reminders only; the tool never records anything by itself.
- `js/rules.js`: N26 scenarios, Side Jobs, Out of Action causes and Lasting
  Injury/Damage tables (names and short paraphrases only).
- `js/report.js`: turns a battle into Markdown.
- `js/mundamanager.js`: Mundamanager API client. Calls are made from the
  browser, never from a server, because the API is rate-limited per client.
  Requests are queued and spaced out, cached in `localStorage` for 10 minutes,
  and a `429` response pauses further requests. If a call is blocked (CORS,
  offline, rate limit) the dialog offers the URL to open and a field to paste
  the JSON into instead.
- `js/app.js`: the user interface; battles are saved in `localStorage`.
