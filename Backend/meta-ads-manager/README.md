# AI Meta Ads Manager

Plan, publish and improve Facebook and Instagram campaigns with real data from your Meta ad account. The app runs on this computer. It shows no sample data: until Meta is connected, the pages say so.

## 1. What you need

- Node.js 24 or newer, and MongoDB running on this computer (both are already installed here)
- A Meta app, for your ad account
- A Claude API key, for the AI features. Usage is billed to that API account
- Optional: an OpenAI API key, for photo-style images

## 2. Create the Meta app

1. Open https://developers.facebook.com/apps and create an app of type **Business**.
2. Add the **Marketing API** and **Facebook Login** (or Facebook Login for Business) products.
3. In the login settings add this **Valid OAuth redirect URI**: `http://localhost:4502/api/meta/callback`
4. In **App settings > Basic** copy the App ID and App secret.
5. For Facebook Login for Business, also create a configuration with the permissions below and copy its ID to `META_LOGIN_CONFIG_ID`.

Permissions used: `ads_management`, `ads_read`, `business_management`, `pages_show_list`, `pages_read_engagement`.

Optional, through `META_EXTRA_SCOPES` in `.env`: `pages_manage_ads` and `leads_retrieval` for instant lead forms, `instagram_basic` to show the Page's Instagram account. Add each one to the Meta app first. Otherwise Facebook stops the sign-in with "Invalid Scopes".

While the app is in development mode it works for people who have a role in the app and on the ad account. Letting other people connect needs Meta's App Review. Meta may also refuse to run ads whose creative was made by an app in development mode. If publishing fails with that message, switch the app to Live.

## 3. Fill in `.env`

```
npm install
npm run setup
```

Then open `.env` and fill in `META_APP_ID`, `META_APP_SECRET` and `ANTHROPIC_API_KEY`. Never share this file or put these values anywhere else.

`CLAUDE_MODEL` can be changed. The default, Claude Opus 5.6, requires 30-day data retention on your Claude organisation. If Claude's safety system declines a request, the app lets the API try a fallback model automatically.

## 4. Start

```
npm start
```

Open **http://localhost:4502** (use `localhost`, not `127.0.0.1`, or the Meta sign-in will not return correctly). Create your account. The first account is the only one unless you set `ALLOW_SIGNUP=true`. Then go to **Settings & Integrations**, connect Facebook and choose the ad account and Page.

`npm run dev` starts it for development at http://localhost:5180. `npm test` runs the tests, which use local stand-ins and never contact Meta or Claude.

## How changes are controlled

| Mode | What happens |
| --- | --- |
| Manual | You do everything. AI only advises and writes |
| AI Assistant (default) | AI prepares changes, you approve each one |
| AI Automation | Only the changes you allow (pause single ads, lower or raise daily budgets) happen alone, inside your limits |

Publishing, resuming, audiences and whole campaigns always need your approval. Each approval shows exactly what will change. **Approvals & Activity** keeps a log of everything. The app has no function that deletes campaigns.

Automatic reports and checks run only while the app is running.

## LinkedIn

Eleven skills: post writer (21 hook formulas), comments, replies, profile, weekly plan, engagement, humanizer, quality check, five-model review, publishing preparation and growth review. Each has a prompt template you can change on its page. Fill in **LinkedIn Setup** first, because every skill uses it.

A text goes from draft to **Needs approval** to **Approved**. Approval belongs to that exact text: changing it removes the approval. Posting starts only with your click, and no timer or AI can start it. Calendar dates are reminders. Comments and replies are copied and posted by you.

One five-model review makes six Claude requests, so it costs more than the other skills.

## Instagram

Thirteen skills: Reel scripts with scored hooks and a timed beat sheet, captions, carousels (with the slides as pictures), Stories, comments, replies, DMs, weekly plan, profile score, account audit, repurposing, trends and a humanizer. Fill in **Your Voice** first, because every skill reads it.

Connect your account under **Instagram Setup** or **Settings & Integrations** to bring in your latest 50 posts with their results for the Account Auditor. It needs a business or creator account, and `INSTAGRAM_APP_ID` and `INSTAGRAM_APP_SECRET` in `.env`. The connection only reads.

Nothing is posted by the app. You approve a text, copy it, and post it yourself. Changing an approved text removes the approval.

The hook, caption and humanizer checks run without AI. The scores work for English only. The Trend Finder compares Reels that you noted, or searches the public web. It does not collect other people's posts from Instagram. The formulas, word lists and scoring rules come from the MIT-licensed [instagram-agent-skill](https://github.com/Jakeschincariol/instagram-agent-skill).

A Reel takes two or three Claude requests, the humanizer one or two, the others usually one.

## Known limits


- **Competitor ads in India:** Meta's Ad Library API shares only political and issue ads there. The app opens the public Ad Library page for you, and you paste ad text or screenshots for analysis. For EU countries it can also search ads directly, if your Meta account has Ad Library API access.
- **Video:** the app writes video concepts and scripts and publishes videos you upload. It does not generate video.
- **Competitors' budgets, targeting and results** are private and are never shown.
- Meta updates results with a delay, and can change recent numbers later.

## Structure

- `backend/src/meta`: Meta sign-in and API client
- `backend/src/ai`: Claude (assistant, campaign plans, copy, banners)
- `backend/src/instagram`: Instagram sign-in and results, skills, checks and approval
- `backend/src/linkedin`: LinkedIn skills, text checks, approval and publishing
- `backend/src/services`: campaigns, audiences, media, operations and approvals, optimizer, reports, scheduled work, accounts
- `Frontend/meta-ads-manager/src/pages` in the main folder: one file for each section
- `tests`: automated tests
