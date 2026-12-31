# SEO Manager Agent

Part of TESCO DIGITALS AI AGENTS. It also runs alone: `npm install`, `npm run setup`, `npm run build`, `npm start`, then http://localhost:4503.

| Screen | Works from |
| --- | --- |
| Site Audit, On-page & Content | Your live pages, read by the agent |
| AI Blog Writer, content advice | Claude |
| PageSpeed | Google PageSpeed Insights (`GOOGLE_API_KEY` recommended) |
| Search Console, Google Analytics | Your Google account, read only |
| Keyword Research, Keyword Tracking | Search Console; volumes and live positions need DataForSEO |
| Competitors | Their public pages; ranking data needs DataForSEO |
| Backlinks | DataForSEO |
| Local SEO | Google Places (`GOOGLE_API_KEY`) |
| Monitoring | Your live pages and those of competitors, on a daily or weekly schedule. Alerts by email need `SMTP_HOST` and an account. |
| Automation | Off until you switch it on. Runs only while the platform is running. |
| Reports | Everything above, as PDF and Excel. Missing parts are named as missing. |

The audit score is this app's own, not a Google score. Pages that need JavaScript to show their text are read without it.
Setup for the outside services: [connections.md](../../documentation/connections.md).
