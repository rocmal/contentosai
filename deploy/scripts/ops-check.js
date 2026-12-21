// Read-only post-deploy diagnostics for the mail path. Runs INSIDE the api
// container (see remote-deploy.sh), so it sees the real production env. It
// prints facts only - never a secret, token or email body - so the output is
// safe to read in the GitHub Actions log:
//   1. SMTP settings present? does the provider accept the login?
//   2. do the OpenAI and Gemini keys work from this server? are the LinkedIn keys set?
//   3. does the owner user exist, and with which role?
//   4. are queued emails failing, and why?
const OWNER = (process.env.OWNER_ADMIN_EMAIL || 'puneetmehra24@gmail.com').toLowerCase();
const out = (key, value) => console.log(`[ops-check] ${key}: ${value}`);
const short = (text, n = 220) => String(text || '').replace(/\s+/g, ' ').slice(0, n);

async function checkSmtp() {
  const pass = process.env.SMTP_PASSWORD || '';
  out('smtp host', process.env.SMTP_HOST || '(unset)');
  out('smtp port', process.env.SMTP_PORT || '(unset)');
  out('smtp from', process.env.SMTP_FROM || '(unset)');
  out('smtp username set', Boolean(process.env.SMTP_USERNAME));
  out('smtp password length', pass.length);
  out('smtp password has whitespace/quotes', /[\s"']/.test(pass));
  out('mail transport', process.env.MAIL_TRANSPORT || 'smtp');
  if (!process.env.SMTP_HOST) return;
  // Hosts that intercept SMTP usually block the standard ports but not every
  // one, so probe the configured port plus Brevo's alternates.
  const ports = [...new Set([Number(process.env.SMTP_PORT || 587), 2525, 465])];
  for (const port of ports) {
    try {
      const transport = require('nodemailer').createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure: port === 465,
        auth: process.env.SMTP_USERNAME ? { user: process.env.SMTP_USERNAME, pass } : undefined,
        connectionTimeout: 15000,
        greetingTimeout: 15000,
        socketTimeout: 15000,
      });
      await transport.verify();
      out(`smtp port ${port}`, 'OK - the provider accepted the connection and login');
    } catch (err) {
      out(`smtp port ${port}`, `FAILED ${err.code || ''} ${short(err.message, 140)}`);
    }
  }
}

async function checkBrevoApi() {
  const key = process.env.BREVO_API_KEY || '';
  out('brevo api key set', Boolean(key));
  if (!key) return;
  try {
    const res = await fetch('https://api.brevo.com/v3/account', {
      headers: { 'api-key': key, Accept: 'application/json' },
      signal: AbortSignal.timeout(15000),
    });
    out('brevo api', res.ok ? 'OK - the key is valid and api.brevo.com is reachable' : `FAILED status ${res.status}`);
  } catch (err) {
    out('brevo api', `FAILED ${short(err.message, 140)}`);
  }
}

// Prints only status codes and error codes. A vendor's message text can echo a
// masked key, so it is never printed.
async function checkOpenAi() {
  const key = process.env.OPENAI_API_KEY || '';
  out('openai key set', Boolean(key));
  if (!key) return;
  out('openai key shape', `starts with sk-: ${key.startsWith('sk-')}, length ${key.length}, whitespace/quotes: ${/[\s"']/.test(key)}`);
  const model = process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2';
  try {
    const res = await fetch(`https://api.openai.com/v1/models/${model}`, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) {
      out('openai api', `OK - key accepted and model ${model} is available`);
    } else {
      const body = await res.json().catch(() => ({}));
      out('openai api', `FAILED status ${res.status} code=${body.error?.code || '-'} type=${body.error?.type || '-'}`);
    }
  } catch (err) {
    out('openai api', `FAILED ${short(err.message, 140)}`);
  }
}

async function checkGemini() {
  const key = process.env.GEMINI_API_KEY || '';
  out('gemini key set', Boolean(key));
  if (!key) return;
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', {
      headers: { 'x-goog-api-key': key },
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) {
      out('gemini api', 'OK - key accepted from this server');
    } else {
      const body = await res.json().catch(() => ({}));
      out('gemini api', `FAILED status ${res.status} ${body.error?.status || ''}`);
    }
  } catch (err) {
    out('gemini api', `FAILED ${short(err.message, 140)}`);
  }
  // Videos stopped for weeks when Google shut down the Veo model on 2026-10-22: say here if the model is gone.
  const videoModel = process.env.GOOGLE_VIDEO_MODEL || 'gemini-omni-1.2-flash';
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${videoModel}`, {
      headers: { 'x-goog-api-key': process.env.VEO_API_KEY || key },
      signal: AbortSignal.timeout(15000),
    });
    out('google video model', res.ok ? `${videoModel} - available` : `${videoModel} - NOT AVAILABLE (status ${res.status}); videos will fail - set the GOOGLE_VIDEO_MODEL variable`);
  } catch (err) {
    out('google video model', `${videoModel} - could not check: ${short(err.message, 140)}`);
  }
}

// LinkedIn posting: are the app keys there, and is the redirect address the one registered on the LinkedIn app?
// Prints the redirect address and version (not secret) and only yes/no for the id and secret.
function checkLinkedIn() {
  const id = process.env.LINKEDIN_CLIENT_ID || '';
  const secret = process.env.LINKEDIN_CLIENT_SECRET || '';
  const redirect = process.env.LINKEDIN_REDIRECT_URI || '';
  out('linkedin keys set', `client id ${Boolean(id)}, secret ${Boolean(secret)}`);
  out('linkedin redirect', redirect || '(not set)');
  // Mirrors effectiveLinkedInVersion in linkedin-publisher.provider.ts: a pin older than 10 months is ignored.
  const pinned = process.env.LINKEDIN_API_VERSION || '';
  const now = new Date();
  const age = /^\d{6}$/.test(pinned)
    ? now.getUTCFullYear() * 12 + now.getUTCMonth() - (Number(pinned.slice(0, 4)) * 12 + Number(pinned.slice(4)) - 1)
    : null;
  out(
    'linkedin api version',
    !pinned
      ? 'automatic (three months back)'
      : age !== null && age >= 0 && age <= 10
        ? `${pinned} (pinned)`
        : `${pinned} is retired or invalid - ignored, automatic version used; remove LINKEDIN_API_VERSION from the server`,
  );
}

// Facebook & Instagram ads (docs/META-ADS.md): switched on for customers? which Marketing API version?
function checkMetaAds() {
  const enabled = process.env.META_ADS_ENABLED === 'true';
  const version = process.env.META_ADS_API_VERSION || 'v27.0 (default)';
  out(
    'meta ads page',
    `${enabled ? 'ON for customers' : 'off for customers (platform admins only)'}, Marketing API ${version}, Meta app ${process.env.META_APP_ID ? 'set' : 'NOT SET'}`,
  );
}

// YouTube posting: the Google client (shared with "Sign in with Google") and the YouTube redirect address.
// Platform admins: how many accounts PLATFORM_ADMIN_EMAILS names (never which ones).
function checkPlatformAdmins() {
  const count = (process.env.PLATFORM_ADMIN_EMAILS || '').split(',').map((e) => e.trim()).filter(Boolean).length;
  out('platform admins', count ? `${count} set` : 'none set - credit adjustments and other admin tools are refused');
  out('platform admin initial password', process.env.PLATFORM_ADMIN_INITIAL_PASSWORD ? 'set' : 'not set');
}

// How many of those emails have an account, and how many of those are verified (only verified ones are admins).
async function checkPlatformAdminAccounts() {
  const emails = (process.env.PLATFORM_ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (emails.length === 0) return;
  let conn;
  try {
    conn = await require('mysql2/promise').createConnection({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME,
    });
    const [rows] = await conn.query(
      'SELECT isEmailVerified FROM users WHERE deletedAt IS NULL AND LOWER(email) IN (?)',
      [emails],
    );
    const verified = rows.filter((r) => Number(r.isEmailVerified) === 1).length;
    out('platform admin accounts', `${rows.length} of ${emails.length} exist, ${verified} verified (only verified ones are admins)`);
  } catch (err) {
    out('platform admin accounts', `could not check: ${err.message}`);
  } finally {
    if (conn) await conn.end().catch(() => {});
  }
}

// YouTube and Sign in with Google share one Google client. A client id with another client's secret starts Google's
// sign-in fine and then fails with "invalid_client" when the server swaps the code, so test the pair here.
async function checkYouTube() {
  const id = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const secret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  out('youtube keys set', `google client id ${Boolean(id)}, secret ${Boolean(secret)}`);
  const appUrl = (process.env.APP_URL || '').replace(/\/$/, '');
  const redirect = process.env.YOUTUBE_REDIRECT_URI || (appUrl ? `${appUrl}/api/v1/integrations/youtube/callback` : '');
  out('youtube redirect', redirect || '(none - set APP_URL or YOUTUBE_REDIRECT_URI)');
  if (!id || !secret) return;
  out(
    'google client id',
    id.endsWith('.apps.googleusercontent.com')
      ? `project number ${id.split('-')[0]}`
      : 'does NOT look like an OAuth client id (it should end in .apps.googleusercontent.com)',
  );
  try {
    // A made-up code: "invalid_grant" = Google accepts the id + secret (only the code is wrong); "invalid_client" = not.
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: 'lumora-ops-check',
        client_id: id,
        client_secret: secret,
        redirect_uri: redirect,
      }),
      signal: AbortSignal.timeout(15000),
    });
    const body = await res.json().catch(() => ({}));
    if (body.error === 'invalid_client') {
      // Which secret did GitHub send? A fingerprint to compare with the right one (sha256 of the secret, first 8
      // characters) - the secret itself is never printed.
      const fingerprint = require('crypto').createHash('sha256').update(secret).digest('hex').slice(0, 8);
      out(
        'google client secret on server',
        `${secret.length} characters, starts with GOCSPX-: ${secret.startsWith('GOCSPX-')}, quotes: ${/["']/.test(secret)}, fingerprint ${fingerprint}`,
      );
    }
    out(
      'google client id + secret',
      body.error === 'invalid_grant'
        ? 'match (Google accepts them)'
        : body.error === 'invalid_client'
          ? `DO NOT MATCH - Google says invalid_client (${short(body.error_description || '', 60)}): the GOOGLE_CLIENT_SECRET secret is not this client's; copy the id and a secret from the same OAuth client`
          : `could not tell (status ${res.status} ${body.error || ''})`,
    );
  } catch (err) {
    out('google client id + secret', `could not check: ${short(err.message, 140)}`);
  }
}

async function checkUser() {
  let conn;
  try {
    conn = await require('mysql2/promise').createConnection({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME,
    });
    const [users] = await conn.execute(
      'SELECT id, status, isEmailVerified, deletedAt FROM users WHERE email = ? LIMIT 1',
      [OWNER],
    );
    if (!users.length) {
      out('owner user', `NOT FOUND (${OWNER}) - the seeder did not create it`);
      return;
    }
    const user = users[0];
    out('owner user', `found, status=${user.status}, emailVerified=${Boolean(user.isEmailVerified)}, deleted=${Boolean(user.deletedAt)}`);
    const [roles] = await conn.execute(
      'SELECT r.slug AS role FROM organization_members m JOIN roles r ON r.id = m.roleId WHERE m.userId = ?',
      [user.id],
    );
    out('owner roles', roles.map((r) => r.role).join(', ') || '(none)');
  } catch (err) {
    out('owner user', `check failed: ${short(err.message)}`);
  } finally {
    if (conn) await conn.end().catch(() => {});
  }
}

// Character Studio avatars: which image address each card uses, and whether it loads.
async function checkAvatars() {
  let conn;
  try {
    conn = await require('mysql2/promise').createConnection({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME,
    });
    const [rows] = await conn.execute(
      'SELECT slug, imageUrl, thumbnailUrl FROM avatars WHERE deletedAt IS NULL ORDER BY createdAt DESC LIMIT 20',
    );
    out('avatars', `${rows.length} rows`);
    for (const row of rows) {
      out('avatar', `${row.slug} thumb=${short(row.thumbnailUrl, 90)} image=${short(row.imageUrl, 90)}`);
    }
  } catch (err) {
    out('avatars', `check failed: ${short(err.message)}`);
  } finally {
    if (conn) await conn.end().catch(() => {});
  }
}

// Video Studio saved templates: do any exist, and who can see them?
async function checkTemplates() {
  let conn;
  try {
    conn = await require('mysql2/promise').createConnection({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME,
    });
    const [rows] = await conn.execute(
      'SELECT title, visibility, createdBy IS NOT NULL AS hasCreator, createdAt, deletedAt FROM video_templates ORDER BY createdAt DESC LIMIT 15',
    );
    out('video templates', `${rows.length} rows (newest 15)`);
    for (const row of rows) {
      out('video template', `${short(row.title, 40)} visibility=${row.visibility} creator=${Boolean(row.hasCreator)} deleted=${Boolean(row.deletedAt)} at=${new Date(row.createdAt).toISOString()}`);
    }
  } catch (err) {
    out('video templates', `check failed: ${short(err.message)}`);
  } finally {
    if (conn) await conn.end().catch(() => {});
  }
}

async function checkQueue() {
  let queue;
  try {
    const { Queue } = require('bullmq');
    queue = new Queue('email', {
      connection: {
        host: process.env.REDIS_HOST,
        port: Number(process.env.REDIS_PORT || 6379),
        password: process.env.REDIS_PASSWORD || undefined,
      },
    });
    const counts = await queue.getJobCounts('waiting', 'active', 'delayed', 'failed', 'completed');
    out('email queue', JSON.stringify(counts));
    for (const job of await queue.getFailed(0, 4)) {
      // Name, attempts and reason only - never job.data (it holds reset tokens).
      out('failed email job', `${job.name}, attempts=${job.attemptsMade}, reason=${short(job.failedReason)}`);
    }
  } catch (err) {
    out('email queue', `check failed: ${short(err.message)}`);
  } finally {
    if (queue) await queue.close().catch(() => {});
  }
}

(async () => {
  const timer = setTimeout(() => {
    out('timeout', 'gave up after 60 seconds');
    process.exit(0);
  }, 60000);
  await checkSmtp();
  await checkBrevoApi();
  await checkOpenAi();
  await checkGemini();
  checkLinkedIn();
  checkMetaAds();
  await checkYouTube();
  checkPlatformAdmins();
  await checkPlatformAdminAccounts();
  await checkUser();
  await checkAvatars();
  await checkTemplates();
  await checkQueue();
  clearTimeout(timer);
  process.exit(0);
})();
