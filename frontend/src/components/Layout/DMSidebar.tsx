import { Bell, BellOff, CheckCheck, Copy, Search, ShieldBan, Users } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuthStore } from '../../stores/authStore';
import { useChatStore } from '../../stores/chatStore';
import { useUIStore, type ContextMenuItem } from '../../stores/uiStore';
import { Avatar } from '../Common/Avatar';
import { VoiceBar } from '../Voice/VoiceBar';
import { UserPanel } from './UserPanel';

export function DMSidebar() {
  const { user } = useAuthStore();
  const {
    dms,
    activeChannelId,
    unreadByChannel,
    mutedChannels,
    selectChannel,
    markChannelRead,
    toggleMuteChannel,
    relationships,
    refreshRelationships,
  } = useChatStore();
  const { openModal, openContextMenu, setMobileNavOpen } = useUIStore();

  const incomingCount = relationships.filter((r) => r.type === 3).length;

  return (
    <aside className="flex-1 min-w-0 md:flex-none md:w-60 md:shrink-0 bg-[#2b2d31] flex flex-col select-none">
      {/* Quick Switcher Search Button */}
      <div className="h-12 px-2.5 flex items-center border-b border-[#1e1f22]">
        <button
          onClick={() => openModal('quick_switcher')}
          className="w-full h-7 px-2 rounded bg-[#1e1f22] text-xs text-[#949ba4] hover:text-[#dbdee1] flex items-center justify-between cursor-pointer"
        >
          <span className="truncate">Find or start a conversation</span>
          <Search className="w-3.5 h-3.5 shrink-0" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto thin-scrollbar px-2 py-2 space-y-1">
        {/* Friends Button */}
        <button
          onClick={() => {
            setMobileNavOpen(false);
            void selectChannel(null);
          }}
          className={`w-full flex items-center justify-between px-2.5 py-2 rounded text-sm font-medium transition-colors cursor-pointer ${
            activeChannelId === null
              ? 'bg-[#404249] text-white'
              : 'text-[#949ba4] hover:bg-[#35373c] hover:text-[#dbdee1]'
          }`}
        >
          <div className="flex items-center gap-3">
            <Users className="w-5 h-5" />
            <span>Friends</span>
          </div>
          {incomingCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-[#f23f43] text-white text-[11px] font-bold">
              {incomingCount}
            </span>
          )}
        </button>

        <div className="pt-4 pb-1 px-2 text-[11px] font-bold uppercase tracking-wider text-[#949ba4]">
          Direct Messages
        </div>

        {dms.length === 0 ? (
          <div className="px-2.5 py-3 text-xs text-[#80848e]">
            No conversations yet. Add a friend to start chatting!
          </div>
        ) : (
          dms.map((dm) => {
            const others = (dm.recipients || []).filter((r) => r.id !== user?.id);
            const primary = others[0];
            const label =
              dm.name ||
              others.map((o) => o.display_name || o.username).join(', ') ||
              'Direct Message';
            const active = activeChannelId === dm.id;
            const isMuted = Boolean(mutedChannels[dm.id]);
            const isUnread = !active && !isMuted && Boolean(unreadByChannel[dm.id]);

            return (
              <button
                key={dm.id}
                onClick={() => {
                  setMobileNavOpen(false);
                  void selectChannel(dm.id);
                }}
                onContextMenu={(e) => {
                  const items: ContextMenuItem[] = [
                    {
                      id: 'mark-read',
                      label: 'Mark As Read',
                      icon: <CheckCheck className="w-4 h-4" />,
                      onClick: () => {
                        markChannelRead(dm.id, null);
                        api.ackChannel(dm.id).catch(() => {});
                      },
                    },
                    {
                      id: 'mute-dm',
                      label: isMuted ? 'Unmute Conversation' : 'Mute / Ignore Conversation',
                      icon: isMuted ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />,
                      onClick: () => toggleMuteChannel(dm.id),
                    },
                    { id: 'div-1', divider: true },
                    {
                      id: 'copy-channel-id',
                      label: 'Copy Channel ID',
                      icon: <Copy className="w-4 h-4" />,
                      onClick: () => void navigator.clipboard.writeText(dm.id),
                    },
                  ];
                  if (primary) {
                    items.push(
                      {
                        id: 'copy-user-id',
                        label: 'Copy User ID',
                        icon: <Copy className="w-4 h-4" />,
                        onClick: () => void navigator.clipboard.writeText(primary.id),
                      },
                      { id: 'div-2', divider: true },
                      {
                        id: 'block',
                        label: `Block ${primary.username}`,
                        icon: <ShieldBan className="w-4 h-4" />,
                        danger: true,
                        onClick: async () => {
                          await api.updateRelationship(primary.id, 2);
                          await refreshRelationships();
                        },
                      }
                    );
                  }
                  openContextMenu(e, items);
                }}
                className={`w-full flex items-center gap-2.5 px-2 py-1.5 rounded text-sm transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#404249] text-white'
                    : isUnread
                    ? 'text-white font-semibold hover:bg-[#35373c]'
                    : isMuted
                    ? 'text-[#80848e]/60 hover:bg-[#35373c]'
                    : 'text-[#949ba4] hover:bg-[#35373c] hover:text-[#dbdee1]'
                }`}
              >
                <Avatar
                  name={label}
                  url={primary?.avatar_url}
                  size="sm"
                  status={primary?.status}
                  showStatus={others.length === 1}
                />
                <div className="min-w-0 flex-1 text-left">
                  <div className="truncate font-medium">{label}</div>
                  {primary?.custom_status && (
                    <div className="text-[11px] text-[#80848e] truncate">{primary.custom_status}</div>
                  )}
                </div>
                {isUnread && <span className="w-2 h-2 rounded-full bg-[#f23f43] shrink-0" />}
                {isMuted && <BellOff className="w-3.5 h-3.5 text-[#80848e] shrink-0" />}
              </button>
            );
          })
        )}
      </div>

      <VoiceBar />
      <UserPanel />
    </aside>
  );
}
