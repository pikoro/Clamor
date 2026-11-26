import React, { useState } from 'react';
import { Check, Copy, Menu, MessageCircle, ShieldBan, UserMinus, UserPlus, Users, X } from 'lucide-react';
import { api } from '../../lib/api';
import { useChatStore } from '../../stores/chatStore';
import { useUIStore, type ContextMenuItem } from '../../stores/uiStore';
import type { Relationship } from '../../types';
import { Avatar } from '../Common/Avatar';

type Tab = 'online' | 'all' | 'pending' | 'blocked' | 'add';

export function FriendsView() {
  const { relationships, refreshRelationships, refreshDMs, selectChannel } = useChatStore();
  const { openContextMenu, setMobileNavOpen } = useUIStore();
  const [tab, setTab] = useState<Tab>('online');
  const [username, setUsername] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const friends = relationships.filter((r) => r.type === 1);
  const onlineFriends = friends.filter((r) => r.user.status && r.user.status !== 'offline');
  const pending = relationships.filter((r) => r.type === 3 || r.type === 4);
  const blocked = relationships.filter((r) => r.type === 2);

  const handleSendRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!username.trim()) return;
    try {
      await api.sendFriendRequest(username.trim());
      setFeedback({ type: 'ok', msg: `Friend request sent to ${username.trim()}!` });
      setUsername('');
      await refreshRelationships();
    } catch (err: any) {
      setFeedback({ type: 'err', msg: err.message || 'Could not send friend request' });
    }
  };

  const startDM = async (targetUserId: string) => {
    try {
      const dm = await api.createDM([targetUserId]);
      await refreshDMs();
      await selectChannel(dm.id);
    } catch (err: any) {
      alert(err.message || 'Failed to open DM');
    }
  };

  const handleRelContextMenu = (e: React.MouseEvent, rel: Relationship) => {
    const items: ContextMenuItem[] = [];
    if (rel.type === 1) {
      items.push({
        id: 'message',
        label: 'Message',
        icon: <MessageCircle className="w-4 h-4" />,
        onClick: () => void startDM(rel.target_id),
      });
    }
    if (rel.type === 3) {
      items.push({
        id: 'accept',
        label: 'Accept Friend Request',
        icon: <Check className="w-4 h-4" />,
        onClick: async () => {
          await api.updateRelationship(rel.target_id, 1);
          await refreshRelationships();
        },
      });
    }
    items.push(
      {
        id: 'copy-username',
        label: 'Copy Username',
        icon: <Copy className="w-4 h-4" />,
        onClick: () => void navigator.clipboard.writeText(rel.user.username),
      },
      {
        id: 'copy-id',
        label: 'Copy User ID',
        icon: <Copy className="w-4 h-4" />,
        onClick: () => void navigator.clipboard.writeText(rel.target_id),
      },
      { id: 'div-1', divider: true },
      {
        id: 'remove',
        label:
          rel.type === 1
            ? 'Remove Friend'
            : rel.type === 2
            ? 'Unblock'
            : rel.type === 3
            ? 'Ignore Request'
            : 'Cancel Request',
        icon: <UserMinus className="w-4 h-4" />,
        danger: true,
        onClick: async () => {
          await api.deleteRelationship(rel.target_id);
          await refreshRelationships();
        },
      }
    );
    if (rel.type !== 2) {
      items.push({
        id: 'block',
        label: `Block ${rel.user.username}`,
        icon: <ShieldBan className="w-4 h-4" />,
        danger: true,
        onClick: async () => {
          await api.updateRelationship(rel.target_id, 2);
          await refreshRelationships();
        },
      });
    }
    openContextMenu(e, items);
  };

  const list =
    tab === 'online' ? onlineFriends : tab === 'all' ? friends : tab === 'pending' ? pending : blocked;

  return (
    <div className="flex-1 flex flex-col bg-[#313338] min-w-0">
      {/* Header */}
      <header className="h-12 px-3 md:px-4 flex items-center gap-3 md:gap-4 border-b border-[#1e1f22] shrink-0 overflow-x-auto thin-scrollbar">
        <button
          onClick={() => setMobileNavOpen(true)}
          aria-label="Open navigation"
          className="md:hidden p-1.5 -ml-1 rounded hover:bg-[#3f4147] text-[#b5bac1] hover:text-white shrink-0 cursor-pointer"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-2 font-bold text-white text-[15px] shrink-0">
          <Users className="w-5 h-5 text-[#949ba4]" />
          <span>Friends</span>
        </div>
        <div className="w-px h-5 bg-[#3f4147] shrink-0" />
        <div className="flex items-center gap-1.5 md:gap-2 text-sm shrink-0">
          {(['online', 'all', 'pending', 'blocked'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-2.5 py-1 rounded capitalize font-medium transition-colors cursor-pointer ${
                tab === t
                  ? 'bg-[#404249] text-white'
                  : 'text-[#b5bac1] hover:bg-[#35373c] hover:text-white'
              }`}
            >
              {t}
              {t === 'pending' && pending.length > 0 && (
                <span className="ml-1.5 px-1.5 py-0.2 rounded-full bg-[#f23f43] text-white text-[11px]">
                  {pending.length}
                </span>
              )}
            </button>
          ))}
          <button
            onClick={() => setTab('add')}
            className={`px-2.5 py-1 rounded font-semibold transition-colors cursor-pointer ${
              tab === 'add'
                ? 'bg-transparent text-[#23a55a]'
                : 'bg-[#248046] hover:bg-[#1a6334] text-white'
            }`}
          >
            Add Friend
          </button>
        </div>
      </header>

      {/* Body */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-6">
        {tab === 'add' ? (
          <div className="max-w-xl">
            <h3 className="text-base font-bold uppercase text-white mb-1">Add Friend</h3>
            <p className="text-sm text-[#949ba4] mb-4">
              You can add friends with their Clamor username.
            </p>
            <form onSubmit={handleSendRequest} className="flex flex-wrap sm:flex-nowrap items-center gap-2 bg-[#1e1f22] p-2 rounded-lg border border-[#3f4147] focus-within:border-[#5865f2]">
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter a username (e.g. alice)"
                className="flex-1 min-w-0 bg-transparent px-2 py-1 text-sm text-white outline-none"
              />
              <button
                type="submit"
                className="w-full sm:w-auto justify-center px-4 py-1.5 rounded bg-[#5865f2] hover:bg-[#4752c4] text-white text-sm font-semibold cursor-pointer flex items-center gap-1.5 shrink-0"
              >
                <UserPlus className="w-4 h-4" />
                Send Request
              </button>
            </form>
            {feedback && (
              <p
                className={`mt-3 text-sm ${
                  feedback.type === 'ok' ? 'text-[#23a55a]' : 'text-[#fa777c]'
                }`}
              >
                {feedback.msg}
              </p>
            )}
          </div>
        ) : (
          <div className="max-w-3xl">
            <div className="text-xs font-bold uppercase tracking-wider text-[#949ba4] mb-3">
              {tab} — {list.length}
            </div>
            {list.length === 0 ? (
              <div className="py-12 text-center text-sm text-[#949ba4]">
                No users here yet.
              </div>
            ) : (
              <div className="divide-y divide-[#3f4147]/50">
                {list.map((rel) => (
                  <div
                    key={rel.target_id}
                    onContextMenu={(e) => handleRelContextMenu(e, rel)}
                    className="flex items-center justify-between py-3 px-2 rounded hover:bg-[#383a40]/60 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar
                        name={rel.user.display_name || rel.user.username}
                        url={rel.user.avatar_url}
                        size="md"
                        status={rel.user.status}
                        showStatus={rel.type === 1}
                      />
                      <div className="min-w-0">
                        <div className="font-semibold text-white text-sm truncate">
                          {rel.user.display_name || rel.user.username}
                          <span className="ml-1.5 text-xs font-normal text-[#949ba4]">
                            @{rel.user.username}
                          </span>
                        </div>
                        <div className="text-xs text-[#949ba4] capitalize">
                          {rel.type === 3
                            ? 'Incoming Friend Request'
                            : rel.type === 4
                            ? 'Outgoing Friend Request'
                            : rel.type === 2
                            ? 'Blocked'
                            : rel.user.custom_status || rel.user.status || 'Offline'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {rel.type === 1 && (
                        <button
                          onClick={() => void startDM(rel.target_id)}
                          title="Message"
                          className="w-9 h-9 rounded-full bg-[#2b2d31] hover:bg-[#1e1f22] text-[#b5bac1] hover:text-white flex items-center justify-center cursor-pointer"
                        >
                          <MessageCircle className="w-4 h-4" />
                        </button>
                      )}
                      {rel.type === 3 && (
                        <button
                          onClick={async () => {
                            await api.updateRelationship(rel.target_id, 1);
                            await refreshRelationships();
                          }}
                          title="Accept"
                          className="w-9 h-9 rounded-full bg-[#2b2d31] hover:bg-[#23a55a] text-[#23a55a] hover:text-white flex items-center justify-center cursor-pointer"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        onClick={async () => {
                          await api.deleteRelationship(rel.target_id);
                          await refreshRelationships();
                        }}
                        title="Remove"
                        className="w-9 h-9 rounded-full bg-[#2b2d31] hover:bg-[#f23f43] text-[#b5bac1] hover:text-white flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
