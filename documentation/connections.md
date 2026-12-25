# Connecting outside services

## Facebook and Instagram (Meta Ads Manager)

1. In the Meta app's login settings add this redirect address: `http://localhost:4502/api/meta/callback`
2. In the agent open Settings and press Connect Facebook. It opens in a new tab, because Facebook refuses to load inside another page.

The Meta app keys were copied from the original. No Facebook account was connected there, so there was no connection to copy.

## Google Search Console and Analytics 4 (SEO Manager)

1. In Google Cloud, create an OAuth client ID of type Web application.
2. Add this redirect address: `http://localhost:4503/api/google/callback`
3. Switch on: Google Search Console API, Google Analytics Data API, Google Analytics Admin API.
4. Put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `Backend/seo-manager/.env` and restart the SEO agent.
5. In the agent press Connect Google, then choose the Search Console and Analytics properties. Access is read only.

## Google API key (SEO Manager)

Put `GOOGLE_API_KEY` in the same file. Switch on PageSpeed Insights API, and Places API (New) for Local SEO.
Without it PageSpeed uses a quota Google shares between everyone, which is often used up. The agent then says so.

## DataForSEO (SEO Manager, optional and paid)

`DATAFORSEO_LOGIN` and `DATAFORSEO_PASSWORD` add search volumes, live rankings and backlinks. Every request is charged to that account. Without it the agent says these figures are not available. It never estimates them.

## Claude

The Video Editing and Meta Ads keys were copied with their apps. The SEO Manager uses the same key as Meta Ads, stored in its own `.env`. Writing and advice are billed to that Claude account.
