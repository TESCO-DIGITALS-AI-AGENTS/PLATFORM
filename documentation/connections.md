# Connecting outside services

## Facebook and Instagram (Meta Ads Manager)

1. In the Meta app's login settings add this redirect address: `http://localhost:4502/api/meta/callback`
2. In the agent open Settings and press Connect Facebook. It opens in a new tab, because Facebook refuses to load inside another page.

The Meta app keys were copied from the original. No Facebook account was connected there, so there was no connection to copy.

## LinkedIn (Meta Ads Manager)

Only needed to publish approved posts with one click. Without it, copy the approved text and post it yourself.

1. Create an app at https://www.linkedin.com/developers/apps. LinkedIn asks for a company page.
2. Under Products add Share on LinkedIn, and Sign In with LinkedIn using OpenID Connect.
3. Under Auth add this redirect address: `http://localhost:4502/api/linkedin/callback`
4. Put `LINKEDIN_CLIENT_ID` and `LINKEDIN_CLIENT_SECRET` in `Backend/meta-ads-manager/.env` and restart the agent.
5. In the agent open LinkedIn Setup and press Connect LinkedIn. LinkedIn asks for a new sign-in after 60 days.

LinkedIn gives ordinary apps permission to post, not to read comments or results. So you paste comments, and enter results by hand.

## Your Instagram account (Meta Ads Manager)

Only needed to read the results of your own posts. Writing, planning and approving work without it. The Instagram account has to be a business or creator account. It does not need a Facebook Page.

1. Open your app at https://developers.facebook.com/apps and add the Instagram product.
2. Open Instagram, then API setup with Instagram login. While the app is not reviewed by Meta, add your Instagram account there, and accept the invitation if Instagram shows one.
3. Under Business login settings add the redirect address that Instagram Setup shows. Online it is `https://YOUR-SITE.vercel.app/meta-ads-manager/api/instagram/callback`
4. Copy the Instagram app ID and the Instagram app secret from the same place. They differ from the Meta app's. Put them in as `INSTAGRAM_APP_ID` and `INSTAGRAM_APP_SECRET`: on Render under Environment, on your computer in `Backend/meta-ads-manager/.env`. Then restart.
5. In the agent open Instagram Setup and press Connect Instagram, then Bring in my posts.

The sign-in lasts 60 days and is renewed whenever you bring in posts.

## Google Search Console and Analytics 4 (SEO Manager)

1. In Google Cloud, create an OAuth client ID of type Web application.
2. Add this redirect address: `http://localhost:4503/api/google/callback`
3. Switch on: Google Search Console API, Google Analytics Data API, Google Analytics Admin API.
4. Put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `Backend/seo-manager/.env` and restart the SEO agent.
5. In the agent press Connect Google, then choose the Search Console and Analytics properties. Access is read only.

## Google API key (SEO Manager)

Put `GOOGLE_API_KEY` in the same file. Switch on PageSpeed Insights API, and Places API (New) for Local SEO.
Without it PageSpeed uses a quota Google shares between everyone, which is often used up. The agent then says so.

## Alert emails (SEO Manager, optional)

Monitoring shows its alerts in the app without any setup. To get them by email too, put `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER` and `SMTP_PASS` in `Backend/seo-manager/.env`, restart the agent, and switch the emails on under Monitoring.
For Gmail use `smtp.gmail.com`, port 587, your address, and an app password from https://myaccount.google.com/apppasswords. On Render add the same names under Environment. [Free Render services cannot send over ports 465 and 587](https://render.com/docs/outbound-connections), paid ones can.

## DataForSEO (SEO Manager, optional and paid)

`DATAFORSEO_LOGIN` and `DATAFORSEO_PASSWORD` add search volumes, live rankings and backlinks. Every request is charged to that account. Without it the agent says these figures are not available. It never estimates them.

## Claude

The Video Editing and Meta Ads keys were copied with their apps. The SEO Manager uses the same key as Meta Ads, stored in its own `.env`. Writing and advice are billed to that Claude account.
