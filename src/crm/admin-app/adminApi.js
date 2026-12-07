/**
 * adminApi.js - Admin JWT session helpers + API client
 *
 * All admin auth state is stored in localStorage under two keys:
 *   codex_admin_token   - raw Bearer token
 *   codex_admin_profile - JSON-encoded admin object (for synchronous restore on mount)
 *
 * mapAdminToUser() converts the backend shape { office_id, team_id } to the
 * camelCase shape { officeId, teamId } that the CRM panels expect.
 */

import { portalDb } from '../../services/portalDatabase';
import { normalizeAdminRole } from '../roleNormalization.js';

const TOKEN_KEY   = 'codex_admin_token';
// The real session token lives in an HttpOnly cookie; storage only keeps this marker.
export const COOKIE_SESSION_MARKER = 'cookie-session';
const PROFILE_KEY = 'codex_admin_profile';
const REQUEST_TIMEOUT_MS = 15000;

function withTimeout(fetchPromise, timeoutMs = REQUEST_TIMEOUT_MS) {
  let timeoutId;
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error('Request timed out. Please try again.')), timeoutMs);
  });

  return Promise.race([
    fetchPromise,
    timeoutPromise,
  ]).finally(() => clearTimeout(timeoutId));
}

// ---------------------------------------------------------------------------
// Storage helpers
// ---------------------------------------------------------------------------

export function getAdminToken() {
  try { return localStorage.getItem(TOKEN_KEY) || null; } catch { return null; }
}

function setAdminToken() {
  try { localStorage.setItem(TOKEN_KEY, COOKIE_SESSION_MARKER); } catch {}
}

function authHeaders(token = getAdminToken()) {
  return token && token !== COOKIE_SESSION_MARKER ? { Authorization: `Bearer ${token}` } : {};
}

export function clearAdminToken() {
  try { localStorage.removeItem(TOKEN_KEY); } catch {}
}

export function getStoredAdminProfile() {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function setStoredAdminProfile(admin) {
  try { localStorage.setItem(PROFILE_KEY, JSON.stringify(admin)); } catch {}
}

export function clearAdminSession() {
  clearAdminToken();
  try { localStorage.removeItem(PROFILE_KEY); } catch {}
}

// ---------------------------------------------------------------------------
// Shape conversion
// ---------------------------------------------------------------------------

/**
 * Maps the backend admin object (snake_case) to the frontend user shape
 * (camelCase) that RolePage / panels expect inside data.users.
 */
export function mapAdminToUser(admin) {
  return {
    id:          admin.id,
    name:        admin.name,
    email:       admin.email,
    role:        normalizeAdminRole(admin.role),
    officeId:    admin.office_id  ?? null,
    teamId:      admin.team_id    ?? null,
    status:      admin.status     ?? 'Active',
    isLoggedIn:  true,
    lastLoginAt: admin.last_login_at ?? null,
    capabilities: admin.capabilities || {},
    // password is never stored on the client for real admins - the JWT is the credential
    password:    null,
  };
}

// ---------------------------------------------------------------------------
// Network calls
// ---------------------------------------------------------------------------

/**
 * POST /api/admin/login
 * Stores the token + profile in localStorage on success.
 * Throws an Error with a human-readable message on failure.
 */
export async function adminLogin(email, password, requestedRole) {
  const normEmail = (email || '').toLowerCase().trim();
  const res = await fetch('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: normEmail, password, role: requestedRole }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok || !data.user || !data.token) {
    throw new Error(data.error || 'Sign in failed. Please check your credentials and try again.');
  }
  data.user.role = normalizeAdminRole(data.user.role);
  setAdminToken();
  setStoredAdminProfile(data.user);
  return data.user;
}

export async function requestSuperAdminPasswordReset() {
  return adminFetch('/api/admin/password-reset/request', {
    method: 'POST',
    body: {},
    timeoutMs: 45000,
  });
}

export async function completeSuperAdminPasswordReset(code, password) {
  return adminFetch('/api/admin/password-reset/complete', {
    method: 'POST',
    body: { code, password },
  });
}

/**
 * POST /api/admin/logout
 * Best-effort: tells the backend to clear its admin cookie pair, then wipes
 * the locally-cached token + profile no matter what (so the UI is logged
 * out even if the network call fails).
 */
export async function adminLogout() {
  const token = getAdminToken();
  try {
    if (token) {
      await fetch('/api/admin/logout', {
        method: 'POST',
        headers: authHeaders(token),
        credentials: 'same-origin',
      });
    }
  } finally {
    clearAdminSession();
  }
}

/**
 * GET /api/admin/me
 * Validates the stored token and returns a fresh admin profile.
 */
export async function fetchAdminMe() {
  if (!getAdminToken()) {
    clearAdminSession();
    return null;
  }
  let data;
  try {
    data = await adminFetch('/api/admin/me');
  } catch (error) {
    if (error?.status === 401) clearAdminSession();
    throw error;
  }
  if (!data?.ok || !data.user) {
    clearAdminSession();
    return null;
  }
  data.user.role = normalizeAdminRole(data.user.role);
  setStoredAdminProfile(data.user);
  return data.user;
}

// ---------------------------------------------------------------------------
// Generic authenticated fetch
// ---------------------------------------------------------------------------

/**
 * Internal helper: every admin API call funnels through here so we get
 * uniform Bearer-token handling and uniform error messaging. JSON-only.
 *
 * Throws Error with .status (HTTP code) and .code (server `error` slug) so
 * callers can distinguish 401 vs 409 vs network failure.
 */
const CLIENT_WIRE_FIELDS = {
  client: 'client',
  clients: 'clients',
  client_id: 'client_id',
  client_ids: 'client_ids',
  clientId: 'clientId',
  clientIds: 'clientIds',
};

function mapClientWireFields(value, fields) {
  if (Array.isArray(value)) return value.map((item) => mapClientWireFields(item, fields));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    fields[key] || key,
    mapClientWireFields(item, fields),
  ]));
}

async function adminFetch(path, { method = 'GET', body, timeoutMs = 8000 } = {}) {
  const usesClientContract = path.includes('/api/admin/clients');
  const requestPath = usesClientContract
    ? path.replace('/api/admin/clients', '/api/admin/clients')
    : path;
  const requestBody = usesClientContract ? mapClientWireFields(body, CLIENT_WIRE_FIELDS) : body;
  const responseFields = Object.fromEntries(
    Object.entries(CLIENT_WIRE_FIELDS).map(([legacy, current]) => [current, legacy])
  );
  const token = getAdminToken();
  const headers = {
    Accept: 'application/json',
  };
  Object.assign(headers, authHeaders(token));
  if (requestBody) headers['Content-Type'] = 'application/json';

  const res = await withTimeout(
    fetch(requestPath, {
      method,
      headers,
      body: requestBody ? JSON.stringify(requestBody) : undefined,
    }),
    timeoutMs
  );
  let data = await res.json().catch(() => ({}));
  if (usesClientContract) data = mapClientWireFields(data, responseFields);
  if (!res.ok || data?.ok === false) {
    const error = new Error(data?.error || `Request failed (${res.status})`);
    error.status = res.status;
    error.code = data?.code;
    error.candidateClients = Array.isArray(data?.candidateClients) ? data.candidateClients : [];
    throw error;
  }
  return data;
}

export async function getAdminSiteContent() {
  return adminFetch('/api/admin/site-content');
}

export async function runAdminSiteContentAction(action, record, type = 'project') {
  const item = record && typeof record === 'object' ? { ...record } : {};
  delete item._id;
  const body = ['create', 'update', 'delete'].includes(action)
    ? { action, type, item, id: item.id }
    : { action, type, record: item };
  return adminFetch('/api/admin/site-content/action', {
    method: 'POST',
    body,
  });
}

export async function importLegacySiteContentAdmin(payload) {
  return adminFetch('/api/admin/site-content/import-local', {
    method: 'POST',
    body: payload,
  });
}

export async function uploadAdminSiteImage(payload) {
  const token = getAdminToken();
  const response = await withTimeout(fetch('/api/crm/action', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...authHeaders(token),
    },
    body: JSON.stringify({ action: 'upload_image', ...payload }),
  }), 30000);
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.ok) {
    throw new Error(result.error || 'Image upload failed.');
  }
  return result;
}

export async function listAdminClients(options = {}) {
  const requestedLimit = Math.min(Math.max(Number(options.limit) || 500, 1), 1000);
  let offset = Math.max(Number(options.offset) || 0, 0);
  let total = null;
  let hasMore = false;
  const clients = [];
  while (clients.length < requestedLimit) {
    const result = await listClients({
      ...options,
      fields: options.fields || 'summary',
      limit: Math.min(requestedLimit - clients.length, 100),
      offset,
    });
    const batch = result.clients || [];
    clients.push(...batch);
    offset += batch.length;
    total = result.total ?? total;
    hasMore = result.hasMore;
    if (!hasMore || batch.length === 0) break;
  }
  return { clients, total, hasMore };
}

export async function getAdminChatThreads({ includeArchived = false } = {}) {
  const params = new URLSearchParams();
  if (includeArchived) params.set('include_archived', '1');
  const query = params.toString();
  const data = await adminFetch(`/api/admin/messages/threads${query ? `?${query}` : ''}`);
  return Array.isArray(data?.threads) ? data.threads : [];
}

export async function saveAdminChatThreadMeta(clientId, updates) {
  if (!clientId) throw new Error('client_id required');
  return adminFetch(`/api/admin/messages/threads/${encodeURIComponent(clientId)}`, {
    method: 'PATCH',
    body: updates,
  });
}

export async function getStaffNotesAdmin(staffId) {
  if (!staffId) return [];
  const data = await adminFetch(`/api/admin/staff/${encodeURIComponent(staffId)}/notes`);
  return Array.isArray(data?.notes) ? data.notes : [];
}

export async function addStaffNoteAdmin(staffId, text) {
  if (!staffId) throw new Error('staff_id required');
  return adminFetch(`/api/admin/staff/${encodeURIComponent(staffId)}/notes`, {
    method: 'POST',
    body: { text },
  });
}

export async function getAdminClientProjects() {
  const data = await adminFetch('/api/admin/client-projects');
  return Array.isArray(data?.projects) ? data.projects : [];
}

export async function createAdminClientProject(project) {
  return adminFetch('/api/admin/client-projects', { method: 'POST', body: project });
}

export async function updateAdminClientProject(projectId, updates) {
  if (!projectId) throw new Error('project_id required');
  return adminFetch(`/api/admin/client-projects/${encodeURIComponent(projectId)}`, {
    method: 'PATCH',
    body: updates,
  });
}

export async function archiveAdminClientProject(projectId) {
  if (!projectId) throw new Error('project_id required');
  return adminFetch(`/api/admin/client-projects/${encodeURIComponent(projectId)}`, {
    method: 'DELETE',
  });
}

export async function getAdminClientIdentityReviews(status = 'pending') {
  const query = new URLSearchParams({ status: String(status || 'pending') });
  const data = await adminFetch(`/api/admin/client-identity-reviews?${query.toString()}`);
  return {
    reviews: Array.isArray(data?.reviews) ? data.reviews : [],
    clientsScanned: Number.isFinite(Number(data?.clients_scanned)) ? Number(data.clients_scanned) : null,
  };
}

export async function resolveAdminClientIdentityReview(review, decision, primaryClientId = null) {
  if (!review?.client_id_a || !review?.client_id_b) throw new Error('A Client identity review is required.');
  return adminFetch(
    `/api/admin/client-identity-reviews/${encodeURIComponent(review.client_id_a)}/${encodeURIComponent(review.client_id_b)}`,
    {
      method: 'POST',
      body: {
        decision,
        ...(primaryClientId ? { primary_client_id: primaryClientId } : {}),
      },
    },
  );
}

export async function getAdminBlogCategories() {
  const data = await adminFetch('/api/admin/blog/categories');
  return Array.isArray(data?.categories) ? data.categories : [];
}

export async function addAdminBlogCategory(name) {
  return adminFetch('/api/admin/blog/categories', {
    method: 'POST',
    body: { name },
  });
}

export async function getAdminWebhookSettings() {
  return adminFetch('/api/admin/settings/webhook');
}

export async function saveAdminWebhookSettings(url) {
  return adminFetch('/api/admin/settings/webhook', {
    method: 'PATCH',
    body: { url },
  });
}

export async function testAdminWebhookSettings() {
  return adminFetch('/api/admin/settings/webhook-test', { method: 'POST' });
}

export async function changeCurrentAdminPassword(currentPassword, newPassword) {
  return adminFetch('/api/admin/me/password', {
    method: 'PUT',
    body: { current_password: currentPassword, new_password: newPassword },
  });
}

// Hostinger Mail CRM integration. Tokens are submitted transiently and never persisted client-side.
export async function getHostingerMailIntegrationAdmin() { return adminFetch('/api/admin/integrations/hostinger-mail'); }
export async function saveHostingerMailIntegrationAdmin(token) { return adminFetch('/api/admin/integrations/hostinger-mail', { method: 'POST', body: { token } }); }
export async function testHostingerMailIntegrationAdmin(token) { return adminFetch('/api/admin/integrations/hostinger-mail/test', { method: 'POST', body: token ? { token } : {} }); }
export async function removeHostingerMailIntegrationAdmin() { return adminFetch('/api/admin/integrations/hostinger-mail', { method: 'DELETE' }); }
export async function listHostingerMailboxesAdmin() { const d = await adminFetch('/api/admin/hostinger/mailboxes'); return d.mailboxes || []; }
export async function getHostingerMailOverviewAdmin() { return adminFetch('/api/admin/hostinger/overview'); }
export async function sendHostingerMailToClientAdmin(resourceId, payload) { return adminFetch(`/api/admin/hostinger/mailboxes/${encodeURIComponent(resourceId)}/send-to-client`, { method: 'POST', body: payload, timeoutMs: 45000 }); }
export async function getClientMailboxesAdmin(clientId) { const d = await adminFetch(`/api/admin/clients/${encodeURIComponent(clientId)}/mailboxes`); return d.mailboxes || d.assignments || []; }
export async function assignClientMailboxAdmin(clientId, payload) { return adminFetch(`/api/admin/clients/${encodeURIComponent(clientId)}/mailboxes`, { method: 'POST', body: payload }); }
export async function updateClientMailboxAdmin(clientId, assignmentId, payload) { return adminFetch(`/api/admin/clients/${encodeURIComponent(clientId)}/mailboxes/${encodeURIComponent(assignmentId)}`, { method: 'PATCH', body: payload }); }
export async function removeClientMailboxAdmin(clientId, assignmentId) { return adminFetch(`/api/admin/clients/${encodeURIComponent(clientId)}/mailboxes/${encodeURIComponent(assignmentId)}`, { method: 'DELETE' }); }
export async function reassignClientMailboxAdmin(assignmentId, targetClientId, displayName) { return adminFetch(`/api/admin/client-mailboxes/${encodeURIComponent(assignmentId)}/reassign`, { method: 'POST', body: { targetClientId, confirmed: true, ...(displayName ? { displayName } : {}) } }); }
export async function getStaffMailboxesAdmin(staffId) { const d = await adminFetch(`/api/admin/staff/${encodeURIComponent(staffId)}/mailboxes`); return d.mailboxes || d.assignments || []; }
export async function assignStaffMailboxAdmin(staffId, payload) { return adminFetch(`/api/admin/staff/${encodeURIComponent(staffId)}/mailboxes`, { method: 'POST', body: payload }); }
export async function updateStaffMailboxAdmin(staffId, assignmentId, payload) { return adminFetch(`/api/admin/staff/${encodeURIComponent(staffId)}/mailboxes/${encodeURIComponent(assignmentId)}`, { method: 'PATCH', body: payload }); }
export async function removeStaffMailboxAdmin(staffId, assignmentId) { return adminFetch(`/api/admin/staff/${encodeURIComponent(staffId)}/mailboxes/${encodeURIComponent(assignmentId)}`, { method: 'DELETE' }); }
export async function reassignStaffMailboxAdmin(assignmentId, targetStaffId, displayName) { return adminFetch(`/api/admin/staff-mailboxes/${encodeURIComponent(assignmentId)}/reassign`, { method: 'POST', body: { targetStaffId, confirmed: true, ...(displayName ? { displayName } : {}) } }); }

export async function getClientWorkspaceAdmin(userId) {
  const data = await adminFetch(`/api/admin/client-workspaces/${encodeURIComponent(userId)}`);
  return data?.workspace || null;
}

export async function updateClientWorkspaceAdmin(userId, workspace) {
  const data = await adminFetch(`/api/admin/client-workspaces/${encodeURIComponent(userId)}`, {
    method: 'PUT',
    body: workspace,
  });
  return data?.workspace || null;
}

export async function getClientAccessAdmin(clientId) {
  const data = await adminFetch(`/api/admin/clients/${encodeURIComponent(clientId)}/access`);
  return data.access || null;
}

export async function saveClientAccessAdmin(clientId, access) {
  return adminFetch(`/api/admin/clients/${encodeURIComponent(clientId)}/access`, {
    method: 'PUT',
    body: access,
  });
}

export async function getClientProfilePermissionsAdmin(clientId) {
  return adminFetch(`/api/admin/clients/${encodeURIComponent(clientId)}/profile-permissions`);
}

export async function saveClientProfilePermissionsAdmin(clientId, staffId, permissions) {
  return adminFetch(`/api/admin/clients/${encodeURIComponent(clientId)}/profile-permissions`, {
    method: 'PUT',
    body: { staffId, permissions },
  });
}

export async function getClientAccountingAdmin(clientId) {
  return adminFetch(`/api/admin/accounting/${encodeURIComponent(clientId)}`);
}

export async function saveClientAccountingRecord(clientId, record) {
  return adminFetch(`/api/admin/accounting/${encodeURIComponent(clientId)}`, {
    method: 'POST',
    body: record,
  });
}

export async function getAdminAccountingOverview() {
  return adminFetch('/api/admin/accounting/overview');
}

export async function saveClientInvoiceFollowup(clientId, followup) {
  return adminFetch(`/api/admin/accounting/${encodeURIComponent(clientId)}/followups`, {
    method: 'POST',
    body: followup,
  });
}

export async function voidClientAccountingPayment(clientId, paymentId, reason) {
  return adminFetch(`/api/admin/accounting/${encodeURIComponent(clientId)}/payments/${encodeURIComponent(paymentId)}/void`, {
    method: 'POST',
    body: { reason },
  });
}

export async function updateClientAccountingAsset(clientId, assetType, assetId, pricing) {
  return adminFetch(`/api/admin/accounting/${encodeURIComponent(clientId)}/assets/${encodeURIComponent(assetType)}/${encodeURIComponent(assetId)}`, {
    method: 'PUT',
    body: pricing,
  });
}

export async function createClientAccountingAsset(clientId, assetType, asset) {
  return adminFetch(`/api/admin/accounting/${encodeURIComponent(clientId)}/assets/${encodeURIComponent(assetType)}`, {
    method: 'POST',
    body: asset,
  });
}

export async function invoiceDueRecurringServices(serviceIds) {
  return adminFetch('/api/admin/accounting/recurring/invoice-due', {
    method: 'POST',
    body: { serviceIds },
  });
}

export async function createClientRecurringService(clientId, service) {
  return adminFetch(`/api/admin/accounting/${encodeURIComponent(clientId)}/services`, {
    method: 'POST',
    body: service,
  });
}

export async function updateClientRecurringService(clientId, serviceId, service) {
  return adminFetch(`/api/admin/accounting/${encodeURIComponent(clientId)}/services/${encodeURIComponent(serviceId)}`, {
    method: 'PUT',
    body: service,
  });
}

export async function invoiceClientRecurringService(clientId, serviceId) {
  return adminFetch(`/api/admin/accounting/${encodeURIComponent(clientId)}/services/${encodeURIComponent(serviceId)}/invoice`, {
    method: 'POST',
  });
}

// ---------------------------------------------------------------------------
// Admin ↔ Client support chat
// ---------------------------------------------------------------------------

function mapAdminMessage(m) {
  return {
    id:        m.id,
    sender:    m.sender,           // 'client' | 'agent'
    senderId:  m.sender_id || m.agent_id || null,
    senderName: m.sender_name || '',
    text:      m.body || '',
    body:      m.body || '',
    timestamp: m.created_at || null,
    createdAt: m.created_at || null,
    editedAt:  m.edited_at || null,
    readAt:    m.read_at || null,
    agentId:   m.agent_id || null,
    attachment: m.attachment_path ? {
      name: m.attachment_name || 'Attachment',
      mime: m.attachment_mime || 'image/*',
      kind: m.attachment_kind || 'ATTACHMENT',
      url: `/api/admin/messages/${encodeURIComponent(m.id)}/attachment`,
    } : null,
  };
}

export async function getAdminMessageAttachmentUrl(messageId) {
  const token = getAdminToken();
  const res = await fetch(`/api/admin/messages/${encodeURIComponent(messageId)}/attachment`, {
    headers: authHeaders(token),
    credentials: 'same-origin',
  });
  if (!res.ok) throw new Error('Could not load attachment.');
  return URL.createObjectURL(await res.blob());
}

export async function getAdminMessages(userId, { before, limit = 100 } = {}) {
  const empty = { user: null, messages: [], unreadCount: 0, hasMore: false };
  if (!userId) return empty;

  const qs = new URLSearchParams({ user_id: userId, limit: String(limit) });
  if (before) qs.set('before', before);
  const data = await adminFetch(`/api/admin/messages?${qs.toString()}`);
  return {
    user: data?.user || { id: userId },
    messages: Array.isArray(data?.messages) ? data.messages.map(mapAdminMessage) : [],
    unreadCount: Number(data?.unread_count || 0),
    hasMore: Boolean(data?.has_more),
  };
}

export async function sendAdminMessage(userId, text, senderName = 'Codex Dynamics Support') {
  if (!userId) throw new Error('user_id required');
  const body = String(text || '').trim();
  if (!body) throw new Error('Write a message before sending.');
  const data = await adminFetch('/api/admin/messages', {
    method: 'POST',
    body: {
      user_id: userId,
      sender: 'agent',
      sender_name: String(senderName || 'Codex Dynamics Support').trim(),
      body,
    },
  });
  if (!data?.message) throw new Error('The message was not saved.');
  return mapAdminMessage(data.message);
}

export async function markAdminMessagesRead(userId) {
  if (!userId) return { ok: false, marked: 0 };
  return adminFetch('/api/admin/messages/read', {
    method: 'POST',
    body:   { user_id: userId },
  });
}

export async function getAdminUnreadMessageCounts() {
  const data = await adminFetch('/api/admin/messages/unread_counts');
  const counts = data?.counts && typeof data.counts === 'object' ? data.counts : {};
  return { counts, total: Number(data?.total || 0) };
}

export async function getAdminNotificationsUnread() {
  const data = await adminFetch('/api/admin/notifications?limit=1&only_unread=1');
  return { unreadCount: Number(data?.unread_count || 0) };
}

export async function markAllAdminNotificationsRead() {
  return adminFetch('/api/admin/notifications/read-all', { method: 'POST', body: {} });
}

export async function listAdminNotificationsPage({ limit = 50, onlyUnread = false } = {}) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (onlyUnread) params.set('only_unread', '1');
  const data = await adminFetch(`/api/admin/notifications?${params.toString()}`);
  return {
    notifications: (data.notifications || []).map((n) => ({
      id: n.id,
      kind: n.kind,
      title: n.title || '',
      body: n.body || n.message || '',
      read: !!n.read_at || n.read === true,
      createdAt: n.created_at,
    })),
    unreadCount: Number(data.unread_count) || 0,
    hasMore: !!data.has_more,
  };
}

export async function markAdminNotificationRead(id) {
  return adminFetch(`/api/admin/notifications/${encodeURIComponent(id)}/read`, { method: 'POST', body: {} });
}

/** Load clients in bounded pages so large workspaces avoid oversized responses. */
export async function fetchAllClients(options = {}) {
  const pageSize = 100;
  let offset = Math.max(Number(options.offset) || 0, 0);
  const all = [];
  while (true) {
    const result = await listClients({ ...options, fields: options.fields || 'summary', limit: pageSize, offset });
    const batch = result.clients || [];
    all.push(...batch);
    if (!result.hasMore || batch.length === 0) break;
    offset += batch.length;
  }
  return { clients: all, total: all.length };
}

/**
 * POST /api/admin/notifications/send
 *
 * Sends a notification to one specific client (userId) or to ALL clients
 * when userId is null/undefined.
 *
 * Returns { ok: true, sent: <int> } on success, throws on error.
 */
export async function sendClientNotificationApi({ userId, message, kind = 'info' }) {
  const title = kind === 'billing'
    ? 'Billing & Invoice Notice'
    : kind === 'project'
      ? 'Project Milestone Update'
      : kind === 'security'
        ? 'Security Alert'
        : 'Administrator Notice';
  const type = kind === 'billing' ? 'invoice' : kind === 'project' ? 'project' : 'support';
  const body = { message, kind, title, type };
  if (userId) body.user_id = userId;
  return adminFetch('/api/admin/notifications/send', { method: 'POST', body });
}

/**
 * GET /api/admin/users  (small page, for recipient dropdown)
 * Returns the first 200 active client users matching an optional search term.
 */
export async function searchClientUsersForNotify(search = '') {
  const cleanSearch = (search || '').toLowerCase().trim();
  const allClients = portalDb.adminGetAllClients();
  const localMatched = allClients
    .filter((c) =>
      !cleanSearch ||
      c.name.toLowerCase().includes(cleanSearch) ||
      c.email.toLowerCase().includes(cleanSearch) ||
      (c.company && c.company.toLowerCase().includes(cleanSearch)) ||
      c.id.toLowerCase().includes(cleanSearch)
    )
    .map(mapClientUserRow);

  try {
    const params = new URLSearchParams({ limit: '200' });
    if (search) params.set('search', search);
    const res = await adminFetch(`/api/admin/users?${params.toString()}`);
    if (res && Array.isArray(res.users) && res.users.length > 0) {
      const remote = res.users.map(mapClientUserRow);
      const seen = new Set();
      const merged = [];
      for (const u of [...remote, ...localMatched]) {
        if (u && !seen.has(u.id)) {
          seen.add(u.id);
          merged.push(u);
        }
      }
      return merged;
    }
  } catch (_) {}

  return localMatched;
}

/**
 * DELETE /api/admin/notifications/sent-log/{id}
 *
 * Recalls (un-sends) all UNREAD client notifications belonging to this log
 * entry. Returns { ok, recalled, already_read }.
 */
export async function recallNotificationApi(logId) {
  return adminFetch(`/api/admin/notifications/sent-log/${encodeURIComponent(logId)}`, {
    method: 'DELETE',
  });
}

/**
 * GET /api/admin/notifications/sent-log
 * Paginated history of notifications sent from the admin panel to clients.
 * Returns { log, total, limit, offset, hasMore }.
 */
export async function getNotificationSentLog({ limit = 50, offset = 0 } = {}) {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  const data = await adminFetch(`/api/admin/notifications/sent-log?${params.toString()}`);
  return {
    log:     data.log     || [],
    total:   data.total   ?? 0,
    limit:   data.limit   ?? limit,
    offset:  data.offset  ?? offset,
    hasMore: data.has_more ?? false,
  };
}

/**
 * GET /api/admin/users/{id}/notifications
 *
 * Fetches the real notification inbox for a specific client user using the
 * admin JWT. Used before impersonation so the admin can verify that sent
 * notifications appear in the client's view.
 *
 * Returns an array of mapped notification objects (same shape as the client
 * getNotifications() helper) so the impersonated DataContext can seed them
 * directly into notificationsDataState.
 */
export async function getClientNotificationsAsAdmin(userId) {
  try {
    const data = await adminFetch(
      `/api/admin/users/${encodeURIComponent(userId)}/notifications`
    );
    return (data.notifications || []).map((row) => ({
      id:        row.id,
      kind:      row.kind || 'info',
      message:   row.message,
      read:      row.read_at !== null && row.read_at !== undefined,
      readAt:    row.read_at || null,
      timestamp: row.created_at,
    }));
    const statusHistory = (Array.isArray(l.status_history) && l.status_history.length
      ? l.status_history
      : (l.statusHistory || l.status_history || [])).map((s) => ({
      id:     s.id,
      from:   s.from_stage || s.from,
      to:     s.to_stage || s.to,
      by:     s.by_admin_id || s.by,
      byName: s.by_name || s.byName,
      at:     s.created_at || s.at || s.timestamp,
    })).sort((a, b) => new Date(b.at || 0).getTime() - new Date(a.at || 0).getTime());
  } catch (_) {
    return [];
  }
}

export async function markAllAdminMessagesRead(userIds) {
  if (!Array.isArray(userIds) || userIds.length === 0) return;
  await Promise.allSettled(userIds.map((uid) => markAdminMessagesRead(uid)));
}

export async function deleteAdminMessage(messageId) {
  if (!messageId) throw new Error('message_id required');
  return adminFetch(`/api/admin/messages/${encodeURIComponent(messageId)}`, {
    method: 'DELETE',
  });
}

export async function deleteAdminClientMessage(clientId, messageId, { forMe = false } = {}) {
  if (!clientId) throw new Error('user_id required');
  if (!messageId) throw new Error('message_id required');
  const params = new URLSearchParams({ user_id: clientId });
  if (forMe) params.set('mode', 'me');
  return adminFetch(`/api/admin/messages/${encodeURIComponent(messageId)}?${params.toString()}`, {
    method: 'DELETE',
  });
}

export async function editAdminMessage(messageId, body) {
  if (!messageId) throw new Error('message_id required');
  const text = String(body || '').trim();
  if (!text) throw new Error('Write a message before saving.');
  const data = await adminFetch(`/api/admin/messages/${encodeURIComponent(messageId)}`, {
    method: 'PATCH',
    body: { body: text },
  });
  return data?.message ? mapAdminMessage(data.message) : null;
}

export async function clearAdminChat(userId) {
  if (!userId) throw new Error('user_id required');
  return adminFetch(`/api/admin/messages?user_id=${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
}

export async function postAdminPresence(userId, { isTyping = false } = {}) {
  if (!userId) return;
  return adminFetch('/api/admin/messages/presence', {
    method: 'POST',
    body: { user_id: userId, is_typing: isTyping },
  });
}

export async function getAdminChatPresence(userId) {
  if (!userId) return { clientTyping: false, clientOnline: false, staffTyping: false, staffOnline: false };
  const data = await adminFetch(`/api/admin/messages/presence?user_id=${encodeURIComponent(userId)}`);
  return {
    clientTyping: Boolean(data?.presence?.client_typing),
    clientOnline: Boolean(data?.presence?.client_online),
    staffTyping: Boolean(data?.presence?.staff_typing),
    staffOnline: Boolean(data?.presence?.staff_online),
  };
}

// ---------------------------------------------------------------------------
// Shape mappers - backend (snake_case) → frontend (camelCase)
// ---------------------------------------------------------------------------

function mapOfficeRow(o) {
  return {
    id:          o.id,
    name:        o.name,
    managerId:   o.manager_id ?? null,
    managerName: o.manager_name ?? null,
    teamCount:   o.team_count ?? 0,
    agentCount:  o.agent_count ?? 0,
    clientCount:   o.client_count ?? 0,
    createdAt:   o.created_at ?? null,
    deletedAt:   o.deleted_at ?? null,
    deletedScopeType: o.deleted_scope_type ?? null,
  };
}

function mapTeamRow(t) {
  return {
    id:         t.id,
    name:       t.name,
    officeId:   t.office_id,
    leaderId:   t.leader_id ?? null,
    leaderName: t.leader_name ?? null,
    maxSize:    t.max_size == null ? null : Number(t.max_size),
    agentCount: t.agent_count ?? 0,
    clientCount:  t.client_count ?? 0,
    createdAt:  t.created_at ?? null,
    deletedAt:  t.deleted_at ?? null,
    deletedScopeType: t.deleted_scope_type ?? null,
  };
}

function mapStaffRow(s) {
  return {
    id:          s.id,
    name:        s.name,
    email:       s.email,
    role:        normalizeAdminRole(s.role),
    officeId:    s.office_id ?? null,
    officeName:  s.office_name ?? null,
    teamId:      s.team_id ?? null,
    teamName:    s.team_name ?? null,
    status:      s.status,
    capabilities: s.capabilities && typeof s.capabilities === 'object' ? s.capabilities : {},
    lastLoginAt: s.last_login_at ?? null,
    createdAt:   s.created_at ?? null,
    clientCount:   s.client_count ?? 0,
    deletedAt:   s.deleted_at ?? null,
    deletedScopeType: s.deleted_scope_type ?? null,
    isLoggedIn:  Boolean(s.is_online),
  };
}

// ---------------------------------------------------------------------------
// Offices
// ---------------------------------------------------------------------------

export async function listOffices({ includeDeleted } = {}) {
  const params = new URLSearchParams();
  if (includeDeleted === 'only') params.set('include_deleted', 'only');
  else if (includeDeleted) params.set('include_deleted', '1');
  const qs = params.toString();
  const { offices } = await adminFetch(`/api/admin/offices${qs ? `?${qs}` : ''}`);
  return (offices || []).map(mapOfficeRow);
}

export async function createOffice({ name, managerName, managerPassword, managerEmail }) {
  const body = { name };
  if (managerName)     body.manager_name     = managerName;
  if (managerPassword) body.manager_password = managerPassword;
  if (managerEmail)    body.manager_email    = managerEmail;
  const res = await adminFetch('/api/admin/offices', { method: 'POST', body });
  return {
    office:  mapOfficeRow(res.office),
    manager: res.manager ? mapStaffRow(res.manager) : null,
  };
}

export async function updateOffice(id, { name }) {
  const res = await adminFetch(`/api/admin/offices/${id}`, {
    method: 'PATCH',
    body: { name },
  });
  return mapOfficeRow(res.office);
}

export async function deleteOffice(id) {
  return adminFetch(`/api/admin/offices/${id}`, { method: 'DELETE' });
}

export async function restoreOfficeApi(id) {
  const res = await adminFetch(`/api/admin/offices/${encodeURIComponent(id)}/restore`, { method: 'POST', body: {} });
  return {
    office: mapOfficeRow(res.office),
    teams: (res.teams || []).map(mapTeamRow),
    staff: (res.staff || []).map(mapStaffRow),
    clients: (res.clients || []).map(mapClientRow),
  };
}

export async function deleteOfficePermanent(id) {
  return adminFetch(`/api/admin/offices/${encodeURIComponent(id)}?permanent=1`, { method: 'DELETE' });
}

export async function assignOfficeManagerApi(officeId, managerId) {
  const res = await adminFetch(`/api/admin/offices/${officeId}/manager`, {
    method: 'POST',
    body: { manager_id: managerId },
  });
  return {
    office:  mapOfficeRow(res.office),
    manager: res.manager ? mapStaffRow(res.manager) : null,
  };
}

// ---------------------------------------------------------------------------
// Teams
// ---------------------------------------------------------------------------

export async function listTeams({ includeDeleted, officeId } = {}) {
  const params = new URLSearchParams();
  if (includeDeleted === 'only') params.set('include_deleted', 'only');
  else if (includeDeleted) params.set('include_deleted', '1');
  if (officeId) params.set('office_id', officeId);
  const qs = params.toString();
  const { teams } = await adminFetch(`/api/admin/teams${qs ? `?${qs}` : ''}`);
  return (teams || []).map(mapTeamRow);
}

export async function createTeam({ officeId, name, maxSize, leaderName, leaderPassword, leaderEmail }) {
  const body = { office_id: officeId || null, name };
  if (maxSize        != null) body.max_size        = Number(maxSize);
  if (leaderName)             body.leader_name     = leaderName;
  if (leaderPassword)         body.leader_password = leaderPassword;
  if (leaderEmail)            body.leader_email    = leaderEmail;
  const res = await adminFetch('/api/admin/teams', { method: 'POST', body });
  return {
    team:   mapTeamRow(res.team),
    leader: res.leader ? mapStaffRow(res.leader) : null,
  };
}

export async function updateTeam(id, updates = {}) {
  const body = {};
  if (updates.name != null) body.name = updates.name;
  if (Object.prototype.hasOwnProperty.call(updates, 'maxSize')) {
    body.max_size = updates.maxSize === '' ? null : updates.maxSize == null ? null : Number(updates.maxSize);
  }
  if (Object.prototype.hasOwnProperty.call(updates, 'officeId')) body.office_id = updates.officeId || null;
  if (Object.prototype.hasOwnProperty.call(updates, 'leaderId')) body.leader_id = updates.leaderId || null;
  const res = await adminFetch(`/api/admin/teams/${id}`, { method: 'PATCH', body });
  return mapTeamRow(res.team);
}

export async function deleteTeam(id) {
  return adminFetch(`/api/admin/teams/${id}`, { method: 'DELETE' });
}

export async function restoreTeamApi(id) {
  const res = await adminFetch(`/api/admin/teams/${encodeURIComponent(id)}/restore`, { method: 'POST', body: {} });
  return {
    team: mapTeamRow(res.team),
    staff: (res.staff || []).map(mapStaffRow),
    clients: (res.clients || []).map(mapClientRow),
  };
}

export async function deleteTeamPermanent(id) {
  return adminFetch(`/api/admin/teams/${encodeURIComponent(id)}?permanent=1`, { method: 'DELETE' });
}

// ---------------------------------------------------------------------------
// Staff (admin accounts)
// ---------------------------------------------------------------------------

export async function listStaff({ includeDeleted } = {}) {
  const params = new URLSearchParams();
  if (includeDeleted === 'only') params.set('include_deleted', 'only');
  else if (includeDeleted) params.set('include_deleted', '1');
  const qs = params.toString();
  const { staff } = await adminFetch(`/api/admin/staff${qs ? `?${qs}` : ''}`);
  return (staff || []).map(mapStaffRow);
}

export async function getStaffCapabilities(staffId) {
  return adminFetch(`/api/admin/staff/${encodeURIComponent(staffId)}/capabilities`);
}

export async function updateStaffCapabilities(staffId, capabilities) {
  return adminFetch(`/api/admin/staff/${encodeURIComponent(staffId)}/capabilities`, {
    method: 'PUT',
    body: { capabilities },
  });
}

export async function createAgentApi({ teamId, officeId, name, password, email }) {
  const body = { role: 'Agent', team_id: teamId ?? null, office_id: officeId ?? null, name, password };
  if (email) body.email = email;
  const res = await adminFetch('/api/admin/staff', { method: 'POST', body });
  return mapStaffRow(res.staff);
}

export async function createStaffApi({ role, officeId = null, teamId = null, name, password, email }) {
  const body = { role, office_id: officeId, team_id: teamId, name, password };
  if (email) body.email = email;
  const res = await adminFetch('/api/admin/staff', { method: 'POST', body });
  return mapStaffRow(res.staff);
}

export async function updateStaffApi(id, { name, email, password, teamId, officeId }) {
  const body = {};
  if (name     != null) body.name     = name;
  if (email    != null) body.email    = email;
  if (password != null) body.password = password;
  if (teamId   !== undefined) body.team_id  = teamId;
  if (officeId !== undefined) body.office_id = officeId;
  const res = await adminFetch(`/api/admin/staff/${id}`, { method: 'PATCH', body });
  return mapStaffRow(res.staff);
}

export async function blockStaffApi(id, reason) {
  const body = reason ? { reason } : undefined;
  const res = await adminFetch(`/api/admin/staff/${id}/block`, { method: 'POST', body });
  return res.staff;
}

export async function unblockStaffApi(id) {
  const res = await adminFetch(`/api/admin/staff/${id}/unblock`, { method: 'POST' });
  return res.staff;
}

export async function restoreStaffApi(id) {
  const res = await adminFetch(`/api/admin/staff/${encodeURIComponent(id)}/restore`, { method: 'POST', body: {} });
  return { staff: mapStaffRow(res.staff), clients: (res.clients || []).map(mapClientRow) };
}

export async function deleteStaffApi(id, { permanent = false } = {}) {
  const suffix = permanent ? '?permanent=1' : '';
  return adminFetch(`/api/admin/staff/${encodeURIComponent(id)}${suffix}`, { method: 'DELETE' });
}

// ---------------------------------------------------------------------------
// Clients (CRM) - snake_case backend ↔ camelCase frontend
//
// The frontend client shape pre-dates the backend by a long way; it carries
// extra display-only fields (name, assignedToOffice/Team/Agent, etc.). We
// translate both directions below so panels do not have to change.
// ---------------------------------------------------------------------------

function mapClientRow(l) {
  if (!l) return null;
  const assignment = (currentField, legacyField) => {
    const value = Object.prototype.hasOwnProperty.call(l, currentField)
      ? l[currentField]
      : l[legacyField];
    return value || null;
  };
  const first = l.first_name || l.firstName || '';
  const last  = l.last_name  || l.lastName || '';
  const storedComments = Array.isArray(l.comment_history) && l.comment_history.length
    ? l.comment_history
    : (l.commentHistory || l.comment_history || []);
  const commentHistory = storedComments.map((c) => ({
    id:   c.id,
    text: c.text,
    by:   c.by_name || c.by,
    byId: c.by_admin_id || c.byId,
    date: (c.created_at || c.createdAt || c.date || '').slice(0, 10),
    createdAt: c.created_at || c.createdAt || c.date || '',
  })).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const lastComment = commentHistory[0];
  const storedStatusHistory = Array.isArray(l.status_history) && l.status_history.length
    ? l.status_history
    : (l.statusHistory || l.status_history || []);
  const statusHistory = storedStatusHistory.map((s) => ({
    id:     s.id,
    from:   s.from_stage || s.from,
    to:     s.to_stage || s.to,
    by:     s.by_admin_id || s.by,
    byName: s.by_name || s.byName,
    at:     s.created_at || s.at || s.timestamp,
  })).sort((a, b) => new Date(b.at || 0).getTime() - new Date(a.at || 0).getTime());
  return {
    id:                 l.id,
    firstName:          first,
    lastName:           last,
    name:               l.name || `${first} ${last}`.trim(),
    email:              l.email,
    phone:              l.phone || '',
    country:            l.country || '',
    countryCode:        l.country_code || l.countryCode || '',
    stage:              l.stage,
    status:             l.status || l.stage || 'New',
    funnel:             l.funnel || '',
    affiliate:          l.affiliate || '',
    assignedToOffice:   assignment('assignedToOffice', 'assigned_office_id'),
    assignedToTeam:     assignment('assignedToTeam', 'assigned_team_id'),
    assignedToTeamLeader: assignment('assignedToTeamLeader', 'assigned_team_leader_id'),
    assignedToAgent:    assignment('assignedToAgent', 'assigned_agent_id'),
    assignedAgentName:  l.assigned_agent_name || l.assignedAgentName || null,
    portalEnabled:      (() => {
      const value = l.portal_enabled ?? l.portalEnabled;
      return value == null ? null : (typeof value === 'boolean' ? value : Boolean(Number(value)));
    })(),
    portalStatus:       l.portal_status || l.portalStatus || null,
    assignedBy:         l.assigned_by || l.assignedBy || null,
    lastCommentDate:    l.last_comment_date || l.lastCommentDate || lastComment?.date || '',
    registeredDate:     (() => {
      const raw = l.registered_date || l.registeredDate || l.created_at || l.createdAt;
      if (!raw) return new Date().toLocaleDateString();
      try {
        const d = new Date(raw);
        return !isNaN(d.getTime()) ? d.toLocaleDateString() : String(raw);
      } catch (_) {
        return String(raw);
      }
    })(),
    deletedAt:          l.deleted_at || l.deletedAt || null,
    isBin:              Boolean(Number(l.is_bin ?? l.isBin)),
    createdAt:          l.created_at || l.createdAt,
    updatedAt:          l.updated_at || l.updatedAt,
    company:            l.company || '',
    service:            l.service || '',
    budget:             l.budget || '',
    timeline:           l.timeline || '',
    message:            l.message || '',
    source:             l.source || '',
    notes:              l.notes || '',
    enquiryId:          l.enquiry_id || l.enquiryId || null,
    // Status + comment timelines, newest first.
    commentHistory,
    statusHistory,
    appointments:       Array.isArray(l.appointments) ? l.appointments : [],
  };
}

/**
 * Build the snake_case payload for a CREATE/UPDATE call. Only includes
 * keys the caller actually supplied - undefined fields are skipped so a
 * partial PATCH doesn't accidentally null out columns.
 */
function clientWritePayload(updates) {
  const map = {
    firstName:        'first_name',
    lastName:         'last_name',
    email:            'email',
    phone:            'phone',
    country:          'country',
    countryCode:      'country_code',
    stage:            'stage',
    status:           'status',
    funnel:           'funnel',
    affiliate:        'affiliate',
    comment:          'comment',
    appointments:     'appointments',
    company:          'company',
    service:          'service',
    budget:           'budget',
    timeline:         'timeline',
    message:          'message',
    source:           'source',
    notes:            'notes',
    enquiryId:        'enquiry_id',
    registeredDate:   'registered_date',
    registered_date:  'registered_date',
  };
  const out = {};
  for (const [camel, snake] of Object.entries(map)) {
    if (updates[camel] !== undefined) out[snake] = updates[camel];
  }
  return out;
}

export async function listClients({
  search, stage, officeId, teamId, teamLeaderId, agentId,
  ownership, unassignedOnly, unassignedLevel, includeDeleted, fields,
  limit = 50, offset = 0,
} = {}) {
  const params = new URLSearchParams();
  params.set('limit',  String(limit));
  params.set('offset', String(offset));
  if (search)          params.set('search', search);
  if (stage)           params.set('stage', stage);
  if (officeId)        params.set('office_id', officeId);
  if (teamId)          params.set('team_id', teamId);
  if (teamLeaderId)    params.set('team_leader_id', teamLeaderId);
  if (agentId !== undefined && agentId !== null) params.set('agent_id', String(agentId));
  if (ownership)       params.set('ownership', ownership);
  if (unassignedOnly)  params.set('unassigned_only', '1');
  if (unassignedLevel) params.set('unassigned_level', unassignedLevel);
  if (includeDeleted)  params.set('include_deleted', includeDeleted === 'only' ? 'only' : '1');
  if (fields)          params.set('fields', fields);
  const res = await adminFetch(`/api/admin/clients?${params.toString()}`);
  return {
    clients:   (res.clients || []).map(mapClientRow),
    total:   res.total ?? 0,
    limit:   res.limit ?? limit,
    offset:  res.offset ?? offset,
    hasMore: Boolean(res.hasMore ?? res.has_more),
  };
}

/**
 * GET /api/admin/clients/search?q=...
 *
 * This is intentionally separate from the bulk clients list. Autocomplete
 * fields must query the current database contents, not the clients snapshot
 * loaded when the admin session started. The API applies the caller's
 * ClientSilo scope (Super Admin / Office Manager / Team Leader / Agent).
 */
export async function searchAdminClients(query, { limit = 8 } = {}) {
  const q = String(query || '').trim();
  if (!q) return [];

  const params = new URLSearchParams({
    q,
    limit: String(Math.min(Math.max(Number(limit) || 8, 1), 100)),
  });
  const res = await adminFetch(`/api/admin/clients/search?${params.toString()}`);
  return (Array.isArray(res?.clients) ? res.clients : []).map((client) => {
    const label = client.name || client.email || client.phone || client.id || 'Unnamed client';
    const matchingValue = [client.name, client.email, client.phone, client.id, client.country]
      .find((value) => String(value || '').toLowerCase().includes(q.toLowerCase()));
    return {
      key: client.id,
      value: matchingValue || label,
      label,
      meta: [client.email, client.phone, client.id && client.id !== label ? client.id : '']
        .filter(Boolean)
        .join('  /  '),
      client,
    };
  });
}

export async function createClientApi(updates) {
  const body = clientWritePayload(updates);
  // Assignment fields go in too on create.
  if (updates.assignedToOffice !== undefined) body.assigned_office_id = updates.assignedToOffice;
  if (updates.assignedToTeam   !== undefined) body.assigned_team_id   = updates.assignedToTeam;
  if (updates.assignedToTeamLeader !== undefined) body.assigned_team_leader_id = updates.assignedToTeamLeader;
  if (updates.assignedToAgent  !== undefined) body.assigned_agent_id  = updates.assignedToAgent;
  const res = await adminFetch('/api/admin/clients', { method: 'POST', body });
  return mapClientRow(res.client);
}

export async function fetchClientById(clientId) {
  const res = await adminFetch(`/api/admin/clients/${encodeURIComponent(clientId)}`);
  return mapClientRow(res.client);
}

export async function updateClientApi(clientId, updates) {
  const body = clientWritePayload(updates);
  if (Object.keys(body).length === 0) {
    // Nothing to send - short-circuit so we don't 400 on the server.
    return null;
  }
  const res = await adminFetch(`/api/admin/clients/${clientId}`, { method: 'PATCH', body });
  return mapClientRow(res.client);
}

export async function assignClientApi(clientId, { officeId, teamId, teamLeaderId, agentId } = {}) {
  const body = {};
  // Pass-through nulls to clear; only omit if undefined (= keep current).
  if (officeId !== undefined) body.assigned_office_id = officeId;
  if (teamId   !== undefined) body.assigned_team_id   = teamId;
  if (teamLeaderId !== undefined) body.assigned_team_leader_id = teamLeaderId;
  if (agentId  !== undefined) body.assigned_agent_id  = agentId;
  const res = await adminFetch(`/api/admin/clients/${clientId}/assign`, { method: 'POST', body });
  return mapClientRow(res.client);
}

export async function deleteClientApi(clientId, { permanent = false, force = false } = {}) {
  let path = `/api/admin/clients/${clientId}`;
  const params = new URLSearchParams();
  if (permanent) params.set('permanent', '1');
  if (force)     params.set('force', '1');
  const qs = params.toString();
  if (qs) path += `?${qs}`;
  return adminFetch(path, { method: 'DELETE' });
}

/**
 * POST /api/admin/clients/bin/purge-all
 * Bulk-purge all (or a selected list of) soft-deleted clients in one call.
 * ids - optional string[]; if omitted, ALL soft-deleted clients are purged.
 */
export async function purgeBinClients(ids) {
  const body = ids && ids.length > 0 ? { ids } : {};
  const data = await adminFetch('/api/admin/clients/bin/purge-all', { method: 'POST', body });
  return { deleted: Number(data?.deleted ?? 0), ids: Array.isArray(data?.ids) ? data.ids : [] };
}

export async function restoreClientApi(clientId) {
  const res = await adminFetch(`/api/admin/clients/${clientId}/restore`, { method: 'POST' });
  return mapClientRow(res.client);
}

export async function resetClientstatusApi(clientId) {
  const res = await adminFetch(`/api/admin/clients/${clientId}/reset-status`, { method: 'POST' });
  return mapClientRow(res.client);
}

export async function clearClientCommentsApi(clientId) {
  const res = await adminFetch(`/api/admin/clients/${clientId}/comments`, { method: 'DELETE' });
  return mapClientRow(res.client);
}

export async function clearClientStatusHistoryApi(clientId) {
  const res = await adminFetch(`/api/admin/clients/${clientId}/status-history`, { method: 'DELETE' });
  return mapClientRow(res.client);
}

export async function deleteClientCommentApi(clientId, commentId) {
  const res = await adminFetch(`/api/admin/clients/${clientId}/comments/${commentId}`, { method: 'DELETE' });
  return mapClientRow(res.client);
}

export async function deleteClientstatusEntryApi(clientId, entryId) {
  const res = await adminFetch(`/api/admin/clients/${clientId}/status-history/${entryId}`, { method: 'DELETE' });
  return mapClientRow(res.client);
}

export async function importClientsApi(clients) {
  // Accept the frontend's camelCase shape and map fields the backend expects.
  const payload = clients.map((l) => ({
    name:               l.name || '',
    first_name:         l.firstName || l.first_name || '',
    last_name:          l.lastName  || l.last_name  || '',
    email:              l.email,
    phone:              l.phone,
    country:            l.country,
    country_code:       l.countryCode || l.country_code,
    stage:              l.stage,
    funnel:             l.funnel,
    affiliate:          l.affiliate,
    company:            l.company || '',
    service:            l.service || '',
    budget:             l.budget || '',
    timeline:           l.timeline || '',
    message:            l.message || '',
    notes:              l.notes || '',
    assigned_office_id: l.assignedToOffice ?? l.assigned_office_id ?? null,
    assigned_team_id:   l.assignedToTeam   ?? l.assigned_team_id   ?? null,
    assigned_team_leader_id: l.assignedToTeamLeader ?? l.assigned_team_leader_id ?? null,
    assigned_agent_id:  l.assignedToAgent  ?? l.assigned_agent_id  ?? null,
  }));
  const result = await adminFetch('/api/admin/clients/import', { method: 'POST', body: { clients: payload } });
  return { ...result, clients: (result.clients || []).map(mapClientRow) };
}

export async function bulkAssignClientsApi(clientIds, { officeId, teamId, teamLeaderId, agentId } = {}) {
  const body = { client_ids: clientIds };
  if (officeId !== undefined) body.assigned_office_id = officeId;
  if (teamId   !== undefined) body.assigned_team_id   = teamId;
  if (teamLeaderId !== undefined) body.assigned_team_leader_id = teamLeaderId;
  if (agentId  !== undefined) body.assigned_agent_id  = agentId;
  return adminFetch('/api/admin/clients/assign-bulk', { method: 'POST', body });
}

export async function bulkAssignClientAssignmentsApi(assignments) {
  const res = await adminFetch('/api/admin/clients/assign-bulk', {
    method: 'POST',
    body: {
      assignments: (assignments || []).map((entry) => ({
        client_id: entry.clientId,
        assigned_office_id: entry.officeId ?? null,
        assigned_team_id: entry.teamId ?? null,
        assigned_team_leader_id: entry.teamLeaderId ?? null,
        assigned_agent_id: entry.agentId ?? null,
      })),
    },
  });
  return { ...res, clients: (res.clients || []).map(mapClientRow) };
}

// ---------------------------------------------------------------------------
// Real client users (the `users` table - distinct from CRM `clients`)
// ---------------------------------------------------------------------------

function mapClientUserRow(u) {
  if (!u) return null;
  return {
    id:             u.id,
    name:           u.name,
    email:          u.email,
    phone:          u.phone || '',
    country:        u.country || '',
    status:         u.status,
    agentId:        u.agent_id ?? null,
    agentName:      u.agent_name ?? null,
    createdAt:      u.created_at,
    updatedAt:      u.updated_at,
  };
}

export async function listClientUsers({
  search, status, agentId,
  limit = 50, offset = 0,
} = {}) {
  const params = new URLSearchParams();
  params.set('limit',  String(limit));
  params.set('offset', String(offset));
  if (search)    params.set('search',     search);
  if (status)    params.set('status',     status);
  if (agentId)   params.set('agent_id',   agentId);
  const res = await adminFetch(`/api/admin/users?${params.toString()}`);
  return {
    users:   (res.users || []).map(mapClientUserRow),
    total:   res.total ?? 0,
    limit:   res.limit ?? limit,
    offset:  res.offset ?? offset,
    hasMore: !!res.has_more,
  };
}

export async function adminSetClientPassword(userId, newPassword) {
  const result = await adminFetch(`/api/admin/clients/${encodeURIComponent(userId)}/set-password`, {
    method: 'POST',
    body: { new_password: newPassword },
  });
  window.dispatchEvent(new CustomEvent('cdx_client_password_updated', { detail: { clientId: userId } }));
  return result;
}

export async function getClientPortalPasswordAdmin(clientId) {
  const result = await adminFetch(`/api/admin/clients/${encodeURIComponent(clientId)}/portal-password`);
  return typeof result.password === 'string' ? result.password : '';
}

export async function startClientPortalImpersonation(clientId) {
  if (!clientId) throw new Error('client_id is required.');
  return adminFetch(`/api/admin/clients/${encodeURIComponent(clientId)}/impersonate`, {
    method: 'POST',
    body: {},
  });
}

export async function getClientSupportTickets(clientId) {
  const query = clientId ? `?client_id=${encodeURIComponent(clientId)}` : '';
  const result = await adminFetch(`/api/admin/support-tickets${query}`);
  return Array.isArray(result.tickets) ? result.tickets : [];
}

export async function replyToClientSupportTicket(ticketId, text, senderName) {
  return adminFetch(`/api/admin/support-tickets/${encodeURIComponent(ticketId)}/reply`, {
    method: 'POST',
    body: { text, senderName },
  });
}

export async function getUserProfileHistoryApi(userId, { limit = 50, offset = 0 } = {}) {
  if (!userId) {
    const err = new Error('userId is required'); err.code = 'bad_request'; throw err;
  }

  // Activity from portalDb
  const act = portalDb.getClientActivity(userId);
  const localEntries = (act.logs || []).map((l) => ({
    id: l.id,
    action: l.action.toLowerCase(),
    actionLabel: l.action.replace(/_/g, ' '),
    before: {},
    after: { details: l.details },
    ip: l.ipAddress,
    actorAdminId: l.action.includes('ADMIN') ? 'adm_sa' : null,
    actorName: l.clientName || 'Client',
    actorRole: l.action.includes('ADMIN') ? 'Super Admin' : 'Client',
    createdAt: l.timestamp,
  }));

  try {
    const qs = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    const data = await adminFetch(
      `/api/admin/users/${encodeURIComponent(userId)}/profile-history?${qs.toString()}`
    );
    if (data?.entries && Array.isArray(data.entries) && data.entries.length > 0) {
      const actionLabels = {
        'client.profile_update': 'Profile Updated (Self)',
        'client.email_change':   'Email Changed (Self)',
        'client.password_change':'Password Changed (Self)',
        'client.avatar_upload':  'Profile Photo Updated (Self)',
        'admin.user_update':     'Profile Edited (Admin)',
        'admin.password_reset':  'Password Reset (Admin)',
      };
      const entries = data.entries.map((e) => ({
        id:            e.id,
        action:        e.action,
        actionLabel:   actionLabels[e.action] || e.action,
        before:        e.before,
        after:         e.after,
        ip:            e.ip,
        actorAdminId:  e.actor_admin_id,
        actorName:     e.actor_admin_name || (e.actor_admin_id ? 'Admin' : 'Client'),
        actorRole:     e.actor_role,
        createdAt:     e.created_at,
      }));
      return { entries, total: data?.total || entries.length };
    }
  } catch (_) {}

  return { entries: localEntries, total: localEntries.length };
}

export async function listSignupRequests(status = 'pending') {
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  const data = await adminFetch(`/api/admin/signup-requests${qs}`);
  return { items: data?.items ?? [], total: data?.total ?? 0 };
}

export async function approveSignupRequest(requestId, body) {
  const data = await adminFetch(
    `/api/admin/signup-requests/${encodeURIComponent(requestId)}/approve`,
    { method: 'POST', body }
  );
  const client = data?.client ?? data?.client;
  return { client: mapClientRow(client), client: mapClientRow(client), ok: true };
}

export async function rejectSignupRequest(requestId, { reason = '', code = '' } = {}) {
  return adminFetch(
    `/api/admin/signup-requests/${encodeURIComponent(requestId)}/reject`,
    { method: 'POST', body: { reason, code } }
  );
}

export async function deleteSignupRequestApi(id) {
  return adminFetch(`/api/admin/signup-requests/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function getAdminPendingCounts() {
  const data = await adminFetch('/api/admin/pending-counts');
  return {
    password_resets: data?.password_resets ?? 0,
    signups:         data?.signups         ?? 0,
  };
}

// ---------------------------------------------------------------------------
// Admin password-reset request queue
// ---------------------------------------------------------------------------

export async function listPasswordResetRequests() {
  const data = await adminFetch('/api/admin/password-reset-requests');
  return { items: data?.items ?? [] };
}

export async function sendPasswordResetCode(userId, code) {
  return adminFetch(
    `/api/admin/password-reset-requests/${encodeURIComponent(userId)}/send-code`,
    { method: 'POST', body: { code } }
  );
}

// ---------------------------------------------------------------------------
// Admin audit log
// ---------------------------------------------------------------------------

export async function listRecentAuditLog({ limit = 20 } = {}) {
  try {
    const qs = new URLSearchParams({ limit: String(limit) });
    const data = await adminFetch(`/api/admin/audit?${qs.toString()}`);
    return Array.isArray(data?.entries) ? data.entries : [];
  } catch (_) {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Admin → client appointments
// ---------------------------------------------------------------------------

/**
 * GET /api/admin/users/{id}/appointments
 * Returns a client's full appointment list.
 */
export async function listUserAppointments(userId) {
  const data = await adminFetch(`/api/admin/users/${encodeURIComponent(userId)}/appointments`);
  return Array.isArray(data?.appointments) ? data.appointments : [];
}

/**
 * POST /api/admin/users/{id}/appointments
 * Creates an appointment on behalf of a client.
 */
export async function createUserAppointment(userId, { title, date, time = '', notes = '', type = 'call' }) {
  const data = await adminFetch(
    `/api/admin/users/${encodeURIComponent(userId)}/appointments`,
    { method: 'POST', body: { title, date, time, notes, type } }
  );
  return data?.appointment ?? null;
}

export async function deleteAuditEntryApi(id) {
  return adminFetch(`/api/admin/audit/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function clearAuditLogApi() {
  return adminFetch('/api/admin/audit', { method: 'DELETE' });
}

export async function clearNotificationsSentLogApi() {
  return adminFetch('/api/admin/notifications/sent-log', { method: 'DELETE' });
}

export async function deleteAdminNotificationApi(id) {
  return adminFetch(`/api/admin/notifications/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function clearAdminNotificationsApi() {
  return adminFetch('/api/admin/notifications/clear', { method: 'DELETE' });
}

/**
 * DELETE /api/admin/users/{id}/notifications/clear
 *
 * Super Admin only. Permanently wipes every notification from a client
 * user's inbox and returns the count of deleted rows.
 */
export async function clearUserNotificationsApi(userId) {
  return adminFetch(
    `/api/admin/users/${encodeURIComponent(userId)}/notifications/clear`,
    { method: 'DELETE' }
  );
}

export async function getUserNotificationsForAdminApi(userId) {
  return adminFetch(`/api/admin/users/${encodeURIComponent(userId)}/notifications`);
}

export async function deleteClientNotificationsApi(userId, ids) {
  return adminFetch(
    `/api/admin/users/${encodeURIComponent(userId)}/notifications/delete`,
    {
      method: 'POST',
      body: { ids },
    }
  );
}

export async function deleteProfileHistoryEntryApi(userId, entryId) {
  return adminFetch(
    `/api/admin/users/${encodeURIComponent(userId)}/profile-history/${encodeURIComponent(entryId)}`,
    { method: 'DELETE' }
  );
}

export async function clearProfileHistoryApi(userId) {
  return adminFetch(
    `/api/admin/users/${encodeURIComponent(userId)}/profile-history`,
    { method: 'DELETE' }
  );
}

export async function bulkUpdateClientstatusApi(ids, status) {
  return adminFetch('/api/admin/clients/bulk-status', {
    method: 'POST',
    body: { ids, status },
  });
}

export async function cleanupBinApi(olderThanDays = 30) {
  return adminFetch('/api/admin/clients/bin/cleanup', {
    method: 'POST',
    body: { older_than_days: olderThanDays },
  });
}

// ── Live Sessions & Presence ─────────────────────────────────────────────────

export async function getAdminStatus(_token) {
  return adminFetch('/api/admin/status');
}

export async function listSessions(_token, params = {}) {
  const query = new URLSearchParams();
  if (params.type) query.set('type', params.type);
  const suffix = query.size ? `?${query.toString()}` : '';
  return adminFetch(`/api/admin/sessions${suffix}`);
}

export async function sendHeartbeat(_token, _page) {
  if (!getAdminToken()) return { ok: false };
  return adminFetch('/api/admin/presence', {
    method: 'POST',
    body: { page: _page || (typeof window !== 'undefined' ? window.location.pathname : '') },
  });
}

export async function getSessionDetail(_token, id) {
  return adminFetch(`/api/admin/sessions/${encodeURIComponent(id)}`);
}

export async function deleteSession(_token, id) {
  return adminFetch(`/api/admin/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function bulkDeleteSessions(_token, ids) {
  return adminFetch('/api/admin/sessions', { method: 'DELETE', body: { ids } });
}

export async function forceLogoutSession(_token, id) {
  return adminFetch(`/api/admin/sessions/${encodeURIComponent(id)}/logout`, { method: 'POST' });
}
