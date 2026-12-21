# Meta App Review: letting every customer connect their Facebook Page

Until Meta approves the app, only people with a role on it (admins, developers, testers) can connect Facebook. This is
what to fill in so the review passes. The texts in quotes are ready to paste.

Meta app: **Lumora** (App ID 983364921419989), business portfolio **Aradhya Enterprises**. The business verification
uses the GST certificate; its legal name is the proprietor's (Rajni Mehra), and lumoraos.in's Privacy Policy and Terms
name both, with the registered address.

## 1. Before the review

- **Business verification** done (Settings → Security Center).
- **App settings → Basic**
  - Display name: `Lumora`
  - App icon: <https://lumoraos.in/lumora-logo.png> (1024×1024)
  - Category: **Business and pages**
  - App domains: `lumoraos.in`
  - Privacy policy URL: `https://lumoraos.in/privacy`
  - Terms of service URL: `https://lumoraos.in/terms`
  - User data deletion → Data deletion instructions URL: `https://lumoraos.in/privacy#data-deletion`
- **Facebook Login for Business → Settings**: Client OAuth login and Web OAuth login on, and **Valid OAuth Redirect
  URIs** includes `https://lumoraos.in/api/v1/integrations/meta/callback` (the server's `META_REDIRECT_URI`). Without
  it Facebook answers "URL Blocked" (seen 2026-11-22).
- **public_profile → Advanced Access** (the orange box on that settings page, or App Review → Permissions and Features).
  Facebook Login for Business needs it before anyone without a role on the app - customers or Meta's reviewers - can sign
  in. It is a click, not a review, once the business is verified.
- **A reviewer account on Lumora**: Admin → New account, Pro for 1 month, "Set a password for them now". Then sign in
  as it once and put one short video in its Gallery (make one in Video Studio, or Video Studio → **Upload** an MP4 and
  save it to the Gallery), because posting to a Facebook Page here takes a video. Put the email and password only in Meta's form, never in this repository.

## 2. Permissions to request (App Review → Permissions and Features → Request advanced access)

The login asks for exactly these six: `FACEBOOK_PAGE_SCOPES` and `INSTAGRAM_SCOPES` in
`apps/api/src/modules/integrations/infrastructure/meta-graph-api.client.ts`. Request nothing else. Like the Page
permissions, each Instagram one needs one successful call (a post through Lumora) before its button unlocks.

**pages_show_list**
> "When a Lumora user presses Connect Facebook (Integrations page), we list the Facebook Pages they manage so the
> Page they want to publish to is connected to their Lumora workspace. We store only that Page's ID and name."

**pages_read_engagement**
> "Meta requires pages_read_engagement together with pages_manage_posts. Lumora uses it only for the connected Page's
> name and the ID of the post it has just published, so the user's Facebook Posts page can show the post as published
> with a View on Facebook link. We do not read the Page's followers, comments or insights."

**pages_manage_posts**
> "Lumora users create short marketing videos (for example insurance advisors in India) and choose to post them, now
> or at a time they schedule, to the Facebook Page they connected. pages_manage_posts is used only to publish the
> video and caption the user wrote, to that Page, at the time they chose. We never post without the user's action."

**business_management**
> "Many of our users' Pages are owned by a Meta business portfolio. business_management lets the connect step list
> and use those Pages, so users whose Page belongs to a business portfolio can connect it too."

**instagram_basic**
> "When a Lumora user connects Facebook, we read the Instagram professional account linked to the Page they chose
> (its ID and username) so they can post to it, and to show which account is connected. We read nothing else."

**instagram_content_publish**
> "Lumora users post the short videos they made in Lumora to their Instagram account as Reels, now or at a time they
> schedule, with the caption they wrote. instagram_content_publish is used only to publish that Reel at the time they
> chose. We never post without the user's action."

## 3. Instructions for the reviewer (paste into each request)

> 1. Go to https://lumoraos.in/login and sign in with the test account below.
> 2. In the left menu open **Integrations**, then press **Connect Facebook**.
> 3. In Facebook's window, sign in with your test user, choose a Facebook Page you manage and allow the permissions.
>    You return to Lumora and the card says **Connected** with the Page name.
> 4. In the left menu, under Published, open **Facebook Posts** and press **New post**.
> 5. Pick the video already in the Gallery, write a caption (or press Write with AI), choose **Post now** and send.
> 6. The post appears under Published within a minute, with a link to it on the Facebook Page.
> 7. Instagram: the test Page needs an Instagram professional account (Business or Creator) linked to it. In the left
>    menu open **Instagram** and press **New post**, pick the same video, write a caption and choose **Post now**. It is
>    posted as a Reel and appears under Published with **View on Instagram**.
>
> Test account: [email] / [password]. The account is pre-loaded with a short video so posting can be tested at once.

## 4. Screen recording (one video, used for every permission)

Record the browser, about 2 minutes, no sound needed:

1. lumoraos.in sign-in, then the dashboard.
2. Integrations → **Connect Facebook & Instagram** → Facebook's login and permission screen (show the permissions
   list) → choose the Page and its Instagram account → back in Lumora, **Connected** with the Page name.
3. Facebook Posts → **New post** → pick a video → caption → **Post now**.
4. The post under Published with **View on Facebook** → click it → the post on the Facebook Page.
5. Instagram → **New post** → the same video → caption → **Post now** → under Published, **View on Instagram** → the
   Reel on Instagram.
6. Integrations → **Disconnect** (shows the user can remove the connection at any time).

## 5. Data handling questions

- **What Facebook data do you store?** The connected Page's ID and name, the linked Instagram account's ID and
  username, and a Page access token. The token is
  encrypted before it is stored (`EncryptionService`) and is used only to publish posts the user asks for.
- **Do you share or sell it?** No. It is not shared with third parties or used for ads or analytics.
- **Where is it processed?** On Lumora's own server (lumoraos.in).
- **How is it deleted?** Disconnect in Integrations wipes the token at once. A user can also ask for deletion by email
  as described at https://lumoraos.in/privacy#data-deletion; it is done within 30 days.
- **Responsible business:** Aradhya Enterprises (proprietor: Rajni Mehra), Amritsar, Punjab, India.
- **Responsible person or entity (data controller):** "Rajni Mehra, proprietor, trading as Aradhya Enterprises";
  country India.
- **Data processors with access to Platform Data:** none. Platform Data is never sent to AI providers or used to
  train AI (Privacy Policy section 2).
- **Requests from public authorities:** none received. The policies question can be answered with the first four
  boxes (legality review, challenging unlawful requests, data minimisation, documentation): Privacy Policy section 6
  commits to all four.

## 6. After approval

- Switch **App Mode** from Development to **Live**. Every customer can then connect their own Page in Integrations.
- **Instagram** is asked for and posted as Reels since 2026-11-22. To stop asking for it (for example if Meta refuses
  the Instagram permissions but approves the Page ones), set the GitHub variable `META_INSTAGRAM_ENABLED=false` and
  redeploy. Customers connected before Instagram was on reconnect once to add it.
- **Until then, early customers:** App roles → Roles → Add People → Tester, and they accept the invite.

## 7. Ads permissions (the Ads page; separate request, after the posting review)

The Ads page has its own login (`ADS_SCOPES` in `meta-graph-api.client.ts`; guide: `docs/META-ADS.md`). First add the
use case **"Create & manage ads with Marketing API"** to the app, make one campaign through Lumora as an app admin (it
unlocks the request buttons), then request advanced access for the four below. `pages_show_list`,
`pages_read_engagement`, `business_management` and `instagram_basic` are already covered by sections 2-6.

**ads_management**
> "Lumora's Ads page lets a business run Facebook and Instagram ads in its own ad account. ads_management is used only
> when the user acts: to create a campaign, ad set and ads they set up step by step (always created paused), to start
> or pause it when they press Start or Pause (Start asks them to confirm the daily spend), and to change its daily
> budget when they save a new one. We never create, start or change ads on our own."

**ads_read**
> "The Ads page lists the campaigns in the user's chosen ad account with their spend, results (leads or WhatsApp
> chats), cost per result, reach and click rate, so the user can see what their money brings. We read only the ad
> account the user chose, and only when they open the page."

**pages_manage_ads**
> "Lead form ads need an Instant Form on the advertiser's Facebook Page. pages_manage_ads lets the user create a lead
> form from the Ads page (their questions, privacy policy link and thank-you screen) and use it in their ads."

**leads_retrieval**
> "When a user opens a lead form on the Ads page, we read the leads it has collected (the answers people chose to
> send) so the business can call them back, and the user can download them as a CSV. Leads are read live from Meta
> each time and are never stored by Lumora or sent to anyone else, including AI providers."

**Reviewer steps** (the test account and a Page/ad account they control; Meta's reviewers use a test ad account):
> 1. Sign in at https://lumoraos.in/login with the test account. In the left menu, under Published, open **Ads**.
> 2. Press **Connect Facebook ads**, sign in, allow the permissions. Back in Lumora, choose the ad account and Page,
>    press **Save**.
> 3. **Lead forms & leads** → **New lead form** → keep the "Contact details" template, add a privacy policy link and a
>    phone number for the thank-you button → **Create form**.
> 4. **Campaigns** → **New campaign** → Goal "Get leads with a form", the form from step 3 → a place (e.g. India) →
>    budget → pick the picture already in the Gallery, write text and a headline → **Create campaign (paused)**.
> 5. The campaign appears as Paused. Press **Start**, read the spending confirmation, confirm; then **Pause**.
> 6. **Lead forms & leads** → the form → **Leads** shows its leads (Meta's Lead Ads Testing Tool can send a test
>    lead) and **Download CSV**.

**Recording** (about 2 minutes): steps 2-6 above, showing Facebook's permission screen, then Disconnect on the Ads page.

**Data questions (in addition to section 5):** stored = the user token (encrypted, ~60 days), the chosen ad account,
Page, pixel and WhatsApp number, and a record of campaigns created from Lumora (ids, name, goal, budget). Not stored:
spend, results, leads. Processors: none; ads data is never sent to AI providers.
