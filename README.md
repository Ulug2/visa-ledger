# Sponsor Ledger and Open Roles

Two open agentic websites for international job seekers, built for the
[Open Agentic Web Challenge](https://github.com/cognizant-ai-labs/agentic-web).

- **Sponsor Ledger** answers one question from the governments' own records: *has this
  employer sponsored work visas?* It covers the United States (USCIS H-1B approvals and DOL labor condition applications), the
  United Kingdom (Home Office register of licensed sponsors), Canada (ESDC positive LMIAs)
  and the Netherlands (IND recognised sponsors): about 257,000 employers, each line with its
  source and date. It also reads a job posting's small print about sponsorship, citizenship,
  clearance and the right to work, and quotes it.
- **Open Roles** is a job board of about 14,000 open roles at 81 technology employers, read
  from their own job boards (Greenhouse, Lever, Ashby, Workable), with what each posting says
  about visas up front.

Each site has its own agent network, runs it in the visitor's browser on the visitor's own
AI key, and calls the other site's network after the visitor agrees on a consent card. Any
other agentic website can call them too: their lookups are shared through the action
bridge with every site, because they return only public records.

## Why

Over a million international students study in the United States alone, and most will need
an employer to sponsor a work visa. Today the answer to "does this employer sponsor?" sits in
government spreadsheets, or on ad-funded sites that resell them. Postings bury the answer in
the last paragraph: on December 21, 2026, about 1,200 of 14,200 postings on Open Roles refused
sponsorship or limited who could apply, and most said nothing at all.

Sponsor Ledger turns the records into a capability the open agentic web can call: a job
board, a university careers site or a visitor's own browser agent can ask it, and get the
record with its source, not a model's guess.

## How it follows the spec

| MVP spec | Here |
| --- | --- |
| Data-only network, two or more agents | `sponsor_ledger.hocon`: `ledger_assistant` delegates posting questions to `posting_reader`. `open_roles.hocon`: `roles_assistant`. Built to `.network.json` with the skill's `build_network.mjs`. |
| Runs in the browser | The agentify-website runtime, unchanged, in each site's `runtime/`. |
| Grounded capabilities | Site actions wrap the page's own code: lookups, posting checks, comparisons, job search, live board refresh, saved lists. The assistant's lookups show on the page. |
| Pluggable inference | Hosted Otari by default; any OpenAI-compatible router with the visitor's key; Connect with Otari or OpenRouter. |
| Peer loading | Each site lists the other's network URL in its agent's `tools` and origin in `allowed_peers`. The consent card names the partner before any contact. |
| Shared reads | `bridge/bridge-actions.js` shares the lookups with `"*"`: a caller's agent gets live answers from this site's own code, in a hidden frame on this site's origin. |
| Security | No third-party scripts. A strict Content-Security-Policy with Trusted Types, no inline script, CORS only on the public agent files. The visitor's key goes only to their router. |
| WebMCP (extension) | Sponsor Ledger registers its actions with `window.toolManager`, or `modelContext` in earlier Chromium builds, so the visitor's own browser agent can call them. `webmcp.js` is the template offered to the skill in [pull request #107](https://github.com/cognizant-ai-labs/agentic-web/pull/107). |
| Discovery | `<link rel="agent-manifest">` in each page head, `.well-known/nsdeploy*.json`. |

## Run it locally

Needs Node.js 22 or newer, and the
[agentic-web](https://github.com/cognizant-ai-labs/agentic-web) repository next to this one
(for the skill's build and check scripts).

```shell
npm run serve:ledger     # http://127.0.0.1:8090/
npm run serve:roles      # http://localhost:8091/
```

Open either page. The lookups and the job board work without a key. For the assistant, open
**⚙ AI model settings** and connect a provider.

## Check it

```shell
npm test                 # unit tests: name matching, posting checks, evidence, lookups, search, WebMCP
npm run check            # the skill's build_network.mjs --check for both networks
npm run fake-llm &       # a scripted, OpenAI-compatible model on :8099
npm run e2e              # real Chromium, both sites, production headers (needs Playwright)
```

`tools/e2e.mjs` drives both sites with the scripted model and checks:
- a lookup through a site action shows on the page;
- delegation to the second agent;
- the consent card comes before any contact with the partner;
- the partner's network runs on the caller's router and model;
- the partner never receives the key, an Authorization header or a cookie;
- declining contacts nothing;
- both directions of the call;
- no Content-Security-Policy or Trusted Types violations.

### The judges' conformance check

```shell
scripts/run-conformance.sh
```

It runs the challenge's current conformance check on both live sites and saves the reports in
`docs/conformance/<time>/`, which git ignores. It needs Chrome, and the agentic-web clone next
to this repository. To include the check's one real model request, set an Otari key with a low
spending limit for the run. This way it stays out of your shell history:

```shell
read -rs CONFORMANCE_OTARI_API_KEY && export CONFORMANCE_OTARI_API_KEY
scripts/run-conformance.sh
unset CONFORMANCE_OTARI_API_KEY
```

## Data

```shell
cd data-build && npm ci && cd ..
node data-build/fetch.mjs      # USCIS, UK register, IND register, Canada LMIA into raw/
node data-build/build.mjs      # raw/ -> sites/sponsor-ledger/data/ (meta.json + name shards)
node data-build/roles.mjs      # job boards -> sites/open-roles/data/roles.json
```

The U.S. Department of Labor's LCA disclosure files refuse scripted downloads. To add them,
download `LCA_Disclosure_Data_FY<year>_Q<n>.xlsx` from the
[OFLC performance data page](https://www.dol.gov/agencies/eta/foreign-labor/performance)
into `raw/lca/` and run the build (`node --max-old-space-size=12000 data-build/build.mjs`).
Each quarterly file holds only that quarter's decisions, and the site labels them that way
(for example "FY2025 Q4, decisions 2025-07-01 to 2025-09-30"). The build saves a compact
per-employer summary in `data-build/cache/lca.json.gz`, so later builds without the
spreadsheets keep the data. `.github/workflows/refresh.yml` refreshes the roles every day and
the registers every Monday.

Matching is by normalized employer name, and a lookup shows every registered name it
matched, so a visitor can spot a different company with a similar name. A record shows what
an employer did or holds. It is not a promise about anyone's application, and it is not
legal advice.

## Sources and licences

- USCIS H-1B Employer Data Hub: U.S. federal government work.
- UK Home Office register of licensed sponsors: contains public sector information licensed
  under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).
- ESDC positive LMIA employers: contains information licensed under the
  [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada).
- IND public register of recognised sponsors: public register of the Dutch government.
- Job postings: read from each employer's public job board API; only titles, places, dates,
  links and the quoted visa sentence are stored.
- Fonts: Public Sans and Atkinson Hyperlegible, SIL Open Font License.
- Runtime: the agentify-website runtime (nsdeploy), Apache 2.0.

This project: Apache 2.0.
