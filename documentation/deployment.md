# Putting the platform online: one frontend, one backend

| Part | What it is | Runs on |
| --- | --- | --- |
| **Frontend** | One site: the dashboard and the screens of all three agents | Vercel, from `vercel.json` |
| **Backend** | One service: `Backend/online/server.mjs` with all three agents behind it | Render, from `render.yaml` and `Dockerfile` |
| Databases | One MongoDB Atlas cluster. The server keeps a separate database in it for each agent | MongoDB Atlas |

The backend is one Render service with one address. Inside it each agent is still its own program, so if one stops, it is started again while the other two keep working. Their addresses are `/video-editing/api`, `/meta-ads-manager/api` and `/seo-manager/api`.

Starting on your computer has not changed: `Start TESCO DIGITALS.cmd`. `Backend/server` is only for that. The `Dockerfile` inside each agent's folder is from the earlier three-server setup and is not used.

## Cost

Check the prices before you agree to anything: [Render](https://render.com/pricing), [Vercel](https://vercel.com/pricing), [Atlas](https://www.mongodb.com/pricing).

| Service | Plan | Price read on 25 December 2026 |
| --- | --- | --- |
| Render server | `1c-2g` (1 CPU, 2 GB) | $25 a month |
| Render disk | 20 GB, for videos and creatives. It can grow later but not shrink | $5 a month |
| Vercel | The free Hobby plan is for personal, non-commercial use. A business needs Pro | See Vercel |
| Atlas | Free, 512 MB | $0 |

Render's free plan does not work here: it has 512 MB and loses uploaded files. If long exports are slow or the service restarts during one, change the plan to `2c-4g` ($85 a month). All three agents share this memory, so a restart interrupts all of them for a moment. Claude usage is billed separately, as it is now.

## Steps

### 1. GitHub
Put this whole folder in one new, empty, **private** repository. The `.env` files, their `.bak` copies, uploads and AI models are left out by `.gitignore`.

Do not use the older BACKEND and FRONTEND repositories. Render needs the files at the top of this folder, and BACKEND's history contains old keys. `Backend` and `Frontend` also have a `.git` folder of their own, which would leave their code out of the new repository, so move those away first. In PowerShell:

```powershell
cd "F:\TESCO DIGITALS AI AGENTS"
mkdir .old-git
Move-Item -Force Backend\.git .old-git\backend
Move-Item -Force Frontend\.git .old-git\frontend
git init -b main
git add .
git ls-files | Select-String "\.env|\.bak"
```

The last command may list only names ending in `.env.example`. If it lists anything else, stop. Otherwise:

```powershell
git commit -m "TESCO DIGITALS AI agents"
git remote add origin https://github.com/TESCO-DIGITALS-AI-AGENTS/PLATFORM.git
git push -u origin main
```

### 2. MongoDB Atlas
The cluster and the three databases (`tesco_video_editing`, `tesco_meta_ads`, `tesco_seo`) already exist.
1. Under Database Access, add a user for this platform with a long password made of letters and numbers, and give it `readWrite` on those three databases only.
2. Copy the connection string and put that user and password in it. The server picks the databases itself.

Your computer and Render then use the same databases. Once Render is live, do not run the platform on your computer at the same time: both would do the scheduled work, and each could pick up or fail the other's exports.

### 3. Render: the backend
1. Choose your site name first, for example `tesco-digitals`, so its address will be `https://tesco-digitals.vercel.app`.
2. Choose New, then Blueprint, and pick the repository. It shows one server and its price.
3. Fill in what it asks for. Use the keys from your own `.env` files.

| Setting | Value |
| --- | --- |
| `SITE_URL` | `https://YOUR-SITE.vercel.app`, with nothing after it |
| `MONGODB_URI` | The Atlas connection string |
| `ANTHROPIC_API_KEY` | From `Backend/meta-ads-manager/.env`. All three agents use it |
| `META_APP_ID`, `META_APP_SECRET` | From `Backend/meta-ads-manager/.env` |
| `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` | Optional. See [connections.md](connections.md) |
| `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET` | Optional. See [connections.md](connections.md) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_API_KEY` | From `Backend/seo-manager/.env` |

4. In Render open Connect, then Outbound, and add those addresses in Atlas under Network Access. Then restart the service. Until this is done the service cannot reach the database and Render shows the deploy as failed.
5. Open `https://YOUR-SERVER.onrender.com/api/health`. All three agents should say `true`. Copy the address without `/api/health`.

### 4. Vercel: the frontend
1. Choose Add New, then Project, and pick the same repository. Leave Root Directory empty.
2. Add one environment variable: `API_URL`, the Render address, such as `https://tesco-digitals-server.onrender.com`.
3. Deploy. If Vercel gives the site another address than you planned, correct `SITE_URL` on Render.

### 5. Sign in
Accounts and work were copied to Atlas on 25 December 2026, so sign in with the login you use on your computer. Any agent without an account lets the first visitor create one, so open all three as soon as the site is live. Uploaded videos and creatives are files on your computer and are not copied, so older video projects will miss their footage.

### 6. Facebook and Google sign-in
Add these addresses, and keep the `localhost` ones:

- Meta app, Valid OAuth Redirect URIs: `https://YOUR-SITE.vercel.app/meta-ads-manager/api/meta/callback`
- LinkedIn app, Authorized redirect URLs: `https://YOUR-SITE.vercel.app/meta-ads-manager/api/linkedin/callback`
- Meta app, Instagram > API setup with Instagram login > Business login settings: `https://YOUR-SITE.vercel.app/meta-ads-manager/api/instagram/callback`
- Google OAuth client, Authorised redirect URIs: `https://YOUR-SITE.vercel.app/seo-manager/api/google/callback`

Then connect Facebook and Google again inside the online agents. This is needed because Render has its own `APP_SECRET`, which locks those connections.

## Optional settings on Render

| Setting | Meaning |
| --- | --- |
| `ALLOW_SIGNUP` | Set to true for a moment to let another person create an account, in all three agents |
| `APP_SECRET` | Made by Render. Changing it disconnects Facebook and Google |
| `MAX_UPLOAD_GB` | The largest video. 5 to start |
| `FFMPEG_THREADS` | How many threads each video step uses. 2 unless you set it. More is faster on a larger plan and takes more memory |
| `OPENAI_API_KEY`, `META_EXTRA_SCOPES`, `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD` | The same as in the agents' `.env` files |

## Not proven yet
The one site and one server were tested together on a Windows computer with a stand-in for Vercel, including a short video export. On 25 December 2026 the Dockerfile was built on Linux and all three agents started and answered with an empty test database and 2 GB of memory; the speech model and the title browser could not be downloaded in that test, so the first Render build is their first check. These can only be checked on the real services: whether 2 GB is enough for your longest exports, and uploading Meta videos of several hundred MB through Vercel. PDF reports online cover English and Hindi; other Indian scripts may print as boxes.
