# Lumora

## Project Vision

Enterprise AI Content Operating System

## Architecture

- Clean Architecture
- Hexagonal Architecture
- Repository Pattern
- Modular Monolith

## Backend

NestJS

TypeScript

Sequelize

MySQL

## Future

PostgreSQL

## Frontend

React (Vite)

Tailwind

(The original plan said Next.js + shadcn/ui; the app that ships is a Vite single-page app, view-switched by URL hash.)

## Rules

- Never use sync()
- Always use migrations
- Always use repositories
- Never access Sequelize in controllers
- Business logic must remain database agnostic
- Never use any
- Strict TypeScript
- DTO validation
- Swagger

## Product shape (as of 2026-10-07)

The product is now focused on three creation studios plus a gallery. Real use case: LIC insurance content for an advisor
in Amritsar, so AI output is treated as a draft and compliance wording matters.

### Sidebar (src/components/Sidebar.tsx)

- Main: Dashboard, Calendar
- Creation: Video Studio, Image Studio, Voice Studio, Gallery (view id `media-library`), LinkedIn Posts (view id
  `linkedin-posts`, added 2026-10-21), YouTube (view id `youtube-posts`, added 2026-10-23)
- Management: Team, Integrations, Settings, Help & Tutorial, and **Admin** (view id `admin`) for platform admins only
- **Hidden on purpose, code and routes kept** (still reachable by typing the hash, e.g. `#ai-studio`): AI Studio, Brand Brain,
  Projects, Campaigns, Character Studio (also removed from the mobile Studio chip row and Profile menu). To bring one back, add
  its one-line entry to `mainNav` / `creationNav` in Sidebar.tsx.
- Below 1024px the website has a bottom tab bar (`src/components/MobileNav.tsx`): Home, Create (Image/Video/Voice Studio),
  Calendar, Gallery, Menu, like the phone app. Until 2026-10-19 it still linked the hidden AI Studio ("Wizard") and Automation;
  never link a hidden screen from it.
- Landing page, pricing plans, footer and FAQ were reworded to the real product (Image, Video, Voice, Gallery, Team, Calendar,
  Dashboard). Keep them in step with this list when navigation changes.
- The landing hero picture is drawn in code (`src/components/landing/LandingShowcase.tsx`, built from the sign-in page's
  artwork). The old hero and "See LumoraOS in action" videos (`public/videos/`) advertised AI agents, a zero-prompt wizard,
  Brand Brain and Twitter/WordPress posting, and were deleted 2026-10-19. Keep the showcase to features that exist; add a demo
  section back only with a new recording of the current product.

### Header, titles and global search

- Light/dark toggle (header sun/moon, also in Settings): `src/lib/theme.ts` puts the `dark` class on <html>, and index.css makes
  Tailwind's `dark:` follow that class (`@custom-variant dark`). Tailwind v4 otherwise follows the computer's setting, which is why
  the toggle did nothing before 2026-10-19. The choice is per person, kept in the browser (`lumora.theme`); with no choice it follows
  the computer. It is no longer a workspace setting.
- The title area shrinks and truncates; the header controls never shrink (the search box shows just "Search" below 1280px).

- The header (`src/components/Header.tsx`) is the only place a page title and subtitle appear; screens must not repeat them. When you
  add or rename a screen, update `VIEW_TITLES` in `src/lib/viewTitles.ts` (moved out of Header 2026-10-31; the Co-pilot names the
  screen from it too). The Create button is a menu (Image / Video / Voiceover).
- **Co-pilot** (`src/components/FloatingAIAssistant.tsx`, `POST /ai/copilot`, 1 credit a reply; redesigned 2026-10-31): a corner
  window that can be maximized (remembered per browser, `lumora.copilot.expanded`; Esc restores, then closes), New chat, starter
  prompts until the first message, Copy on answers. Answers are plain text (the model is told no Markdown). It **reads links**: links
  typed in a message or added with the link button show as chips (a typed one can be switched off) and go as `links` (at most 2).
  The server opens them through the SSRF-safe fetcher (`ai/application/copilot/read-links.ts`): a picture goes to the vision model
  (PNG/JPEG/WebP as they are; a GIF becomes a PNG of its first frame, `ai/infrastructure/picture-input.ts`, since Gemini refuses
  GIF), a page as its text plus its og:image. Pictures skip Sarvam (it cannot see them). Asked for a picture, the model ends with
  `IMAGE_PROMPT:`, which the server splits off (`imagePrompt` + nearest `imageAspectRatio`); the chat shows it as a card with Create
  image (image credits, saved to the Gallery), Edit in Image Studio and Copy. LinkedIn post pages need a sign-in, so the chat tells
  people to paste the picture's own address (media.licdn.com links work). The phone app's Co-pilot does not read links yet.
- `custom-scroll` (thin scrollbars, index.css) was used by the sidebar, Calendar, Co-pilot and others but never defined until
  2026-10-31, so Windows drew thick scrollbars with arrows inside small panels.
- **Ctrl+K (Cmd+K on a Mac)** toggles the global search from anywhere once signed in (listener in `App.tsx`,
  `src/components/CommandPalette.tsx`). It searches pages, an "Invite a teammate" action (only if allowed), video prompt templates, and
  the whole team's gallery (`/media/library?scope=team&search=`). Choosing a gallery hit opens Gallery with that search
  (`requestGallerySearch` in `src/lib/reuse.ts`); choosing a template opens Video Studio with the prompt. To make a new page findable
  add it to the `pages` list in the palette with a few keywords.

### Dashboard (src/components/views/DashboardView.tsx)

Numbers only (2026-10-24 feedback pass). Greeting + 7/30/90-day switch; a collapsible "Studios" row of three cards (Image,
Video, Voice: saved count, credits used, "Most used" badge; no Create buttons - Create is in the top menu and sidebar; open/closed
is remembered in localStorage); four stat cards. "Where your credits went" and the **Your team** seats card moved to
Profile > Plan & Usage (`src/components/UsagePanels.tsx`). Seats over the plan limit read "N seats used - M seats over your plan
limit" (`seatSummary` in `src/lib/teamInvite.ts`). Drafts (unposted Gallery items) live on each channel page
(`src/components/social/ChannelDrafts.tsx`). Sidebar: Creation (Video, Image, Voice, Gallery) and Published (LinkedIn, Facebook
Posts - new, with a Facebook-mode composer via openPostComposer({ platform: "facebook" }), videos only - YouTube) groups, foldable, and a desktop icon-rail collapse; channel icons come from `src/lib/channels.ts`.
Calendar has date/channel/status filters.
- Data: `GET /credits/usage?days=` (spend per generation type, net of refunds), `/media/library`, `/media/my` counts,
  `GET /publishing/jobs/summary` (exact scheduled/published/failed counts for the workspace).
- Publishing jobs were not workspace-scoped either (list/get/update/delete) - fixed 2026-10-07 the same way as media; the
  background worker uses `updateAsSystem`.
- `/users/me` now returns `permissions` so the UI can hide actions.

### Gallery (src/components/views/MediaLibraryView.tsx)

Tabs: My gallery, Team gallery (whole workspace, shows creator), Creation history (`generatedOnly`, items with a provider).
Search, type filter, rename (keeps file extension), download, delete, preview, **Create again**.
- Create again hands the prompt to the studio through `src/lib/reuse.ts` (sessionStorage); each studio reads it on open.
  `cleanPrompt` strips the hints studios append (image margin/no-text notes, video style suffix).
- API: `GET /media/library`, `PATCH /media/:id/rename`; `POST /media/upload` accepts prompt/provider/model.
- **Security fix (2026-10-07):** media list/get/update/delete used to ignore workspace and owner. Now workspace-scoped; only the
  creator or an admin/super-admin can change an item; `POST /media` ignores body org/workspace ids; `PATCH` only edits name/prompt.
- History gaps: unsaved images are not recorded (Image Studio keeps an image only on "Save to gallery"); items saved before
  2026-10-07 have no prompt; edited videos exported from the editor are uploads (no prompt).
- Names (`apps/api/src/modules/media/domain/friendly-name.ts`, `upload-name.ts`): generated items are named from the prompt
  (six words). A clip saved before its prompt reached the server ("Video 19 Oct 2026.mp4") is renamed when the prompt arrives
  (`setPromptIfMissing`). Uploads keep the person's own name, but machine names (UUIDs, hex ids, timestamps such as
  "lumora-video-1760882400000") become the prompt-based name or "<Type> <date> <time>". Dates and times are India time
  (`NAME_TIME_ZONE`; the servers run on UTC). Migration 20261019000002 renamed the existing ones; names people typed are never touched.
- Cards: the picture opens the preview, so a card has one row: Create again, Download, and a delete icon that asks first.
- **Upload** (2026-12-18; until then the Gallery could not add a file): an Upload button and dropping files anywhere on the
  page (`src/lib/galleryUpload.ts`, one file at a time to `POST /media/upload`): JPEG/PNG/WebP/GIF, video, audio, 25 MB
  each, and the 100-per-person cap (`MAX_GALLERY_MEDIA_PER_USER`, 409 when full) - skipped files are listed with the
  reason. Picture cards and the preview have **Use in Image Studio** (the wand), which opens Image Studio with that
  picture as its starting picture (`requestReuse` with `pictures`).
- **Stored file names (security fix 2026-12-18):** files used to keep the uploader's extension, and `POST /storage/upload`
  took any type, so an `.html` or `.svg` saved there was served from lumoraos.in and could run script on our domain (where
  the sign-in token sits in localStorage). `storedExtension` (`storage.service.ts`) keeps only a media/document allowlist
  and stores everything else as `.bin` (served as a download); Gallery uploads also refuse SVG (`galleryTypeForUpload`).
  Files stored before the fix keep their names: check the server's `uploads` folder for `.htm*`, `.svg`, `.js`, `.xml`.

### Studios

- **Improve with AI** (Image and Video Studio, website and phone): `src/lib/improvePrompt.ts` and the phone's
  `apps/mobile/src/lib/studioPrompts.ts` (same wording). The prompt is sent marked as the brief to keep - same people,
  action, place, product, names and numbers; add only camera/light/mood/sound (video) or composition/light/colour/style
  (image); a detailed prompt comes back almost unchanged - at temperature 0.3, with an Undo. Until 2026-10-20 it was a plain
  "rewrite the idea" at 0.7, which swapped in generic stock scenes.
- **Vendor errors never reach customers:** text AI (`ai/infrastructure/providers/base-ai-provider.ts`), Veo and Sarvam log
  the vendor's reply and show plain wording ("busy" for 429, "temporarily unavailable on our side" otherwise). Until
  2026-10-20 the text AI showed Google's raw JSON (billing state included) under Improve with AI. Providers not offered in
  production (Stability, Flux, Luma, D-ID, HeyGen, Synthesia) and Razorpay still put vendor text in their messages; fix
  them the same way before offering them.
- **Text AI backup** (`ai/infrastructure/ai-provider.factory.ts`, added 2026-10-21): Gemini (the live default,
  `AI_DEFAULT_PROVIDER`) and OpenAI stand in for each other when the other has a key, so Improve with AI and Write with AI
  keep working when one runs out of credit. Indian-language work goes Sarvam → default → backup. Videos have no backup:
  Veo needs the Google (Gemini) prepaid credit.
- **Text boxes** (Image/Video prompt, Voice script, Scene Builder narration, post composer): Ctrl+Z / Ctrl+Y (Cmd+Z /
  Cmd+Shift+Z) through `src/lib/useTextHistory.ts`, which also steps back over templates, Speak and Improve with AI (the
  browser's own undo cannot). Speak into a box that has text asks Add to the end / Replace / Discard (`VoiceInputButton`
  `currentText` + `onReplace`; phone `PromptBox`). Video templates ask before replacing words the person wrote.
- **Video job status uses `GET /video/jobs/status?provider=&jobId=`** (website `getVideoJobStatus`, phone `getVideoJob`).
  Veo job ids contain slashes; in the path they became `%2F`, which the live Apache does not pass to the API - it served the
  website's index.html with 200, the client read that as "no answer" and waited until it timed out, while the server's
  background poller had saved the clip in under a minute. Until 2026-10-20 no prompt video could finish in the browser on the
  live site. Verified live 2026-10-21: a 6 s vertical clip reached the browser in 45 s, saved to the Gallery, 180 credits.
  Both clients now also throw on an HTML reply instead of returning nothing. `jobs/:jobId` stays for old phone
  builds. VeoProvider only accepts ids shaped like `models/<model>/operations/<id>` (the id goes into a Google URL with our key).
- **Prompt videos take time:** the waiting screen (`videoStudio/GeneratingStatus.tsx`, phone video screen) cycles messages
  every 4 s with a timer and, after 3 minutes, says it is fine to leave. The browser waits 10 minutes, then shows a calm "still
  rendering, it will be in your Gallery" note; the server keeps collecting the clip for 20 minutes
  (`MAX_POLL_ATTEMPTS` in `video.processor.ts`; it was 5 minutes, so slow paid clips were lost). **Length** (2026-11-22):
  each format has its usual length and a Length row offers 4, 6, 8, 10 or 15 s (`VIDEO_LENGTH_CHOICES`), each with its
  price - credits are per started 10 s, so up to 10 s is 180 and 15 s is 360. The phone app still makes 8 s.
- **Image Studio:** OpenAI gpt-image-2 only (picker hidden); platform sizes FB/IG/YouTube/LinkedIn/WhatsApp (X and Pinterest removed);
  Improve with AI; mic dictation; "No text" default with a warning when the prompt asks for text.
  **Start from your own picture** (2026-12-18): up to 4 Gallery pictures (`MAX_STARTING_PICTURES`), chosen in
  `src/components/GalleryPicturePicker.tsx` or uploaded from the computer (they go to the Gallery first), sent as
  `startingPictureIds`. The server loads them only by Gallery id in the caller's workspace (`findForActor`, 404 across
  customers; a video or a file over 25 MB is refused before any charge), turns a GIF into PNG (`preparePicture`) and sends
  them to OpenAI's `/v1/images/edits` as `image[]` parts (no `input_fidelity`: OpenAI says to omit it for GPT Image 2). Each
  picture adds `IMAGE_STARTING_PICTURE_CREDITS` = 5 per image (OpenAI publishes no input-image price; the log line "Image
  from N starting picture(s): X image input tokens" gives the real count - check it and adjust). Pictures join the cache
  key, so a plain prompt's key is unchanged. With pictures the prompt gets "keep the products as they are" notes instead
  of the "no text" note, which would wipe the lettering on a pack (`IMAGE_KEEP_PICTURE_NOTE` in `reuse.ts`; `cleanPrompt`
  strips them). Only OpenAI takes pictures (`acceptsStartingPictures`; `/image/options` says so per provider).
  **OpenAI shuts gpt-image-2 down on 2027-02-10**: set `OPENAI_IMAGE_MODEL` to its successor before then.
- **Google retired Veo 3.1 Fast (preview) on 2026-10-22** and every prompt video failed with "temporarily unavailable on our side"
  until 2026-11-12, when `veo.provider.ts` moved to **Gemini Omni 1.2 Flash** (`POST /v1beta/interactions` with
  `background: true`, polled by id, the clip read from the interaction; 3-15 s, 16:9 or 9:16, sound included, about
  $0.07/s at 720p). The provider keeps the name `veo` because the website and installed phone apps send it. The model
  is the GitHub variable `GOOGLE_VIDEO_MODEL` (default `gemini-omni-1.2-flash`), and ops-check prints whether Google
  still has it: when it says NOT AVAILABLE, set the variable to Google's replacement and redeploy.
- **Video Studio:** Google Gemini Omni through the Gemini key (VEO_API_KEY optional override); only that is offered in production;
  17 prompt templates (`src/lib/videoPromptTemplates.ts`); Improve with AI; same prompt+length+format by the same user returns
  the saved clip free (`cacheKey`, `fresh` forces a new one); result and edit previews no longer loop.
  Veo makes only 16:9 or 9:16, so every format is one of those (Feed Post and Product Ad are vertical, like the phone app).
  Previews keep the clip's real shape and are labelled ("Wide 16:9 · fits ..."): website `previewBoxWidth` + `src/lib/videoShape.ts`,
  phone `src/ui/mediaBox.ts` + `src/lib/videoAspect.ts`. Never size a preview with full width + max-height + aspect-ratio (it bends).
  A Scene Builder draft remembers its voice recording (`video_projects.narrationRecordingId`, a custom voice id).
  The server saves every generated clip to the Gallery and says so in the job result (`savedToGallery`); the finished screen
  then shows "Saved to Gallery" instead of uploading a second copy (only text overlays, Scene Builder videos and uploads are
  saved from the browser; a text version is saved as "With text - <the text>", so it is told apart from the clip without
  text, and the Gallery thumbnails show the frame at 0.5 s because a text version starts on black). Only the button
  pressed on the finished screen shows a spinner (`busyAction`). Scene Builder's Generate button shows its price: 20 credits, plus the voice cost when a typed
  script is voiced.
  Finished screen: Download and "Post or schedule" are the main buttons ("Post or schedule" saves the video to the Gallery
  first if needed, then opens the post composer); Save to Gallery, Share, Save as template and Create another sit
  below. The main row is Download, Post to LinkedIn, **Post to Facebook** (the composer in Facebook mode, added 2026-11-22;
  the old "Facebook" button only opened Facebook's share-a-link page, which posts nothing to the Page), **Post to
  Instagram** (as a Reel) and Upload to YouTube. A saved text version is named after its text and keeps the prompt, so it can be created again. Video job results
  carry `mediaAssetId` (the clip's Gallery item).
  Code layout (split 2026-10-19): `VideoStudioView.tsx` is a thin shell; `src/components/views/videoStudio/useVideoStudio.ts`
  holds the step flow and combines the area hooks (`useNarration`, `useSceneBuilder`, `useTextOverlay`, `useVideoTemplates`,
  `useShareActions`); each screen part is a component there (CreateStep, PromptPanel, SceneBuilder, SceneList, NarrationPanel,
  EditStep, ResultStep, ...) that reads what it needs from the combined result passed as `studio`.
- **Voice Studio:** Sarvam in Hindi, Punjabi (pa-IN) and English, like the phone app; the script starts empty with an example in
  the chosen language (voice samples exist in Hindi and English; Punjabi plays the Hindi one); record-your-own-voice (custom voices, ElevenLabs instant clone, needs
  ELEVENLABS_API_KEY). Without the key a recording is still saved (voices list as "recording only" + a copy in the Gallery); "Make it speak new scripts" (`POST /custom-voices/:id/activate`) clones it once the key exists. Sarvam bulbul:v2 was retired; v3 only. Mic dictation on script boxes.
- Voice and video buttons show the credit cost before generating (`GET /credits/rates`, `src/lib/creditCost.ts`); the server charges
  from the same tables. Voice is charged per whole minute (150 words each), video per 10 seconds.
- Credit prices target 50% margin: see `apps/api/src/modules/credits/credits.constants.ts` (image 2/13/50, voice 7 per minute with
  Sarvam, video 180 per 10 s, Scene Builder video 20).
- **What is charged and what is free (decided 2026-10-21):** images, voice, AI video and Scene Builder videos cost credits.
  Improve/Generate/Write with AI, Speak (dictation), text on a video, Scene Builder's Preview and a repeated prompt video
  stay free on purpose: they cost almost nothing and lead to paid generations.
  - **Scene Builder** (`SCENE_VIDEO_CREDITS`): the browser checks the balance, makes the video, then calls
    `POST /video/scene-builder/charge` before showing it (402 = not shown, out-of-credits notice). A failed render never
    costs anything, so there is no refund path. Booked as `generation.video`. Its free Preview is drawn with a "PREVIEW"
    watermark (`compositeScenes` `watermark`) so it cannot replace Generate. Being browser-made, a person editing the
    page's code could skip the charge; there is no vendor cost to lose.
  - **Failed AI videos are refunded:** the submit event carries `creditsCharged` into the poll job; `VideoProcessor` alone
    refunds (once) when the clip fails, is blocked or has not arrived after 20 minutes, and the notification says so. A
    status check that errors now just retries at the next poll (it used to end the chain with no clip, notice or
    refund). Jobs queued before 2026-10-21 carry no cost and are not refunded automatically.
  - Known gaps (left on purpose): the Dashboard's "Where your credits went" shows spend per type before refunds (the
    total is net); `video-credits` / `/video/sessions` is a second, unused ledger.
- **Plans and trial (decided 2026-10-21):**
  - **Trial:** a new workspace gets 500 credits (`TRIAL_CREDITS`, was 150, which could not pay for one AI video).
    Migration 20261021000002 topped up every "trialing" workspace to 500 granted in total. Trial credits never expire.
  - **30-day periods** (`BILLING_PERIOD_DAYS`, `addBillingPeriod` in credits.constants.ts; was a calendar month).
    Self-serve plans are still one Razorpay payment per period, never charged automatically; renewing early starts the
    new 30 days when the current ones end.
  - **No carry-over, like Claude's usage limits:** each period starts fresh - a renewal resets the balance to the
    plan's credits (`grantMonthlyRenewal` -> `setBalance`). Trial leftovers do not carry into a paid plan either.
  - **Lapsed plan:** when 30 days pass without payment, the renewal job marks the subscription past_due and removes
    the remaining credits (`CreditsService.expire`, a `plan.expired` transaction). Paying starts a fresh period.
  - Carry-forward and "paused credits" were live for a few hours on 2026-10-21 and then dropped by the owner:
    migration 20261021000001 added `credit_wallets.pausedAt`, 20261021000003 removed any paused balance (as
    `plan.expired`) and dropped the column. Do not bring either back without asking.
  - Shown in: prices "/ 30 days", Billing, landing FAQ, Help, Terms section 6 (effective October 21, 2026), the
    reminder and plan-ended emails, phone Billing. `GET /credits/rates` also returns `trial.credits`.

### Social posting (LinkedIn personal profile first; added 2026-10-19)

Full guide (setup, use, internals, troubleshooting): `docs/LINKEDIN-INTEGRATION.md` - keep it in step with the code.

Posting is not a studio: one **post composer** (`src/components/PostComposer.tsx`, rendered once by App) opens with
`openPostComposer()` (`src/lib/socialPosts.ts`) from the Calendar ("New post"), Gallery cards and preview ("Post"), Image Studio
after saving, Video Studio's finished screen, the header and phone-width Create menus ("LinkedIn post"), Ctrl+K and the
LinkedIn Posts page. It takes text (Speak, Write/Improve with AI - free), one Gallery image or video,
and Post now or Schedule. **Write with AI reads the attached picture** (2026-11-02): `POST /ai/post-text`
(`PostWriterService`; the writing rules moved from the browser to `ai/application/post-writer/post-prompt.ts`) takes the
Gallery item id, loads the file from storage in the caller's workspace and sends it to the vision model, which writes
the post and hashtags from what the picture shows (typed words steer it). Videos are not watched: their prompt is used.
The YouTube uploader still uses `/ai/generate`. **LinkedIn only** (2026-10-21): the composer shows one LinkedIn row with Connect/Reconnect instead
of account tiles, and always sends `platforms: ['linkedin']`; the phone's PostSheet offers only LinkedIn too. The API
still accepts the other platforms. The Calendar and LinkedIn Posts refresh themselves after a post (`useOnPostCreated`).
- **LinkedIn Posts page** (`src/components/views/LinkedInPostsView.tsx`): connection (name, "reconnect by", Connect /
  Reconnect), New post, and the LinkedIn jobs from `/publishing/jobs` joined with `/content` (newest 50 each) in
  Scheduled / Published / Failed: edit (the Calendar's `EditPostModal`) or cancel a scheduled post, View on LinkedIn,
  Try again / Post again (reopens the composer with the text and Gallery item). A failed job keeps its reason
  (`publishing_jobs.errorMessage`, set only by the worker through `PublishingJobsService.markFailed`; migration
  20261023000001 back-filled older ones from their notifications) and the page shows it. The list part is
  `src/components/social/SocialPostList.tsx` (+ `usePlatformPosts`), shared with the YouTube page.
- **YouTube** (2026-10-23; full guide `docs/YOUTUBE-INTEGRATION.md`, keep it in step): own page
  (`YouTubePostsView`, live sign-in check via `GET /integrations/youtube/check`) and upload window
  (`src/components/YouTubeUploader.tsx`, `openYouTubeUpload()`): Gallery video, title (= the post's title, max 100),
  description (= its text, max 5,000 bytes), visibility (default public), now or scheduled. Also from Gallery video
  cards/preview, Video Studio's finished screen ("Upload to YouTube"; "Post or schedule" became "Post to LinkedIn"),
  the Create menus and Ctrl+K. Server: `title`/`visibility` on `POST /publishing/posts`; metadata `visibility` and
  `aiGenerated` (Gallery item has a provider) -> `containsSyntheticMedia`; always `selfDeclaredMadeForKids: false`;
  `<`/`>` stripped; Google errors made readable (`youtubeFailureMessage`). Connect can return to the page
  (`?returnTo=youtube-posts`, allow-listed). Deploy applies the variable `YOUTUBE_REDIRECT_URI`; ops-check prints it.
  The workspace was already connected to the channel "Navish is cricketer player" (owner: keep it), but from a
  different Google client, so it must be reconnected. Since 2026-11-23 the server has a Google client (project
  1079469642724; GOOGLE_CLIENT_ID from either GitHub tab, the secret only from Secrets, YOUTUBE_REDIRECT_URI optional),
  but the secret in GitHub was not that client's: Google's sign-in starts, then the code swap fails with
  "invalid_client". ops-check now tests the pair ("google client id + secret: match / DO NOT MATCH"), the YouTube
  check says "not set up correctly on our side" instead of "reconnect" when Google refuses our client, and the
  connect never shows Google's raw error. Owner still has to: put a secret of the same client in the Secrets tab,
  enable YouTube Data API v3 in that project, add the two scopes, publish the consent screen (Testing ends sign-ins
  after 7 days), and apply for YouTube's API audit - until then
  YouTube locks uploads to private. Privacy Policy/Terms cover YouTube (Limited Use, YouTube ToS, revoke link).
  The phone app has no YouTube upload yet.
- **LinkedIn version pins:** both of the owner's first posts (21 and 23 Oct 2026) failed with "Requested version
  20240101 is not active": the live server's settings file still had `LINKEDIN_API_VERSION=202401` (the deploy only
  writes non-empty values, so it never cleared it). `effectiveLinkedInVersion` now ignores a pin older than 10 months
  (or malformed, or in the future) and logs it; ops-check says so too. Removing the line from the server is still tidy.
- **Notifications bell** (`src/components/NotificationsBell.tsx`, 2026-10-23): the header's bell was a placeholder that
  always said "You're all caught up", so failure notices only reached the phone. It now lists `/notifications`
  (15 newest, refreshed every minute while visible) with an unread badge, Mark all read, and opens the screen named by
  `metadata.link` (calendar -> LinkedIn Posts for LinkedIn notices, gallery, video, integrations, billing).
- The owner signs in to the live site as `admin@lumora.ai` ("Lumora Demo" workspace), and their LinkedIn is connected
  there, so the demo login sees their real posts and notifications: never post, cancel or test-post with it without
  asking, and do not disable it (see Pending) until the owner has their own account.
- API: `POST /publishing/posts` (`SocialPostsService`) checks every account (media it takes, text length, connected, LinkedIn
  sign-in still valid at the post time), takes media only as a workspace Gallery item id (never a URL), saves one Content and one
  publishing job per account; "Post now" = scheduledAt now. Same queue/worker as before (`SocialPublishProcessor`).
- What each account can post: `PLATFORM_MEDIA_SUPPORT` in `apps/api/src/modules/publishing/domain/post-media.ts`, mirrored in
  `src/lib/socialPosts.ts` and `apps/mobile/src/lib/api-social.ts` - change all three. LinkedIn: text, image or video; Facebook,
  Instagram, YouTube: video only (their image posts are the next step).
- LinkedIn publisher (`linkedin-publisher.provider.ts`): Posts API; images via the Images API; videos via the Videos API (upload
  in parts with ETags, finalize, wait until AVAILABLE - the old code skipped this and could not have worked). Post text is escaped
  for LinkedIn's "little text" format (`linkedin-commentary.ts`; hashtags become hashtag templates, Indian scripts included).
  API version: `LINKEDIN_API_VERSION` (YYYYMM) or, when empty, the month three months back (LinkedIn retires versions after a year).
- LinkedIn sign-ins last 60 days and cannot renew: connection status carries `expiresAt`/`expired`; Integrations shows "Reconnect
  by ..."; the composer warns within 7 days and refuses a time after expiry; a daily job (09:00 India time,
  `ConnectionExpiryReminderService` on the social-publish queue) notifies whoever connected it 7 days before, the day before and on
  the day.
- **Facebook for every customer needs Meta App Review** (the app was in Development mode on 2026-11-22: only people with a
  role on it can connect). The paste-ready submission - permissions, reviewer steps, recording script, data answers - is
  `docs/META-APP-REVIEW.md`; keep it in step with the screens. The login asks for the Facebook Page permissions
  (`FACEBOOK_PAGE_SCOPES`) and, since 2026-11-22, the Instagram ones (`INSTAGRAM_SCOPES`; the GitHub variable
  `META_INSTAGRAM_ENABLED=false` turns them off - Meta refuses permissions a reviewer cannot see used, so they stay on
  only while the website can post to Instagram). **Instagram** (view id `instagram-posts`, Published group): posts videos
  as Reels to the Instagram professional account linked to the connected Page (`InstagramPublisherProvider`); the page is
  `FacebookPostsView.tsx` (`MetaPostsView`, shared with Facebook Posts), the composer's Instagram mode is in
  `PLATFORM_LOOK` (`PostComposer.tsx`), and Write with AI knows Instagram captions. The Integrations button is
  "Connect Facebook & Instagram".
- **Connect guides** (2026-11-22): public pages `/guides`, `/guides/linkedin`, `/guides/facebook-instagram`,
  `/guides/youtube` (`src/components/ConnectGuidePage.tsx`, open without signing in like /privacy, so they can be sent to
  a customer), a (?) next to each Connect button in Integrations (`social/ConnectHelp.tsx`: the short steps + a link), a
  "How to connect" link on each channel page while it is not connected, and a section in Help & Tutorial. One source:
  `src/lib/connectGuides.ts` - change it when a button or step changes. Each guide has a `videoUrl` slot for a real
  screen recording (put it in `public/guides/`); none yet - never use a made-up video there. Facebook's connect errors
  show plain words, not Facebook's text (`metaErrorMessage` in IntegrationsView).
- Phone app: `apps/mobile/src/ui/PostSheet.tsx` (was ScheduleSheet) posts Gallery images and videos through the same endpoint.
- Only personal profiles (`w_member_social`). Company Pages need LinkedIn's Community Management API approval (a separate LinkedIn
  app and review). Deploy keys: secret `LINKEDIN_CLIENT_SECRET`, variables `LINKEDIN_CLIENT_ID`, `LINKEDIN_REDIRECT_URI`
  (`https://lumoraos.in/api/v1/integrations/linkedin/callback`) and optional `LINKEDIN_API_VERSION`; the deploy log's ops-check
  prints whether they are set.
- The Privacy Policy and Terms (`src/components/LegalPage.tsx`, /privacy and /terms) name the operator, **Aradhya
  Enterprises (proprietor: Rajni Mehra), Amritsar**, with the GST-registered address in the contact sections (a sole
  proprietorship: the GST legal name is the proprietor's, and Meta Business Verification was submitted with it on
  2026-11-22 - keep website, GST and Meta the same; the footers say "a product of Aradhya Enterprises"), and (since 2026-11-23) name
  the AI and other providers, say platform data (Facebook, Instagram, LinkedIn, YouTube) is never sent to AI providers
  or used for training, cover browser storage (no tracking cookies), staff support access (logged), requests from
  public authorities, and rights and grievances (India DPDP Act) - keep them true when a provider or feature changes; and describe the LinkedIn data and the
  one-profile-per-workspace rule; keep them true when posting changes. Disconnect wipes the stored token before the (soft)
  delete, as the policy promises. A square logo for LinkedIn forms is served at /lumora-logo.png (`public/`).
- Local testing without a LinkedIn app: a fake connection in the local database makes the whole flow run; LinkedIn then refuses
  the post with "Invalid access token", which the failed job and its notification show.

### Facebook & Instagram Ads (added 2026-12-21; full guide `docs/META-ADS.md`, keep it in step)

- **Ads page** (view id `ads`, Published group, Ctrl+K): campaigns in the customer's own Meta ad account - goals
  lead form (`OUTCOME_LEADS`/`ON_AD`), WhatsApp chats (`OUTCOME_ENGAGEMENT`/`WHATSAPP`) and website enquiries
  (pixel `LEAD`); one ad set (audience, daily budget, Advantage+ placements and audience) and 1-5 ads from Gallery
  pictures/videos; spend and results per period; Instant Forms (templates, Higher intent) and their leads with a CSV.
  API `apps/api/src/modules/ads` (`/ads/*`), table `ad_campaigns` (migration 20261221000001); website
  `AdsView.tsx` + `views/ads/`, `src/lib/adsApi.ts`. `GalleryPicturePicker` takes `mediaType="video"` for it.
- **Off for customers** until the GitHub variable `META_ADS_ENABLED=true` (set `false`, not empty, to switch off);
  platform admins always see it (`GET /ads/enabled`). `META_ADS_API_VERSION` defaults to v27.0 (posting stays on
  `META_GRAPH_API_VERSION`). Customers also need Meta's ads App Review (`docs/META-APP-REVIEW.md` section 7).
- Own Facebook sign-in (`ADS_SCOPES`, state `purpose: 'ads'` on the existing Meta callback), stored as integration
  `meta_ads` (user token ~60 days + chosen ad account, Page, pixel, WhatsApp number); Page tokens are fetched when
  needed, never stored.
- **Money rules:** campaigns are created PAUSED; Start confirms the daily spend; Start/Pause/budget/create/settings are
  audited (`ads.*`); a failed create deletes the half-made campaign. Ads cost no Lumora credits. Leads are read live
  and never stored (Privacy Policy section 1). Ids from the browser must be digits only (`domain/meta-ids.ts`).
- Several Marketing API details are from Meta's docs only (WhatsApp/website setup, Advantage+ audience, result action
  types, video status): `docs/META-ADS.md` section 4 lists them - confirm with the first live campaign.
- **Ad account funds** panel (`GET /ads/funds`, `campaigns.update`): payment method in Facebook's words, spending limit
  left (% used), bill due, lifetime spend, account problems. Meta documents no "prepaid funds left" field: never
  compute or guess one.
### Help (src/components/views/HelpGuideView.tsx, GuidedTourModal.tsx)

Rewritten 2026-10-07 for the current product. There is no walkthrough video (the old one showed the retired product and was
deleted 2026-10-19).

### Vendors: which feature uses which (as of 2026-10-21)

| Feature | Vendor and model | Server key |
| --- | --- | --- |
| Image Studio pictures | OpenAI `gpt-image-2` (`OPENAI_IMAGE_MODEL`) | `OPENAI_API_KEY` |
| Video Studio prompt videos | Google Gemini Omni 1.2 Flash (`gemini-omni-1.2-flash`, Interactions API; provider still named `veo`) | `GEMINI_API_KEY` (`VEO_API_KEY` overrides); model: variable `GOOGLE_VIDEO_MODEL` |
| Scene Builder, text overlays, video editor | No vendor: rendered in the person's browser (`src/lib/videoCompositor.ts`) | - |
| Voice Studio, Scene Builder narration (website and phone) | Sarvam `bulbul:v3` | `SARVAM_API_KEY` |
| Record your own voice → speak new scripts | ElevenLabs instant clone (not live yet: no key) | `ELEVENLABS_API_KEY` |
| Speak (dictation in every text box) | Sarvam speech-to-text | `SARVAM_API_KEY` |
| Improve / Generate / Write with AI (studios, post composer), Copilot | `AI_DEFAULT_PROVIDER` = Gemini `gemini-flash-latest`; OpenAI `gpt-4o-mini` stands in if it fails | `GEMINI_API_KEY`, `OPENAI_API_KEY` |
| The same for Hindi/Punjabi text | Sarvam `sarvam-105b` first, then the row above | `SARVAM_API_KEY` |
| Posting | LinkedIn; Meta Graph (Facebook, Instagram); YouTube Data API | `LINKEDIN_*`; `META_APP_ID/SECRET`; `GOOGLE_CLIENT_ID/SECRET` |
| Sign in with Google | Google OAuth | `GOOGLE_CLIENT_ID/SECRET` |
| Email (password reset, notices) | Brevo SMTP | `SMTP_*`, `BREVO_API_KEY` |
| Payments | Razorpay (live keys pending) | `RAZORPAY_*` |
| Phone notifications | Expo push service | none |
| Error tracking | Sentry (DSN pending) | `SENTRY_DSN` |
| Gallery files | Server disk (`STORAGE_PROVIDER=local`, Docker volume `api_storage`) | - |

Who pays: the **Google AI Studio prepaid credit** (https://ai.studio/projects → project → Billing) pays for videos AND
Gemini text; when it runs out Google answers 402 and both stop (2026-10-20). The **OpenAI** account (project "LumoraOS")
pays for images. **Sarvam** pays for voices, dictation and Indian-language text.
In code but not used in production: Character Studio (D-ID, HeyGen, Synthesia, local SadTalker/Wav2Lip), other video
(Runway, Kling, Pika, Luma, Gemini Omni), image (Stability, Flux; keys exist, picker hidden), voice (Edge TTS, Azure,
Cartesia, Piper), text (Claude, OpenRouter).

### Security: customers vs platform admins (2026-10-31)

Every sign-up becomes `super-admin` of its own organization, and that role holds every permission slug. So a permission
check alone never protects anything across customers. Until 2026-10-31 any registered customer could, with one request:
add or remove credits in any workspace (`POST /credits/workspaces/:id/adjust`), set its own plan to active Enterprise
(`PATCH /billing/subscriptions/:id`, which the renewal job turned into unlimited credits), add itself to another
organization (`POST /organizations/:id/members`), list every user and rename or delete any (`/users`), rewrite the shared
permission list, and read, change or delete other customers' content, projects, campaigns, brand profiles, calendar
events, analytics, automations, settings, workspaces and avatars by id. All closed:
- **Platform admins** are Lumora staff named by `PLATFORM_ADMIN_EMAILS` (a GitHub *secret*, comma-separated; the repo is
  public, so the email is not in it). `AuthService.buildAuthenticatedUser` sets `isPlatformAdmin`; `/users/me` returns it.
  `@PlatformAdminOnly()` + the global `PlatformAdminGuard` protect: credit adjustments (booked to the wallet's own
  organization), subscription create/update/delete, listing/creating/deleting users, creating/deleting organizations and
  workspaces, permission writes, the raw integrations table (everyone's tokens), audit logs, storage delete, and the unused
  `video-credits` routes. `common/guards/platform-admin.guard.spec.ts` lists every one of them: add new cross-customer
  routes there too.
- **Everything else is scoped to the caller** with `shared/security/tenant-scope.ts`: lists filtered to the caller's
  workspace/organization (`workspaceFilters`/`organizationFilters`), get/edit/delete of another customer's record answers
  404 (`assertInWorkspace`/`assertInOrganization`/`assertOwnOrganization`), create ignores body org/workspace ids
  (`ownedBy`); platform admins bypass. Users: yourself, a teammate (same organization, via the members repository -
  `UsersModule` and `OrganizationsModule` use `forwardRef`), or a platform admin; edit only yourself. **Use these helpers in
  every new controller** - a customer's super-admin must never reach another customer.
- Verified 2026-10-31 against a local API with two fresh customers: 31 attacks refused, the platform admin's legitimate
  actions work. Media, publishing, notifications, video projects, templates, custom voices and agents already checked
  ownership in their services.
- **Change password:** `POST /auth/change-password` (current + new) and Profile > Password; every other session is signed
  out, this one gets fresh tokens. Refresh tokens now carry a random `jti` (two issued in the same second were identical and
  broke the unique hash index - simultaneous tab refreshes failed); recording the sign-in time is best-effort (concurrent
  sign-ins tripped the row's optimistic lock and failed with 500).
- The repository is **public** and `README.md` publishes the password of `admin@lumora.ai`, which is the owner's live login
  (LinkedIn, Facebook, Instagram connected). The owner chose on 2026-10-31 to keep those credentials; the platform admin is a
  separate account the owner signs up with their own password. Its email is only in the GitHub secret - never write it in
  this repository.
- **Admin accounts come from secrets, never from code** (2026-11-02): `PLATFORM_ADMIN_INITIAL_PASSWORD` (GitHub secret).
  When the API starts, `PlatformAdminAccountsBootstrap` -> `AuthService.ensurePlatformAdminAccounts` gives every
  `PLATFORM_ADMIN_EMAILS` address that has no account one with that password (verified, own "Lumora Admin" workspace).
  Existing accounts are never changed (a password changed in Profile stays). Not a seeder on purpose: seeders run once
  per database, so one that ran before the secrets existed would never run again. Logs and ops-check show counts only.
  Never put an admin email or password in a seeder or any file here: the repository is public.
- **A platform admin also needs a verified email** (`isPlatformAdmin = isEmailVerified && named`): sign-up does not check
  the address, so whoever signed up with a guessable admin address first would otherwise become admin once it is named.
- **Admin page** (2026-11-02; `src/components/views/AdminView.tsx` + `views/admin/`, API `modules/admin`, all under
  `/admin`, the whole controller `@PlatformAdminOnly()`): shown in the sidebar and Ctrl+K only when `isPlatformAdmin`.
  Find a customer by organization name, email, name or exact id (`CustomerDirectoryRepository`, a read model over
  several modules' tables; changes always go through the owning service). Per customer: add or remove credits (never
  below 0, at most 100,000 at once, not on unlimited wallets), give Starter or Pro for 1-12 months without a payment
  (see below; Enterprise is not offered), suspend / reactivate a person, send the usual reset link. Every change needs
  a reason, which goes only
  to the audit log (`admin.*` actions, `changes.by` = the admin's email); the page lists the customer's activity and
  the latest admin actions. Admins cannot suspend themselves or another platform admin.
- **Open an account** (Admin page "New account", `POST /admin/customers`; until the payment gateway is live): first
  name, email (last name, business name and a note are optional), Trial / Starter / Pro for 1-12 months, and either a
  password the admin sets (8+ characters; active at once, no link; the email only says the account is ready; the audit
  log records `passwordSetByAdmin`, never the password) or none. `AuthService.createAccountForCustomer`
  makes what a sign-up makes (own organization, workspace, trial); without a password the person is "invited" until they
  open the set-password link (`/reset-password?token=...&welcome=1`, a password-reset token valid 7 days, single use).
  The link is emailed ("Your Lumora account is ready", optional) and shown to the admin once to copy, e.g. to
  WhatsApp, since email delivery on live is not confirmed. It is built from the server's `APP_URL`.
- **Months given in advance** (`subscriptions.prepaidPeriods`, migration 20261102000001): `CheckoutService.
  grantPeriods`. The same plan still running is extended (periods added after the ones it has, credits untouched);
  anything else starts today with the plan's credits. At each period end the renewal job starts the next given period
  with fresh credits (no carry-over, same rule as paying) and lapses the plan only after the last; no "renew" reminder
  is sent while given periods remain. Billing tells the customer how long the plan runs. A payment leaves given periods
  alone. `accessUntil` = current period end + given periods x 30 days.
- **Suspension now works:** `AuthService.buildAuthenticatedUser` refuses a suspended account, so it is signed out on
  its next request and cannot renew or sign in (before, only the password sign-in checked it). Setting a password or
  verifying the email no longer turns a suspended account back on (`UsersService.activatedStatus`; "Forgot password"
  used to). Verified 2026-11-02 against a local API: 38 checks, plus 28 for opening accounts and giving months.

### Deploy and operations

- Push to `main` runs GitHub Actions "Deploy (Docker)" (tests, build, migrate, seed, recreate, ops-check). "Deploy to cPanel" is
  a legacy workflow that fails on every push; ignore or delete it.
- Vendor keys come from GitHub secrets/variables, applied to the server by `deploy/scripts/apply-managed-env.sh`.
- `deploy/scripts/ops-check.js` prints read-only facts in the deploy log: SMTP, OpenAI and Gemini key status, owner user,
  email queue, avatar image addresses, saved video templates. Never prints secrets.
- Seeders run once per database (sequelize_seeds storage); use a new seeder or migration for data fixes.
- **The live site went down on 2026-12-18** ("403 Forbidden ... while trying to use an ErrorDocument"): a cPanel
  EasyApache update (Apache 2.4.72) started refusing the `.htaccess` `[P]` proxy rules unless the vhost allows them.
  Fixed on the server with `RewriteOptions AllowPerDirProxy` in `/etc/apache2/conf.d/userdata/{std,ssl}/2_4/lumoraos/lumoraos.in/`
  + `/scripts/rebuildhttpdconf`; steps in `deploy/README.md` section 5. Do it again if the account or domain is re-created.
- **Local copy at https://lumoraos.in** (added 2026-10-10): `deploy/local/` = Docker stack (mysql on 3307, redis, api :3000, web :3100)
  behind XAMPP Apache with a self-signed cert, plus a hosts-file entry. `deploy/local/setup.ps1` sets it all up; `-Hosts off`
  points the domain back at the live server. While the hosts entry is on, this PC cannot reach production by name.
- **Dev mode** (added 2026-10-13): `deploy/local/dev.ps1` stops the api/web containers and runs API (`start:dev`, :3000), web
  (`npm run dev`, http://localhost:3100) and Expo from source against the same Docker MySQL/Redis; `-Stop` switches back.
  API settings: `apps/api/.env.development`. Full change → test → build loop: `deploy/local/README.md`.
- Mobile app icon/splash: the spark mark from `design_handoff_mobile_app` (`apps/mobile/assets/images`, `src/ui/LogoMark.tsx`).
- Mobile studios mirror the website (2026-10-13): Speak + Generate/Improve with AI on every prompt (`apps/mobile/src/ui/PromptBox.tsx`),
  image preview then Save to gallery, Veo-only 8 s video with the 17 templates, Sarvam-only voices with samples. Video templates, Sarvam
  voices and writing instructions are copied from the website (`apps/mobile/src/lib/videoTemplates.ts`, `sarvamVoices.ts`,
  `studioPrompts.ts`) - change both when one changes. Phone recordings are .m4a; the API maps the type for Sarvam (`speechUpload`).
- EAS builds upload only `apps/mobile` because of the root `.easignore` (the whole repo was 331 MB, mostly `ai-services`). EAS reads
  it INSTEAD of `.gitignore`, so it repeats the phone app's ignore rules; check with `npx eas-cli build:inspect --stage archive`.
- Mobile uploads: always add files to FormData with `appendFile` (`apps/mobile/src/lib/filePart.ts`). The app's fetch is Expo's
  (SDK 54+) and refuses React Native's `{ uri, name, type }` parts ("Unsupported FormDataPart implementation"); the browser preview
  hides this, so test uploads on a phone.
- Metro does not type-check: run `npx tsc --noEmit` in `apps/mobile` after every merge. The 2026-10-15 merge dropped the
  `WEBSITE` export (broken Privacy/Terms links) and listed a screen twice in `src/app/_layout.tsx` (the app crashed at launch).
- `npm run lint` in `apps/api` runs ESLint with `--fix`: on Windows it rewrites line endings and formatting in hundreds of files.
  Check with `npx eslint "src/**/*.ts"` (no `--fix`) before committing.

## Pending (as of 2026-10-07)

Needs the owner:
- LinkedIn posting: the LinkedIn side is set up (2026-10-20). Company Page "LumoraOS"
  (https://www.linkedin.com/company/144013705/), developer app "LumoraOS" (https://www.linkedin.com/developers/apps/264160220,
  products Share on LinkedIn + Sign In with LinkedIn using OpenID Connect, redirect URL set), GitHub secret
  `LINKEDIN_CLIENT_SECRET` and variables `LINKEDIN_CLIENT_ID` / `LINKEDIN_REDIRECT_URI` added. Left: connect LinkedIn in
  Integrations on the live site (not from this PC while the hosts entry points lumoraos.in at the local copy) and post once.
- Video Studio "save as template" has never worked on production (`video_templates` is empty). Retry in Scene Builder and read the red
  error on the finished-video screen (the real reason is now shown), then fix the cause.
- Character Studio avatar pictures showed as broken images although the files and database values are correct; hard refresh and
  report. Character Studio is hidden until it is finished.
- The OpenAI key refuses text: every chat model failed on 2026-10-21 while images worked, so the OpenAI stand-in for
  Gemini text does nothing yet. In the OpenAI project "LumoraOS", give the key chat completions (or "All" permissions)
  and allow `gpt-4o-mini` if the project has a model list. Check: `POST /ai/generate` with `"provider":"openai"`.
- Gemini prepaid credit ran out 2026-10-20 and was topped up 2026-10-21. Turn on auto-reload and a budget alert (below).
- Add `ELEVENLABS_API_KEY` (cloning-capable plan) so custom voices work; confirm ElevenLabs/Cartesia/Azure prices (placeholders).
- Confirm the forgot-password email now arrives. Then disable demo accounts `admin@lumora.ai` and `user@lumora.ai`.
- Razorpay live keys and KYC, Google OAuth live redirect URIs, Meta App Review, Sentry DSN, Apache 60 s timeout, GSTIN in Google billing,
  Gemini prepaid auto-reload and budget alert.
- Lawyer review of the landing page "Who owns the content" answer.
- Platform admin: add the GitHub **secrets** `PLATFORM_ADMIN_EMAILS` (the admin email) and `PLATFORM_ADMIN_INITIAL_PASSWORD`
  (8+ characters), then run Deploy (Docker); ops-check then prints "platform admin accounts: 1 of 1 exist, 1 verified".
  Sign in with them and change the password in Profile > Password.
  Until then nobody can use the Admin page or the admin routes. Consider making the GitHub repository private, and change
  the `admin@lumora.ai` password (Profile > Password) when ready - it is published in the README.

Code still to do:
- Admin page, later: Enterprise (unlimited) plans and ending a plan early are still done by hand; suspending a whole
  organization (`organizations.status` exists but nothing checks it) - today each person is suspended.
- Real invite-by-email (pending invitations). Today the Team page can only add someone who already has an account.
- Show the credit cost on avatars when Character Studio returns (the Scene Builder narration price is done).
- Record unsaved Image Studio generations so history is complete.
- Audited 2026-10-31 (see "Security: customers vs platform admins"). Still unchecked: the hidden Character Studio's
  service internals and `findMemberCandidateByEmail` (the Team invite lookup confirms whether an email has an account).
