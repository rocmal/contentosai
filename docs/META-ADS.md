# Facebook & Instagram Ads (the Ads page)

Lumora's **Ads** page (view id `ads`, sidebar → Published → Ads) runs Facebook and Instagram ads in the customer's
**own** Meta ad account: lead form, WhatsApp and website campaigns, their spend and results, Instant Forms, and the
leads they collect. Meta bills the ad account directly; Lumora charges no credits for ads.

It is switched **off** for customers until the GitHub variable `META_ADS_ENABLED` is `true`. Platform admins always
see it, so it can be tried on the live site first.

## 1. How it works

- **Its own Facebook sign-in.** "Connect Facebook ads" on the Ads page asks for the ads permissions (`ADS_SCOPES` in
  `apps/api/src/modules/integrations/infrastructure/meta-graph-api.client.ts`). It reuses the Facebook/Instagram
  callback (`/api/v1/integrations/meta/callback`, state `purpose: 'ads'`), so no new redirect address is needed. The
  long-lived user token (about 60 days) is stored encrypted as the workspace integration `meta_ads`, with its expiry.
  Reconnecting keeps the chosen ad account and Page. Posting (Integrations → Connect Facebook) is a separate connection.
- **Settings**: ad account (who pays), Page (the ads run as it; its linked Instagram account is used automatically),
  optional Meta pixel (website ads) and WhatsApp number (WhatsApp ads). Each is checked against what the person's
  Facebook sign-in can use.
- **New campaign** (5 steps: Goal, Audience, Budget, Ads, Review) makes one campaign, one ad set and 1-5 ads:

  | Goal | Campaign objective | Ad set destination / optimisation | Result counted |
  | --- | --- | --- | --- |
  | Lead form | `OUTCOME_LEADS` | `ON_AD` / `LEAD_GENERATION` | `onsite_conversion.lead_grouped`, else `lead` |
  | WhatsApp chats | `OUTCOME_ENGAGEMENT` | `WHATSAPP` / `CONVERSATIONS` | `onsite_conversion.messaging_conversation_started_7d` |
  | Website enquiries | `OUTCOME_LEADS` | `WEBSITE` / `OFFSITE_CONVERSIONS` (pixel `LEAD`) | `offsite_conversion.fb_pixel_lead`, else `lead` |

  Daily budget on the ad set (`LOWEST_COST_WITHOUT_CAP`), placements automatic (Advantage+ placements), Advantage+
  audience on by default. Website links get `utm_source=meta&utm_medium=paid&utm_campaign=<name>`.
- **Nothing spends by itself.** The campaign is created **PAUSED** (its ad set and ads are active, so Start is one
  switch). **Start** asks first ("Facebook will charge ... up to ₹X a day"). Start, Pause, budget changes, new
  campaigns, new forms and settings are written to the audit log (`ads.*` actions). If any step of creating fails, the
  half-made campaign is deleted, so nothing is left in Ads Manager.
- **Pictures and videos** come from the Gallery (`POST /ads/media`, one at a time, when picked). A picture becomes an
  ad image hash at once; a video is uploaded and the page checks every 5 s until Facebook has prepared it. This keeps
  every request well under the live Apache 60-second limit. The answer is an encrypted `mediaToken` (workspace, ad
  account, Gallery item, hash/video id, valid 24 h), so a browser cannot point an ad at someone else's file.
- **Ad account funds** (panel above the tabs, for people with `campaigns.update`; `GET /ads/funds`, rules in
  `domain/funds.ts`): the payment method in Facebook's own words (`funding_source_details.display_string`; needs the
  account's admin role, otherwise "Only ad account admins can see it"), prepaid or pay later (`is_prepay_account`), the
  spending limit and what is left under it with the share used (`spend_cap` - `amount_spent`; 0 = no limit), the bill
  due for pay-later accounts (`balance`), lifetime spend (insights, `date_preset=maximum`), and a plain warning when
  `account_status` is not active (unpaid, disabled, grace period, closed). **Meta documents no field for the funds
  left in a prepaid account**, so Lumora never works one out; the "Add funds" / "Billing & payments" link opens
  Facebook's billing page for the exact figure.
- **Campaign list** shows every campaign in the ad account, also ones made in Ads Manager (labelled), with spend,
  results, cost per result, reach and click rate for today / 7 / 30 days / all time. Budget can be changed when the
  campaign has one budget (campaign budget or a single ad set).
- **Lead forms & leads**: the Page's Instant Forms, a new form (templates "Contact details" and "Business enquiry
  (B2B)", Higher intent option, thank-you screen with Call or Website button), and each form's leads read live from
  Facebook, with a CSV download (up to 2,000 at a time; cells that a spreadsheet would run as formulas are escaped).
  **Leads are never stored by Lumora** (Privacy Policy section 1).
- **Permissions**: view = `campaigns.read` (members have it), create campaigns/forms and settings = `campaigns.create`,
  Start/Pause/budget = `campaigns.update`, connect = `integrations.create`, disconnect = `integrations.delete`.
- **Errors**: Facebook's developer text stays in the server log (`MetaMarketingApiClient`). People see plain words, plus
  Meta's own advertiser wording (`error_user_title` / `error_user_msg`, e.g. why a budget is too low). An expired
  sign-in answers 409 "press Reconnect" (never 401, which would sign the person out of Lumora).
- Every Meta id from the browser must be digits only (`domain/meta-ids.ts`) before it goes into a Graph address.

Code: `apps/api/src/modules/ads` (domain rules in `domain/`, Meta calls in `infrastructure/meta-marketing-api.client.ts`,
table `ad_campaigns`), website `src/components/views/AdsView.tsx` + `src/components/views/ads/`, calls in
`src/lib/adsApi.ts`.

## 2. Switching it on

1. **Meta app** (the same Lumora app as posting): App dashboard → **Add use case** → "Create & manage ads with
   Marketing API". Nothing else changes in Facebook Login (same redirect address).
2. Try it as a platform admin on the live site: Ads → Connect Facebook ads → choose the ad account and Page → make a
   small lead form campaign (₹100 a day), check it in Ads Manager, Start it for a day, then Pause. While the app is in
   Development mode only people with a role on the app can connect.
3. Confirm the items in section 4 with that first campaign, and fix anything that differs.
4. **App Review** for customers: `docs/META-APP-REVIEW.md` section 7. Until approved, customers cannot connect.
5. GitHub → Settings → Variables: `META_ADS_ENABLED` = `true`, then run Deploy (Docker). The deploy log's ops-check
   prints `meta ads page: ON for customers`. To switch it off again set `false` (an empty value is not written to the
   server, so the old value would stay).
6. Optional: `META_ADS_API_VERSION` (e.g. `v28.0`) once Meta releases a newer version. Default `v27.0` (released
   2026-11-04). Meta retires each version about two years after release.

## 3. Using it (what to tell a customer)

- They need: a Meta ad account with a payment method, and admin or advertiser access to the Facebook Page.
- For WhatsApp ads, the WhatsApp Business number must first be linked to the Page (Page settings → Linked accounts).
- For website ads, a Meta pixel on the website that sends the **Lead** event on the thank-you step.
- New ads go through Meta's review (usually within a day) before they run. Leads should be called quickly; Facebook
  keeps leads for 90 days, so download them regularly.

## 4. Not yet confirmed against a live ad account (check with the first campaign)

Read from Meta's documentation on 2026-12-21, but not yet seen working:

- **WhatsApp campaigns** as `OUTCOME_ENGAGEMENT` + `WHATSAPP` + `CONVERSATIONS` (Meta's pages disagree on whether
  WhatsApp belongs under Leads or Engagement), `promoted_object.whatsapp_phone_number`, and the `page_welcome_message`
  JSON (greeting + pre-filled message).
- **Website campaigns**: `promoted_object { pixel_id, custom_event_type: 'LEAD' }` with `OFFSITE_CONVERSIONS`.
- **Advantage+ audience**: sending `targeting_automation.advantage_audience: 1` with `age_min` at most 25, no `age_max`,
  and interests as suggestions.
- **Result action types** in insights (table above), and whether `reach` comes back at campaign level.
- **Listing lead forms** with `GET /{page-id}/leadgen_forms` (Meta's reference page shows only creating), and the
  thank-you `business_phone_number` format (`+91...`).
- **Video ads**: `GET /{video-id}?fields=status` → `video_status`, `/{video-id}/thumbnails`, and `video_data.image_url`.
- `is_adset_budget_sharing_enabled: false` on campaigns without a campaign budget.
- **Funds panel**: that `balance` and `amount_spent` are in paise like `spend_cap` (compare with Facebook's Billing
  page), whether `display_string` shows the prepaid funds left, and that the Billing link
  (`billing_hub/payment_settings/?asset_id=`) opens the right account.

If one of these is refused, the person sees Facebook's own explanation (or "did not ... just now"), the half-made
campaign is deleted, and the server log has Meta's full message with its trace id.

## 5. Troubleshooting

| What the person sees | Cause | Fix |
| --- | --- | --- |
| "Facebook and Instagram ads are coming soon" | `META_ADS_ENABLED` not `true` | Section 2, step 5 |
| "Facebook is not set up on our side yet" | No `META_APP_ID` on the server | Same keys as Facebook posting |
| "Your Facebook sign-in for ads has run out" | Token older than ~60 days, or removed in Facebook | Reconnect |
| "Facebook did not let Lumora ..." | Permission not granted, or no advertiser role on the account/Page | Reconnect and allow everything; check roles in Business Settings |
| Ad account shown as "not active" | Unpaid balance, disabled, or closed | Facebook Billing & payments / Account quality |
| "Facebook is still preparing a video" | Video still processing | Wait a minute, press Create again |
| Campaign "Needs attention" | Ad rejected or a delivery problem | Open it in Ads Manager to see Meta's reason |
