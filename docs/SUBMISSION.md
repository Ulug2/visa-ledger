# Devpost submission kit

Deadline: January 11, 2027, 16:00 UTC (11:00 EST). Submit a few days early.

## Links

- Sponsor Ledger: https://sponsor-ledger.vercel.app
- Open Roles: https://open-roles-board.vercel.app
- Source: https://github.com/Ulug2/visa-ledger
- Network URLs: https://sponsor-ledger.vercel.app/sponsor_ledger and https://open-roles-board.vercel.app/open_roles
- Community contribution: WebMCP support for the agentify-website skill, https://github.com/cognizant-ai-labs/agentic-web/pull/107

## Project name and tagline

**Sponsor Ledger: does this employer sponsor visas? Ask the government's records, not a model's memory.**

## Description (paste into Devpost)

### The problem

More than a million international students study in the United States, and most of them
will need an employer to sponsor a work visa. The answer to "does this employer sponsor?"
sits in government spreadsheets, or on ad-funded sites that resell them. Postings bury the
answer in the last paragraph. On December 21, 2026, about 1,200 of 14,200 postings at 81
tech employers refused sponsorship or limited who could apply, and most said nothing at all.
Ask a chatbot and it guesses.

### What we built

Two open agentic websites on two origins that call each other:

- **Sponsor Ledger** looks up about 257,000 employers in four governments' records:
  - USCIS H-1B approvals
  - U.S. Department of Labor labor condition applications (LCAs), the first step of an H-1B
  - the UK Home Office register of licensed sponsors
  - Canada's positive LMIA lists
  - the Dutch IND register of recognised sponsors

  Each country gets a stamp (Licensed sponsor, Sponsored recently, Limited record, No record
  found), and every line gives its source and date. It also reads a posting's small print and
  quotes the exact sentence about sponsorship, citizenship, clearance or export control. The
  lookups work without any AI key.
- **Open Roles** is a job board of about 14,000 live roles, read from the employers' own job
  boards, with each posting's visa wording up front and a daily count of how many rule people
  out.

Each site's agent network runs in the visitor's browser on the visitor's own key. Ask the job
board "new grad roles in London that don't rule out sponsorship, and has the employer
sponsored before?", and its agent asks Sponsor Ledger's agent after you agree on a consent
card. Sponsor Ledger's network then runs in your browser, on your model, and answers from its
own records through its action bridge. Open Roles never needs to own visa data, and Sponsor
Ledger never sees your key.

### How it uses the open agentic web specification

- **Data-only networks.** The Sponsor Ledger network has two agents: a front agent and a
  posting reader it delegates to. Both sites are built with the agentify-website skill and
  pass the challenge's Stage 1 conformance check.
- **Grounded site actions.** The agents call the page's own code, and a lookup the assistant
  makes appears on the page as stamps.
- **Shared reads.** The lookups are shared with every agentic site through the action bridge,
  so any job board, careers office or directory can call them.
- **Consent, keys and limits.** The consent card comes before any contact. The visitor's key
  goes only to their router, and the partner network runs on the caller's model and step
  limit.
- **Security.** A strict Content-Security-Policy with Trusted Types, no third-party scripts,
  and CORS only on the public agent files.
- **WebMCP.** The same lookups are offered to the visitor's own browser agent, through the
  draft spec's `window.toolManager` where the browser has it and the earlier API otherwise. We
  verified it in Chrome 159 with real WebMCP calls.
- **Tests.**
  - 19 unit tests
  - 16 end-to-end checks in real Chromium with a scripted model, under production headers.
    They prove the consent order, no key or cookie at the partner, delegation, both
    directions of the call and zero CSP violations.
  - the same flow run against the hosted sites

### Shared with the community

- **Pull request #107 to the challenge repository** adds optional WebMCP support to the
  agentify-website skill, for issue #17. It's a template that offers any agentified
  site's actions to browser agents. Irreversible actions are confirmed in the page's own
  dialog, a call the agent cancels never runs, and arguments are checked against each action's
  schema. Community review and a contributed fix are merged into it. It includes docs and tests,
  and was verified on the real API.
- **Open data.** The employer data, about 257,000 employers with the source of every record, ships as static
  JSON shards that anyone can read. The data build and the job board snapshot are open
  source, and a GitHub Action refreshes them.

### What's next

More quarters of U.S. Department of Labor filings, more countries'
registers, and registering both networks in the NANDA Index.

## Video script (under 2 minutes, you on camera or voice, real browser)

The rules: under 2 minutes, show it running in a browser, you explain it yourself (no AI
voice), uploaded to YouTube as public. No third-party music. Keep company names on screen to
what the records show; don't show logos.

| Time | Screen | You say (in your own words) |
| --- | --- | --- |
| 0:00 | Sponsor Ledger home | "I'm an international student. Every application starts with one question: will this employer sponsor my visa? The answer is in government spreadsheets, and chatbots guess." |
| 0:12 | Type an employer, stamps appear | "Sponsor Ledger reads four governments' records. Each country gets a stamp, and every line has its source and date. No AI key needed for this." |
| 0:27 | Paste a posting, Check | "It also reads the small print, and quotes the exact sentence that rules you out." |
| 0:37 | Open Roles, stat line, filter "hide roles that rule you out" | "Open Roles is a second site: 14,000 live roles from employers' own boards. Today about 1,200 of them rule people like me out." |
| 0:50 | Open Roles chat: "Backend roles in London that don't rule out sponsorship, and has the employer sponsored before?" | "Its agent searches its own roles, and for the employer's record it asks another site's agent." |
| 1:02 | Consent card, Allow | "Before anything leaves, I agree on this card. Sponsor Ledger's network now runs in my browser, on my own key, and answers from its records through its bridge." |
| 1:15 | The answer with sources; "Agents working for you" panel | "Two independent sites, two agent networks, one answer, with sources." |
| 1:25 | GitHub PR #107, or a console WebMCP call | "I also contributed WebMCP support back to the challenge's toolkit, so any agentified site can serve my own browser agent too." |
| 1:40 | README test list | "It's open source, tested end to end, and the data refreshes daily. Thanks!" |

Record it with your own key on the live sites. "Connect with OpenRouter" lets you use a free
model.

## Screenshots

`docs/screenshots/`:
1. the ledger lookup
2. the posting check
3. Open Roles
4. the consent card
5. phone

Retake the consent card with your own model, since the current one shows the test model's
name.

## Checklist

- [ ] Both sites tested with a real key: each sample query, the consent card in both directions
- [ ] Conformance check passes with a key: `scripts/run-conformance.sh`
- [ ] Counts match the live sites on the day you submit (employers, roles, postings that rule people out)
- [ ] Video recorded, under 2:00, public on YouTube
- [ ] Devpost: URL, description, video link, screenshots, repo link, PR link
- [ ] If Otari is used: Otari account email, and one sentence on a problem you hit with it and how it could improve
- [ ] Optional: list both sites in `docs/agentic_websites.md` (pull request), register in the NANDA Index
