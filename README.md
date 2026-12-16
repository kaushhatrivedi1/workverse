# Workverse

**A living digital twin of your company: its people, its work and its place.** Paste a feature spec and Workverse plans it in Jira around who is actually free and skilled, finds the past feature it most resembles (with its point of contact, GitHub release branch and Confluence spec), and waits for your approval before writing anything. The web app has four views:

- **Plan**: spec in; epics, stories, estimates, sprints and assignees out, each with a reason, plus a Confluence draft in the precedent's structure.
- **People**: the roster the planner reads, with skills, workload and leave, and onboarding and offboarding with ticket handover.
- **City**: a year of feature history as a 3D town. Each district is a team and each building is a feature, and a time slider replays the year.
- **Site**: the 3D building for hardware and IT tickets (below).

Open `http://localhost:5190/#plan` and click **Load demo company**. The planner is plain, tested JavaScript in `brain/planner.js` and needs no AI key.

## Site: hardware and IT tickets

A live 3D model of a real building where every service ticket lands in the room it's about, and an agent turns a pile of tickets into the few failures that cause them.

Codegeist 2026 entry: a Forge app for Jira Service Management with a Rovo agent, plus a standalone web app.

## The plan

**1. A real building from drawings companies already have.** Upload one floor plan per distinct floor layout (scan, photo or PDF). Workverse traces walls and rooms on your machine, you review them (rename, merge rooms the scan split, crop out street lines), and floors stack into a 3D model with the original drawing glowing on each slab. An optional AI pass (Gemini free tier) reads the labels printed on the plan to name rooms. Phone scans of real rooms (Apple RoomPlan USDZ, Polycam GLB, OBJ, PLY) drop into their room at real scale for a photoreal view of the spaces that matter.

**2. The agent.** For every ticket it:
- pins it to a room or asset from the words people write ("Wi-Fi keeps dropping in 712", "ceiling dripping on 14", "PRN-12W broken again"),
- groups tickets that share a cause: 12 Wi-Fi tickets served by one access switch become one incident, a leak that moves down through 15, 14 and 13 becomes one incident with its source on top,
- links the duplicates to the first report and explains why,
- routes the incident to the nearest technician with the right skill (walking distance plus floors by elevator, current workload),
- flags assets that caused 3+ incidents in 90 days.

Every decision carries a plain-English "why", shown in the UI and returned by the Rovo actions.

**3. The view.** Fly around the tower, click a floor to lift the floors above it away, click a room for its tickets, follow arcs from a failing asset to every room it affects, and drag or play the timeline to watch a failure spread.

## The real building

The Dime Building (Detroit, 1912, 23 floors, still an office tower). Its first floor and typical office floor plans are public domain on Wikimedia Commons, and the 3D model is extracted from those scans by the same code customers use for their own plans. Tickets, assets and technicians are demo data until your JSM site is connected (see SETUP.md).

## Drift: is every ticket still what we agreed?

Specs, meeting notes and API files say one thing; Jira tickets drift away and nobody notices until the client tests it. Drift compares them and shows the project manager each gap, with the exact words that prove it. Nothing in Jira changes until someone clicks a button.

It lives in `forge-app/` next to the rest of Workverse and adds:

- **Drift inbox** (project page): every gap in the project. Review one to update the ticket, post a comment or dismiss it, with the wording yours to change first.
- **Spec check** (panel on each ticket): link a ticket to its spec section, check it, and review what is found.
- **Page watcher**: when a linked spec, its API file or a meeting notes page in the same space changes, the tickets it affects are checked again. Typos, formatting and moved lines are ignored.
- **Drift agent** (Rovo, read-only): ask "What don't we know yet about this sprint?"

| It finds | By comparing | Using |
| --- | --- | --- |
| Differs from spec | ticket and linked spec section | AI |
| Not answered | what a developer would have to ask | AI |
| Changed in a meeting | meeting decisions and open tickets | AI |
| Differs from API | endpoints, fields and headers in the ticket, and the API file on the spec page (OpenAPI 3, Swagger 2 or Postman, as JSON) | plain code |

```mermaid
flowchart LR
  subgraph Confluence
    P[Spec, meeting notes, API file]
  end
  subgraph Jira
    T[Tickets]
    I[Drift inbox and Spec check panel]
  end
  subgraph Forge
    E[Page event] --> Q[Queue] --> C[Checks]
    C --> K[(Forge storage)]
    R[Screens' back end]
    A[Rovo agent actions]
  end
  P -- edited --> E
  P --> C
  T --> C
  C <--> M[AI model]
  K --> R --> I
  K --> A
  I -- approve --> R -- as that person --> T
```

### Install and try it

You need Node 22 (22.23.4 or later) or Node 24 (24.22.1 or later), not Node 26, which the Forge CLI doesn't support yet. You also need the Forge CLI (`npm i -g @forge/cli`) and a site with Jira and Confluence.

```sh
npm install
(cd web && npm install)     # the 3D pages are built from here
cd forge-app && npm install
npm run prepare-deploy
forge login
forge register          # only for your own copy of the app
forge deploy
forge install           # once for Jira, once for Confluence, on the same site
```

1. Create an empty Jira project and a Confluence space, then open **Drift inbox** in the project and click **Load demo data**. It adds 15 tickets, a spec with an API file, and meeting notes, with gaps planted between them.
2. Wait for **Watched pages** to say the check is done, then review a finding.
3. Edit the meeting notes: under Decisions, add "Customers want CSV export as well as PDF, and any portal user can export, not just admins." Two more tickets are flagged.

**The AI model.** The demo project is answered from saved replies, so it is instant and repeatable. Everything else goes to the provider in Drift's settings (Jira settings → Apps → **Drift settings**, or **Configure** on Drift in Manage apps). Each site chooses its own provider and links its own key there:

| Provider | Setting | Key | Notes |
| --- | --- | --- | --- |
| **Groq** (default) | `groq` | `GROQ_API_KEY` | What we use now, on our paid Groq plan. Default model `openai/gpt-oss-120b`. |
| OpenRouter | `openrouter` | `OPENROUTER_API_KEY` | One key for models from many companies, some free. Link it by pasting a key or with **Sign in with OpenRouter**. Default model `nvidia/nemotron-3.5-super-vl:free`; the page lists the other free ones. Free models allow 50 calls a day (1,000 once the account has bought $10 of credits) and may keep what they are sent, so use them on test data only. |
| Atlassian Forge LLM | `forge` | none | Atlassian-hosted Claude models: nothing leaves Atlassian, keeps "Runs on Atlassian" possible, billed per use. Add the `llm` module (below). |
| Google Gemini | `gemini` | `GEMINI_API_KEY` | Free tier available; on it Google may use what it receives, so use a paid key for customer data. |
| None | `none` | none | Demo answers only. |

**Keys.** A Jira admin pastes a key on the settings page, or for OpenRouter signs in and pastes back the code OpenRouter shows. Drift checks the key with the provider first (without using a model), keeps it in Forge's encrypted secret storage, and never shows it again: the page shows only how and when it was linked and its last four characters. **Try it on a made-up ticket** sends one invented question to the chosen model. Only Jira admins can change keys or settings; the back end checks this on every change. A linked key wins over the variables below, which are a fallback for whoever deploys the app:

```sh
forge variables set --encrypt GROQ_API_KEY <your key>      # fallback keys are encrypted variables, never in code
forge variables set DRIFT_AI_PROVIDER groq                 # optional: groq | openrouter | forge | gemini | none
forge variables set DRIFT_AI_MODEL openai/gpt-oss-120b     # optional
forge deploy
```

**Switching to Atlassian's AI.** Add this to `manifest.yml`, deploy (it is a major version, so sites approve it), then pick "Atlassian (Forge LLM)" on the settings page:

```yaml
modules:
  llm:
    - key: drift-llm
      model:
        - claude
```

Settings are layered: defaults in `forge-app/src/drift/config.js`, then Forge variables, then the settings page. The page also sets how sure a finding must be to show, what counts as a drifting ticket, the hourly rate and the late-fix factor. An outside provider sends page and ticket text to it (`api.groq.com`, `openrouter.ai` or `generativelanguage.googleapis.com`, all declared in the manifest), so with those the app can't qualify for "Runs on Atlassian".

### Permissions and why

| Scope | Why |
| --- | --- |
| `read:jira-work` | read tickets; check that whoever changes Drift's settings is a Jira admin |
| `write:jira-work` | change or comment on a ticket after someone approves it; create the demo tickets |
| `read:page:confluence`, `read:space:confluence` | read linked specs and meeting notes, and list spaces |
| `read:attachment:confluence` | read the API file on a spec page |
| `read:confluence-content.summary` | hear about page and attachment changes |
| `write:page:confluence`, `write:confluence-file` | create the demo pages and their API file |
| `storage:app` | keep links, findings and decisions, and the AI keys admins link (encrypted) |
| `read:jira-user` | used by the building view, not by Drift |
| egress `api.groq.com`, `openrouter.ai`, `generativelanguage.googleapis.com` | the AI checks, only for the provider chosen in settings and only when it has a key; also checking a key, OpenRouter's list of free models and Sign in with OpenRouter |

Screens and the agent act as the person using them, so they show and change only what that person may. Background checks read as the app; a finding that quotes a page you can't open is hidden from you.

**Atlassian APIs used:** Jira REST v3 (issues, bulk fetch, bulk create, comments, JQL search, create metadata), Confluence REST v2 (pages, spaces, attachments) and v1 (attachment upload and download), Forge UI Kit, storage, async events, Confluence triggers and Rovo agent actions.

### Evaluation

`npm run evaluate` runs the app's own code on the demo data and scores it:

| | Result |
| --- | --- |
| Planted gaps found | 20 of 21 |
| False alarms on correct tickets | 2, both unnecessary questions |
| Harmless edits that raised nothing | 14 of 15 |

The app never claimed a ticket contradicted something when it didn't: all three slips on correct tickets are questions nobody needed to ask. 9 of the 15 harmless edits are recognised without using AI at all.

This is one run of one model (Gemini, free tier) on our own made-up project, scored from saved answers, so expect other projects and models to differ. Questions on tickets with real gaps are listed for a person to judge (4 here) and aren't counted. `npm run dryrun` and `npm run evaluate -- --ask` ask Gemini again (free key, see SETUP.md); with `DRYRUN_PROVIDER=openrouter` they ask OpenRouter instead.

A free OpenRouter model (`nvidia/nemotron-3.5-super-vl:free`, 16 Dec) found the same 20 of 21 planted gaps in the demo with no false alarms on correct tickets, where the saved Gemini answers raise 2 in the same run. One of its 24 answers was dropped for leaving out a required field. We didn't run the harmless edits on it. Free calls were slow: 24 took 14 minutes, waits included. `DRYRUN_PROVIDER=openrouter npm run dryrun -- --try` repeats this without changing the saved answers.

### Known limits

- API files must be JSON, attached to the spec page or pasted into a code block on it.
- A check covers up to 20 tickets per spec section and 60 per meeting.
- Rewording a spec line that a finding quotes makes it a new finding, so one you dismissed can come back.

## Layout

- `brain/` floor plan extraction, site model, agent logic (pure JS, shared by everything). `npm test`
- `server/` local API (no dependencies): tickets from JSM or the demo generator, AI room labels, write-back to Jira
- `web/` React + Three.js app: 3D view and "Add a building"
- `forge-app/` Forge app: Custom UI global page and JSM queue page, new-ticket trigger, Rovo agent with five actions
  - `src/drift/` the Drift checks, `src/inbox/` its screens and agent, `src/demo-data/` its demo project
- `eval/` Drift's evaluation and dry run
- `scripts/` build the Dime site from its plans, seed JSM with tickets, sync rooms and equipment into JSM Assets

## Costs

$0 to build and demo. Forge usage for a demo site stays in the free allowance. Gemini is optional (free tier, see SETUP.md for the privacy note).
