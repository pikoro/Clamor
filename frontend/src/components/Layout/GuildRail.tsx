import {
  Bell,
  BellOff,
  CheckCheck,
  Compass,
  Copy,
  LogOut,
  Plus,
  Settings,
  Shield,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { api } from '../../lib/api';
import { getInitials } from '../../lib/format';
import { resolveMediaUrl } from '../../lib/server';
import { useAuthStore } from '../../stores/authStore';
import { useChatStore } from '../../stores/chatStore';
import { useUIStore } from '../../stores/uiStore';
import { ChannelType, type Guild } from '../../types';

export function GuildRail() {
  const { user } = useAuthStore();
  const {
    guilds,
    dms,
    channelsByGuild,
    activeGuildId,
    unreadByChannel,
    unreadByGuild,
    mutedGuilds,
    mutedChannels,
    selectGuild,
    markGuildRead,
    toggleMuteGuild,
  } = useChatStore();
  const { openModal, openContextMenu } = useUIStore();

  const hasUnreadDM =
    activeGuildId !== null &&
    dms.some((dm) => unreadByChannel[dm.id] && !mutedChannels[dm.id]);

  const isGuildUnread = (guildId: string) => {
    if (activeGuildId === guildId || mutedGuilds[guildId]) return false;
    if (unreadByGuild[guildId]) return true;
    return (channelsByGuild[guildId] || []).some(
      (c) => unreadByChannel[c.id] && !mutedChannels[c.id]
    );
  };

  const handleGuildContextMenu = (e: React.MouseEvent, g: Guild) => {
    const isOwner = user?.id === g.owner_id;
    const isMuted = Boolean(mutedGuilds[g.id]);
    const channels = channelsByGuild[g.id] || [];

    openContextMenu(e, [
      {
        id: 'mark-read',
        label: 'Mark As Read',
        icon: <CheckCheck className="w-4 h-4" />,
        onClick: async () => {
          markGuildRead(g.id);
          const textChannels = channels.filter(
            (c) => c.type === ChannelType.TEXT || c.type === ChannelType.ANNOUNCEMENT
          );
          await Promise.all(textChannels.map((c) => api.ackChannel(c.id).catch(() => {})));
        },
      },
      {
        id: 'mute-guild',
        label: isMuted ? 'Unmute Server' : 'Mute / Ignore Server',
        icon: isMuted ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />,
        onClick: () => toggleMuteGuild(g.id),
      },
      { id: 'div-1', divider: true },
      {
        id: 'invite',
        label: 'Invite People',
        icon: <UserPlus className="w-4 h-4" />,
        onClick: () => openModal('invite', { guildId: g.id }),
      },
      {
        id: 'create-channel',
        label: 'Create Channel',
        icon: <Plus className="w-4 h-4" />,
        onClick: () => openModal('create_channel', { guildId: g.id }),
      },
      {
        id: 'settings',
        label: 'Server Settings',
        icon: <Settings className="w-4 h-4" />,
        onClick: () => openModal('guild_settings', { guildId: g.id }),
      },
      { id: 'div-2', divider: true },
      {
        id: 'copy-id',
        label: 'Copy Server ID',
        icon: <Copy className="w-4 h-4" />,
        onClick: () => void navigator.clipboard.writeText(g.id),
      },
      { id: 'div-3', divider: true },
      isOwner
        ? {
            id: 'delete-guild',
            label: 'Delete Server',
            icon: <Trash2 className="w-4 h-4" />,
            danger: true,
            onClick: async () => {
              if (confirm(`Delete server "${g.name}" permanently?`)) {
                await api.deleteGuild(g.id);
              }
            },
          }
        : {
            id: 'leave-guild',
            label: 'Leave Server',
            icon: <LogOut className="w-4 h-4" />,
            danger: true,
            onClick: async () => {
              if (user && confirm(`Leave "${g.name}"?`)) {
                await api.removeMember(g.id, user.id);
              }
            },
          },
    ]);
  };

  return (
    <nav className="w-[72px] shrink-0 bg-[#1e1f22] flex flex-col items-center py-3 gap-2 overflow-y-auto thin-scrollbar select-none">
      {/* Home / Direct Messages */}
      <div className="relative group flex items-center justify-center w-full">
        <span
          className={`absolute left-0 w-1 rounded-r-full bg-white transition-all ${
            activeGuildId === null ? 'h-10' : hasUnreadDM ? 'h-2.5' : 'h-0 group-hover:h-5'
          }`}
        />
        <button
          onClick={() => void selectGuild(null)}
          title="Direct Messages & Friends"
          className={`relative w-12 h-12 flex items-center justify-center overflow-hidden transition-all cursor-pointer ${
            activeGuildId === null
              ? 'rounded-[16px] ring-2 ring-[var(--accent)]'
              : 'rounded-[24px] hover:rounded-[16px] opacity-90 hover:opacity-100'
          }`}
        >
          <img src="/clamor-icon.png" alt="Clamor" className="w-full h-full object-cover" />
        </button>
        {hasUnreadDM && (
          <span className="pointer-events-none absolute top-0 right-2.5 w-3 h-3 rounded-full bg-[#f23f43] border-2 border-[#1e1f22]" />
        )}
      </div>

      <div className="w-8 h-[2px] rounded-full bg-[#35363c] my-0.5" />

      {/* User's Guilds */}
      {guilds.map((g) => {
        const active = activeGuildId === g.id;
        const unread = isGuildUnread(g.id);
        const muted = Boolean(mutedGuilds[g.id]);
        return (
          <div key={g.id} className="relative group flex items-center justify-center w-full">
            <span
              className={`absolute left-0 w-1 rounded-r-full bg-white transition-all ${
                active ? 'h-10' : unread ? 'h-2.5' : 'h-0 group-hover:h-5'
              }`}
            />
            <button
              onClick={() => void selectGuild(g.id)}
              onContextMenu={(e) => handleGuildContextMenu(e, g)}
              title={muted ? `${g.name} (Muted)` : g.name}
              className={`w-12 h-12 flex items-center justify-center overflow-hidden font-semibold text-sm transition-all cursor-pointer ${
                active
                  ? 'rounded-[16px] bg-[#5865f2] text-white'
                  : 'rounded-[24px] hover:rounded-[16px] bg-[#313338] hover:bg-[#5865f2] text-[#dbdee1] hover:text-white'
              } ${muted && !active ? 'opacity-50' : ''}`}
            >
              {g.icon_url ? (
                <img src={resolveMediaUrl(g.icon_url)} alt={g.name} className="w-full h-full object-cover" />
              ) : (
                getInitials(g.name)
              )}
            </button>
            {unread && (
              <span className="pointer-events-none absolute top-0 right-2.5 w-3 h-3 rounded-full bg-[#f23f43] border-2 border-[#1e1f22]" />
            )}
          </div>
        );
      })}

      {/* Add / Join Server */}
      <button
        onClick={() => openModal('create_guild')}
        title="Add or Join a Server"
        className="w-12 h-12 rounded-[24px] hover:rounded-[16px] bg-[#313338] hover:bg-[#23a55a] text-[#23a55a] hover:text-white flex items-center justify-center transition-all cursor-pointer"
      >
        <Plus className="w-6 h-6" />
      </button>

      {/* Quick Switcher shortcut */}
      <button
        onClick={() => openModal('quick_switcher')}
        title="Quick Switcher (Ctrl+K)"
        className="w-12 h-12 rounded-[24px] hover:rounded-[16px] bg-[#313338] hover:bg-[#23a55a] text-[#23a55a] hover:text-white flex items-center justify-center transition-all cursor-pointer"
      >
        <Compass className="w-5 h-5" />
      </button>

      {/* Instance Admin Control Panel (visible to instance admins) */}
      {user?.is_admin && (
        <button
          onClick={() => openModal('admin_dashboard')}
          title="Instance Admin Panel"
          className="mt-auto w-12 h-12 rounded-[24px] hover:rounded-[16px] bg-[#313338] hover:bg-[#f23f43] text-[#f0b232] hover:text-white flex items-center justify-center transition-all cursor-pointer"
        >
          <Shield className="w-5 h-5" />
        </button>
      )}
    </nav>
  );
}
