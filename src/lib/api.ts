/**
 * Thin fetch client for the Lumora NestJS API (apps/api).
 *
 * - Base URL comes from VITE_API_URL (falls back to http://localhost:3000,
 *   which matches the backend's own default APP_PORT).
 * - Every successful response from the backend is wrapped in
 *   `{ success: true, data, meta?, timestamp }` by its global
 *   TransformInterceptor; every error is `{ success: false, statusCode,
 *   message, ... }` from its AllExceptionsFilter. This client unwraps both
 *   so callers just get `data` back or a thrown ApiError.
 * - Access/refresh JWTs are persisted in localStorage so a page reload
 *   doesn't force a fresh login; a 401 triggers a single silent refresh
 *   attempt before the request is retried once.
 */

import type { BrandBrain, Campaign, CampaignStatus, Project, ProjectStatus } from '../types';

const API_BASE_URL =
  ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_URL as
    | string
    | undefined
  )?.replace(/\/$/, '') || 'http://localhost:3000';

const API_PREFIX = '/api/v1';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface AuthUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  status: string;
  isEmailVerified: boolean;
  /** Current tenant context - resolved server-side from organization
   * membership; workspaceId is the org's first workspace until the app has
   * a real workspace-switcher. Needed to scope requests like content
   * uploads and publishing jobs to the right organization/workspace. */
  organizationId: string | null;
  workspaceId: string | null;
  /** What this person may do, e.g. 'organizations.manage-members'. */
  permissions?: string[];
  /** Lumora staff (PLATFORM_ADMIN_EMAILS on the server): may use the tools that act across customers. */
  isPlatformAdmin?: boolean;
}

interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

interface SuccessEnvelope<T> {
  success: true;
  data: T;
  meta?: unknown;
  timestamp: string;
}

interface ErrorEnvelope {
  success: false;
  statusCode: number;
  message: string | string[];
  error?: string;
}

const STORAGE_KEY = 'lumora.tokens';

function readTokens(): TokenPair | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as TokenPair) : null;
  } catch {
    return null;
  }
}

function writeTokens(tokens: TokenPair | null): void {
  if (tokens) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tokens));
  } else {
    localStorage.removeItem(STORAGE_KEY);
  }
}

export function isAuthenticated(): boolean {
  return !!readTokens();
}

async function rawRequest<T>(path: string, init: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${API_PREFIX}${path}`, init);
  const contentType = res.headers.get('content-type') ?? '';
  const body = contentType.includes('application/json') ? await res.json().catch(() => null) : null;

  if (!res.ok) {
    const err = body as ErrorEnvelope | null;
    const message = Array.isArray(err?.message)
      ? err.message.join(', ')
      : err?.message || res.statusText || `Request failed with status ${res.status}`;
    throw new ApiError(res.status, message);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  if (body === null) {
    // A page instead of API data means the request never reached the API (e.g. a web server routing problem).
    // Say so, rather than letting callers treat "nothing" as an answer.
    if (contentType.includes('text/html')) {
      throw new ApiError(502, 'The server sent an unexpected reply. Please try again.');
    }
    return undefined as T;
  }

  const envelope = body as SuccessEnvelope<T>;
  // TransformInterceptor (backend) unwraps paginated results so `data` is
  // the bare items array with `meta` hoisted alongside it, not nested
  // inside `data` - every list*() caller here expects the pre-unwrap
  // `{ items, meta }` shape, so reconstruct it rather than fixing each
  // call site (and every future one) individually.
  if (envelope.meta !== undefined && Array.isArray(envelope.data)) {
    return { items: envelope.data, meta: envelope.meta } as T;
  }
  return envelope.data;
}

interface RefreshResult {
  tokens: TokenPair;
  user: AuthUser;
}

let refreshInFlight: Promise<RefreshResult | null> | null = null;

async function performRefresh(): Promise<RefreshResult | null> {
  const tokens = readTokens();
  if (!tokens?.refreshToken) return null;

  try {
    const result = await rawRequest<{ accessToken: string; refreshToken: string; user: AuthUser }>(
      '/auth/refresh',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: tokens.refreshToken }),
      },
    );
    const next: TokenPair = { accessToken: result.accessToken, refreshToken: result.refreshToken };
    writeTokens(next);
    return { tokens: next, user: result.user };
  } catch {
    writeTokens(null);
    return null;
  }
}

function refresh(): Promise<RefreshResult | null> {
  if (!refreshInFlight) {
    refreshInFlight = performRefresh().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

/** Authenticated request helper. Attaches the bearer token and retries once through a silent refresh on 401. */
export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const tokens = readTokens();
  const headers = new Headers(init.headers);
  // FormData bodies (file uploads) need the browser to set their own
  // multipart boundary - forcing application/json here would break them.
  if (!headers.has('Content-Type') && init.body && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (tokens?.accessToken) {
    headers.set('Authorization', `Bearer ${tokens.accessToken}`);
  }

  try {
    return await rawRequest<T>(path, { ...init, headers });
  } catch (err) {
    if (err instanceof ApiError && err.status === 401 && tokens) {
      const refreshed = await refresh();
      if (refreshed) {
        headers.set('Authorization', `Bearer ${refreshed.tokens.accessToken}`);
        return await rawRequest<T>(path, { ...init, headers });
      }
    }
    throw err;
  }
}

/** Like rawRequest, but for endpoints that return a binary body (e.g. audio/mpeg) on success instead of the JSON envelope. Errors still come back as the standard JSON envelope. */
async function rawBlobRequest(path: string, init: RequestInit): Promise<Blob> {
  const res = await fetch(`${API_BASE_URL}${API_PREFIX}${path}`, init);

  if (!res.ok) {
    const contentType = res.headers.get('content-type') ?? '';
    const body = contentType.includes('application/json') ? await res.json().catch(() => null) : null;
    const err = body as ErrorEnvelope | null;
    const message = Array.isArray(err?.message)
      ? err.message.join(', ')
      : err?.message || res.statusText || `Request failed with status ${res.status}`;
    throw new ApiError(res.status, message);
  }

  return res.blob();
}

/** Authenticated request helper for binary responses. Same auth/refresh behavior as apiRequest. */
async function apiRequestBlob(path: string, init: RequestInit = {}): Promise<Blob> {
  const tokens = readTokens();
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (tokens?.accessToken) {
    headers.set('Authorization', `Bearer ${tokens.accessToken}`);
  }

  try {
    return await rawBlobRequest(path, { ...init, headers });
  } catch (err) {
    if (err instanceof ApiError && err.status === 401 && tokens) {
      const refreshed = await refresh();
      if (refreshed) {
        headers.set('Authorization', `Bearer ${refreshed.tokens.accessToken}`);
        return await rawBlobRequest(path, { ...init, headers });
      }
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

/** /auth/login and /auth/refresh both return a trimmed user (no tenant
 * context) - /users/me additionally resolves the current organization/
 * workspace, so it's fetched once right after tokens are established. */
export function getCurrentUser(): Promise<AuthUser> {
  return apiRequest<AuthUser>('/users/me');
}

export async function login(email: string, password: string): Promise<AuthUser> {
  const result = await rawRequest<{ accessToken: string; refreshToken: string; user: AuthUser }>(
    '/auth/login',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    },
  );
  writeTokens({ accessToken: result.accessToken, refreshToken: result.refreshToken });
  return getCurrentUser();
}

/** POST /auth/register creates the account and immediately issues tokens
 * (no separate "verify email before login" gate), so a new signup lands
 * straight in the authenticated app, matching the landing page's "Start
 * free trial" framing. */
export async function register(input: {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
}): Promise<AuthUser> {
  const result = await rawRequest<{ accessToken: string; refreshToken: string; user: AuthUser }>(
    '/auth/register',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
  writeTokens({ accessToken: result.accessToken, refreshToken: result.refreshToken });
  return getCurrentUser();
}

/** Silently restores a session on page load using the persisted refresh token, if any. */
export async function restoreSession(): Promise<AuthUser | null> {
  if (!isAuthenticated()) return null;
  const result = await refresh();
  return result ? getCurrentUser() : null;
}

export async function logout(): Promise<void> {
  const tokens = readTokens();
  writeTokens(null);
  if (tokens?.refreshToken) {
    try {
      await rawRequest('/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: tokens.refreshToken }),
      });
    } catch {
      // Best-effort server-side revocation; local session is already cleared.
    }
  }
}

// ---------------------------------------------------------------------------
// Campaigns
// ---------------------------------------------------------------------------

export interface CampaignListResult {
  items: Campaign[];
  meta: { totalItems: number; itemCount: number; itemsPerPage: number; totalPages: number; currentPage: number };
}

export function listCampaigns(input: { page?: number; limit?: number } = {}): Promise<CampaignListResult> {
  const params = new URLSearchParams();
  params.set('page', String(input.page ?? 1));
  params.set('limit', String(input.limit ?? 50));
  return apiRequest<CampaignListResult>(`/campaigns?${params.toString()}`);
}

export async function createCampaign(input: {
  name: string;
  description?: string;
  startDate?: string;
  endDate?: string;
}): Promise<Campaign> {
  const user = await getCurrentUser();
  if (!user.organizationId || !user.workspaceId) {
    throw new ApiError(400, 'Your account is not attached to an organization workspace yet.');
  }
  return apiRequest<Campaign>('/campaigns', {
    method: 'POST',
    body: JSON.stringify({
      organizationId: user.organizationId,
      workspaceId: user.workspaceId,
      ...input,
    }),
  });
}

export function updateCampaign(
  id: string,
  input: Partial<{ name: string; description: string; startDate: string; endDate: string; status: CampaignStatus }>,
): Promise<Campaign> {
  return apiRequest<Campaign>(`/campaigns/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deleteCampaign(id: string): Promise<{ deleted: boolean }> {
  return apiRequest(`/campaigns/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// ---------------------------------------------------------------------------
// AI Studio (brand-aware, compliance-checked text generation)
// ---------------------------------------------------------------------------

export type StudioFormat =
  | 'reel'
  | 'poster'
  | 'whatsapp'
  | 'advisor_post'
  | 'social_post'
  | 'ad_copy'
  | 'blog_article'
  | 'newsletter'
  | 'custom';

export type StudioLanguage = 'english' | 'hindi' | 'hinglish' | 'punjabi';
export type StudioProvider = 'openai' | 'gemini' | 'claude' | 'openrouter' | 'sarvam';

export interface StudioComplianceFlag {
  severity: 'block' | 'warn';
  message: string;
  match: string;
}

export interface StudioResult {
  headline: string;
  body: string;
  hashtags: string[];
  cta: string;
  visualPrompt: string;
  suggestedPlatforms: string[];
  footer: string;
  compliance: { regulated: boolean; flags: StudioComplianceFlag[] };
  provider: string;
  model: string;
}

export function studioGenerate(input: {
  format: StudioFormat;
  topic: string;
  goal?: string;
  audience?: string;
  customPrompt?: string;
  language?: StudioLanguage;
  provider?: StudioProvider;
  includeAdvisorDetails?: boolean;
}): Promise<StudioResult> {
  return apiRequest<StudioResult>('/ai/studio/generate', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

// ---------------------------------------------------------------------------
// Co-pilot chat + Brand Brain website import
// ---------------------------------------------------------------------------

export interface CopilotTurn {
  role: 'user' | 'assistant';
  text: string;
}

/** What happened to a link the Co-pilot was asked to read: `kind` when it was read, `error` (plain words) when not. */
export interface CopilotLinkResult {
  url: string;
  kind?: 'picture' | 'page';
  title?: string;
  error?: string;
}

export interface CopilotReply {
  reply: string;
  /** A ready-made image prompt, when the person asked for a picture to be made. */
  imagePrompt?: string;
  /** The shape nearest to the shared picture's own. */
  imageAspectRatio?: ImageAspectRatio;
  links?: CopilotLinkResult[];
}

/** At most this many links are read per message (the server reads the first two). */
export const MAX_COPILOT_LINKS = 2;

export function copilotReply(input: {
  message: string;
  screen?: string;
  history?: CopilotTurn[];
  /** Picture or web page addresses to read before answering. */
  links?: string[];
}): Promise<CopilotReply> {
  return apiRequest<CopilotReply>('/ai/copilot', { method: 'POST', body: JSON.stringify(input) });
}

export interface BrandDraft {
  businessName: string;
  industry: string;
  tagline: string;
  mission: string;
  toneOfVoice: string[];
  primaryCTA: string;
  targetAudience: string;
  productsAndServices: string[];
  keywords: string[];
  brandColors: string[];
}

/** Reads a public website and drafts Brand Brain fields from what the page says. Nothing is saved. */
export function extractBrandFromWebsite(websiteUrl: string): Promise<{ draft: BrandDraft; source: { url: string; title: string } }> {
  return apiRequest('/ai/brand/extract', { method: 'POST', body: JSON.stringify({ websiteUrl }) });
}

// ---------------------------------------------------------------------------
// AI Agents (saved, brand-aware text agents)
// ---------------------------------------------------------------------------

export interface AgentSummary {
  id: string;
  name: string;
  role: string;
  description: string;
  inputHint: string;
  runCount: number;
  lastRunAt: string | null;
}

export interface AgentRun {
  id: string;
  agentId: string;
  input: string;
  output: string;
  provider: string;
  model: string;
  complianceFlags: StudioComplianceFlag[] | null;
  createdAt: string;
}

export async function listAgents(): Promise<AgentSummary[]> {
  return (await apiRequest<{ items: AgentSummary[] }>('/agents')).items;
}

export function listAgentRuns(input: { agentId?: string; limit?: number } = {}): Promise<{ items: AgentRun[] }> {
  const params = new URLSearchParams();
  params.set('limit', String(input.limit ?? 20));
  if (input.agentId) params.set('agentId', input.agentId);
  return apiRequest<{ items: AgentRun[] }>(`/agents/runs?${params.toString()}`);
}

export function runAgent(
  agentId: string,
  input: { input: string; language?: StudioLanguage; provider?: StudioProvider },
): Promise<AgentRun> {
  return apiRequest<AgentRun>(`/agents/${encodeURIComponent(agentId)}/run`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

export interface ProjectListResult {
  items: Project[];
  meta: { totalItems: number; itemCount: number; itemsPerPage: number; totalPages: number; currentPage: number };
}

export function listProjects(input: { page?: number; limit?: number } = {}): Promise<ProjectListResult> {
  const params = new URLSearchParams();
  params.set('page', String(input.page ?? 1));
  params.set('limit', String(input.limit ?? 50));
  params.set('sortBy', 'updatedAt');
  params.set('sortOrder', 'DESC');
  return apiRequest<ProjectListResult>(`/projects?${params.toString()}`);
}

export async function createProject(input: {
  title: string;
  category?: string;
  description?: string;
  campaignId?: string;
}): Promise<Project> {
  const user = await getCurrentUser();
  if (!user.organizationId || !user.workspaceId) {
    throw new ApiError(400, 'Your account is not attached to an organization workspace yet.');
  }
  return apiRequest<Project>('/projects', {
    method: 'POST',
    body: JSON.stringify({
      organizationId: user.organizationId,
      workspaceId: user.workspaceId,
      ...input,
    }),
  });
}

export function updateProject(
  id: string,
  input: Partial<{ title: string; category: string; description: string; campaignId: string; status: ProjectStatus }>,
): Promise<Project> {
  return apiRequest<Project>(`/projects/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deleteProject(id: string): Promise<{ deleted: boolean }> {
  return apiRequest(`/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// ---------------------------------------------------------------------------
// Brand Brain (backed by apps/api's brand-profiles module). The frontend's
// BrandBrain shape and the backend's BrandProfileResponseDto line up field
// for field (aside from name/businessName) - see brand-profiles migration
// 20260807000001 which extended the table to match this type instead of the
// other way around, so no lossy mapping is needed.
// ---------------------------------------------------------------------------

interface BrandProfileDto {
  id: string;
  organizationId: string;
  workspaceId: string;
  name: string;
  industry: string | null;
  tagline: string | null;
  toneOfVoice: string[] | null;
  brandColors: string[] | null;
  logoUrl: string | null;
  guidelines: string | null;
  websiteUrl: string | null;
  primaryFont: string | null;
  productsAndServices: string[] | null;
  mission: string | null;
  vision: string | null;
  primaryCTA: string | null;
  targetAudience: string | null;
  competitors: string[] | null;
  keywords: string[] | null;
  socialAccounts: BrandBrain['socialAccounts'] | null;
  advisorProfile: BrandBrain['advisorProfile'] | null;
}

function brandProfileToBrandBrain(p: BrandProfileDto): BrandBrain {
  return {
    id: p.id,
    businessName: p.name,
    industry: p.industry ?? '',
    tagline: p.tagline ?? '',
    logoUrl: p.logoUrl ?? '',
    brandColors: p.brandColors ?? [],
    primaryFont: p.primaryFont ?? '',
    websiteUrl: p.websiteUrl ?? '',
    productsAndServices: p.productsAndServices ?? [],
    mission: p.mission ?? '',
    vision: p.vision ?? '',
    toneOfVoice: p.toneOfVoice ?? [],
    primaryCTA: p.primaryCTA ?? '',
    targetAudience: p.targetAudience ?? '',
    competitors: p.competitors ?? [],
    keywords: p.keywords ?? [],
    guidelines: p.guidelines ?? '',
    socialAccounts: p.socialAccounts ?? [],
    advisorProfile: p.advisorProfile ?? null,
  };
}

function brandBrainToDto(b: BrandBrain) {
  return {
    name: b.businessName,
    industry: b.industry || undefined,
    tagline: b.tagline || undefined,
    toneOfVoice: b.toneOfVoice,
    brandColors: b.brandColors,
    logoUrl: b.logoUrl || undefined,
    websiteUrl: b.websiteUrl || undefined,
    primaryFont: b.primaryFont || undefined,
    productsAndServices: b.productsAndServices,
    mission: b.mission || undefined,
    vision: b.vision || undefined,
    primaryCTA: b.primaryCTA || undefined,
    targetAudience: b.targetAudience || undefined,
    competitors: b.competitors,
    keywords: b.keywords,
    guidelines: b.guidelines || undefined,
    socialAccounts: b.socialAccounts,
    advisorProfile:
      b.advisorProfile && b.advisorProfile.name && b.advisorProfile.phone && b.advisorProfile.city && b.advisorProfile.licenceNumber
        ? b.advisorProfile
        : undefined,
  };
}

/** The workspace's brand profile, or null if none has been created yet
 * (brand-profiles has no "list mine" endpoint - the tenant guard already
 * scopes GET /brand-profiles to the caller's workspace, same as campaigns). */
export async function getMyBrandProfile(): Promise<BrandBrain | null> {
  const result = await apiRequest<{ items: BrandProfileDto[] }>('/brand-profiles?limit=1');
  return result.items[0] ? brandProfileToBrandBrain(result.items[0]) : null;
}

export async function createBrandProfile(brandBrain: BrandBrain): Promise<BrandBrain> {
  const user = await getCurrentUser();
  if (!user.organizationId || !user.workspaceId) {
    throw new ApiError(400, 'Your account is not attached to an organization workspace yet.');
  }
  const created = await apiRequest<BrandProfileDto>('/brand-profiles', {
    method: 'POST',
    body: JSON.stringify({
      organizationId: user.organizationId,
      workspaceId: user.workspaceId,
      ...brandBrainToDto(brandBrain),
    }),
  });
  return brandProfileToBrandBrain(created);
}

export async function updateBrandProfile(id: string, brandBrain: BrandBrain): Promise<BrandBrain> {
  const updated = await apiRequest<BrandProfileDto>(`/brand-profiles/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(brandBrainToDto(brandBrain)),
  });
  return brandProfileToBrandBrain(updated);
}

/** Creates the workspace's brand profile on first save, updates it on every save after. */
export async function saveBrandProfile(brandBrain: BrandBrain): Promise<BrandBrain> {
  return brandBrain.id ? updateBrandProfile(brandBrain.id, brandBrain) : createBrandProfile(brandBrain);
}

// ---------------------------------------------------------------------------
// Team (organization members + roles)
// ---------------------------------------------------------------------------

interface RawOrganizationMember {
  id: string;
  organizationId: string;
  userId: string;
  roleId: string;
}

export interface Role {
  id: string;
  organizationId: string | null;
  name: string;
  slug: string;
  description: string | null;
  isSystem: boolean;
  permissionSlugs: string[];
}

export interface TeamMember {
  membershipId: string;
  userId: string;
  firstName: string;
  lastName: string;
  email: string;
  avatarUrl: string | null;
  roleId: string;
  roleName: string;
}

/** Matches UserResponseDto (GET /users/:id) - no organizationId/workspaceId,
 * unlike AuthUser which only GET /users/me resolves those for. */
interface PublicUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
}

export function listRoles(): Promise<Role[]> {
  return apiRequest<{ items: Role[] }>('/roles?limit=100').then((r) => r.items);
}

export interface RoleInput {
  name: string;
  slug: string;
  description?: string;
  permissionSlugs?: string[];
}

/** organizationId/isSystem are never client-settable (RolesController always
 * derives organizationId from the caller's JWT and forces isSystem false) -
 * every role created here is a plain custom role for the caller's own org. */
export function createRole(input: RoleInput): Promise<Role> {
  return apiRequest<Role>('/roles', { method: 'POST', body: JSON.stringify(input) });
}

export function updateRole(id: string, input: Partial<RoleInput>): Promise<Role> {
  return apiRequest<Role>(`/roles/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

/** Throws if the role is a shared system role (super-admin/member) or
 * belongs to another organization - see RolesService.findOwnedForMutation. */
export function deleteRole(id: string): Promise<{ deleted: boolean }> {
  return apiRequest(`/roles/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export interface Permission {
  id: string;
  name: string;
  slug: string;
  module: string;
  description: string | null;
}

export function listPermissions(): Promise<Permission[]> {
  return apiRequest<{ items: Permission[] }>('/permissions?limit=500').then((r) => r.items);
}

/** Members come back as bare {membershipId, userId, roleId} rows - no
 * organizations.controller DTO joins in user/role details, so this fetches
 * each member's user + the role catalogue and joins them client-side. Fine
 * at real-world team sizes; would need a real join endpoint at scale. */
export async function listTeamMembers(): Promise<TeamMember[]> {
  const me = await getCurrentUser();
  if (!me.organizationId) return [];

  const [members, roles] = await Promise.all([
    apiRequest<RawOrganizationMember[]>(`/organizations/${encodeURIComponent(me.organizationId)}/members`),
    listRoles(),
  ]);
  const roleById = new Map(roles.map((r) => [r.id, r]));

  const users = await Promise.all(
    members.map((m) => apiRequest<PublicUser>(`/users/${encodeURIComponent(m.userId)}`)),
  );
  const userById = new Map(users.map((u) => [u.id, u]));

  return members.map((m) => {
    const user = userById.get(m.userId);
    const role = roleById.get(m.roleId);
    return {
      membershipId: m.id,
      userId: m.userId,
      firstName: user?.firstName ?? '',
      lastName: user?.lastName ?? '',
      email: user?.email ?? '',
      avatarUrl: user?.avatarUrl ?? null,
      roleId: m.roleId,
      roleName: role?.name ?? m.roleId,
    };
  });
}

export interface MemberCandidate {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  avatarUrl: string | null;
}

/** Looks up whether someone has already signed up with this email - null
 * means nobody has, not an error (there's still no pending-invite system for
 * that case; they need to sign up first, then you add them). */
export async function lookupMemberCandidate(email: string): Promise<MemberCandidate | null> {
  const me = await getCurrentUser();
  if (!me.organizationId) return null;
  const result = await apiRequest<{ candidate: MemberCandidate | null }>(
    `/organizations/${encodeURIComponent(me.organizationId)}/members/lookup?email=${encodeURIComponent(email)}`,
  );
  return result.candidate;
}

/** Adds an already-signed-up user by email (looks up their user id first) -
 * throws a clear ApiError if nobody's signed up with that email, or if the
 * organization's plan is already at its seat limit (enforced server-side in
 * OrganizationsService.addMember). */
export async function addTeamMemberByEmail(email: string, roleId: string): Promise<void> {
  const candidate = await lookupMemberCandidate(email);
  if (!candidate) {
    throw new ApiError(404, `No account found for ${email} - they need to sign up first.`);
  }
  await addTeamMemberById(candidate.id, roleId);
}

export async function addTeamMemberById(userId: string, roleId: string): Promise<void> {
  const me = await getCurrentUser();
  if (!me.organizationId) {
    throw new ApiError(400, 'Your account is not attached to an organization yet.');
  }
  await apiRequest(`/organizations/${encodeURIComponent(me.organizationId)}/members`, {
    method: 'POST',
    body: JSON.stringify({ userId, roleId }),
  });
}

export async function removeTeamMember(userId: string): Promise<void> {
  const me = await getCurrentUser();
  if (!me.organizationId) return;
  await apiRequest(`/organizations/${encodeURIComponent(me.organizationId)}/members/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
}

// ---------------------------------------------------------------------------
// Workspace settings (generic per-organization key/value store) + org profile
// ---------------------------------------------------------------------------

interface SettingDto {
  id: string;
  organizationId: string;
  key: string;
  value: unknown;
}

/** Reads a single workspace setting by key. Settings has no "get by key"
 * endpoint - only list (optionally organization-scoped) and get-by-id - so
 * this lists the organization's settings and finds it client-side; fine at
 * the small number of keys this app actually uses. */
export async function getSetting<T = unknown>(key: string): Promise<T | null> {
  const me = await getCurrentUser();
  if (!me.organizationId) return null;
  const result = await apiRequest<{ items: SettingDto[] }>(
    `/settings?organizationId=${encodeURIComponent(me.organizationId)}&limit=100`,
  );
  const found = result.items.find((s) => s.key === key);
  return found ? (found.value as T) : null;
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  const me = await getCurrentUser();
  if (!me.organizationId) {
    throw new ApiError(400, 'Your account is not attached to an organization yet.');
  }
  await apiRequest(`/settings/${encodeURIComponent(me.organizationId)}/${encodeURIComponent(key)}`, {
    method: 'PUT',
    body: JSON.stringify({ value }),
  });
}

export interface OrganizationProfile {
  id: string;
  name: string;
  slug: string;
  description: string | null;
}

export async function getMyOrganization(): Promise<OrganizationProfile | null> {
  const me = await getCurrentUser();
  if (!me.organizationId) return null;
  return apiRequest<OrganizationProfile>(`/organizations/${encodeURIComponent(me.organizationId)}`);
}

export async function updateMyOrganization(input: { name?: string; description?: string }): Promise<OrganizationProfile> {
  const me = await getCurrentUser();
  if (!me.organizationId) {
    throw new ApiError(400, 'Your account is not attached to an organization yet.');
  }
  return apiRequest<OrganizationProfile>(`/organizations/${encodeURIComponent(me.organizationId)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

// ---------------------------------------------------------------------------
// Billing (subscription + Razorpay checkout - see BillingView.tsx for the
// actual Checkout widget integration)
// ---------------------------------------------------------------------------

export interface Subscription {
  id: string;
  organizationId: string;
  plan: string;
  status: 'trialing' | 'active' | 'past_due' | 'canceled';
  currentPeriodEnd: string | null;
  /** 30-day periods a Lumora admin already gave after the current one; each starts with fresh credits. */
  prepaidPeriods?: number;
  /** Last day of access, counting those periods. */
  accessUntil?: string | null;
}

export async function getMySubscription(): Promise<Subscription | null> {
  const me = await getCurrentUser();
  if (!me.organizationId) return null;
  const result = await apiRequest<{ items: Subscription[] }>(
    `/billing/subscriptions?organizationId=${encodeURIComponent(me.organizationId)}&limit=1`,
  );
  return result.items[0] ?? null;
}

export type PurchasablePlan = 'starter' | 'pro';

export interface CheckoutOrder {
  orderId: string;
  /** Smallest currency unit (paise for INR). */
  amount: number;
  currency: string;
  /** Razorpay's publishable key id - passed to the Checkout widget's `key` option. */
  keyId: string;
}

/** Creates a Razorpay order for a plan upgrade - the caller opens the
 * Checkout widget with this, and the subscription/credits only actually
 * activate once RazorpayWebhookController confirms payment.captured. */
export function createCheckoutOrder(plan: PurchasablePlan): Promise<CheckoutOrder> {
  return apiRequest<CheckoutOrder>('/billing/checkout/order', {
    method: 'POST',
    body: JSON.stringify({ plan }),
  });
}

/** USD exchange rate for display-only price localization (see
 * lib/currency.ts's detectLikelyCurrency + pricingPlans.ts's formatPlanPrice).
 * Never throws - falls back to `{ USD, 1 }` so a flaky rate source can never
 * break a pricing page. */
export async function fetchExchangeRate(currency: string): Promise<{ currency: string; rate: number }> {
  try {
    return await apiRequest<{ currency: string; rate: number }>(
      `/pricing/fx-rate?currency=${encodeURIComponent(currency)}`,
    );
  } catch {
    return { currency: 'USD', rate: 1 };
  }
}

export type CompanySize = '1-10' | '11-50' | '51-200' | '201-500' | '500+';

export interface SalesInquiryInput {
  fullName: string;
  workEmail: string;
  companyName: string;
  companySize: CompanySize;
  phone?: string;
  message: string;
}

/** Enterprise "Contact Sales" form - reachable pre-login (rawRequest, not
 * apiRequest), since a visitor evaluating Enterprise on the public landing
 * page has no account/JWT yet. */
export function submitSalesInquiry(input: SalesInquiryInput): Promise<{ submitted: boolean }> {
  return rawRequest<{ submitted: boolean }>('/contact/sales', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

// ---------------------------------------------------------------------------
// Automation workflows
// ---------------------------------------------------------------------------

export type AutomationWorkflowStatus = 'active' | 'inactive';

export interface AutomationWorkflow {
  id: string;
  organizationId: string;
  workspaceId: string;
  name: string;
  trigger: string;
  status: AutomationWorkflowStatus;
  config: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export async function listAutomationWorkflows(): Promise<AutomationWorkflow[]> {
  const me = await getCurrentUser();
  if (!me.workspaceId) return [];
  const result = await apiRequest<{ items: AutomationWorkflow[] }>(
    `/automation/workflows?workspaceId=${encodeURIComponent(me.workspaceId)}&limit=100`,
  );
  return result.items;
}

export async function createAutomationWorkflow(input: { name: string; trigger: string }): Promise<AutomationWorkflow> {
  const me = await getCurrentUser();
  if (!me.organizationId || !me.workspaceId) {
    throw new ApiError(400, 'Your account is not attached to an organization workspace yet.');
  }
  return apiRequest<AutomationWorkflow>('/automation/workflows', {
    method: 'POST',
    body: JSON.stringify({
      organizationId: me.organizationId,
      workspaceId: me.workspaceId,
      ...input,
    }),
  });
}

export function updateAutomationWorkflow(
  id: string,
  input: Partial<{ name: string; trigger: string; status: AutomationWorkflowStatus }>,
): Promise<AutomationWorkflow> {
  return apiRequest<AutomationWorkflow>(`/automation/workflows/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deleteAutomationWorkflow(id: string): Promise<{ deleted: boolean }> {
  return apiRequest(`/automation/workflows/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// ---------------------------------------------------------------------------
// Credits
// ---------------------------------------------------------------------------

export interface CreditWallet {
  id: string;
  organizationId: string;
  workspaceId: string;
  /** null = unlimited (Enterprise plan). */
  balance: number | null;
  cycleStartAt: string | null;
  cycleEndAt: string | null;
}

export interface CreditTransaction {
  id: string;
  userId: string | null;
  amount: number;
  reason: string;
  relatedEntityId: string | null;
  balanceAfter: number | null;
  createdAt: string;
}

export function getMyCreditWallet(): Promise<CreditWallet> {
  return apiRequest<CreditWallet>('/credits/wallet');
}

export interface CreditUsageSummary {
  days: number;
  /** Credits spent in the period, after refunds for failed runs. */
  creditsUsed: number;
  /** Spend per kind of generation, e.g. reason 'generation.image'. */
  byReason: { reason: string; credits: number; count: number }[];
}

/** What voice and video cost, from the same tables the server charges with. */
export interface CreditRates {
  voice: { perMinute: Record<string, number>; wordsPerMinute: number };
  video: { per10Seconds: Record<string, number> };
  /** A Scene Builder video; a typed narration is charged as voice on top. */
  sceneVideo: { perVideo: number };
  /** What a new workspace gets once, at signup. */
  trial: { credits: number };
}

export function getCreditRates(): Promise<CreditRates> {
  return apiRequest<CreditRates>('/credits/rates');
}

/** Pays for a Scene Builder video the browser has just made, before it is shown. 402 = not enough credits. */
export function chargeSceneVideo(projectId?: string | null): Promise<{ creditsCharged: number }> {
  return apiRequest<{ creditsCharged: number }>('/video/scene-builder/charge', {
    method: 'POST',
    body: JSON.stringify(projectId ? { projectId } : {}),
  });
}

export function getMyCreditUsage(days = 30): Promise<CreditUsageSummary> {
  return apiRequest<CreditUsageSummary>(`/credits/usage?days=${days}`);
}

export async function listMyCreditTransactions(input: { page?: number; limit?: number } = {}): Promise<{
  items: CreditTransaction[];
  meta: { totalItems: number; itemCount: number; itemsPerPage: number; totalPages: number; currentPage: number };
}> {
  const params = new URLSearchParams();
  params.set('page', String(input.page ?? 1));
  params.set('limit', String(input.limit ?? 20));
  return apiRequest(`/credits/transactions?${params.toString()}`);
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

export type NotificationType = 'info' | 'warning' | 'success' | 'error';

export interface AppNotification {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: NotificationType;
  readAt: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

/** GET /notifications is already scoped server-side to the current user
 * (NotificationsController#findAll calls findByUser), so no userId param
 * is needed here. */
export async function listMyNotifications(input: { page?: number; limit?: number } = {}): Promise<{
  items: AppNotification[];
  meta: { totalItems: number; itemCount: number; itemsPerPage: number; totalPages: number; currentPage: number };
}> {
  const params = new URLSearchParams();
  params.set('page', String(input.page ?? 1));
  params.set('limit', String(input.limit ?? 20));
  return apiRequest(`/notifications?${params.toString()}`);
}

export function markNotificationRead(id: string): Promise<AppNotification> {
  return apiRequest<AppNotification>(`/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' });
}

// ---------------------------------------------------------------------------
// User profile
// ---------------------------------------------------------------------------

export async function updateMyProfile(input: {
  firstName?: string;
  lastName?: string;
  avatarUrl?: string;
}): Promise<AuthUser> {
  const me = await getCurrentUser();
  // PATCH /users/:id returns a bare UserResponseDto (no organizationId/
  // workspaceId - those are only resolved specially by GET /users/me), so
  // re-fetch the full tenant-aware profile after the update rather than
  // trusting this response's shape to match AuthUser.
  await apiRequest(`/users/${encodeURIComponent(me.id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
  return getCurrentUser();
}

/** Completes a password reset using the token from the emailed link. */
export function confirmPasswordReset(token: string, newPassword: string): Promise<{ reset: boolean }> {
  return rawRequest<{ reset: boolean }>('/auth/reset-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, newPassword }),
  });
}

/** Confirms an email address using the token from the emailed link. */
export function confirmEmailVerification(token: string): Promise<{ verified: boolean }> {
  return rawRequest<{ verified: boolean }>('/auth/verify-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });
}

/** Reuses the existing forgot-password email flow as the self-service
 * "change my password" action - there is no separate authenticated
 * change-password endpoint, and this one already works end to end. */
/**
 * Changes the signed-in account's password (the current one is asked again). Every other session is signed out; this
 * browser carries on with the fresh tokens the server returns. The session is renewed first through a normal request,
 * then the change is sent without apiRequest's renew-and-retry: a mistyped current password also answers 401.
 */
export async function changeMyPassword(currentPassword: string, newPassword: string): Promise<void> {
  await getCurrentUser();
  const tokens = readTokens();
  const result = await rawRequest<{ accessToken: string; refreshToken: string }>('/auth/change-password', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(tokens?.accessToken ? { Authorization: `Bearer ${tokens.accessToken}` } : {}),
    },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  writeTokens({ accessToken: result.accessToken, refreshToken: result.refreshToken });
}

export function requestMyPasswordReset(email: string): Promise<{ sent: boolean }> {
  return rawRequest<{ sent: boolean }>('/auth/forgot-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
}

// ---------------------------------------------------------------------------
// AI text generation (generic - used for e.g. "improve with AI" buttons on
// any freeform text field, not just AI Studio's own wizard).
// ---------------------------------------------------------------------------

export interface TextGenerationResult {
  text: string;
  provider: string;
  model: string;
}

export async function generateText(input: {
  prompt: string;
  systemPrompt?: string;
  /** e.g. 'hindi' | 'punjabi' | 'english' - Indian languages are written by Sarvam. */
  language?: string;
  /** 0-2; lower keeps a rewrite closer to the original (the server default is 0.7). */
  temperature?: number;
}): Promise<TextGenerationResult> {
  return apiRequest<TextGenerationResult>('/ai/generate', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** The post composer's Write / Improve with AI (free). With a Gallery image attached, the AI looks at the picture and
 * writes the post and hashtags from what it shows; a video is not watched, so its prompt is used. */
export async function writePostText(input: {
  platform: 'linkedin' | 'facebook' | 'instagram';
  /** What is in the text box: a post to improve, or a short note to follow. */
  draft?: string;
  /** What the picture or video was made from. */
  topic?: string;
  mediaAssetId?: string;
}): Promise<{ text: string; readPicture: boolean }> {
  return apiRequest<{ text: string; readPicture: boolean }>('/ai/post-text', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export interface ProviderStatus {
  name: string;
  available: boolean;
}

/** Whether each AI text provider (openai/gemini/claude/openrouter/sarvam)
 * has an API key configured on the backend - read-only, there's no
 * per-workspace "connect" action for these (they're server-side keys). */
export async function getAiProviderStatuses(): Promise<ProviderStatus[]> {
  const { statuses } = await apiRequest<{ statuses: ProviderStatus[] }>('/ai/providers/status');
  return statuses;
}

// ---------------------------------------------------------------------------
// Image Studio
// ---------------------------------------------------------------------------

export const IMAGE_PROVIDERS = ['openai', 'stability', 'flux'] as const;
export type ImageProvider = (typeof IMAGE_PROVIDERS)[number];

export type ImageAspectRatio = '1:1' | '4:5' | '16:9' | '9:16' | '2:3';
export type ImageQuality = 'draft' | 'standard' | 'high';

export interface ImageGenerationResult {
  provider: string;
  model: string;
  status: 'completed' | 'processing';
  images: string[];
  jobId?: string;
  /** Credits taken for this request (0 for a cache hit). */
  creditsUsed?: number;
}

export async function generateImage(input: {
  prompt: string;
  provider: ImageProvider;
  model?: string;
  size?: string;
  aspectRatio?: ImageAspectRatio;
  quality?: ImageQuality;
  count?: number;
  /** false = preview only: images come back inline and nothing is stored in the gallery. */
  saveToGallery?: boolean;
  /** Gallery pictures to start from (kept as they are; the prompt says what to change). */
  startingPictureIds?: string[];
}): Promise<ImageGenerationResult> {
  return apiRequest<ImageGenerationResult>('/image/generate', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export interface ImageProviderOption {
  id: ImageProvider;
  label: string;
  note: string;
  /** False when this server has no API key for the vendor. */
  configured: boolean;
  recommended: boolean;
  qualities: { id: ImageQuality; label: string; credits: number }[];
  /** Whether an image can start from Gallery pictures: how many, and the extra credits per picture per image. */
  startingPictures: { max: number; credits: number } | null;
}

/** The vendors Image Studio offers, whether each is configured, and the credits per quality tier. */
export function getImageOptions(): Promise<{ providers: ImageProviderOption[] }> {
  return apiRequest<{ providers: ImageProviderOption[] }>('/image/options');
}

// ---------------------------------------------------------------------------
// Voice Studio
// ---------------------------------------------------------------------------

// "edge" (Microsoft Edge TTS) needs no account/key/billing, so it's the
// backend's default (VOICE_PROVIDER=edge) and listed first here.
export const VOICE_PROVIDERS = ['edge', 'elevenlabs', 'cartesia', 'azure', 'piper', 'sarvam'] as const;
export type VoiceProvider = (typeof VOICE_PROVIDERS)[number];

export interface VoiceGenerationResult {
  /** Blob object URL - call URL.revokeObjectURL(audioUrl) once playback is done with it. */
  audioUrl: string;
  mimeType: string;
}

/** POST /voice/generate now returns raw audio/mpeg bytes on success (not the JSON envelope), so playback needs no base64 decoding. */
export async function generateSpeech(input: {
  text: string;
  provider?: VoiceProvider;
  voiceId?: string;
  model?: string;
  /** BCP-47 code (e.g. "hi-IN") - only used by multi-language providers (currently Sarvam). */
  languageCode?: string;
}): Promise<VoiceGenerationResult> {
  const blob = await apiRequestBlob('/voice/generate', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return { audioUrl: URL.createObjectURL(blob), mimeType: blob.type || 'audio/mpeg' };
}

/** Whether each voice provider is configured/reachable - read-only status,
 * same shape as getAiProviderStatuses. */
export async function getVoiceProviderStatuses(): Promise<ProviderStatus[]> {
  const { statuses } = await apiRequest<{ statuses: ProviderStatus[] }>('/voice/providers/status');
  return statuses;
}

// ---------------------------------------------------------------------------
// Video Studio
// ---------------------------------------------------------------------------

// "mock" is a free, no-key local-dev provider - the backend only honors it
// outside production (see VideoProviderFactory).
export const VIDEO_PROVIDERS = ['veo', 'runway', 'kling', 'pika', 'luma', 'mock'] as const;
export type VideoProvider = (typeof VIDEO_PROVIDERS)[number];
export type VideoJobStatus = 'queued' | 'processing' | 'completed' | 'failed';

export interface VideoGenerationResult {
  provider: string;
  model: string;
  jobId: string;
  status: VideoJobStatus;
  videoUrl?: string;
  /** Signature of the request - hand it back when polling so the clip is saved for reuse. */
  cacheKey?: string;
  /** True when an earlier clip for the same prompt was reused (nothing charged). */
  cached?: boolean;
  /** True when the server already saved the finished clip to the Gallery - don't upload it again. */
  savedToGallery?: boolean;
  /** That Gallery item, so the clip can be posted without uploading it again. */
  mediaAssetId?: string;
}

export async function generateVideo(input: {
  prompt: string;
  provider: VideoProvider;
  model?: string;
  imageUrl?: string;
  durationSeconds?: number;
  aspectRatio?: '16:9' | '9:16';
  /** Render a new version instead of reusing the saved clip. */
  fresh?: boolean;
}): Promise<VideoGenerationResult> {
  return apiRequest<VideoGenerationResult>('/video/generate', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function getVideoJobStatus(
  provider: string,
  jobId: string,
  cacheKey?: string,
): Promise<VideoGenerationResult> {
  const keyParam = cacheKey ? `&cacheKey=${encodeURIComponent(cacheKey)}` : '';
  // The job id goes in the query: Veo ids contain slashes, and an encoded slash in the path never reaches the API
  // on the live server (Apache served the website's page instead, so the wait never ended).
  return apiRequest<VideoGenerationResult>(
    `/video/jobs/status?provider=${encodeURIComponent(provider)}&jobId=${encodeURIComponent(jobId)}${keyParam}`,
    { method: 'GET' },
  );
}

/** Polls a submitted video job until it completes/fails or the timeout elapses. */
export async function pollVideoJob(
  provider: string,
  jobId: string,
  options?: {
    intervalMs?: number;
    timeoutMs?: number;
    cacheKey?: string;
    onUpdate?: (result: VideoGenerationResult) => void;
  },
): Promise<VideoGenerationResult> {
  const intervalMs = options?.intervalMs ?? 3000;
  const timeoutMs = options?.timeoutMs ?? 180_000;
  const startedAt = Date.now();

  // The job is already running (and charged) vendor-side, so one dropped request - the API restarting
  // during a deploy, a flaky connection - must not abandon it. Give up only after several in a row.
  let failedPolls = 0;
  for (;;) {
    let status: VideoGenerationResult | null = null;
    try {
      status = await getVideoJobStatus(provider, jobId, options?.cacheKey);
      failedPolls = 0;
    } catch (err) {
      const transient = !(err instanceof ApiError) || err.status >= 502;
      if (!transient || ++failedPolls >= 5) throw err;
    }
    if (status) {
      options?.onUpdate?.(status);
      if (status.status === 'completed' || status.status === 'failed') {
        return status;
      }
    }
    if (Date.now() - startedAt > timeoutMs) {
      throw new ApiError(408, 'Video generation timed out while waiting for the provider.');
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

// ---------------------------------------------------------------------------
// Character Studio - upload a portrait photo, type a script, get back a
// lip-synced talking-avatar video (D-ID). Same async job/poll shape as Video
// Studio, since every avatar provider takes seconds-to-minutes to render.
// ---------------------------------------------------------------------------

export const CHARACTER_PROVIDERS = ['did', 'sadtalker', 'wav2lip'] as const;
export type CharacterProvider = (typeof CHARACTER_PROVIDERS)[number];
export type CharacterJobStatus = 'queued' | 'processing' | 'completed' | 'failed';

export interface CharacterGenerationResult {
  provider: string;
  jobId: string;
  status: CharacterJobStatus;
  videoUrl?: string;
  /** Populated on status 'failed' - e.g. "Face not detected!" for a cartoon avatar. */
  errorMessage?: string;
}

export type AvatarCategory = 'business' | 'marketing' | 'education' | 'custom';
export type AvatarGender = 'female' | 'male' | 'non_binary' | 'unknown';
export type AvatarAgeGroup = 'young_adult' | 'adult' | 'middle_aged' | 'senior' | 'unknown';

export interface Avatar {
  id: string;
  organizationId: string;
  workspaceId: string;
  userId: string;
  name: string;
  slug: string;
  description: string | null;
  imageUrl: string;
  thumbnailUrl: string | null;
  category: AvatarCategory;
  gender: AvatarGender;
  language: string | null;
  tags: string[];
  voiceId: string | null;
  emotionDefault: string | null;
  ageGroup: AvatarAgeGroup;
  isFavorite: boolean;
  isPublic: boolean;
  isArchived: boolean;
  qualityScore: number | null;
  provider: string;
  providerAvatarId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface AvatarListResult {
  items: Avatar[];
  meta: {
    totalItems: number;
    itemCount: number;
    itemsPerPage: number;
    totalPages: number;
    currentPage: number;
  };
}

export interface CreateAvatarInput {
  name: string;
  description?: string;
  imageUrl: string;
  thumbnailUrl?: string;
  category?: AvatarCategory;
  gender?: AvatarGender;
  language?: string;
  tags?: string[];
  voiceId?: string;
  emotionDefault?: string;
  ageGroup?: AvatarAgeGroup;
  provider?: string;
  qualityScore?: number;
  metadata?: Record<string, unknown>;
}

/** Uploads the source photo so the (external, third-party) avatar provider
 * has a public URL it can fetch - same reasoning as uploadVideoBlob() above
 * for Meta's Graph API. */
async function uploadImageFile(file: File): Promise<StoredFile> {
  const formData = new FormData();
  formData.append('file', file, file.name);
  return apiRequest<StoredFile>('/storage/upload', { method: 'POST', body: formData });
}

export function listAvatars(input: {
  search?: string;
  category?: AvatarCategory | 'all';
  filter?: 'all' | 'favorites' | 'recently_used' | 'recently_created';
  sortBy?: 'newest' | 'oldest' | 'name';
  page?: number;
  limit?: number;
} = {}): Promise<AvatarListResult> {
  const params = new URLSearchParams();
  params.set('page', String(input.page ?? 1));
  params.set('limit', String(input.limit ?? 24));
  if (input.search) params.set('search', input.search);
  if (input.category && input.category !== 'all') params.set('category', input.category);
  if (input.filter && input.filter !== 'all') params.set('filter', input.filter);
  if (input.sortBy) params.set('sortBy', input.sortBy);
  return apiRequest<AvatarListResult>(`/avatars?${params.toString()}`);
}

export async function createAvatar(input: CreateAvatarInput): Promise<Avatar> {
  const user = await getCurrentUser();
  if (!user.organizationId || !user.workspaceId) {
    throw new ApiError(400, 'Your account is not attached to an organization workspace yet.');
  }
  return apiRequest<Avatar>('/avatars', {
    method: 'POST',
    body: JSON.stringify({
      organizationId: user.organizationId,
      workspaceId: user.workspaceId,
      ...input,
    }),
  });
}

export async function createAvatarFromFile(file: File, input: Omit<CreateAvatarInput, 'imageUrl'>): Promise<Avatar> {
  const stored = await uploadImageFile(file);
  return createAvatar({ ...input, imageUrl: stored.url, thumbnailUrl: stored.url });
}

export function updateAvatar(id: string, input: Partial<CreateAvatarInput>): Promise<Avatar> {
  return apiRequest<Avatar>(`/avatars/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deleteAvatar(id: string): Promise<{ deleted: boolean }> {
  return apiRequest(`/avatars/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function duplicateAvatar(id: string): Promise<Avatar> {
  return apiRequest<Avatar>(`/avatars/${encodeURIComponent(id)}/duplicate`, { method: 'POST' });
}

export function favoriteAvatar(id: string, isFavorite: boolean): Promise<Avatar> {
  return apiRequest<Avatar>(`/avatars/${encodeURIComponent(id)}/${isFavorite ? 'favorite' : 'unfavorite'}`, {
    method: 'POST',
  });
}

export function recordAvatarUsage(id: string): Promise<{ used: boolean }> {
  return apiRequest(`/avatars/${encodeURIComponent(id)}/use`, { method: 'POST', body: JSON.stringify({}) });
}

export async function generateCharacterVideo(input: {
  sourceImage: File;
  script: string;
  provider: CharacterProvider;
  voiceId?: string;
}): Promise<CharacterGenerationResult> {
  const { url } = await uploadImageFile(input.sourceImage);
  return apiRequest<CharacterGenerationResult>('/character/generate', {
    method: 'POST',
    body: JSON.stringify({
      sourceImageUrl: url,
      script: input.script,
      provider: input.provider,
      voiceId: input.voiceId,
    }),
  });
}

export function generateCharacterVideoFromUrl(input: {
  sourceImageUrl: string;
  script: string;
  provider: CharacterProvider;
  voiceId?: string;
}): Promise<CharacterGenerationResult> {
  return apiRequest<CharacterGenerationResult>('/character/generate', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function getCharacterJobStatus(
  provider: string,
  jobId: string,
): Promise<CharacterGenerationResult> {
  return apiRequest<CharacterGenerationResult>(
    `/character/jobs/${encodeURIComponent(jobId)}?provider=${encodeURIComponent(provider)}`,
    { method: 'GET' },
  );
}

/** Polls a submitted character video job until it completes/fails or the
 * timeout elapses - avatar rendering is typically slower than plain video
 * generation, hence the longer default timeout. */
export async function pollCharacterJob(
  provider: string,
  jobId: string,
  options?: { intervalMs?: number; timeoutMs?: number; onUpdate?: (result: CharacterGenerationResult) => void },
): Promise<CharacterGenerationResult> {
  const intervalMs = options?.intervalMs ?? 4000;
  const timeoutMs = options?.timeoutMs ?? 300_000;
  const startedAt = Date.now();

  for (;;) {
    let status: CharacterGenerationResult | null = null;
    try {
      status = await getCharacterJobStatus(provider, jobId);
    } catch (err) {
      // A real error response (job not found, auth failure, etc.) should
      // abort immediately. A raw network failure - e.g. the dev API server
      // hot-reloading mid-poll - is transient for a job that's otherwise
      // still rendering fine server-side, so just skip this tick and retry
      // rather than failing the whole generation on one dropped request.
      if (err instanceof ApiError) throw err;
    }
    if (status) {
      options?.onUpdate?.(status);
      if (status.status === 'completed' || status.status === 'failed') {
        return status;
      }
    }
    if (Date.now() - startedAt > timeoutMs) {
      throw new ApiError(408, 'Character video generation timed out while waiting for the provider.');
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

// ---------------------------------------------------------------------------
// Social connections (Meta: Facebook/Instagram) + scheduled publishing
// ---------------------------------------------------------------------------

export type SocialPlatform = 'facebook' | 'instagram' | 'linkedin' | 'youtube';

export interface SocialConnectionStatus {
  connected: boolean;
  label?: string;
  /** LinkedIn sign-ins last 60 days: when this one stops working (ISO), and whether it already has. */
  expiresAt?: string;
  expired?: boolean;
}

/** Per-platform connection status for the current workspace - the backend
 * returns all connected platforms (Meta + LinkedIn + YouTube) from a single
 * shared IntegrationsService.getConnectionStatus() call, so any of the three
 * /status routes returns the same combined object. */
export function getSocialConnectionStatus(): Promise<Record<SocialPlatform, SocialConnectionStatus>> {
  return apiRequest('/integrations/meta/status');
}

/** Removes this workspace's saved connection and stored tokens for one publishing platform. */
export function disconnectSocialPlatform(platform: SocialPlatform): Promise<{ disconnected: boolean }> {
  return apiRequest(`/integrations/connections/${encodeURIComponent(platform)}`, { method: 'DELETE' });
}

/** Resolves the Facebook/Instagram OAuth "connect" URL - navigate the
 * top-level window to it (not fetch) so Meta's login dialog can render. */
export async function getMetaConnectUrl(): Promise<string> {
  const result = await apiRequest<{ url: string }>('/integrations/meta/connect');
  return result.url;
}

/** Resolves the LinkedIn OAuth "connect" URL (posts as the connected member -
 * see LinkedInConnectService for why Company Page posting isn't v1). */
export async function getLinkedInConnectUrl(): Promise<string> {
  const result = await apiRequest<{ url: string }>('/integrations/linkedin/connect');
  return result.url;
}

/** Resolves the YouTube (Google) OAuth "connect" URL. `returnTo` is the screen Google sends the browser back to
 * (default Integrations). */
export async function getYouTubeConnectUrl(returnTo?: 'youtube-posts'): Promise<string> {
  const query = returnTo ? `?returnTo=${returnTo}` : '';
  const result = await apiRequest<{ url: string }>(`/integrations/youtube/connect${query}`);
  return result.url;
}

export interface YouTubeConnectionCheck {
  connected: boolean;
  /** Google still accepts the stored sign-in. */
  working?: boolean;
  channelTitle?: string;
  /** Why it does not work, ready to show. */
  problem?: string;
}

/** Asks Google whether the workspace's YouTube sign-in still works (nothing is posted). */
export function checkYouTubeConnection(): Promise<YouTubeConnectionCheck> {
  return apiRequest<YouTubeConnectionCheck>('/integrations/youtube/check');
}

interface StoredFile {
  key: string;
  url: string;
}

/** Uploads a video Blob to the backend's configured storage (local disk in
 * dev, S3/MinIO in production) and returns its publicly-reachable URL - this
 * is the URL Meta's Graph API actually fetches the video from when
 * publishing, so it must NOT be a blob:/object URL. */
async function uploadVideoBlob(blob: Blob, filename: string): Promise<StoredFile> {
  const formData = new FormData();
  formData.append('file', blob, filename);
  return apiRequest<StoredFile>('/storage/upload', { method: 'POST', body: formData });
}

export interface PublishingJob {
  id: string;
  contentId: string | null;
  platform: string;
  status: 'scheduled' | 'published' | 'failed';
  scheduledAt: string | null;
  publishedAt: string | null;
  externalPostId: string | null;
  permalink: string | null;
  /** Why the post failed, in the platform's own words (posts that failed before 2026-10-23 may have none). */
  errorMessage?: string | null;
}

/** Uploads the finished video, wraps it in a Content record, then schedules
 * a PublishingJob for it - the backend's social-publish worker actually
 * posts to Meta when scheduledAt arrives (see SocialPublishProcessor). */
export async function schedulePost(input: {
  organizationId: string;
  workspaceId: string;
  videoBlob: Blob;
  caption: string;
  platform: SocialPlatform;
  scheduledAt: string;
}): Promise<PublishingJob> {
  const uploaded = await uploadVideoBlob(input.videoBlob, `lumora-video-${Date.now()}.mp4`);
  const { url } = uploaded;

  const content = await apiRequest<{ id: string }>('/content', {
    method: 'POST',
    body: JSON.stringify({
      organizationId: input.organizationId,
      workspaceId: input.workspaceId,
      title: input.caption.slice(0, 100) || 'Lumora video',
      body: input.caption,
      type: 'video',
      aiGenerated: true,
      metadata: { videoUrl: url, caption: input.caption },
    }),
  });

  return apiRequest<PublishingJob>('/publishing/jobs', {
    method: 'POST',
    body: JSON.stringify({
      organizationId: input.organizationId,
      workspaceId: input.workspaceId,
      contentId: content.id,
      platform: input.platform,
      scheduledAt: input.scheduledAt,
    }),
  });
}

export async function listScheduledPosts(): Promise<PublishingJob[]> {
  const result = await apiRequest<{ items: PublishingJob[] }>('/publishing/jobs?limit=50');
  return result.items;
}

/** Exact counts of the workspace's posts, unlike listScheduledPosts which only returns the newest 50. */
export function getPublishingSummary(): Promise<{ scheduled: number; published: number; failed: number }> {
  return apiRequest('/publishing/jobs/summary');
}

/** Change the title, text (with hashtags) or time of a post that has not been published yet. */
export function editScheduledPost(
  id: string,
  changes: { title?: string; caption?: string; scheduledAt?: string },
): Promise<PublishingJob> {
  return apiRequest<PublishingJob>(`/publishing/jobs/${encodeURIComponent(id)}/post`, {
    method: 'PATCH',
    body: JSON.stringify(changes),
  });
}

export function cancelScheduledPost(id: string): Promise<{ deleted: boolean }> {
  return apiRequest(`/publishing/jobs/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export interface ContentItem {
  id: string;
  title: string;
  body: string;
  type: string;
  projectId?: string | null;
  createdAt?: string;
  /** Posts from the composer also carry the Gallery item they attach (mediaAssetId + imageUrl or videoUrl). */
  metadata: { videoUrl?: string; imageUrl?: string; caption?: string; mediaAssetId?: string } | null;
}

/** Backs the real Content Calendar view - joined client-side with
 * listScheduledPosts() via PublishingJob.contentId, since the jobs endpoint
 * only returns the id (no embedded title/caption/videoUrl). */
export async function listContent(): Promise<ContentItem[]> {
  const result = await apiRequest<{ items: ContentItem[] }>('/content?limit=50');
  return result.items;
}

/** Content items saved to one project, newest first. */
export async function listProjectContent(projectId: string): Promise<ContentItem[]> {
  const result = await apiRequest<{ items: ContentItem[] }>(
    `/content?limit=50&sortBy=createdAt&sortOrder=DESC&projectId=${encodeURIComponent(projectId)}`,
  );
  return result.items;
}

/** Saves AI Studio output as a real Content record (optionally inside a
 * project) without scheduling it anywhere. */
export async function saveGeneratedContent(input: {
  title: string;
  body: string;
  contentType: string;
  aiProvider?: string;
  projectId?: string;
}): Promise<ContentItem> {
  const user = await getCurrentUser();
  if (!user.organizationId || !user.workspaceId) {
    throw new ApiError(400, 'Your account is not attached to an organization workspace yet.');
  }
  return apiRequest<ContentItem>('/content', {
    method: 'POST',
    body: JSON.stringify({
      organizationId: user.organizationId,
      workspaceId: user.workspaceId,
      projectId: input.projectId,
      title: input.title.slice(0, 255) || 'AI Studio content',
      body: input.body,
      type: 'text',
      aiGenerated: true,
      aiProvider: input.aiProvider,
      metadata: { source: 'ai-studio', contentType: input.contentType },
    }),
  });
}

/** AI Studio format id -> the platform tag stored on the publishing job. A
 * format only implies a platform when it is platform-specific (a reel is an
 * Instagram-style format); everything else is tagged "other" and the user
 * decides where it goes when they publish. */
const CONTENT_TYPE_TO_PLATFORM: Record<string, string> = {
  reel: 'instagram',
  whatsapp: 'whatsapp',
  ad_copy: 'ad',
  blog_article: 'blog',
  newsletter: 'newsletter',
};

/** AI Studio's "Schedule to Calendar" - persists the generated text as real
 * Content, then a PublishingJob so it shows up in the real Content Calendar.
 * Deliberately created WITHOUT scheduledAt: SocialPublishEventsListener only
 * enqueues an auto-publish attempt when scheduledAt is set, and doing that
 * here would make this button silently go live on LinkedIn the moment a user
 * clicks "Schedule to Calendar" with no actual scheduling step in between.
 * The publish pipeline itself can now handle a LinkedIn text post (see
 * SocialPublishProcessor - it reads Content.body when there's no video), but
 * turning this into a real auto-publish action is a product decision that
 * hasn't been made yet, not a technical gap. Leaving scheduledAt unset shows
 * the post as pending/needs-manual-publishing in the Calendar until it is. */
export async function scheduleGeneratedContent(input: {
  title: string;
  body: string;
  contentType: string;
  aiProvider?: string;
  projectId?: string;
}): Promise<{ content: ContentItem; job: PublishingJob }> {
  const user = await getCurrentUser();
  if (!user.organizationId || !user.workspaceId) {
    throw new ApiError(400, 'Your account is not attached to an organization workspace yet.');
  }
  const content = await saveGeneratedContent(input);
  const job = await apiRequest<PublishingJob>('/publishing/jobs', {
    method: 'POST',
    body: JSON.stringify({
      organizationId: user.organizationId,
      workspaceId: user.workspaceId,
      contentId: content.id,
      platform: CONTENT_TYPE_TO_PLATFORM[input.contentType] ?? 'other',
    }),
  });
  return { content, job };
}

// ---------------------------------------------------------------------------
// Gallery - every generated image/voice clip is auto-saved server-side
// (see ImageService/VoiceService), so this just lists them back for reuse.
// ---------------------------------------------------------------------------

export type MediaAssetType = 'image' | 'video' | 'audio' | 'document' | 'character';

export interface MediaAsset {
  id: string;
  fileName: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
  type: MediaAssetType;
  prompt: string | null;
  provider: string | null;
  model: string | null;
  voiceId: string | null;
  createdAt: string;
}

export async function listMyGallery(type?: MediaAssetType, limit = 40): Promise<MediaAsset[]> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (type) params.set('type', type);
  const result = await apiRequest<{ items: MediaAsset[] }>(`/media/my?${params.toString()}`);
  return result.items;
}

/** Same endpoint as listMyGallery, but keeps the pagination meta instead of
 * dropping it - callers that just need a total count (e.g. a "Generations"
 * stat) can read meta.totalItems without pulling every item. Covers every
 * studio's generated output (Image/Voice/Video/Character) plus direct
 * uploads - Character Studio's talking-avatar clips have their own
 * 'character' type, distinct from 'video'. */
export async function getMyGalleryPage(
  input: { type?: MediaAssetType; page?: number; limit?: number } = {},
): Promise<{
  items: MediaAsset[];
  meta: { totalItems: number; itemCount: number; itemsPerPage: number; totalPages: number; currentPage: number };
}> {
  const params = new URLSearchParams();
  params.set('page', String(input.page ?? 1));
  params.set('limit', String(input.limit ?? 20));
  if (input.type) params.set('type', input.type);
  return apiRequest(`/media/my?${params.toString()}`);
}

/** A gallery card: the item, who made it, and whether the viewer may rename or delete it. */
export interface LibraryItem extends MediaAsset {
  createdBy: string | null;
  createdByName: string | null;
  canManage: boolean;
}

/** The gallery manager: your own items or the whole team's, searchable. generatedOnly gives the creation history. */
export async function listLibrary(
  input: {
    scope?: 'mine' | 'team';
    type?: MediaAssetType;
    search?: string;
    generatedOnly?: boolean;
    page?: number;
    limit?: number;
  } = {},
): Promise<{
  items: LibraryItem[];
  meta: { totalItems: number; itemCount: number; itemsPerPage: number; totalPages: number; currentPage: number };
}> {
  const params = new URLSearchParams();
  params.set('page', String(input.page ?? 1));
  params.set('limit', String(input.limit ?? 24));
  params.set('scope', input.scope ?? 'mine');
  if (input.type) params.set('type', input.type);
  if (input.search?.trim()) params.set('search', input.search.trim());
  if (input.generatedOnly) params.set('generatedOnly', 'true');
  return apiRequest(`/media/library?${params.toString()}`);
}

export function renameMediaAsset(id: string, fileName: string): Promise<MediaAsset> {
  return apiRequest(`/media/${encodeURIComponent(id)}/rename`, {
    method: 'PATCH',
    body: JSON.stringify({ fileName }),
  });
}

export function deleteMediaAsset(id: string): Promise<{ deleted: boolean }> {
  return apiRequest(`/media/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export interface GalleryUsage {
  count: number;
  max: number;
}

/** The current user's combined image+video count against the shared
 * MAX_GALLERY_MEDIA_PER_USER cap (audio/documents don't count toward it). */
export function getGalleryUsage(): Promise<GalleryUsage> {
  return apiRequest('/media/gallery-usage');
}

/** Uploads an image/video clip directly into the user's gallery (unlike
 * uploadImageFile/uploadVideoBlob above, which just stash a file in storage
 * for a third-party API to fetch - this one creates a real, reusable
 * MediaAsset and counts against the gallery cap). */
export async function uploadToGallery(
  file: File,
  /** What it was made from, so it shows up in the creation history and can be recreated. */
  meta?: { prompt?: string; provider?: string; model?: string },
): Promise<MediaAsset> {
  const formData = new FormData();
  formData.append('file', file, file.name);
  if (meta?.prompt) formData.append('prompt', meta.prompt);
  if (meta?.provider) formData.append('provider', meta.provider);
  if (meta?.model) formData.append('model', meta.model);
  return apiRequest<MediaAsset>('/media/upload', { method: 'POST', body: formData });
}

export type TranscribeLanguage = 'auto' | 'hi-IN' | 'pa-IN' | 'en-IN';

/** Voice typing: turns a short recording (Hindi, Punjabi, English) into prompt text. */
export async function transcribeAudio(
  audio: Blob,
  language: TranscribeLanguage = 'auto',
): Promise<{ text: string; language: string }> {
  const formData = new FormData();
  formData.append('file', audio, 'speech.webm');
  formData.append('language', language);
  return apiRequest<{ text: string; language: string }>('/ai/transcribe', { method: 'POST', body: formData });
}

// ---------------------------------------------------------------------------
// Video templates - save a finished video for reuse, privately or with your
// whole team/workspace.
// ---------------------------------------------------------------------------

export type VideoTemplateVisibility = 'private' | 'team';

export interface VideoTemplate {
  id: string;
  title: string;
  videoUrl: string;
  thumbnailUrl: string | null;
  aspectRatio: string;
  durationSeconds: number | null;
  visibility: VideoTemplateVisibility;
  createdBy: string | null;
  createdAt: string;
}

export async function saveVideoTemplate(input: {
  organizationId: string;
  workspaceId: string;
  title: string;
  videoBlob: Blob;
  aspectRatio: string;
  visibility: VideoTemplateVisibility;
}): Promise<VideoTemplate> {
  const uploaded = await uploadVideoBlob(input.videoBlob, `lumora-template-${Date.now()}.mp4`);
  return apiRequest<VideoTemplate>('/video-templates', {
    method: 'POST',
    body: JSON.stringify({
      organizationId: input.organizationId,
      workspaceId: input.workspaceId,
      title: input.title,
      videoUrl: uploaded.url,
      storageKey: uploaded.key,
      aspectRatio: input.aspectRatio,
      visibility: input.visibility,
    }),
  });
}

export async function listVideoTemplates(): Promise<VideoTemplate[]> {
  const result = await apiRequest<{ items: VideoTemplate[] }>('/video-templates');
  return result.items;
}

export function deleteVideoTemplate(id: string): Promise<{ deleted: boolean }> {
  return apiRequest(`/video-templates/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// ---------------------------------------------------------------------------
// Video projects - the Scene Builder's persisted, resumable draft state.
// Auto-saved as the person edits (see updateVideoProject), so "Continue
// editing" and a past-projects list are backed by real data instead of
// vanishing on refresh.
// ---------------------------------------------------------------------------

export type VideoProjectSource = 'prompt' | 'upload' | 'templates' | 'scenes';
export type VideoProjectStatus = 'draft' | 'ready';

export interface VideoProjectScene {
  id: string;
  visualUrl: string;
  visualType: 'video' | 'image';
  durationSeconds: number;
  focalXPct: number;
  focalYPct: number;
  filter: string;
  motion: string;
  /** Optional - absent on drafts saved before "Fit" (letterbox) existed. */
  fit?: string;
}

export interface VideoProject {
  id: string;
  organizationId: string;
  workspaceId: string;
  title: string;
  source: VideoProjectSource;
  status: VideoProjectStatus;
  scenes: VideoProjectScene[];
  aspectRatio: string;
  transition: string;
  narrationText: string | null;
  narrationVoiceId: string | null;
  narrationGender: string | null;
  narrationLanguage: string | null;
  /** One of your own voice recordings (custom voice id) used as the narration; it may since have been deleted. */
  narrationRecordingId: string | null;
  finalAssetId: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export function createVideoProject(input: {
  organizationId: string;
  workspaceId: string;
  title?: string;
  scenes?: VideoProjectScene[];
  aspectRatio?: string;
  transition?: string;
}): Promise<VideoProject> {
  return apiRequest<VideoProject>('/video-projects', {
    method: 'POST',
    body: JSON.stringify({ source: 'scenes', ...input }),
  });
}

/** items[0] is "Continue editing" if it's still a draft; the rest populate
 * a past-projects list - both views come from this one call. */
export async function listMyVideoProjects(limit = 20): Promise<VideoProject[]> {
  const params = new URLSearchParams({ limit: String(limit) });
  const result = await apiRequest<{ items: VideoProject[] }>(`/video-projects?${params.toString()}`);
  return result.items;
}

export function getVideoProject(id: string): Promise<VideoProject> {
  return apiRequest<VideoProject>(`/video-projects/${encodeURIComponent(id)}`);
}

/** The auto-save target - call with whatever changed (title, scenes,
 * narration settings, ...), not the whole project every time. */
export function updateVideoProject(
  id: string,
  patch: Partial<
    Pick<
      VideoProject,
      | 'title'
      | 'scenes'
      | 'aspectRatio'
      | 'transition'
      | 'narrationText'
      | 'narrationVoiceId'
      | 'narrationGender'
      | 'narrationLanguage'
      | 'narrationRecordingId'
    >
  >,
): Promise<VideoProject> {
  return apiRequest<VideoProject>(`/video-projects/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

/** Uploads the composited export to the gallery (this is what makes a
 * finished Scene Builder video show up in Recent Generations / Media
 * Library at all - previously it was download/share-only) and marks the
 * project ready, pointing at the resulting asset. */
export async function finishVideoProject(id: string, videoBlob: Blob): Promise<VideoProject> {
  const file = new File([videoBlob], `lumora-video-${Date.now()}.mp4`, { type: videoBlob.type || 'video/mp4' });
  const asset = await uploadToGallery(file);
  return apiRequest<VideoProject>(`/video-projects/${encodeURIComponent(id)}/finish`, {
    method: 'PATCH',
    body: JSON.stringify({ finalAssetId: asset.id }),
  });
}

export function deleteVideoProject(id: string): Promise<{ deleted: boolean }> {
  return apiRequest(`/video-projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// ---------------------------------------------------------------------------
// Voice templates - save a provider + voice combo for reuse (e.g. picking it
// back up in Character/Video Studio), privately or with your whole team.
// ---------------------------------------------------------------------------

export type VoiceTemplateVisibility = 'private' | 'team';

export interface VoiceTemplate {
  id: string;
  name: string;
  provider: string;
  voiceId: string;
  language: string;
  visibility: VoiceTemplateVisibility;
  createdBy: string | null;
  createdAt: string;
}

export function saveVoiceTemplate(input: {
  organizationId: string;
  workspaceId: string;
  name: string;
  provider: string;
  voiceId: string;
  language: string;
  visibility: VoiceTemplateVisibility;
}): Promise<VoiceTemplate> {
  return apiRequest<VoiceTemplate>('/voice-templates', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listVoiceTemplates(): Promise<VoiceTemplate[]> {
  const result = await apiRequest<{ items: VoiceTemplate[] }>('/voice-templates');
  return result.items;
}

export function deleteVoiceTemplate(id: string): Promise<{ deleted: boolean }> {
  return apiRequest(`/voice-templates/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// ---------------------------------------------------------------------------
// Custom voices - recorded by the user in Voice Studio, then spoken with like
// any other voice (the clone lives at the provider; `voiceId` is what
// generateSpeech takes together with `provider`).
// ---------------------------------------------------------------------------

export interface CustomVoice {
  id: string;
  name: string;
  provider: VoiceProvider;
  /** Null while the voice is only a saved recording (cloning is not set up yet). */
  voiceId: string | null;
  /** True when this voice can speak new text. */
  cloned: boolean;
  /** Where the original recording can be played. */
  sampleUrl: string | null;
  createdAt: string;
}

export async function listCustomVoices(): Promise<CustomVoice[]> {
  const result = await apiRequest<{ items: CustomVoice[] }>('/custom-voices');
  return result.items;
}

export function createCustomVoice(name: string, recording: Blob, consent: boolean): Promise<CustomVoice> {
  const formData = new FormData();
  formData.append('file', recording, 'recording.webm');
  formData.append('name', name);
  formData.append('consent', String(consent));
  return apiRequest<CustomVoice>('/custom-voices', { method: 'POST', body: formData });
}

/** Makes a saved recording speak new text (needs voice cloning to be set up on the server). */
export function activateCustomVoice(id: string): Promise<CustomVoice> {
  return apiRequest<CustomVoice>(`/custom-voices/${encodeURIComponent(id)}/activate`, { method: 'POST' });
}

export function deleteCustomVoice(id: string): Promise<{ deleted: boolean }> {
  return apiRequest(`/custom-voices/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
