import {
  Copy,
  Crown,
  Gavel,
  MessageCircle,
  Pencil,
  ShieldBan,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { api } from '../../lib/api';
import { intToHexColor } from '../../lib/permissions';
import { useAuthStore } from '../../stores/authStore';
import { useChatStore } from '../../stores/chatStore';
import { useUIStore, type ContextMenuItem } from '../../stores/uiStore';
import type { GuildMember } from '../../types';
import { Avatar } from '../Common/Avatar';

export function MemberSidebar() {
  const { user } = useAuthStore();
  const {
    activeGuildId,
    guilds,
    membersByGuild,
    rolesByGuild,
    refreshDMs,
    selectGuild,
    selectChannel,
    refreshRelationships,
  } = useChatStore();
  const { openContextMenu, setRightDrawer } = useUIStore();

  if (!activeGuildId) return null;

  const guild = guilds.find((g) => g.id === activeGuildId);
  const members = membersByGuild[activeGuildId] || [];
  const roles = rolesByGuild[activeGuildId] || [];
  const roleMap = new Map(roles.map((r) => [r.id, r]));
  const assignableRoles = roles.filter((r) => !r.is_everyone);

  const online = members.filter((m) => m.user.status && m.user.status !== 'offline');
  const offline = members.filter((m) => !m.user.status || m.user.status === 'offline');

  const getHighestColor = (roleIds: string[]) => {
    const memberRoles = roleIds
      .map((id) => roleMap.get(id))
      .filter((r): r is NonNullable<typeof r> => Boolean(r && r.color !== 0))
      .sort((a, b) => b.position - a.position);
    return memberRoles[0] ? intToHexColor(memberRoles[0].color) : undefined;
  };

  const handleMemberContextMenu = (e: React.MouseEvent, m: GuildMember) => {
    const isMe = user?.id === m.user_id;
    const isOwner = guild?.owner_id === m.user_id;
    const items: ContextMenuItem[] = [];

    if (!isMe) {
      items.push(
        {
          id: 'message',
          label: 'Message',
          icon: <MessageCircle className="w-4 h-4" />,
          onClick: async () => {
            const dm = await api.createDM([m.user_id]);
            await refreshDMs();
            await selectGuild(null);
            await selectChannel(dm.id);
          },
        },
        {
          id: 'add-friend',
          label: 'Add Friend',
          icon: <UserPlus className="w-4 h-4" />,
          onClick: async () => {
            await api.sendFriendRequest(m.user.username).catch(() => {});
            await refreshRelationships();
          },
        },
        { id: 'div-1', divider: true }
      );
    }

    items.push({
      id: 'nickname',
      label: isMe ? 'Edit Server Profile (Nickname)' : 'Change Nickname',
      icon: <Pencil className="w-4 h-4" />,
      onClick: async () => {
        const next = window.prompt(
          `Set nickname for ${m.user.username} (leave empty to reset):`,
          m.nickname || ''
        );
        if (next !== null) {
          await api.updateMember(activeGuildId, m.user_id, next).catch((err) => alert(err.message));
        }
      },
    });

    if (assignableRoles.length > 0) {
      items.push({ id: 'div-roles', divider: true });
      for (const r of assignableRoles.slice(0, 6)) {
        const has = m.roles.includes(r.id);
        items.push({
          id: `role-${r.id}`,
          label: `Role: ${r.name}`,
          checked: has,
          onClick: async () => {
            try {
              if (has) {
                await api.removeMemberRole(activeGuildId, m.user_id, r.id);
              } else {
                await api.addMemberRole(activeGuildId, m.user_id, r.id);
              }
            } catch (err: any) {
              alert(err.message || 'Missing permission to manage roles');
            }
          },
        });
      }
    }

    items.push(
      { id: 'div-copy', divider: true },
      {
        id: 'copy-username',
        label: 'Copy Username',
        icon: <Copy className="w-4 h-4" />,
        onClick: () => void navigator.clipboard.writeText(m.user.username),
      },
      {
        id: 'copy-id',
        label: 'Copy User ID',
        icon: <Copy className="w-4 h-4" />,
        onClick: () => void navigator.clipboard.writeText(m.user_id),
      }
    );

    if (!isMe) {
      items.push({ id: 'div-mod', divider: true });
      if (!isOwner) {
        items.push(
          {
            id: 'kick',
            label: `Kick ${m.user.username}`,
            icon: <UserMinus className="w-4 h-4" />,
            danger: true,
            onClick: async () => {
              if (confirm(`Kick ${m.user.username} from ${guild?.name}?`)) {
                await api.removeMember(activeGuildId, m.user_id).catch((err) => alert(err.message));
              }
            },
          },
          {
            id: 'ban',
            label: `Ban ${m.user.username}`,
            icon: <Gavel className="w-4 h-4" />,
            danger: true,
            onClick: async () => {
              const reason = window.prompt(`Reason for banning ${m.user.username}:`, '');
              if (reason !== null) {
                await api.banMember(activeGuildId, m.user_id, reason).catch((err) => alert(err.message));
              }
            },
          }
        );
      }
      items.push({
        id: 'block',
        label: `Block ${m.user.username}`,
        icon: <ShieldBan className="w-4 h-4" />,
        danger: true,
        onClick: async () => {
          await api.updateRelationship(m.user_id, 2);
          await refreshRelationships();
        },
      });
    }

    openContextMenu(e, items);
  };

  const renderGroup = (title: string, list: typeof members, faded = false) => {
    if (list.length === 0) return null;
    return (
      <div className="mb-5">
        <div className="px-2 mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[#949ba4]">
          {title} — {list.length}
        </div>
        <div className="space-y-0.5">
          {list.map((m) => {
            const nameColor = getHighestColor(m.roles);
            const isOwner = guild?.owner_id === m.user_id;
            return (
              <div
                key={m.user_id}
                onContextMenu={(e) => handleMemberContextMenu(e, m)}
                className={`flex items-center gap-2.5 px-2 py-1.5 rounded hover:bg-[#35373c] transition-colors cursor-pointer ${
                  faded ? 'opacity-50 hover:opacity-100' : ''
                }`}
              >
                <Avatar
                  name={m.nickname || m.user.display_name || m.user.username}
                  url={m.user.avatar_url}
                  size="sm"
                  status={m.user.status}
                  showStatus
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1">
                    <span
                      style={nameColor ? { color: nameColor } : undefined}
                      className="text-sm font-medium truncate text-[#dbdee1]"
                    >
                      {m.nickname || m.user.display_name || m.user.username}
                    </span>
                    {isOwner && <Crown className="w-3.5 h-3.5 text-[#f0b232] shrink-0" />}
                  </div>
                  {m.user.custom_status && (
                    <div className="text-[11px] text-[#949ba4] truncate">{m.user.custom_status}</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <aside className="w-60 shrink-0 bg-[#2b2d31] border-l border-[#1e1f22] overflow-y-auto thin-scrollbar px-2 py-4 select-none">
      <div className="lg:hidden flex items-center justify-between px-2 pb-3 mb-3 border-b border-[#1e1f22]">
        <span className="text-xs font-bold uppercase tracking-wider text-white">Members</span>
        <button
          onClick={() => setRightDrawer(null)}
          aria-label="Close members"
          className="p-1 rounded hover:bg-[#35373c] text-[#b5bac1] hover:text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      {renderGroup('Online', online)}
      {renderGroup('Offline', offline, true)}
    </aside>
  );
}
