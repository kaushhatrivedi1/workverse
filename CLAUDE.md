# CLAUDE.md

## Project plan
- Read WORKPLAN.md before starting any task. It is the source of truth for scope and order of work.
- The existing visuals code must not be deleted, renamed or rewritten without asking first.
- Put new code in its own folders (src/drift, src/inbox, src/demo-data, eval). Manifest changes must be additive.
- Verify Forge module names, event names, scopes and limits against current Forge docs before using them.
- Ask before adding a new dependency, an egress domain, or a new permission scope.
- Work one milestone at a time (WORKPLAN.md section 8); at the end of each, run lint/tests and summarise.