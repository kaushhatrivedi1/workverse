# Workverse privacy policy

Last updated: 20 December 2026

Workverse is a Forge app for Jira and Confluence, made by a small team for Atlassian Codegeist 2026. "Drift" is the part of it that compares tickets with specs. This page says what the app reads, what it keeps and where that goes.

## What the app reads

- **Jira:** tickets in the projects where you use it, including their text, status, links, labels and assignee. On the Site page, also the name of the person who reported a service ticket.
- **Confluence:** the specs and meeting notes you link or that sit in the same space, API files attached to them, and the team pages used by Plan and People.

Screens and Rovo agents act as the person using them, so they show only what that person can open in Jira and Confluence.

## What the app keeps

It's kept in Atlassian's Forge storage, separately for each site:

- links between tickets and pages
- the text lines of the pages it checks, so it can tell what changed
- gaps it found, with short quotes from your tickets and pages, and the decisions and questions it read in meeting notes
- **Atlassian account IDs** of people who link a ticket, approve or dismiss a gap, or load demo data
- daily alignment scores, settings, and which room a service ticket belongs to
- any building you add, including the names and skills of its technicians
- AI keys an admin links, in Forge's encrypted secret storage. A page only ever shows the last four characters.

The app doesn't store email addresses or passwords. Names can appear in what it keeps if they are written in your pages or tickets.

## What leaves Atlassian

Nothing, unless an AI provider has a key. Then the text being checked goes to the provider chosen in Drift settings: the ticket's summary and description, and the text of the linked spec or meeting notes page, which can be the whole page.

| Provider | Policy |
| --- | --- |
| Groq | https://groq.com/privacy-policy |
| Google Gemini | https://ai.google.dev/gemini-api/terms |
| OpenRouter, and the company that runs the chosen model | https://openrouter.ai/privacy |

Free models and free plans may keep what they are sent and use it for training. Use them with test data only. To send nothing, choose "No live model" in Drift settings.

We don't sell data, show ads or use analytics.

## Logs

The app writes short technical logs when something goes wrong. They can contain ticket keys, page headings and short phrases from an AI answer that was thrown away. The developers can read them in Atlassian's developer console if your site shares app logs.

## Deleting data

- **AI keys:** an admin can remove one at any time in Drift settings.
- **Everything the app keeps:** uninstall the app. Atlassian then deletes its storage after a retention period, which [its documentation](https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/) gives as 28 days.
- **Tickets, comments and pages the app created** are yours and stay in Jira and Confluence until you delete them.

**Known limit:** if someone closes their Atlassian account, the app doesn't yet remove their account ID by itself. Uninstalling the app removes it.

## Questions

Open an issue at https://github.com/kaushhatrivedi1/workverse/issues. Issues are public, so please leave out anything private.
