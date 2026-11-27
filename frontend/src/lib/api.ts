import type {
  ApplicationCommand,
  Attachment,
  AuditLogEntry,
  BotAccount,
  Channel,
  Guild,
  GuildBan,
  GuildMember,
  Invite,
  Message,
  ReadState,
  Relationship,
  Role,
  User,
  VoiceState,
  Webhook,
} from '../types';

import { apiBaseUrl } from './server';

let accessToken: string | null = localStorage.getItem('clamor_access_token');
let refreshToken: string | null = localStorage.getItem('clamor_refresh_token');

export function setTokens(access: string | null, refresh: string | null) {
  accessToken = access;
  refreshToken = refresh;
  if (access) localStorage.setItem('clamor_access_token', access);
  else localStorage.removeItem('clamor_access_token');
  if (refresh) localStorage.setItem('clamor_refresh_token', refresh);
  else localStorage.removeItem('clamor_refresh_token');
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function getRefreshToken(): string | null {
  return refreshToken;
}

async function tryRefresh(): Promise<boolean> {
  if (!refreshToken) return false;
  try {
    const res = await fetch(`${apiBaseUrl()}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    if (!res.ok) {
      setTokens(null, null);
      return false;
    }
    const data = await res.json();
    setTokens(data.access_token, data.refresh_token);
    return true;
  } catch {
    return false;
  }
}

async function request<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string> | undefined),
  };
  if (accessToken) {
    headers['Authorization'] = `Bearer ${accessToken}`;
  }
  if (!(init.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${apiBaseUrl()}${path}`, { ...init, headers });
  if (res.status === 401 && retry && refreshToken) {
    const refreshed = await tryRefresh();
    if (refreshed) {
      return request<T>(path, init, false);
    }
  }
  if (!res.ok) {
    let errMsg = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (data.error) errMsg = data.error;
    } catch {
      // ignore
    }
    throw new Error(errMsg);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return res.json();
}

export interface AuthResponse {
  access_token: string;
  refresh_token: string;
  user: User;
}

export const api = {
  // Auth
  register: (payload: { username: string; display_name?: string; email: string; password: string }) =>
    request<AuthResponse>('/auth/register', { method: 'POST', body: JSON.stringify(payload) }),
  login: (payload: { email: string; password: string }) =>
    request<AuthResponse>('/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
  logout: () =>
    request<void>('/auth/logout', { method: 'POST', body: JSON.stringify({ refresh_token: refreshToken }) }),

  // Users
  getMe: () => request<User>('/users/@me'),
  updateMe: (payload: Partial<User>) =>
    request<User>('/users/@me', { method: 'PATCH', body: JSON.stringify(payload) }),
  getReadStates: () => request<ReadState[]>('/users/@me/read-states'),

  // Relationships / Friends
  listRelationships: () => request<Relationship[]>('/relationships'),
  sendFriendRequest: (username: string) =>
    request<{ status: string }>('/relationships', { method: 'POST', body: JSON.stringify({ username }) }),
  updateRelationship: (targetId: string, type: 1 | 2) =>
    request<{ status: string }>(`/relationships/${targetId}`, { method: 'PUT', body: JSON.stringify({ type }) }),
  deleteRelationship: (targetId: string) =>
    request<void>(`/relationships/${targetId}`, { method: 'DELETE' }),

  // DMs
  listDMs: () => request<Channel[]>('/dms'),
  createDM: (recipientIds: string[], name?: string) =>
    request<Channel>('/dms', { method: 'POST', body: JSON.stringify({ recipient_ids: recipientIds, name }) }),

  // Guilds
  listGuilds: () => request<Guild[]>('/guilds'),
  createGuild: (payload: { name: string; description?: string; icon_url?: string }) =>
    request<Guild>('/guilds', { method: 'POST', body: JSON.stringify(payload) }),
  getGuild: (guildId: string) => request<Guild>(`/guilds/${guildId}`),
  updateGuild: (guildId: string, payload: Partial<Guild>) =>
    request<Guild>(`/guilds/${guildId}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteGuild: (guildId: string) => request<void>(`/guilds/${guildId}`, { method: 'DELETE' }),

  // Members, Bans, Audit Logs, Voice States
  listMembers: (guildId: string) => request<GuildMember[]>(`/guilds/${guildId}/members`),
  updateMember: (guildId: string, userId: string, nickname: string) =>
    request<{ nickname: string }>(`/guilds/${guildId}/members/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify({ nickname }),
    }),
  removeMember: (guildId: string, userId: string) =>
    request<void>(`/guilds/${guildId}/members/${userId}`, { method: 'DELETE' }),
  listBans: (guildId: string) => request<GuildBan[]>(`/guilds/${guildId}/bans`),
  banMember: (guildId: string, userId: string, reason = '') =>
    request<void>(`/guilds/${guildId}/bans/${userId}`, { method: 'PUT', body: JSON.stringify({ reason }) }),
  unbanMember: (guildId: string, userId: string) =>
    request<void>(`/guilds/${guildId}/bans/${userId}`, { method: 'DELETE' }),
  listAuditLogs: (guildId: string) => request<AuditLogEntry[]>(`/guilds/${guildId}/audit-logs`),
  listVoiceStates: (guildId: string) => request<VoiceState[]>(`/guilds/${guildId}/voice-states`),

  // Roles
  listRoles: (guildId: string) => request<Role[]>(`/guilds/${guildId}/roles`),
  createRole: (guildId: string, payload: { name: string; color?: number; hoist?: boolean; permissions?: string }) =>
    request<Role>(`/guilds/${guildId}/roles`, { method: 'POST', body: JSON.stringify(payload) }),
  updateRole: (guildId: string, roleId: string, payload: Partial<Role>) =>
    request<Role>(`/guilds/${guildId}/roles/${roleId}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteRole: (guildId: string, roleId: string) =>
    request<void>(`/guilds/${guildId}/roles/${roleId}`, { method: 'DELETE' }),
  addMemberRole: (guildId: string, userId: string, roleId: string) =>
    request<void>(`/guilds/${guildId}/members/${userId}/roles/${roleId}`, { method: 'PUT' }),
  removeMemberRole: (guildId: string, userId: string, roleId: string) =>
    request<void>(`/guilds/${guildId}/members/${userId}/roles/${roleId}`, { method: 'DELETE' }),

  // Channels & Threads
  listChannels: (guildId: string) => request<Channel[]>(`/guilds/${guildId}/channels`),
  createChannel: (guildId: string, payload: { name: string; type: number; parent_id?: string | null; topic?: string }) =>
    request<Channel>(`/guilds/${guildId}/channels`, { method: 'POST', body: JSON.stringify(payload) }),
  updateChannel: (channelId: string, payload: Partial<Channel>) =>
    request<Channel>(`/channels/${channelId}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteChannel: (channelId: string) => request<void>(`/channels/${channelId}`, { method: 'DELETE' }),
  sendTyping: (channelId: string) => request<void>(`/channels/${channelId}/typing`, { method: 'POST' }),
  ackChannel: (channelId: string, messageId?: string) =>
    request<void>(`/channels/${channelId}/ack`, { method: 'POST', body: JSON.stringify({ message_id: messageId }) }),
  createThread: (channelId: string, messageId: string, name: string) =>
    request<Channel>(`/channels/${channelId}/messages/${messageId}/threads`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  listThreads: (channelId: string) => request<Channel[]>(`/channels/${channelId}/threads`),

  // Messages, Pins & Reactions
  listMessages: (channelId: string, opts?: { before?: string; after?: string; limit?: number }) => {
    const qs = new URLSearchParams();
    if (opts?.before) qs.set('before', opts.before);
    if (opts?.after) qs.set('after', opts.after);
    if (opts?.limit) qs.set('limit', String(opts.limit));
    const q = qs.toString();
    return request<Message[]>(`/channels/${channelId}/messages${q ? `?${q}` : ''}`);
  },
  sendMessage: (
    channelId: string,
    payload: { content: string; reply_to_id?: string | null; attachments?: Attachment[] }
  ) => request<Message>(`/channels/${channelId}/messages`, { method: 'POST', body: JSON.stringify(payload) }),
  editMessage: (channelId: string, messageId: string, content: string) =>
    request<Message>(`/channels/${channelId}/messages/${messageId}`, {
      method: 'PATCH',
      body: JSON.stringify({ content }),
    }),
  deleteMessage: (channelId: string, messageId: string) =>
    request<void>(`/channels/${channelId}/messages/${messageId}`, { method: 'DELETE' }),
  listPinned: (channelId: string) => request<Message[]>(`/channels/${channelId}/pins`),
  pinMessage: (channelId: string, messageId: string) =>
    request<void>(`/channels/${channelId}/pins/${messageId}`, { method: 'PUT' }),
  unpinMessage: (channelId: string, messageId: string) =>
    request<void>(`/channels/${channelId}/pins/${messageId}`, { method: 'DELETE' }),
  addReaction: (channelId: string, messageId: string, emoji: string) =>
    request<void>(`/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`, {
      method: 'PUT',
    }),
  removeReaction: (channelId: string, messageId: string, emoji: string) =>
    request<void>(`/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`, {
      method: 'DELETE',
    }),

  // Search
  searchMessages: (guildId: string, params: { q?: string; channel_id?: string; author_id?: string; has?: string }) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.channel_id) qs.set('channel_id', params.channel_id);
    if (params.author_id) qs.set('author_id', params.author_id);
    if (params.has) qs.set('has', params.has);
    return request<{ total_results: number; messages: Message[] }>(`/guilds/${guildId}/messages/search?${qs.toString()}`);
  },

  // Invites
  listInvites: (guildId: string) => request<Invite[]>(`/guilds/${guildId}/invites`),
  createInvite: (guildId: string, payload?: { max_uses?: number; max_age_seconds?: number }) =>
    request<Invite>(`/guilds/${guildId}/invites`, { method: 'POST', body: JSON.stringify(payload ?? {}) }),
  getInvite: (code: string) => request<Invite>(`/invites/${code}`),
  acceptInvite: (code: string) => request<Guild>(`/invites/${code}/accept`, { method: 'POST' }),
  deleteInvite: (code: string) => request<void>(`/invites/${code}`, { method: 'DELETE' }),

  // Webhooks
  listWebhooks: (guildId: string) => request<Webhook[]>(`/guilds/${guildId}/webhooks`),
  createWebhook: (channelId: string, name: string) =>
    request<Webhook>(`/channels/${channelId}/webhooks`, { method: 'POST', body: JSON.stringify({ name }) }),
  deleteWebhook: (webhookId: string) => request<void>(`/webhooks/${webhookId}`, { method: 'DELETE' }),

  // Bots & Developer Portal
  listMyBots: () => request<BotAccount[]>('/bots'),
  createBot: (payload: { username: string; display_name?: string; bio?: string }) =>
    request<BotAccount>('/bots', { method: 'POST', body: JSON.stringify(payload) }),
  resetBotToken: (botId: string) =>
    request<{ token: string }>(`/bots/${botId}/reset-token`, { method: 'POST' }),
  deleteBot: (botId: string) => request<void>(`/bots/${botId}`, { method: 'DELETE' }),
  addBotToGuild: (guildId: string, botId: string) =>
    request<GuildMember>(`/guilds/${guildId}/bots/${botId}`, { method: 'POST' }),

  // Slash Commands & Interactions
  listGuildCommands: (guildId: string) => request<ApplicationCommand[]>(`/guilds/${guildId}/commands`),
  triggerInteraction: (payload: {
    type: 2 | 3;
    application_id: string;
    channel_id: string;
    guild_id?: string | null;
    message_id?: string | null;
    data: Record<string, unknown>;
  }) => request<{ id: string }>('/interactions', { method: 'POST', body: JSON.stringify(payload) }),

  // Instance Admin Control Panel
  adminOverview: () => request<any>('/admin/overview'),
  adminListGuilds: () => request<any[]>('/admin/guilds'),
  adminDeleteGuild: (guildId: string) => request<void>(`/admin/guilds/${guildId}`, { method: 'DELETE' }),
  adminListUsers: (q = '') => request<any[]>(`/admin/users${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  adminUserAudit: (userId: string) => request<any>(`/admin/users/${userId}/audit`),
  adminBanUser: (userId: string, reason = '') =>
    request<{ banned: boolean }>(`/admin/users/${userId}/ban`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  adminUnbanUser: (userId: string) =>
    request<{ banned: boolean }>(`/admin/users/${userId}/unban`, { method: 'POST' }),
  adminDeleteUser: (userId: string, purgeMessages = false) =>
    request<{ deleted: boolean }>(
      `/admin/users/${userId}${purgeMessages ? '?purge_messages=true' : ''}`,
      { method: 'DELETE' },
    ),
  adminSetUserAdmin: (userId: string, isAdmin: boolean) =>
    request<{ is_admin: boolean }>(`/admin/users/${userId}/admin`, {
      method: 'POST',
      body: JSON.stringify({ is_admin: isAdmin }),
    }),
  adminBotStats: () => request<any>('/admin/bots'),

  // Uploads
  uploadFile: async (file: File): Promise<Attachment> => {
    const form = new FormData();
    form.append('file', file);
    return request<Attachment>('/uploads', { method: 'POST', body: form });
  },
};
