# Workverse: what you need to set up

Everything below is a step only you can do (accounts, logins, tokens). It takes about 30 minutes.
Nothing here costs money.

## 0. Run it locally (works today, no accounts)

```bash
cd ~/Documents/workverse
npm install && (cd web && npm install)
npm run server     # API on http://localhost:8790
npm run web        # app on http://localhost:5190
```

- 3D view of the Dime Building: http://localhost:5190/#site/dime
- Add your own building from floor plans: http://localhost:5190/#build

Until step 2 is done, tickets come from the built-in demo generator (the top bar says "Demo tickets").

## 1. Atlassian developer site with Jira Service Management (free)

1. Sign up for a free Atlassian developer site: https://go.atlassian.com/cloud-dev
   It includes Jira, Jira Service Management and Rovo for building apps.
2. In that site, create a **Jira Service Management** project from the **IT service management** template.
   Name it `Workverse Facilities`, key `SM`.
3. (Optional, for the Assets sync) In JSM, open **Assets** and create an object schema called `Buildings`.
   If Assets is not available on your plan, Workverse still works: it keeps the building model in its own storage.

## 2. Connect the local app to your JSM site

1. Create an API token: https://id.atlassian.com/manage-profile/security/api-tokens
2. `cp .env.example .env` and fill in:
   ```
   JSM_SITE=your-site.atlassian.net
   JSM_EMAIL=the email you log in with
   JSM_TOKEN=the token from step 1
   JSM_PROJECT=SM
   ```
3. Seed realistic tickets for the Dime Building:
   ```bash
   npm run seed:jsm               # 90 days of history + the live incidents
   npm run seed:jsm -- --live 6   # or: history now, live incidents unfold over 6 minutes (for the demo video)
   ```
   Jira can't backdate tickets, so each seeded ticket carries a `[seeded: reported …]` footer with its original time. Workverse reads it; real tickets don't need it.
4. Restart `npm run server`. The top bar now says "Live from Jira Service Management", and "Link duplicates in Jira" writes links and a root-cause comment back to the tickets.

5. If Assets is on (step 1.3), push the building into it so rooms and equipment are real JSM objects:
   ```bash
   npm run sync:assets
   ```
   This creates an Assets schema "Workverse" with Building, Floor, Room and Equipment objects (about 1,600 for the Dime Building, so it takes a few minutes). It's safe to re-run. I haven't been able to run it against a real site yet, so tell me if it errors.

## 3. Optional: name rooms with AI (Gemini free tier)

1. Get a key at https://aistudio.google.com/apikey (free tier, no card).
2. Add `GEMINI_API_KEY=…` to `.env` and restart the server.
3. In "Add a building", press **Name rooms from plan labels (AI)**. It reads labels printed on the plan ("ELEVATOR CORRIDOR", "VAULT") and fills room names for you to check.

Cost note: the free tier costs $0 but has daily request limits, and Google may use free-tier inputs to improve its products. Floor plans of a real company building may be sensitive, so use a paid key (fractions of a cent per plan) or skip this step for customer data. Room tracing itself never leaves your machine.

## 3b. Optional: phone scans of real rooms

On an iPhone or iPad with LiDAR (Pro models), install a RoomPlan scanning app such as Polycam or 3D Scanner App, walk the room, and export **USDZ** or **GLB**.
In Workverse, search for the room (e.g. `712`), open it, and use **Attach a scan**. It lands in the room at real scale; rotate or nudge it if it's turned. OBJ and PLY exports also work.

## 4. Forge app (runs inside Jira)

The Forge CLI needs Node 22 or 24 (you have Node 26):

```bash
brew install nvm   # if you don't have it
nvm install 24 && nvm use 24
npm install -g @forge/cli@latest
forge login        # email + an API token (step 2.1 token works)
```

Then:

```bash
cd ~/Documents/workverse/forge-app
npm install
forge register workverse          # writes your app id into manifest.yml
npm run prepare-deploy           # copies the shared brain + builds the 3D UI
forge lint
forge deploy
forge install --site your-site.atlassian.net --product jira
```

In Jira: **Apps → Workverse**, then **Add a building → try it with the Dime Building plans → Build**.
Rovo: open Rovo chat, pick the **Workverse** agent and ask "What is broken in the building right now?"

Tell me when you've done steps 1 and 2 and I'll run the Forge deploy checks with you.
