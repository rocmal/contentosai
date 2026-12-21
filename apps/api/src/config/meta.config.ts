import { registerAs } from '@nestjs/config';

export default registerAs('meta', () => ({
  appId: process.env.META_APP_ID ?? '',
  appSecret: process.env.META_APP_SECRET ?? '',
  redirectUri: process.env.META_REDIRECT_URI ?? '',
  graphApiVersion: process.env.META_GRAPH_API_VERSION ?? 'v21.0',
  /** Ask for the Instagram permissions too (on since 2026-11-22, when the website could post Reels; Meta's App Review
   * refuses permissions a reviewer cannot see used). META_INSTAGRAM_ENABLED=false turns it off. */
  instagramEnabled: process.env.META_INSTAGRAM_ENABLED !== 'false',
  /** The Ads page (Facebook and Instagram campaigns). Off until the Meta app has the "Create & manage ads with
   * Marketing API" use case and the ads permissions; platform admins always see it so it can be tried first. */
  adsEnabled: process.env.META_ADS_ENABLED === 'true',
  /** Marketing API versions expire about a year after release (v21.0 stopped on 2025-09-09): see
   * docs/META-ADS.md. Separate from META_GRAPH_API_VERSION, which page posting uses. */
  adsApiVersion: process.env.META_ADS_API_VERSION || 'v27.0',
  frontendUrl: process.env.FRONTEND_URL ?? 'http://localhost:3000',
}));
