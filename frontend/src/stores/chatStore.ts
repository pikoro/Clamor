import { create } from 'zustand';
import { api } from '../lib/api';
import { ChannelType } from '../types';
import type {
  Channel,
  Guild,
  GuildMember,
  Message,
  ReadState,
  Relationship,
  Role,
} from '../types';

interface TypingUser {
  userId: string;
  username: string;
  expiresAt: number;
}

const MUTED_GUILDS_KEY = 'clamor_muted_guilds';
const MUTED_CHANNELS_KEY = 'clamor_muted_channels';

function loadBoolMap(key: string): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function isSnowflakeNewer(a?: string | null, b?: string | null): boolean {
  if (!a) return false;
  if (!b || b === '0') return true;
  try {
    return BigInt(a) > BigInt(b);
  } catch {
    return a > b;
  }
}

interface ChatState {
  guilds: Guild[];
  dms: Channel[];
  relationships: Relationship[];
  channelsByGuild: Record<string, Channel[]>;
  rolesByGuild: Record<string, Role[]>;
  membersByGuild: Record<string, GuildMember[]>;
  messagesByChannel: Record<string, Message[]>;
  hasMoreByChannel: Record<string, boolean>;
  hasMoreAfterByChannel: Record<string, boolean>;
  unreadAnchorByChannel: Record<string, string | null>;
  channelLoadSeq: Record<string, number>;
  typingByChannel: Record<string, TypingUser[]>;
  readStates: Record<string, ReadState>;
  unreadByChannel: Record<string, boolean>;
  unreadByGuild: Record<string, boolean>;
  mutedGuilds: Record<string, boolean>;
  mutedChannels: Record<string, boolean>;
  activeGuildId: string | null; // null = Home (Friends / DMs)
  activeChannelId: string | null;
  activeThread: Channel | null;
  replyingTo: Message | null;

  loadInitialData: () => Promise<void>;
  selectGuild: (guildId: string | null) => Promise<void>;
  selectChannel: (channelId: string | null) => Promise<void>;
  markChannelRead: (channelId: string, guildId?: string | null) => void;
  markGuildRead: (guildId: string) => void;
  toggleMuteGuild: (guildId: string) => void;
  toggleMuteChannel: (channelId: string) => void;
  openThread: (thread: Channel | null) => Promise<void>;
  setReplyingTo: (msg: Message | null) => void;
  loadOlderMessages: (channelId: string) => Promise<void>;
  loadNewerMessages: (channelId: string) => Promise<void>;
  jumpToLatest: (channelId: string) => Promise<void>;
  ackChannelUpTo: (channelId: string, messageId: string, clearBanner?: boolean) => void;
  refreshRelationships: () => Promise<void>;
  refreshDMs: () => Promise<void>;
  handleGatewayEvent: (event: string, data: any, currentUserId?: string) => void;
}

export const useChatStore = create<ChatState>((set, get) => ({
  guilds: [],
  dms: [],
  relationships: [],
  channelsByGuild: {},
  rolesByGuild: {},
  membersByGuild: {},
  messagesByChannel: {},
  hasMoreByChannel: {},
  hasMoreAfterByChannel: {},
  unreadAnchorByChannel: {},
  channelLoadSeq: {},
  typingByChannel: {},
  readStates: {},
  unreadByChannel: {},
  unreadByGuild: {},
  mutedGuilds: loadBoolMap(MUTED_GUILDS_KEY),
  mutedChannels: loadBoolMap(MUTED_CHANNELS_KEY),
  activeGuildId: null,
  activeChannelId: null,
  activeThread: null,
  replyingTo: null,

  loadInitialData: async () => {
    const [guilds, dms, relationships, readStateList] = await Promise.all([
      api.listGuilds(),
      api.listDMs(),
      api.listRelationships(),
      api.getReadStates().catch(() => [] as ReadState[]),
    ]);
    const readStates: Record<string, ReadState> = {};
    for (const rs of readStateList) {
      readStates[rs.channel_id] = rs;
    }
    const mutedChannels = get().mutedChannels;
    const unreadByChannel: Record<string, boolean> = { ...get().unreadByChannel };
    for (const dm of dms) {
      if (mutedChannels[dm.id]) continue;
      if (isSnowflakeNewer(dm.last_message_id, readStates[dm.id]?.last_read_message_id)) {
        unreadByChannel[dm.id] = true;
      }
    }
    set({ guilds, dms, relationships, readStates, unreadByChannel });
  },

  selectGuild: async (guildId) => {
    set({ activeGuildId: guildId, activeThread: null, replyingTo: null });
    if (!guildId) {
      set({ activeChannelId: null });
      return;
    }

    const [channels, roles, members] = await Promise.all([
      api.listChannels(guildId),
      api.listRoles(guildId),
      api.listMembers(guildId),
    ]);

    const { readStates, mutedGuilds, mutedChannels } = get();
    const nextUnreadByChannel = { ...get().unreadByChannel };
    if (!mutedGuilds[guildId]) {
      for (const ch of channels) {
        if (ch.type !== ChannelType.TEXT && ch.type !== ChannelType.ANNOUNCEMENT) continue;
        if (mutedChannels[ch.id]) continue;
        if (isSnowflakeNewer(ch.last_message_id, readStates[ch.id]?.last_read_message_id)) {
          nextUnreadByChannel[ch.id] = true;
        }
      }
    }

    set((s) => ({
      channelsByGuild: { ...s.channelsByGuild, [guildId]: channels },
      rolesByGuild: { ...s.rolesByGuild, [guildId]: roles },
      membersByGuild: { ...s.membersByGuild, [guildId]: members },
      unreadByChannel: nextUnreadByChannel,
    }));

    const firstText = channels.find(
      (c) => c.type === ChannelType.TEXT || c.type === ChannelType.ANNOUNCEMENT
    );
    if (firstText) {
      await get().selectChannel(firstText.id);
    } else {
      set({ activeChannelId: null });
    }
  },

  selectChannel: async (channelId) => {
    set({ activeChannelId: channelId, activeThread: null, replyingTo: null });
    if (!channelId) return;

    const state = get();
    const activeGuildId = state.activeGuildId;
    const prevReadId = state.readStates[channelId]?.last_read_message_id || null;
    const targetChannel =
      (activeGuildId ? state.channelsByGuild[activeGuildId] : undefined)?.find((c) => c.id === channelId) ||
      state.dms.find((c) => c.id === channelId);
    const hasUnread =
      Boolean(state.unreadByChannel[channelId]) ||
      isSnowflakeNewer(targetChannel?.last_message_id, prevReadId);

    // Clear sidebar unread dot immediately upon entering channel
    get().markChannelRead(channelId, activeGuildId);

    if (hasUnread && prevReadId && prevReadId !== '0') {
      // Load context ending at the last viewed message plus unread messages after it
      let beforeInclCursor = prevReadId;
      try {
        beforeInclCursor = (BigInt(prevReadId) + 1n).toString();
      } catch {
        // fallback if non-numeric
      }
      const [beforeMsgs, afterMsgs] = await Promise.all([
        api.listMessages(channelId, { before: beforeInclCursor, limit: 15 }),
        api.listMessages(channelId, { after: prevReadId, limit: 50 }),
      ]);

      const seen = new Set<string>();
      const combined: Message[] = [];
      for (const m of [...beforeMsgs, ...afterMsgs]) {
        if (!seen.has(m.id)) {
          seen.add(m.id);
          combined.push(m);
        }
      }

      set((s) => ({
        messagesByChannel: { ...s.messagesByChannel, [channelId]: combined },
        hasMoreByChannel: { ...s.hasMoreByChannel, [channelId]: beforeMsgs.length >= 15 },
        hasMoreAfterByChannel: { ...s.hasMoreAfterByChannel, [channelId]: afterMsgs.length >= 50 },
        unreadAnchorByChannel: {
          ...s.unreadAnchorByChannel,
          [channelId]: afterMsgs.length > 0 ? prevReadId : null,
        },
        channelLoadSeq: { ...s.channelLoadSeq, [channelId]: (s.channelLoadSeq[channelId] || 0) + 1 },
      }));

      // If no unread messages actually remained after prevReadId, ack latest normally
      if (afterMsgs.length === 0 && combined.length > 0) {
        get().ackChannelUpTo(channelId, combined[combined.length - 1].id, true);
      }
      return;
    }

    const msgs = await api.listMessages(channelId, { limit: 50 });
    set((s) => ({
      messagesByChannel: { ...s.messagesByChannel, [channelId]: msgs },
      hasMoreByChannel: { ...s.hasMoreByChannel, [channelId]: msgs.length >= 50 },
      hasMoreAfterByChannel: { ...s.hasMoreAfterByChannel, [channelId]: false },
      unreadAnchorByChannel: { ...s.unreadAnchorByChannel, [channelId]: null },
      channelLoadSeq: { ...s.channelLoadSeq, [channelId]: (s.channelLoadSeq[channelId] || 0) + 1 },
    }));

    const lastMsg = msgs[msgs.length - 1];
    if (lastMsg) {
      get().ackChannelUpTo(channelId, lastMsg.id, true);
    }
  },

  markChannelRead: (channelId, guildId) => {
    set((s) => {
      const nextChannels = { ...s.unreadByChannel };
      delete nextChannels[channelId];
      const nextGuilds = { ...s.unreadByGuild };
      const gid =
        guildId ??
        Object.keys(s.channelsByGuild).find((g) =>
          (s.channelsByGuild[g] || []).some((c) => c.id === channelId)
        );
      if (gid) {
        const stillUnread = (s.channelsByGuild[gid] || []).some(
          (c) => nextChannels[c.id] && !s.mutedChannels[c.id]
        );
        if (!stillUnread) {
          delete nextGuilds[gid];
        }
      }
      return { unreadByChannel: nextChannels, unreadByGuild: nextGuilds };
    });
  },

  markGuildRead: (guildId) => {
    set((s) => {
      const nextChannels = { ...s.unreadByChannel };
      for (const ch of s.channelsByGuild[guildId] || []) {
        delete nextChannels[ch.id];
      }
      const nextGuilds = { ...s.unreadByGuild };
      delete nextGuilds[guildId];
      return { unreadByChannel: nextChannels, unreadByGuild: nextGuilds };
    });
  },

  toggleMuteGuild: (guildId) => {
    set((s) => {
      const next = { ...s.mutedGuilds };
      if (next[guildId]) {
        delete next[guildId];
      } else {
        next[guildId] = true;
      }
      localStorage.setItem(MUTED_GUILDS_KEY, JSON.stringify(next));
      const nextUnreadGuilds = { ...s.unreadByGuild };
      if (next[guildId]) {
        delete nextUnreadGuilds[guildId];
      }
      return { mutedGuilds: next, unreadByGuild: nextUnreadGuilds };
    });
  },

  toggleMuteChannel: (channelId) => {
    set((s) => {
      const next = { ...s.mutedChannels };
      if (next[channelId]) {
        delete next[channelId];
      } else {
        next[channelId] = true;
      }
      localStorage.setItem(MUTED_CHANNELS_KEY, JSON.stringify(next));
      const nextUnreadChannels = { ...s.unreadByChannel };
      if (next[channelId]) {
        delete nextUnreadChannels[channelId];
      }
      return { mutedChannels: next, unreadByChannel: nextUnreadChannels };
    });
  },

  openThread: async (thread) => {
    set({ activeThread: thread });
    if (!thread) return;
    const msgs = await api.listMessages(thread.id, { limit: 50 });
    set((s) => ({
      messagesByChannel: { ...s.messagesByChannel, [thread.id]: msgs },
      hasMoreByChannel: { ...s.hasMoreByChannel, [thread.id]: msgs.length >= 50 },
    }));
  },

  setReplyingTo: (msg) => set({ replyingTo: msg }),

  loadOlderMessages: async (channelId) => {
    const existing = get().messagesByChannel[channelId] || [];
    if (existing.length === 0) return;
    const oldest = existing[0];
    const older = await api.listMessages(channelId, { before: oldest.id, limit: 50 });
    set((s) => ({
      messagesByChannel: {
        ...s.messagesByChannel,
        [channelId]: [...older, ...(s.messagesByChannel[channelId] || [])],
      },
      hasMoreByChannel: {
        ...s.hasMoreByChannel,
        [channelId]: older.length >= 50,
      },
    }));
  },

  loadNewerMessages: async (channelId) => {
    const existing = get().messagesByChannel[channelId] || [];
    if (existing.length === 0) return;
    const newest = existing[existing.length - 1];
    const newer = await api.listMessages(channelId, { after: newest.id, limit: 50 });
    set((s) => {
      const current = s.messagesByChannel[channelId] || [];
      const seen = new Set(current.map((m) => m.id));
      const appended = [...current];
      for (const m of newer) {
        if (!seen.has(m.id)) {
          seen.add(m.id);
          appended.push(m);
        }
      }
      return {
        messagesByChannel: { ...s.messagesByChannel, [channelId]: appended },
        hasMoreAfterByChannel: { ...s.hasMoreAfterByChannel, [channelId]: newer.length >= 50 },
      };
    });
  },

  jumpToLatest: async (channelId) => {
    const msgs = await api.listMessages(channelId, { limit: 50 });
    set((s) => ({
      messagesByChannel: { ...s.messagesByChannel, [channelId]: msgs },
      hasMoreByChannel: { ...s.hasMoreByChannel, [channelId]: msgs.length >= 50 },
      hasMoreAfterByChannel: { ...s.hasMoreAfterByChannel, [channelId]: false },
      unreadAnchorByChannel: { ...s.unreadAnchorByChannel, [channelId]: null },
      channelLoadSeq: { ...s.channelLoadSeq, [channelId]: (s.channelLoadSeq[channelId] || 0) + 1 },
    }));
    const lastMsg = msgs[msgs.length - 1];
    if (lastMsg) {
      get().ackChannelUpTo(channelId, lastMsg.id, true);
    }
  },

  ackChannelUpTo: (channelId, messageId, clearBanner = false) => {
    const prev = get().readStates[channelId]?.last_read_message_id;
    if (isSnowflakeNewer(messageId, prev)) {
      api.ackChannel(channelId, messageId).catch(() => {});
      set((s) => ({
        readStates: {
          ...s.readStates,
          [channelId]: { channel_id: channelId, last_read_message_id: messageId, mention_count: 0 },
        },
        ...(clearBanner
          ? { unreadAnchorByChannel: { ...s.unreadAnchorByChannel, [channelId]: null } }
          : {}),
      }));
    } else if (clearBanner && get().unreadAnchorByChannel[channelId]) {
      set((s) => ({
        unreadAnchorByChannel: { ...s.unreadAnchorByChannel, [channelId]: null },
      }));
    }
  },

  refreshRelationships: async () => {
    const relationships = await api.listRelationships();
    set({ relationships });
  },

  refreshDMs: async () => {
    const dms = await api.listDMs();
    set({ dms });
  },

  handleGatewayEvent: (event, data, currentUserId) => {
    switch (event) {
      case 'GUILD_CREATE': {
        const g: Guild = data;
        set((s) => {
          const exists = s.guilds.some((x) => x.id === g.id);
          const guilds = exists ? s.guilds.map((x) => (x.id === g.id ? g : x)) : [...s.guilds, g];
          return {
            guilds,
            channelsByGuild: g.channels ? { ...s.channelsByGuild, [g.id]: g.channels } : s.channelsByGuild,
            rolesByGuild: g.roles ? { ...s.rolesByGuild, [g.id]: g.roles } : s.rolesByGuild,
          };
        });
        break;
      }

      case 'GUILD_UPDATE': {
        const g: Guild = data;
        set((s) => ({
          guilds: s.guilds.map((x) => (x.id === g.id ? { ...x, ...g } : x)),
        }));
        break;
      }

      case 'GUILD_DELETE': {
        const id: string = data.id;
        set((s) => ({
          guilds: s.guilds.filter((x) => x.id !== id),
          activeGuildId: s.activeGuildId === id ? null : s.activeGuildId,
          activeChannelId: s.activeGuildId === id ? null : s.activeChannelId,
        }));
        break;
      }

      case 'CHANNEL_CREATE': {
        const ch: Channel = data;
        if (!ch.guild_id) {
          set((s) => ({
            dms: s.dms.some((d) => d.id === ch.id) ? s.dms : [ch, ...s.dms],
          }));
        } else if (ch.type !== ChannelType.PUBLIC_THREAD) {
          set((s) => {
            const list = s.channelsByGuild[ch.guild_id!] || [];
            if (list.some((c) => c.id === ch.id)) return s;
            return {
              channelsByGuild: { ...s.channelsByGuild, [ch.guild_id!]: [...list, ch] },
            };
          });
        }
        break;
      }

      case 'CHANNEL_UPDATE': {
        const ch: Channel = data;
        if (ch.guild_id) {
          set((s) => ({
            channelsByGuild: {
              ...s.channelsByGuild,
              [ch.guild_id!]: (s.channelsByGuild[ch.guild_id!] || []).map((c) => (c.id === ch.id ? ch : c)),
            },
          }));
        }
        break;
      }

      case 'CHANNEL_DELETE': {
        const { id, guild_id } = data;
        set((s) => ({
          channelsByGuild: guild_id
            ? { ...s.channelsByGuild, [guild_id]: (s.channelsByGuild[guild_id] || []).filter((c) => c.id !== id) }
            : s.channelsByGuild,
          activeChannelId: s.activeChannelId === id ? null : s.activeChannelId,
        }));
        break;
      }

      case 'GUILD_ROLE_CREATE': {
        const rl: Role = data;
        set((s) => ({
          rolesByGuild: {
            ...s.rolesByGuild,
            [rl.guild_id]: [...(s.rolesByGuild[rl.guild_id] || []), rl],
          },
        }));
        break;
      }

      case 'GUILD_ROLE_UPDATE': {
        const rl: Role = data;
        set((s) => ({
          rolesByGuild: {
            ...s.rolesByGuild,
            [rl.guild_id]: (s.rolesByGuild[rl.guild_id] || []).map((r) => (r.id === rl.id ? rl : r)),
          },
        }));
        break;
      }

      case 'GUILD_ROLE_DELETE': {
        const { guild_id, role_id } = data;
        set((s) => ({
          rolesByGuild: {
            ...s.rolesByGuild,
            [guild_id]: (s.rolesByGuild[guild_id] || []).filter((r) => r.id !== role_id),
          },
        }));
        break;
      }

      case 'GUILD_MEMBER_ADD': {
        const m: GuildMember = data;
        set((s) => {
          const list = s.membersByGuild[m.guild_id] || [];
          if (list.some((x) => x.user_id === m.user_id)) return s;
          return {
            membersByGuild: { ...s.membersByGuild, [m.guild_id]: [...list, m] },
          };
        });
        break;
      }

      case 'GUILD_MEMBER_UPDATE': {
        const { guild_id, user_id, nickname, roles } = data;
        set((s) => ({
          membersByGuild: {
            ...s.membersByGuild,
            [guild_id]: (s.membersByGuild[guild_id] || []).map((m) =>
              m.user_id === user_id
                ? { ...m, ...(nickname !== undefined ? { nickname } : {}), ...(roles ? { roles } : {}) }
                : m
            ),
          },
        }));
        break;
      }

      case 'GUILD_MEMBER_REMOVE': {
        const { guild_id, user_id } = data;
        set((s) => ({
          membersByGuild: {
            ...s.membersByGuild,
            [guild_id]: (s.membersByGuild[guild_id] || []).filter((m) => m.user_id !== user_id),
          },
        }));
        break;
      }

      case 'MESSAGE_CREATE': {
        const msg: Message = data;
        const isOwn = Boolean(currentUserId && msg.author_id === currentUserId);
        set((s) => {
          const list = s.messagesByChannel[msg.channel_id] || [];
          const alreadyExists = list.some((m) => m.id === msg.id);
          const typing = (s.typingByChannel[msg.channel_id] || []).filter((t) => t.userId !== msg.author_id);

          const isActiveChannel = s.activeChannelId === msg.channel_id;
          const isChannelMuted = Boolean(s.mutedChannels[msg.channel_id]);
          const isGuildMuted = Boolean(msg.guild_id && s.mutedGuilds[msg.guild_id]);

          const nextUnreadChannels = { ...s.unreadByChannel };
          const nextUnreadGuilds = { ...s.unreadByGuild };

          if (!isOwn && !isActiveChannel && !isChannelMuted && !isGuildMuted) {
            nextUnreadChannels[msg.channel_id] = true;
            if (msg.guild_id && s.activeGuildId !== msg.guild_id) {
              nextUnreadGuilds[msg.guild_id] = true;
            }
          }

          const skipAppend = alreadyExists || Boolean(s.hasMoreAfterByChannel[msg.channel_id]);

          return {
            messagesByChannel: skipAppend
              ? s.messagesByChannel
              : { ...s.messagesByChannel, [msg.channel_id]: [...list, msg] },
            typingByChannel: { ...s.typingByChannel, [msg.channel_id]: typing },
            unreadByChannel: nextUnreadChannels,
            unreadByGuild: nextUnreadGuilds,
          };
        });
        const curState = get();
        if (
          curState.activeChannelId === msg.channel_id &&
          !curState.hasMoreAfterByChannel[msg.channel_id] &&
          !curState.unreadAnchorByChannel[msg.channel_id]
        ) {
          get().ackChannelUpTo(msg.channel_id, msg.id, false);
        }
        break;
      }

      case 'MESSAGE_UPDATE': {
        const patch: Partial<Message> & { id: string; channel_id: string } = data;
        set((s) => ({
          messagesByChannel: {
            ...s.messagesByChannel,
            [patch.channel_id]: (s.messagesByChannel[patch.channel_id] || []).map((m) =>
              m.id === patch.id ? { ...m, ...patch } : m
            ),
          },
        }));
        break;
      }

      case 'MESSAGE_DELETE': {
        const { id, channel_id } = data;
        set((s) => ({
          messagesByChannel: {
            ...s.messagesByChannel,
            [channel_id]: (s.messagesByChannel[channel_id] || []).filter((m) => m.id !== id),
          },
        }));
        break;
      }

      case 'MESSAGE_REACTION_ADD': {
        const { channel_id, message_id, emoji, user_id } = data;
        const isMe = user_id === currentUserId;
        set((s) => ({
          messagesByChannel: {
            ...s.messagesByChannel,
            [channel_id]: (s.messagesByChannel[channel_id] || []).map((m) => {
              if (m.id !== message_id) return m;
              const existing = m.reactions.find((r) => r.emoji === emoji);
              if (existing) {
                return {
                  ...m,
                  reactions: m.reactions.map((r) =>
                    r.emoji === emoji ? { ...r, count: r.count + 1, me: r.me || isMe } : r
                  ),
                };
              }
              return { ...m, reactions: [...m.reactions, { emoji, count: 1, me: isMe }] };
            }),
          },
        }));
        break;
      }

      case 'MESSAGE_REACTION_REMOVE': {
        const { channel_id, message_id, emoji, user_id } = data;
        const isMe = user_id === currentUserId;
        set((s) => ({
          messagesByChannel: {
            ...s.messagesByChannel,
            [channel_id]: (s.messagesByChannel[channel_id] || []).map((m) => {
              if (m.id !== message_id) return m;
              return {
                ...m,
                reactions: m.reactions
                  .map((r) =>
                    r.emoji === emoji
                      ? { ...r, count: Math.max(0, r.count - 1), me: isMe ? false : r.me }
                      : r
                  )
                  .filter((r) => r.count > 0),
              };
            }),
          },
        }));
        break;
      }

      case 'TYPING_START': {
        const { channel_id, user_id, username } = data;
        if (user_id === currentUserId) return;
        const expiresAt = Date.now() + 6000;
        set((s) => {
          const cur = (s.typingByChannel[channel_id] || []).filter(
            (t) => t.userId !== user_id && t.expiresAt > Date.now()
          );
          return {
            typingByChannel: {
              ...s.typingByChannel,
              [channel_id]: [...cur, { userId: user_id, username, expiresAt }],
            },
          };
        });
        window.setTimeout(() => {
          set((s) => ({
            typingByChannel: {
              ...s.typingByChannel,
              [channel_id]: (s.typingByChannel[channel_id] || []).filter((t) => t.expiresAt > Date.now()),
            },
          }));
        }, 6100);
        break;
      }

      case 'PRESENCE_UPDATE': {
        const { user_id, status, custom_status } = data;
        set((s) => {
          const membersByGuild: Record<string, GuildMember[]> = {};
          for (const [gid, list] of Object.entries(s.membersByGuild)) {
            membersByGuild[gid] = list.map((m) =>
              m.user_id === user_id
                ? {
                    ...m,
                    user: {
                      ...m.user,
                      status,
                      ...(custom_status !== undefined ? { custom_status } : {}),
                    },
                  }
                : m
            );
          }
          const relationships = s.relationships.map((rel) =>
            rel.target_id === user_id ? { ...rel, user: { ...rel.user, status } } : rel
          );
          return { membersByGuild, relationships };
        });
        break;
      }

      case 'RELATIONSHIP_UPDATE': {
        const rel: Relationship = data;
        set((s) => {
          const exists = s.relationships.some((r) => r.target_id === rel.target_id);
          return {
            relationships: exists
              ? s.relationships.map((r) => (r.target_id === rel.target_id ? rel : r))
              : [rel, ...s.relationships],
          };
        });
        break;
      }

      case 'RELATIONSHIP_REMOVE': {
        const { target_id } = data;
        set((s) => ({
          relationships: s.relationships.filter((r) => r.target_id !== target_id),
        }));
        break;
      }
    }
  },
}));
