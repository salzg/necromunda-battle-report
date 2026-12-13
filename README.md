# necromunda-battlereport
Basic tool for generating a N26 battle report leveraging the mundamanager API to import gang information.

## Using it

The site is plain HTML, CSS and JavaScript modules with no build step and no
server-side code. Serve the folder with any static web server (ES modules do
not load from `file://`), e.g.

    python3 -m http.server 8000

and open <http://localhost:8000/>. GitHub Pages or any other static host works
the same way.

1. **Setup**: pick the scenario, deployment and crew rule (each from its D6
   table), the attacking side and, in a campaign, the cycle/phase and the
   Territory Staked (its Battlefield Effect is shown). A battle has two sides
   with one or more gangs each (e.g. 2v1). Import the gangs from Mundamanager:
   load the campaign once and pick the gangs or an open challenge, or paste
   gang links; or add fighters by hand. Add more sides for three-way or larger
   battles. Mark each fighter as chosen, random,
   extra or Reinforcement (the random part and the Reinforcements deck can be
   dealt by the tool) and add each gang's Side Jobs. Pets are listed under
   their owner and start and arrive with them.
2. **Battle**: add a round, then use the buttons next to each fighter to record
   Serious Injuries, Out of Action and Recovery tests; the cause comes first
   and decides who can have caused it (and gains the XP). The End phase
   follows the rules' order: Bottle checks (passed/failed; on a failure pick
   the models that flee), objectives held (and which fighter for XP),
   Reinforcements (arrive at the end of the round). Side Jobs can be marked
   completed at any time.
3. **After the battle**: the result, the Wrap-up (rolls to survive for models
   Seriously Injured at the end or that fled while Seriously Injured;
   Captured models and the Escape table), all Lasting Injuries, the
   Territory and each gang's rewards (campaign phase, Side Jobs, Agitator,
   Cadaver Merchant, Territory effects, ransom, other sources) with the dice
   you rolled.
4. **Report**: copy or download the round-by-round report as Markdown, copy it
   for Discord (split into messages of at most 2000 characters, at section
   and line boundaries), or export the battle as JSON to share or back it up.
   The report lists the Lasting Injuries, rewards and the XP each fighter
   earned.

## Hosting on GitHub Pages

`.github/workflows/pages.yml` publishes the site on every push to `main`
(or by hand from the Actions tab). It checks the JavaScript syntax and
uploads only `index.html`, `css/`, `js/` and `LICENSE`, so nothing else in
the repository ends up on the site. It also adds an import map that gives
every script a `?v=<commit>` URL, so browsers never mix cached scripts of
an older deployment with new ones.

One-time setup in the repository on GitHub: **Settings → Pages → Build and
deployment → Source: GitHub Actions**. The site is then served at
`https://<user>.github.io/<repository>/`. All paths are relative and the
views use `#/…` routes, so it works under that subpath and survives reloads.
Battles stay in each visitor's browser (`localStorage`); Mundamanager is
called directly from the browser (its API allows any origin).

## Design

- `js/battle.js`: a battle is setup data plus an ordered event log per round.
  Fighter status, VP, Bottle checks and rule hints are always derived by
  replaying the log, so deleting or reordering an event never leaves stale
  state. Hints are reminders only; the tool never records anything by itself.
- `js/rules.js`: N26 scenarios, Side Jobs, Out of Action causes and Lasting
  Injury/Damage tables (names and short paraphrases only).
- `js/aftermath.js`: the Post-battle Sequence (Wrap-up, Lasting Injuries,
  Territory, rewards), derived from the battle and the dice entered.
- `js/report.js`: turns a battle into Markdown.
- `js/mundamanager.js`: client for the [Mundamanager API](https://www.mundamanager.com/api-access)
  (`/api/campaigns/{id}/data` for the gang list, `/api/gangs/{id}/data` for
  a gang's fighters). Calls are made from the
  browser, never from a server, because the API is rate-limited per client.
  Requests are queued and spaced out, gangs are cached in `localStorage` for
  10 minutes, campaigns are saved until refreshed from the import dialog,
  and a `429` response pauses further requests. If a call is blocked (CORS,
  offline, rate limit) the dialog offers the URL to open and a field to paste
  the JSON into instead.
- `js/app.js`: the user interface; battles are saved in `localStorage`.
