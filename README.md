# Workverse

**A living digital twin of your company: its people, its work and its place.** Paste a feature spec and Workverse plans it in Jira around who is actually free and skilled, finds the past feature it most resembles (with its point of contact, GitHub release branch and Confluence spec), and waits for your approval before writing anything. The web app has five views:

- **Plan**: spec in; epics, stories, estimates, sprints and assignees out, each with a reason, plus a Confluence draft in the precedent's structure.
- **People**: the roster the planner reads, with skills, workload and leave, and onboarding and offboarding with ticket handover.
- **City**: a year of feature history as a 3D town. Each district is a team and each building is a feature, and a time slider replays the year.
- **Spec City**: one release as a city. Each building is a ticket, coloured by what [Drift](#drift-is-every-ticket-still-what-we-agreed) found.
- **Site**: the 3D building for hardware and IT tickets (below).

Open `http://localhost:5190/#plan` and click **Load demo company**. The planner is plain, tested JavaScript in `brain/planner.js` and needs no AI key.

## Quick start for judges

**In your own Jira and Confluence: [install Workverse](https://developer.atlassian.com/console/install/b118bbed-e43e-40b3-9bf4-9c80b468c9a2?signature=AYABeNPoEC9rTSqAt6c4WdkJw2wAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBaynK8xQil3gC6xKAJ0IlUQAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDJDUxh2jPCBahLrysAIBEIA7TU%2BdFeGy%2By3jOYHMBSGh3qQuNcecatXlK5INHAD2iSWxl%2BKb4O2k2M6w0YkwDF0ar12AUK8OoStpDYAAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgFMToyRz%2BqQVOpXGuhF3IKEAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMDgtqtpGSeSgYcOZOAgEQgDvxxwkvz0e9zdr5qrA1wdeAwlYiyGRcEyQlbd18kVDWCYZmX2TE6R5%2BcRkjp2mUhRBwzazq4jw%2FV%2FTpFgAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAT037AVS8E2XVvhK2jakXxsAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy94uCIS%2FZB%2FZ4impcCARCAO%2BvrNCttVW%2F9u%2BJrSuOmtAIeHSuYjFx8Nf6wxluHGtXbbP8df6p4FzNXH5amPRHCSiwVEo9WBltFS0pyAgAAAAAMAAAQAAAAAAAAAAAAAAAAAClOVpyMLo7jarSXVvdetTn%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJOw26AWNcePjzrU2gR1DYhxBRgUIctKy58I4x4yOVBqahNxSb%2BkPvWj3o6%2B%2FkJEH2yyiAKAyca4ewBAXgWlpcVnVo%3D&product=jira&product=confluence).** Then follow the numbered steps in [section B](#b-install-drift-on-your-own-jira-and-confluence-about-10-minutes).

**On your computer:** section A, with no accounts or API keys. Tested from a fresh clone on Node 24+ and macOS.

### A. See it in 3 minutes (local, demo data)

```sh
git clone https://github.com/kaushhatrivedi1/workverse.git && cd workverse
npm install && (cd web && npm install)
npm run server        # terminal 1: API on http://localhost:8790
npm run web           # terminal 2: app on http://localhost:5190
```

Then open:
- http://localhost:5190/#spec: **Spec City**, Drift's findings as a 3D city. Click a building, then **Open in Jira** or **Open the spec**.
- http://localhost:5190/#site/dime: **Site**. Open the Air handler card and click **Preview the Jira changes**.
- http://localhost:5190/#plan: **Plan**. Click **Load demo company**.

`npm test` runs 222 tests in a few seconds.

### B. Install Drift on your own Jira and Confluence (about 10 minutes)

You need a site with Jira and Confluence, and to be an admin of it. To make a free one, [sign up for Jira](https://www.atlassian.com/software/jira/free), then add Confluence at admin.atlassian.com under **Apps > Atlassian apps > Add app**.

Open the installation link above. Install the app on Jira, then on Confluence, on the same site, and go to step 1.

To deploy your own copy instead, use the Forge CLI (`npm i -g @forge/cli`):

```sh
cd forge-app && npm install
npm run prepare-deploy     # copies the shared logic and builds the web UI
forge login
forge register             # gives this copy its own app id
forge deploy
forge install              # pick Jira, then run it again and pick Confluence, on the same site
```

1. In Jira, create a **software** project (Drift inbox doesn't show in Product Discovery projects). In Confluence, create a space.
2. Open the project and choose **Drift inbox** in its sidebar. Pick the Confluence space you made, then click **Load demo data**. It adds 15 tickets, a spec, an API file and meeting notes, with gaps planted between them.
3. Wait for **Watched pages** to finish. You should see about 20 gaps.
4. Change the client's mind: open the meeting notes from **Watched pages** and add this as a new bullet at the end of Decisions, exactly as written. Publish, and within about 3 minutes the two invoice export tickets are flagged too.

   ```text
   Customers want CSV export as well as PDF, and any portal user can export, not just admins.
   ```

5. Find the gap about the first reminder email, click **Review**, then **Update ticket**. Open that ticket to see the change.

In this order, the demo project is answered from saved replies and no AI key is needed. Once a ticket has been updated, or with any other edit, the check needs an AI model. To link one, and to check your own pages, open the **Drift settings** page (Jira settings → Apps): choose a provider, paste your key and click **Save key**. OpenRouter has free models, and no new deploy is needed (details below).

### C. One client, four connected projects, on your Jira and Confluence

The demo is a made-up client, **Harbourline**, with four projects under way at once. Each has its own people, tickets, specs, API file and meeting notes, and they depend on each other: a Mobile ticket is checked against the Payments spec, and a Transactions feature blocks a Payments one. Loading writes all of it into Jira and Confluence once. After that every page reads what is there, so a ticket you edit or a line you change in the meeting notes shows up in Drift and in the 3D views.

1. Create four Jira **software** projects (Scrum, team-managed) and four Confluence spaces with the same keys. A space's key is under "More options" when you create it.

   | Key | Jira project | Confluence space |
   | --- | --- | --- |
   | `PAY` | Payments | Harbourline Payments |
   | `TXN` | Transactions | Harbourline Transactions |
   | `MOB` | Mobile | Harbourline Mobile |
   | `PLAT` | Platform | Harbourline Platform |

2. As a Jira admin, open **Apps → Workverse**. It shows which projects and spaces it found. **Load Harbourline** writes about 380 Jira issues, labelled `workverse-demo`, and 48 Confluence pages. It takes a few minutes; if you close the tab, open the page again to carry on.
3. Drift then checks each project on its own, which takes about 50 AI calls. Most of the Payments release is answered from saved replies; the other three projects need an AI key (below). How long it takes depends on the model: a free one can need a minute per answer, so up to half an hour in all. One free tier can run out partway, so choose **Rolling** in Drift's settings and link more than one key. If every key runs out, the pages say so: press **Check now** the next day. Until every page of a project has been read once, its inbox and Spec City say "Not final yet" and show only the gaps found so far, each with its quotes. The score, totals, hours and costs appear once they are complete.
4. Look around:
   - **City**: all four projects, a district each. Each building opens its epic in Jira and its spec in Confluence, and shows its open Drift gaps.
   - **Spec City**: one project's release at a time, with a button for each project you can open. **Open in 3D** in a project's Drift inbox goes straight to it.
   - **Plan**: pick a spec in Confluence that nobody has planned yet, or paste one. **Approve and create** writes the epic and its stories, staffed from that project's own people, and links them to the spec so Drift watches them from the start.
   - **People**: each project's people and leave are tables on its team page in Confluence, which anyone can edit. Onboarding, leave and offboarding write there and in Jira.
   - **Site**: create one more Jira project, Harbourline Service Desk with key `DESK` (a service management project is best; any project works), and click **Load the sample building**. It stores the building and writes 72 service tickets. Load it shortly before you show it: the live incidents are timed from that moment.

Everything on Plan, People and City is read and written as the person using the page, so Jira and Confluence apply their own permissions. The people in the demo are not Jira users: tickets carry an `owner-<name>` label, and the team page has a "Jira user" column for a real company.

#### Who sees what

Today, Plan, People, City and Spec City show only the projects, tickets and pages the viewer can open in Jira and Confluence, and only a Jira admin can load the demo. People with the same access see the same things. [Security and data](#security-and-data) has the details.

Planned next, not built yet: views by role, taken from each person's own Jira permissions.

| | Jira admin | Project lead | Developer |
| --- | --- | --- | --- |
| Projects | all | their own | their own |
| Tickets, Drift and Spec City | yes | yes | yes |
| Skills, workload and leave | yes | their team | no |
| Approve plans, onboard, offboard | yes | their project | no |
| Load demo data, settings | yes | no | no |

The table is in `forge-app/src/company/roles.js` as a placeholder. It needs a paid Jira plan, because on the Free plan everyone is an admin of every project.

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
- **Drift agent** (Rovo): ask "What don't we know yet about this sprint?" It can also update a ticket or dismiss a gap, and Rovo asks you to confirm first.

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
2. Wait for **Watched pages** to say the check is done.
3. Edit the meeting notes: at the end of Decisions, add "Customers want CSV export as well as PDF, and any portal user can export, not just admins." Two more tickets are flagged.
4. Review a finding and click **Update ticket**. Do this after step 3: the saved replies only cover tickets nobody has changed, so without an AI key the other order finds nothing new.

**The AI model.** Demo text nobody has edited is answered from saved replies, so it is instant and repeatable; a Jira admin can turn that off in Drift's settings to send every check to the model. Everything else goes to the provider in Drift's settings (Jira settings → Apps → **Drift settings**, or **Configure** on Drift in Manage apps). Each site chooses its own provider and links its own key there:

| Provider | Setting | Key | Notes |
| --- | --- | --- | --- |
| **Groq** (default) | `groq` | `GROQ_API_KEY` | What we use now, on our paid Groq plan. Default model `openai/gpt-oss-120b`. |
| OpenRouter | `openrouter` | `OPENROUTER_API_KEY` | One key for models from many companies, some free. Link it by pasting a key or with **Sign in with OpenRouter**. Default model `nvidia/nemotron-3.5-super-vl:free`; the page lists the other free ones. Free models allow 50 calls a day (1,000 once the account has bought $10 of credits) and may keep what they are sent, so use them on test data only. |
| Rolling | `rolling` | one or more of OpenRouter, Gemini and Groq | OpenRouter first, then Gemini, then Groq, skipping any without a key. The next one answers when one's calls for the day run out, or it is busy, refuses or takes over two minutes. One that has run out is tried again every hour. Uses each one's default model, except `gemini-3.5-flash-lite` for Gemini, because the default is often too busy on the free tier. |
| Atlassian Forge LLM | `forge` | none | Atlassian-hosted Claude models: nothing leaves Atlassian, keeps "Runs on Atlassian" possible, billed per use. Add the `llm` module (below). |
| Google Gemini | `gemini` | `GEMINI_API_KEY` | Free tier available; on it Google may use what it receives, so use a paid key for customer data. |
| None | `none` | none | Demo answers only. |

**Keys.** A Jira admin pastes a key on the settings page, or for OpenRouter signs in and pastes back the code OpenRouter shows. Drift checks the key with the provider first (without using a model), keeps it in Forge's encrypted secret storage, and never shows it again: the page shows only how and when it was linked and its last four characters. **Try it on a made-up ticket** sends one invented question to the chosen model. Only Jira admins can change keys or settings; the back end checks this on every change. A linked key wins over the variables below, which are a fallback for whoever deploys the app:

```sh
forge variables set --encrypt GROQ_API_KEY <your key>      # fallback keys are encrypted variables, never in code
forge variables set DRIFT_AI_PROVIDER groq                 # optional: groq | openrouter | gemini | rolling | forge | none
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

### Security and data

- **You see only what you can open.** Every screen and the agent act as the person using them, so Jira and Confluence apply that person's permissions. Background checks read as the app, so their results are filtered again when shown: a gap appears only if you can open its ticket and every page behind it. Screens say when something was left out.
- **You change only what you may edit.** Approving, dismissing, reopening, linking and unlinking need permission to edit the ticket. Settings, demo data and the building need a Jira admin, checked on every call.
- **Nothing changes by itself.** Every change to a ticket follows a person's click or request. What you approve or send is then readable by everyone who can open that ticket or page.
- **Where data is kept.** Links, gaps and decisions stay in Forge storage, separate for each site, with nothing about a site held in memory between calls. AI keys are in Forge's encrypted secret storage and are never sent back to a page.
- **What leaves Atlassian.** Nothing, unless an AI provider has a key. Then the page and ticket text being checked goes to that provider. OpenRouter passes it on to the company that runs the chosen model, and free models may keep it, so use those on test data only.
- **On your computer.** The local API answers only this computer and refuses requests from other websites.

`forge-app/src/access.test.js` checks this: it runs the app's real back end for people with different access, calls every function the pages and the issue panel offer, and fails if anything from a project they can't open comes back. It uses a pretend Jira and Confluence, so it doesn't replace a check on a real site.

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

`gemini-3.5-flash-lite` (free tier, 19 Dec), which the rolling choice uses, found 19 of the 21 with 1 false alarm, and answered all 24 questions in under a minute. It also asked more questions that only repeat a mismatch. The harmless edits weren't run on it either.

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
  - `src/company/` Workverse on Jira and Confluence: loading the demo client and the sample building, reading them back, and the writes behind Approve and People
- `eval/` Drift's evaluation and dry run
- `scripts/` build the Dime site from its plans, seed JSM with tickets, sync rooms and equipment into JSM Assets

## Costs

$0 to build and demo. Forge usage for a demo site stays in the free allowance. Gemini is optional (free tier, see SETUP.md for the privacy note).
