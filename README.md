# TESCO DIGITALS AI AGENTS

One place for three separate agents: Video Editing, Meta Ads Manager and SEO Manager.

## Start

Double-click **Start TESCO DIGITALS.cmd**, or run `npm start` in this folder. Open http://localhost:4500.
Keep the window open. Closing it stops the agents. MongoDB must be running (it is a Windows service on this computer).

Always use `localhost`, not `127.0.0.1`, or the agents' sign-in does not work inside the platform.

## First sign-in

| Agent | Account |
| --- | --- |
| Video Editing | The same email and password as the original app. Its project came across. |
| Meta Ads Manager | The same email and password as the original app. |
| SEO Manager | Create one on its first screen. Only one account can be created unless `ALLOW_SIGNUP=true`. |

The agents have separate accounts on purpose. A shared login would have meant replacing sign-in code that already works.

## What runs where

| Part | Folder | Address | Database |
| --- | --- | --- | --- |
| Dashboard and platform server | `Frontend/dashboard`, `Backend/server` | http://localhost:4500 | none |
| Video Editing Agent | `Frontend/video-editing`, `Backend/video-editing` | http://localhost:4501 | `tesco_video_editing` |
| Meta Ads Manager Agent | `Frontend/meta-ads-manager`, `Backend/meta-ads-manager` | http://localhost:4502 | `tesco_meta_ads` |
| SEO Manager Agent | `Frontend/seo-manager`, `Backend/seo-manager` | http://localhost:4503 | `tesco_seo` |

`Frontend` holds everything people see. `Backend` holds the servers, AI, video engine, database tools and tests. Two folders in `Backend/video-editing` are used by both sides: `shared` (the timeline rules) and `graphics` (titles, drawn the same way in the preview and the export).

The original apps keep their own folders, ports (4000 and 4100) and databases. Nothing here reads or writes them, except `npm run import-data`, which only reads.

Each agent is its own program with its own packages, keys, database and history. The platform server starts them, restarts one that stops, and shows them in the dashboard. An agent stays open while you visit another, so unsaved work is kept until you close or reload the page.

## Keys

Keys live only in each agent's `.env` file, such as `Backend/seo-manager/.env`. Restart the agent after a change (All Agents or the agent's screen, or start the platform again). See [documentation/connections.md](documentation/connections.md).

## Putting it online

One frontend on Vercel, one backend on Render and one MongoDB Atlas cluster serve all three agents. See [documentation/deployment.md](documentation/deployment.md).

## Commands

| Command | Use |
| --- | --- |
| `npm run setup` | Install everything on a new computer |
| `npm run build` | Rebuild the screens after changing code |
| `npm test`, `npm run typecheck` | Check the platform. Each agent has its own `npm test`. |
| `npm run import-data` | Copy accounts and work from the original databases into this platform's databases |
