# Work plan: intent drift app (Codegeist 2026)

This file is the plan for the Forge app we are building for Atlassian Codegeist 2026.
Claude Code: read this whole file before changing anything, then follow "Instructions for Claude Code" at the end.

- Submission deadline: **22 Dec 2026, 12:00 pm PST** (23 Dec, 7:00 am Sydney). Aim to submit on 21 Dec.
- Track: Apps for Software Teams. Bonus target: Best Agents (Rovo).
- Proposal doc (product reasoning, evidence, competitors): https://claude.ai/artifact/6T9Ef4PJVBw7iUzpD3hH4j
- Whiteboard (diagrams): https://claude.ai/artifact/Fh4V7eLcj3HvjgkiASE5X4

---

## 1. The product in one paragraph

Every feature answers one question: **"What doesn't the team know yet, or know wrongly, about this work?"**
The app reads the sources of truth about client intent and the existing system (Confluence spec pages,
Confluence meeting-notes pages, and the API contract of the system we integrate with), compares them
with Jira tickets, and puts every gap into one PM approval inbox as a finding with evidence. Nothing in
Jira changes until a PM approves.

Pitch line: **"It finds what your team doesn't know yet, before the sprint, not at the demo."**

## 2. What we keep from the existing repo

- The existing visuals code (3D) **stays in the repo and must not be deleted or broken.** It is optional:
  later it may show findings, but no core feature depends on it.
- Reuse anything already set up for Forge (manifest, Custom UI build, resolvers, storage) where it fits.

## 3. Features

### Must

| # | Feature | What it does |
|---|---|---|
| M1 | Ticket ↔ spec linking | Link a Jira issue to a Confluence spec page and section. Manual link plus an AI-suggested link the user confirms. |
| M2 | Unknowns finder | For a ticket, list what the spec, meetings and contract leave unanswered (response fields, permissions, formats, error cases, edge cases). Each unknown becomes a question. |
| M3 | Spec vs ticket check | Requirements present in the linked spec section but missing or different in the ticket. |
| M4 | Meeting watcher | When a spec page or meeting-notes page in Confluence is created or updated, extract decisions, find affected tickets, create findings. |
| M5 | API contract check | For endpoints a ticket mentions, compare what the ticket assumes (fields, method, headers) with the API contract. Contract source: an OpenAPI file in Bitbucket, or an OpenAPI/Postman/sample JSON file attached to a Confluence page. Only integration points, never the whole codebase. |
| M6 | PM approval inbox | One page listing every finding with: type, ticket, evidence quote + link to source, proposed question or ticket edit, confidence. Actions: Approve (posts comment / applies edit), Edit then approve, Dismiss. |
| M7 | Load demo data | One button that creates a demo spec page, a meeting-notes page in Loom's notes format, an API contract file, and about 15 tickets containing seeded drifts and unknowns. Judges install on an empty site. |
| M8 | Evaluation set | About 15 seeded drifts and 15 harmless edits with expected results; a script reports caught / missed / false alarms. |

### Should

| # | Feature | What it does |
|---|---|---|
| S1 | Demo check | At sprint end, compare done tickets (and linked PR descriptions if available) with the spec section; list gaps. |
| S2 | Rovo agent | Agent that answers "What don't we know yet about this sprint?" using the same findings store. Rovo actions wrap the same functions. |
| S3 | Visuals hook | Optional: feed findings into the existing 3D visuals. |
| S4 | Workverse on Jira and Confluence (added 18 Dec) | One connected demo: a made-up client, Harbourline, with four projects (Payments, Transactions, Mobile, Platform). Each has its own Jira project, Confluence space, people, specs, API file and meeting notes, with tickets and features that depend on other projects. A Jira admin loads it once; from then on Plan, People, City, Spec City and Drift only read Jira and Confluence. Plan starts from a Confluence spec; its Approve creates the epic and stories and links them for Drift. Onboard, leave and offboard write to the team page and Jira. Site loads a sample building and its service tickets into a fifth project. Saved AI answers are a setting, on by default. Code in `forge-app/src/company`. |

### Out

Views by role (admin, project lead, developer): decided 18 Dec to leave as a placeholder in `forge-app/src/company/roles.js` and one line in the demo. Jira's Free plan makes everyone a project admin, so it can't be shown there.

GitHub write access, ticket readiness scoring as a feature of its own (fold simple field checks into M2).

On 18 Dec the Planner, People/leave/onboarding and Site inside Jira moved from Out to S4, and the 19 Dec feature freeze was lifted.

## 4. Finding types

| Type | Source compared | Example |
|---|---|---|
| `unknown` | Ticket vs everything | Response format of `GET /customers/{id}/invoices` not stated anywhere |
| `spec_mismatch` | Ticket vs spec section | Spec says PDF + GST separate + admin only; ticket says "add export button" |
| `meeting_change` | Ticket vs newer meeting decision | Wed call: "CSV too, drop admin-only"; PROJ-43 still says admin only |
| `contract_mismatch` | Ticket vs API contract | Ticket expects `invoiceId`; contract returns `id`, needs header `X-Tenant-Id` |
| `demo_gap` (Should) | Done work vs spec | GST line in spec, never built |

## 5. Data model (suggested)

```ts
type Link = { issueKey: string; pageId: string; sectionId?: string; confirmedBy?: string };

type Requirement = { id: string; pageId: string; sectionId?: string; text: string; quote: string; pageVersion: number };

type Decision = { id: string; pageId: string; meetingDate?: string; text: string; quote: string; supersedes?: string[] };

type ContractEndpoint = {
  method: string; path: string;
  requestFields: string[]; responseFields: string[]; requiredHeaders: string[];
  source: { kind: "bitbucket" | "confluence-attachment"; ref: string };
};

type Finding = {
  id: string;
  type: "unknown" | "spec_mismatch" | "meeting_change" | "contract_mismatch" | "demo_gap";
  issueKey: string;
  summary: string;              // one line for the inbox
  evidence: { quote: string; sourceUrl: string }[];
  proposedQuestion?: string;    // to the client / PO
  proposedEdit?: string;        // to the ticket description or acceptance criteria
  confidence: "high" | "medium" | "low";
  status: "open" | "approved" | "dismissed";
  createdAt: string;
};
```

## 6. Pipeline

```
Confluence page created/updated ─┐
Jira issue created/updated ──────┼─► queue job ─► extract (requirements, decisions, contract)
"Analyse" button in issue panel ─┘                     │
                                                       ▼
                                   match to linked tickets ─► compare ─► Findings (stored)
                                                                              │
                                                                              ▼
                                                            PM inbox ─► Approve ─► Jira comment / edit
```

Rules for the comparison step:
- Plain code does what plain code can: field presence, endpoint/field/header diffs against the contract, version diffs between page versions.
- The LLM does language work only: extracting requirements and decisions, judging whether a ticket covers a requirement, wording questions. Its output must be JSON validated against a schema; retry or drop on failure.
- Every finding must carry at least one evidence quote from a source. **No evidence, no finding.**
- Prefer fewer, high-confidence findings. A wrong flag in the demo costs more than a missed one.
- Ignore harmless edits (typos, rewording, formatting) on page updates.

## 7. Forge building blocks (verify every name against current Forge docs before use)

- UI: a Jira issue panel (findings for this ticket + "Analyse" button) and a Jira project or global page (the PM inbox). Custom UI or UI Kit, whichever the repo already uses.
- Triggers: Confluence page created/updated events, Jira issue created/updated events.
- Long work: Forge async events / queue consumer, because UI resolver calls have short time limits.
- Storage: Forge storage (KVS or Forge SQL) for links, requirements, decisions, findings.
- APIs: Jira REST (read issues, add comment, edit description), Confluence REST v2 (read pages, versions, attachments), Bitbucket REST "get file contents" for the OpenAPI file.
- LLM: Forge LLM if available on our plan. Check pricing and limits first (Codegeist gives no credits). Keep an interface so the model call can be swapped.
- Rovo (Should): `rovo:agent` and `rovo:action` modules.
- **Open technical question for day 1:** can one Forge app read Bitbucket as well as Jira and Confluence? If not, contract input falls back to a file attached to a Confluence page. Do not block other work on this.

## 8. Milestones

| Date (Sydney) | Milestone |
|---|---|
| 11–12 Dec | Repo audit, Forge scopes confirmed, data model + storage, demo data generator (M7) creating real pages and tickets |
| 13–14 Dec | M1 linking + M3 spec vs ticket, end to end on demo data, findings visible in issue panel |
| 15–16 Dec | M4 meeting watcher on page events + M2 unknowns finder |
| 17 Dec | M5 API contract check |
| 18 Dec | M6 PM inbox with approve / edit / dismiss writing back to Jira |
| 19 Dec | M8 evaluation run and tuning; S4 Workverse on Jira and Confluence (freeze lifted 18 Dec) |
| 20 Dec | S2 Rovo agent if time; polish inbox wording and states |
| 21 Dec | Fresh-site install test, record video, write Devpost submission, submit |
| 22 Dec | Buffer only |

## 9. Suggested split

- Person A: Forge plumbing (manifest, scopes, events, queue, storage), Jira/Confluence/Bitbucket clients, demo data generator, install on a fresh site.
- Person B: extraction + comparison engine, prompts and schemas, evaluation set, PM inbox and issue panel UI.
- Both: video and submission on 21 Dec.

## 10. Demo script (target under 4 minutes)

1. Problem in 20 s: client asked for X, ticket said Y, found at the demo.
2. Load demo data. Open PROJ-42: issue panel shows unknowns and a spec mismatch with quotes.
3. Edit the meeting-notes page ("Client wants CSV too; drop admin-only"). Inbox shows PROJ-42 and PROJ-43 flagged within seconds.
4. Open PROJ-44: contract mismatch table (`invoiceId` vs `id`, missing `X-Tenant-Id`).
5. PM approves one, edits one, dismisses one. Jira updates.
6. Evaluation result on screen: "caught N of 15, M false alarms".
7. 30 s of project management framing: traceability matrix kept automatically; cost of fixing late (1x at requirements vs 8–20x at acceptance test).
8. 10 s on access, over the project switcher in Spec City: "Workverse runs as the person using it, so you only see the projects Jira lets you open. Next, we're adding views by role: an admin sees every project, a lead sees their own team, and a developer sees their tickets." Say "next": the role views are planned, not built.

## 11. Definition of done for submission

- Installs on a fresh Atlassian site from the share link; "Load demo data" works with no manual setup.
- Every Must feature works end to end on demo data.
- No Jira write happens without an approval click.
- Evaluation script runs and its result is in the README.
- README: install steps, permissions used and why, architecture diagram, Atlassian APIs used.
- Public YouTube video under 5 minutes.

---

## Instructions for Claude Code

1. **Audit first, change nothing yet.** Read the repo: manifest, folder structure, existing visuals code, build setup, any storage or resolvers. Then write a short summary of what exists and a proposed folder layout for the new code, and wait for confirmation.
2. **Preserve the visuals.** Do not delete, rename or rewrite existing visuals code. Put new code in its own folders (for example `src/drift/`, `src/inbox/`, `src/demo-data/`, `eval/`). Shared manifest changes are additive.
3. **Verify Forge APIs.** Module names, event names, scopes and limits in section 7 are from planning, not checked. Confirm each against the current Forge documentation before using it, and tell us when something differs.
4. **Work milestone by milestone** (section 8). At the end of each, run lint/tests, summarise what works, and list what is next.
5. **Ask before** adding a new external dependency, adding an egress domain, or changing scopes beyond those needed.
6. Keep LLM prompts and JSON schemas in their own files so they can be tuned without touching logic.
7. Every finding must have an evidence quote. If the model returns a finding without one, drop it.
