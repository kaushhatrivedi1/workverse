# Sitemind

A live 3D model of a real building where every service ticket lands in the room it's about, and an agent turns a pile of tickets into the few failures that cause them.

Codegeist 2026 entry: a Forge app for Jira Service Management with a Rovo agent, plus a standalone web app.

## The plan

**1. A real building from drawings companies already have.** Upload one floor plan per distinct floor layout (scan, photo or PDF). Sitemind traces walls and rooms on your machine, you review them (rename, merge rooms the scan split, crop out street lines), and floors stack into a 3D model with the original drawing glowing on each slab. An optional AI pass (Gemini free tier) reads the labels printed on the plan to name rooms. Phone scans of real rooms (Apple RoomPlan USDZ, Polycam GLB, OBJ, PLY) drop into their room at real scale for a photoreal view of the spaces that matter.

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

## Layout

- `brain/` floor plan extraction, site model, agent logic (pure JS, shared by everything). `npm test`
- `server/` local API (no dependencies): tickets from JSM or the demo generator, AI room labels, write-back to Jira
- `web/` React + Three.js app: 3D view and "Add a building"
- `forge-app/` Forge app: Custom UI global page and JSM queue page, new-ticket trigger, Rovo agent with five actions
- `scripts/` build the Dime site from its plans, seed JSM with tickets, sync rooms and equipment into JSM Assets

## Costs

$0 to build and demo. Forge usage for a demo site stays in the free allowance. Gemini is optional (free tier, see SETUP.md for the privacy note).
