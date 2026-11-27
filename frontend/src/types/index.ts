export type UserStatus = 'online' | 'idle' | 'dnd' | 'offline';

export interface User {
  id: string;
  username: string;
  display_name: string;
  email?: string;
  avatar_url: string;
  banner_url: string;
  bio: string;
  custom_status: string;
  status: UserStatus;
  bot?: boolean;
  is_admin?: boolean;
  is_banned?: boolean;
  ban_reason?: string;
  created_at?: string;
}

export interface BotAccount {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string;
  bio: string;
  token?: string;
  created_at: string;
}

export interface EmbedField {
  name: string;
  value: string;
  inline?: boolean;
}

export interface Embed {
  title?: string;
  description?: string;
  url?: string;
  timestamp?: string;
  color?: number;
  footer?: { text: string; icon_url?: string };
  image?: { url: string };
  thumbnail?: { url: string };
  author?: { name: string; url?: string; icon_url?: string };
  fields?: EmbedField[];
}

export interface MessageComponent {
  type: number; // 1=ActionRow, 2=Button, 3=StringSelect
  style?: number; // 1=Primary, 2=Secondary, 3=Success, 4=Danger, 5=Link
  label?: string;
  custom_id?: string;
  url?: string;
  disabled?: boolean;
  placeholder?: string;
  emoji?: { name?: string };
  options?: { label: string; value: string; description?: string }[];
  components?: MessageComponent[];
}

export interface ApplicationCommandOption {
  type: number;
  name: string;
  description: string;
  required?: boolean;
}

export interface ApplicationCommand {
  id: string;
  application_id: string;
  guild_id?: string | null;
  type: number;
  name: string;
  description: string;
  options?: ApplicationCommandOption[];
  bot_name?: string;
  bot_avatar?: string;
}

export interface Relationship {
  user_id: string;
  target_id: string;
  type: 1 | 2 | 3 | 4; // 1=friend, 2=blocked, 3=incoming, 4=outgoing
  user: User;
  created_at?: string;
}

export interface Role {
  id: string;
  guild_id: string;
  name: string;
  color: number;
  hoist: boolean;
  mentionable: boolean;
  position: number;
  permissions: string;
  is_everyone: boolean;
}

export interface GuildMember {
  guild_id: string;
  user_id: string;
  nickname: string;
  roles: string[];
  user: User;
  joined_at: string;
}

export interface GuildBan {
  guild_id: string;
  user_id: string;
  banned_by?: string;
  reason: string;
  user: User;
  created_at: string;
}

export const ChannelType = {
  TEXT: 0,
  DM: 1,
  VOICE: 2,
  GROUP_DM: 3,
  CATEGORY: 4,
  ANNOUNCEMENT: 5,
  PUBLIC_THREAD: 11,
} as const;

export interface Channel {
  id: string;
  guild_id?: string;
  parent_id?: string | null;
  owner_id?: string;
  type: number;
  name: string;
  topic: string;
  position: number;
  nsfw: boolean;
  rate_limit_per_user: number;
  bitrate: number;
  user_limit: number;
  last_message_id?: string | null;
  origin_message_id?: string | null;
  recipients?: User[];
  created_at?: string;
}

export interface Guild {
  id: string;
  name: string;
  description: string;
  icon_url: string;
  banner_url: string;
  owner_id: string;
  system_channel_id?: string | null;
  member_count?: number;
  channels?: Channel[];
  roles?: Role[];
  created_at?: string;
}

export interface Attachment {
  id: string;
  message_id?: string;
  filename: string;
  content_type: string;
  size: number;
  url: string;
  object_key?: string;
  width?: number;
  height?: number;
}

export interface ReactionSummary {
  emoji: string;
  count: number;
  me: boolean;
}

export interface Message {
  id: string;
  channel_id: string;
  guild_id?: string;
  author_id?: string;
  webhook_id?: string;
  webhook_name?: string;
  author?: User;
  content: string;
  reply_to_id?: string | null;
  reply_to?: Message | null;
  pinned: boolean;
  attachments: Attachment[];
  embeds?: Embed[];
  components?: MessageComponent[];
  reactions: ReactionSummary[];
  thread_id?: string | null;
  edited_at?: string | null;
  created_at: string;
}

export interface Invite {
  code: string;
  guild_id: string;
  guild_name?: string;
  guild_icon?: string;
  channel_id?: string;
  inviter_id?: string;
  inviter?: User;
  max_uses: number;
  uses: number;
  member_count?: number;
  expires_at?: string | null;
  created_at: string;
}

export interface Webhook {
  id: string;
  guild_id: string;
  channel_id: string;
  name: string;
  avatar_url: string;
  token: string;
  created_at: string;
}

export interface AuditLogEntry {
  id: string;
  guild_id: string;
  actor_id?: string;
  actor?: User;
  action: string;
  target_id?: string;
  target_type: string;
  reason: string;
  changes: Record<string, unknown>;
  created_at: string;
}

export interface VoiceState {
  guild_id: string;
  channel_id: string | null;
  user_id: string;
  user?: User;
  self_mute: boolean;
  self_deaf: boolean;
  self_video: boolean;
  self_stream: boolean;
}

export interface ReadState {
  channel_id: string;
  last_read_message_id: string;
  mention_count: number;
}
