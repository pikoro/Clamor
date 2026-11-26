import { useState } from 'react';
import {
  Bell,
  BellOff,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Copy,
  Hash,
  Megaphone,
  MicOff,
  Monitor,
  Pencil,
  Plus,
  Settings,
  Trash2,
  UserPlus,
  Video,
  Volume2,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useChatStore } from '../../stores/chatStore';
import { useUIStore } from '../../stores/uiStore';
import { useVoiceStore } from '../../stores/voiceStore';
import { ChannelType, type Channel } from '../../types';
import { Avatar } from '../Common/Avatar';
import { VoiceBar } from '../Voice/VoiceBar';
import { UserPanel } from './UserPanel';

export function ChannelSidebar() {
  const {
    guilds,
    activeGuildId,
    channelsByGuild,
    activeChannelId,
    unreadByChannel,
    mutedGuilds,
    mutedChannels,
    selectChannel,
    markChannelRead,
    toggleMuteChannel,
  } = useChatStore();
  const { connectedChannelId, voiceStatesByChannel, joinChannel } = useVoiceStore();
  const { openModal, openContextMenu, setMobileNavOpen } = useUIStore();
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [menuOpen, setMenuOpen] = useState(false);

  const guild = guilds.find((g) => g.id === activeGuildId);
  const channels = activeGuildId ? channelsByGuild[activeGuildId] || [] : [];

  if (!guild) return null;

  const categories = channels.filter((c) => c.type === ChannelType.CATEGORY);
  const uncategorized = channels.filter((c) => c.type !== ChannelType.CATEGORY && !c.parent_id);

  const handleChannelContextMenu = (e: React.MouseEvent, ch: Channel) => {
    const isVoice = ch.type === ChannelType.VOICE;
    const isMuted = Boolean(mutedChannels[ch.id]);
    openContextMenu(e, [
      isVoice
        ? {
            id: 'join-voice',
            label: 'Join Voice Channel',
            icon: <Volume2 className="w-4 h-4" />,
            onClick: async () => {
              await selectChannel(ch.id);
              if (connectedChannelId !== ch.id) {
                await joinChannel(guild.id, ch.id, ch.name);
              }
            },
          }
        : {
            id: 'mark-read',
            label: 'Mark As Read',
            icon: <CheckCheck className="w-4 h-4" />,
            onClick: () => {
              markChannelRead(ch.id, guild.id);
              api.ackChannel(ch.id).catch(() => {});
            },
          },
      {
        id: 'mute-channel',
        label: isMuted ? 'Unmute Channel' : 'Mute / Ignore Channel',
        icon: isMuted ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />,
        onClick: () => toggleMuteChannel(ch.id),
      },
      { id: 'div-1', divider: true },
      {
        id: 'invite',
        label: 'Invite People',
        icon: <UserPlus className="w-4 h-4" />,
        onClick: () => openModal('invite', { guildId: guild.id }),
      },
      {
        id: 'edit-channel',
        label: 'Edit Channel',
        icon: <Pencil className="w-4 h-4" />,
        onClick: () => openModal('edit_channel', { channel: ch }),
      },
      { id: 'div-2', divider: true },
      {
        id: 'copy-id',
        label: 'Copy Channel ID',
        icon: <Copy className="w-4 h-4" />,
        onClick: () => void navigator.clipboard.writeText(ch.id),
      },
      { id: 'div-3', divider: true },
      {
        id: 'delete-channel',
        label: 'Delete Channel',
        icon: <Trash2 className="w-4 h-4" />,
        danger: true,
        onClick: async () => {
          if (confirm(`Delete channel "#${ch.name}"?`)) {
            await api.deleteChannel(ch.id);
          }
        },
      },
    ]);
  };

  const handleCategoryContextMenu = (e: React.MouseEvent, cat: Channel) => {
    openContextMenu(e, [
      {
        id: 'create-in-cat',
        label: 'Create Channel',
        icon: <Plus className="w-4 h-4" />,
        onClick: () => openModal('create_channel', { guildId: guild.id, parentId: cat.id }),
      },
      {
        id: 'edit-cat',
        label: 'Edit Category',
        icon: <Pencil className="w-4 h-4" />,
        onClick: () => openModal('edit_channel', { channel: cat }),
      },
      { id: 'div-1', divider: true },
      {
        id: 'copy-id',
        label: 'Copy Category ID',
        icon: <Copy className="w-4 h-4" />,
        onClick: () => void navigator.clipboard.writeText(cat.id),
      },
      { id: 'div-2', divider: true },
      {
        id: 'delete-cat',
        label: 'Delete Category',
        icon: <Trash2 className="w-4 h-4" />,
        danger: true,
        onClick: async () => {
          if (confirm(`Delete category "${cat.name}"?`)) {
            await api.deleteChannel(cat.id);
          }
        },
      },
    ]);
  };

  const renderChannel = (ch: Channel) => {
    const isVoice = ch.type === ChannelType.VOICE;
    const isActive = activeChannelId === ch.id;
    const isVoiceConnected = connectedChannelId === ch.id;
    const voiceUsers = voiceStatesByChannel[ch.id] || [];
    const isMuted = Boolean(mutedChannels[ch.id] || mutedGuilds[guild.id]);
    const isUnread = !isActive && !isMuted && Boolean(unreadByChannel[ch.id]);

    const Icon =
      ch.type === ChannelType.VOICE
        ? Volume2
        : ch.type === ChannelType.ANNOUNCEMENT
        ? Megaphone
        : Hash;

    return (
      <div key={ch.id} className="relative">
        {isUnread && (
          <span className="pointer-events-none absolute -left-1.5 top-1/2 -translate-y-1/2 w-1.5 h-2.5 rounded-r-full bg-white" />
        )}
        <button
          onClick={() => {
            setMobileNavOpen(false);
            if (isVoice) {
              void selectChannel(ch.id);
              if (connectedChannelId !== ch.id) {
                void joinChannel(guild.id, ch.id, ch.name);
              }
            } else {
              void selectChannel(ch.id);
            }
          }}
          onContextMenu={(e) => handleChannelContextMenu(e, ch)}
          className={`w-full flex items-center gap-1.5 px-2 py-1.5 rounded text-sm font-medium transition-colors cursor-pointer group ${
            isActive || isVoiceConnected
              ? 'bg-[#404249] text-white'
              : isUnread
              ? 'text-white font-semibold hover:bg-[#35373c]'
              : isMuted
              ? 'text-[#80848e]/60 hover:bg-[#35373c] hover:text-[#949ba4]'
              : 'text-[#949ba4] hover:bg-[#35373c] hover:text-[#dbdee1]'
          }`}
        >
          <Icon className={`w-4 h-4 shrink-0 ${isVoiceConnected ? 'text-[#23a55a]' : isUnread ? 'text-white' : 'text-[#80848e]'}`} />
          <span className="truncate flex-1 text-left">{ch.name}</span>
          {isUnread && (
            <span className="w-2 h-2 rounded-full bg-[#f23f43] shrink-0" />
          )}
          {mutedChannels[ch.id] && (
            <BellOff className="w-3.5 h-3.5 text-[#80848e] shrink-0" />
          )}
          {ch.nsfw && (
            <span className="text-[10px] px-1 rounded bg-[#f23f43]/20 text-[#f23f43] font-semibold">NSFW</span>
          )}
        </button>

        {/* Voice Channel Participants */}
        {isVoice && voiceUsers.length > 0 && (
          <div className="pl-7 pr-2 py-1 space-y-1">
            {voiceUsers.map((vs) => (
              <div key={vs.user_id} className="flex items-center gap-2 py-0.5 text-xs text-[#b5bac1]">
                <Avatar
                  name={vs.user?.display_name || vs.user?.username || 'User'}
                  url={vs.user?.avatar_url}
                  size="xs"
                />
                <span className="truncate flex-1">{vs.user?.display_name || vs.user?.username}</span>
                {vs.self_video && <Video className="w-3 h-3 text-[#23a55a]" />}
                {vs.self_stream && <Monitor className="w-3 h-3 text-[#5865f2]" />}
                {vs.self_mute && <MicOff className="w-3 h-3 text-[#f23f43]" />}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="flex-1 min-w-0 md:flex-none md:w-60 md:shrink-0 bg-[#2b2d31] flex flex-col select-none">
      {/* Guild Header */}
      <div className="relative">
        <button
          onClick={() => setMenuOpen((o) => !o)}
          className="w-full h-12 px-4 flex items-center justify-between border-b border-[#1e1f22] hover:bg-[#35373c] transition-colors cursor-pointer"
        >
          <span className="font-bold text-[15px] text-white truncate">{guild.name}</span>
          <ChevronDown className={`w-4 h-4 text-[#b5bac1] transition-transform ${menuOpen ? 'rotate-180' : ''}`} />
        </button>

        {menuOpen && (
          <div
            onMouseLeave={() => setMenuOpen(false)}
            className="absolute top-13 left-2 right-2 bg-[#111214] border border-[#1e1f22] rounded-md shadow-xl p-1.5 z-40 space-y-0.5 text-sm"
          >
            <button
              onClick={() => {
                setMenuOpen(false);
                openModal('invite', { guildId: guild.id });
              }}
              className="w-full flex items-center justify-between px-2.5 py-2 rounded text-[#949cf7] hover:bg-[#5865f2] hover:text-white cursor-pointer"
            >
              <span>Invite People</span>
              <UserPlus className="w-4 h-4" />
            </button>
            <button
              onClick={() => {
                setMenuOpen(false);
                openModal('create_channel', { guildId: guild.id });
              }}
              className="w-full flex items-center justify-between px-2.5 py-2 rounded text-[#dbdee1] hover:bg-[#5865f2] hover:text-white cursor-pointer"
            >
              <span>Create Channel</span>
              <Plus className="w-4 h-4" />
            </button>
            <button
              onClick={() => {
                setMenuOpen(false);
                openModal('guild_settings', { guildId: guild.id });
              }}
              className="w-full flex items-center justify-between px-2.5 py-2 rounded text-[#dbdee1] hover:bg-[#5865f2] hover:text-white cursor-pointer"
            >
              <span>Server Settings</span>
              <Settings className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Channels List */}
      <div
        onContextMenu={(e) => {
          if (e.target === e.currentTarget) {
            openContextMenu(e, [
              {
                id: 'create-channel',
                label: 'Create Channel',
                icon: <Plus className="w-4 h-4" />,
                onClick: () => openModal('create_channel', { guildId: guild.id }),
              },
              {
                id: 'invite',
                label: 'Invite People',
                icon: <UserPlus className="w-4 h-4" />,
                onClick: () => openModal('invite', { guildId: guild.id }),
              },
            ]);
          }
        }}
        className="flex-1 overflow-y-auto thin-scrollbar px-2 py-3 space-y-4"
      >
        {uncategorized.length > 0 && <div className="space-y-0.5">{uncategorized.map(renderChannel)}</div>}

        {categories.map((cat) => {
          const isCollapsed = !!collapsed[cat.id];
          const children = channels.filter((c) => c.parent_id === cat.id);
          return (
            <div key={cat.id}>
              <div
                onContextMenu={(e) => handleCategoryContextMenu(e, cat)}
                className="flex items-center justify-between px-1 mb-1 group"
              >
                <button
                  onClick={() => setCollapsed((s) => ({ ...s, [cat.id]: !s[cat.id] }))}
                  className="flex items-center gap-0.5 text-[11px] font-bold uppercase tracking-wider text-[#949ba4] hover:text-[#dbdee1] cursor-pointer"
                >
                  {isCollapsed ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  <span>{cat.name}</span>
                </button>
                <button
                  onClick={() => openModal('create_channel', { guildId: guild.id, parentId: cat.id })}
                  title="Create Channel"
                  className="opacity-0 group-hover:opacity-100 text-[#949ba4] hover:text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
              {!isCollapsed && <div className="space-y-0.5">{children.map(renderChannel)}</div>}
            </div>
          );
        })}
      </div>

      <VoiceBar />
      <UserPanel />
    </aside>
  );
}
