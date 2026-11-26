import { useEffect, useRef, useState } from 'react';
import { Plus, Trash2, Upload, X } from 'lucide-react';
import { api } from '../../lib/api';
import { formatTimestamp, getInitials } from '../../lib/format';
import { resolveMediaUrl } from '../../lib/server';
import {
  hasPerm,
  hexToIntColor,
  intToHexColor,
  PermissionLabels,
  Permissions,
  togglePerm,
} from '../../lib/permissions';
import { useAuthStore } from '../../stores/authStore';
import { useChatStore } from '../../stores/chatStore';
import { useUIStore } from '../../stores/uiStore';
import { ChannelType, type AuditLogEntry, type GuildBan, type Invite, type Role, type Webhook } from '../../types';
import { ImageCropModal } from './ImageCropModal';

type Tab = 'overview' | 'roles' | 'members' | 'invites' | 'webhooks' | 'bans' | 'audit';

export function GuildSettingsModal() {
  const { user } = useAuthStore();
  const { guilds, rolesByGuild, membersByGuild, channelsByGuild } = useChatStore();
  const { modalPayload, closeModal } = useUIStore();
  const guildId: string = modalPayload?.guildId;
  const guild = guilds.find((g) => g.id === guildId);

  const [tab, setTab] = useState<Tab>('overview');
  const [name, setName] = useState(guild?.name || '');
  const [description, setDescription] = useState(guild?.description || '');
  const [iconUrl, setIconUrl] = useState(guild?.icon_url || '');
  const [pendingCropFile, setPendingCropFile] = useState<File | null>(null);
  const [uploadingIcon, setUploadingIcon] = useState(false);
  const iconInputRef = useRef<HTMLInputElement>(null);
  const [selectedRole, setSelectedRole] = useState<Role | null>(null);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [webhooks, setWebhooks] = useState<Webhook[]>([]);
  const [bans, setBans] = useState<GuildBan[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  const roles = guildId ? rolesByGuild[guildId] || [] : [];
  const members = guildId ? membersByGuild[guildId] || [] : [];
  const channels = guildId ? (channelsByGuild[guildId] || []).filter((c) => c.type === ChannelType.TEXT) : [];

  useEffect(() => {
    if (!guildId) return;
    if (tab === 'invites') api.listInvites(guildId).then(setInvites).catch(() => {});
    if (tab === 'webhooks') api.listWebhooks(guildId).then(setWebhooks).catch(() => {});
    if (tab === 'bans') api.listBans(guildId).then(setBans).catch(() => {});
    if (tab === 'audit') api.listAuditLogs(guildId).then(setAuditLogs).catch(() => {});
  }, [tab, guildId]);

  if (!guild) return null;
  const isOwner = user?.id === guild.owner_id;

  const handleIconSelected = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      alert('Please select an image file (PNG, JPG, GIF, WebP).');
      return;
    }
    setPendingCropFile(file);
    if (iconInputRef.current) iconInputRef.current.value = '';
  };

  const handleIconCropped = async (croppedFile: File) => {
    setUploadingIcon(true);
    try {
      const uploaded = await api.uploadFile(croppedFile);
      setIconUrl(uploaded.url);
      setPendingCropFile(null);
    } catch (err: any) {
      alert(err.message || 'Failed to upload server icon');
    } finally {
      setUploadingIcon(false);
    }
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'roles', label: 'Roles' },
    { id: 'members', label: 'Members' },
    { id: 'invites', label: 'Invites' },
    { id: 'webhooks', label: 'Webhooks' },
    { id: 'bans', label: 'Bans' },
    { id: 'audit', label: 'Audit Log' },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-[#313338] flex flex-col md:flex-row">
      {/* Navigation: horizontal bar on mobile, sidebar on md+ */}
      <aside className="w-full md:w-60 bg-[#2b2d31] border-b md:border-b-0 md:border-r border-[#1e1f22] p-3 md:p-4 flex flex-col justify-between shrink-0">
        <div>
          <div className="flex items-center justify-between px-2 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#949ba4] truncate">
              {guild.name}
            </span>
            <button
              onClick={closeModal}
              className="md:hidden p-1 rounded text-[#949ba4] hover:text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="flex md:flex-col gap-1 overflow-x-auto md:overflow-visible thin-scrollbar pb-1 md:pb-0">
            {tabs.map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`shrink-0 md:w-full text-left px-2.5 py-1.5 rounded text-sm font-medium cursor-pointer ${
                  tab === t.id ? 'bg-[#404249] text-white' : 'text-[#b5bac1] hover:bg-[#35373c]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {isOwner && (
          <button
            onClick={async () => {
              if (confirm(`Delete server "${guild.name}" permanently?`)) {
                await api.deleteGuild(guild.id);
                closeModal();
              }
            }}
            className="hidden md:flex w-full items-center justify-between px-2.5 py-2 rounded text-sm font-medium text-[#f23f43] hover:bg-[#f23f43]/15 cursor-pointer"
          >
            <span>Delete Server</span>
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </aside>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto p-4 md:p-8 relative">
        <button
          onClick={closeModal}
          className="hidden md:flex fixed top-6 right-8 w-9 h-9 rounded-full border-2 border-[#949ba4] text-[#949ba4] hover:text-white hover:border-white items-center justify-center cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="max-w-3xl">
          {tab === 'overview' && (
            <div className="space-y-5">
              <h2 className="text-xl font-bold text-white">Server Overview</h2>

              <div className="flex items-center gap-4">
                <input
                  ref={iconInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleIconSelected(e.target.files?.[0])}
                />
                <button
                  type="button"
                  onClick={() => iconInputRef.current?.click()}
                  title="Click to upload server icon"
                  className="relative group w-20 h-20 rounded-2xl overflow-hidden bg-[#1e1f22] border border-[#3f4147] flex items-center justify-center text-xl font-bold text-white shrink-0 cursor-pointer"
                >
                  {iconUrl ? (
                    <img
                      src={resolveMediaUrl(iconUrl)}
                      alt={name || guild.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    getInitials(name || guild.name)
                  )}
                  <span className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                    <Upload className="w-5 h-5 text-white" />
                  </span>
                </button>
                <div className="space-y-2">
                  <div className="text-xs text-[#949ba4]">
                    Upload a custom server icon, or leave empty to use the default initials icon.
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={uploadingIcon}
                      onClick={() => iconInputRef.current?.click()}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#5865f2] hover:bg-[#4752c4] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {uploadingIcon ? 'Uploading...' : 'Upload Icon'}
                    </button>
                    {iconUrl && (
                      <button
                        type="button"
                        onClick={() => setIconUrl('')}
                        className="flex items-center gap-1 px-3 py-1.5 rounded bg-[#2b2d31] hover:bg-[#404249] text-xs text-[#dbdee1] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Reset Default
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-[#b5bac1] mb-1.5">Server Name</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full max-w-md rounded bg-[#1e1f22] px-3 py-2 text-sm text-white outline-none focus:ring-2 focus:ring-[#5865f2]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-[#b5bac1] mb-1.5">Description</label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full max-w-md rounded bg-[#1e1f22] px-3 py-2 text-sm text-white outline-none focus:ring-2 focus:ring-[#5865f2]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-[#b5bac1] mb-1.5">
                  Icon URL (Optional — or upload above)
                </label>
                <input
                  value={iconUrl}
                  onChange={(e) => setIconUrl(e.target.value)}
                  placeholder="Leave empty for default icon, or paste image URL"
                  className="w-full max-w-md rounded bg-[#1e1f22] px-3 py-2 text-sm text-white outline-none focus:ring-2 focus:ring-[#5865f2]"
                />
              </div>
              <button
                onClick={async () => {
                  await api.updateGuild(guild.id, { name, description, icon_url: iconUrl });
                  alert('Server updated!');
                }}
                className="px-5 py-2 rounded bg-[#23a55a] hover:bg-[#1a8245] text-white text-sm font-semibold cursor-pointer"
              >
                Save Changes
              </button>
            </div>
          )}

          {tab === 'roles' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-bold text-white">Roles &amp; Permissions</h2>
                <button
                  onClick={async () => {
                    const rl = await api.createRole(guild.id, { name: 'New Role', color: 0x5865f2 });
                    setSelectedRole(rl);
                  }}
                  className="px-3.5 py-1.5 rounded bg-[#5865f2] hover:bg-[#4752c4] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Create Role
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1">
                  {roles.map((r) => (
                    <button
                      key={r.id}
                      onClick={() => setSelectedRole(r)}
                      className={`w-full flex items-center gap-2 px-3 py-2 rounded text-sm text-left cursor-pointer ${
                        selectedRole?.id === r.id ? 'bg-[#404249] text-white' : 'bg-[#2b2d31] text-[#b5bac1]'
                      }`}
                    >
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: intToHexColor(r.color) }}
                      />
                      <span className="truncate flex-1">{r.name}</span>
                    </button>
                  ))}
                </div>

                {selectedRole && (
                  <div className="md:col-span-2 bg-[#2b2d31] rounded-lg p-4 space-y-4 border border-[#1e1f22] min-w-0">
                    <div className="flex items-center justify-between gap-3">
                      <input
                        disabled={selectedRole.is_everyone}
                        value={selectedRole.name}
                        onChange={(e) => setSelectedRole({ ...selectedRole, name: e.target.value })}
                        className="flex-1 rounded bg-[#1e1f22] px-3 py-1.5 text-sm text-white outline-none disabled:opacity-50"
                      />
                      <input
                        type="color"
                        value={intToHexColor(selectedRole.color)}
                        onChange={(e) =>
                          setSelectedRole({ ...selectedRole, color: hexToIntColor(e.target.value) })
                        }
                        className="w-10 h-8 rounded bg-transparent cursor-pointer"
                      />
                      {!selectedRole.is_everyone && (
                        <button
                          onClick={async () => {
                            await api.deleteRole(guild.id, selectedRole.id);
                            setSelectedRole(null);
                          }}
                          className="p-2 rounded text-[#f23f43] hover:bg-[#f23f43]/15 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                      {PermissionLabels.map((p) => {
                        const enabled = hasPerm(selectedRole.permissions, Permissions[p.key]);
                        return (
                          <label
                            key={p.key}
                            className="flex items-center justify-between p-2 rounded hover:bg-[#313338] cursor-pointer"
                          >
                            <div>
                              <div className="text-sm font-medium text-white">{p.label}</div>
                              <div className="text-xs text-[#949ba4]">{p.description}</div>
                            </div>
                            <input
                              type="checkbox"
                              checked={enabled}
                              onChange={() =>
                                setSelectedRole({
                                  ...selectedRole,
                                  permissions: togglePerm(selectedRole.permissions, Permissions[p.key]),
                                })
                              }
                              className="w-4 h-4 accent-[#5865f2]"
                            />
                          </label>
                        );
                      })}
                    </div>

                    <button
                      onClick={async () => {
                        await api.updateRole(guild.id, selectedRole.id, {
                          name: selectedRole.name,
                          color: selectedRole.color,
                          permissions: selectedRole.permissions,
                        });
                        alert('Role saved!');
                      }}
                      className="px-4 py-1.5 rounded bg-[#23a55a] hover:bg-[#1a8245] text-white text-sm font-semibold cursor-pointer"
                    >
                      Save Role
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'members' && (
            <div className="space-y-3">
              <h2 className="text-xl font-bold text-white">Server Members ({members.length})</h2>
              <div className="divide-y divide-[#3f4147]/50">
                {members.map((m) => (
                  <div key={m.user_id} className="py-3 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {m.nickname || m.user.display_name || m.user.username}{' '}
                        <span className="text-xs text-[#949ba4] font-normal">@{m.user.username}</span>
                      </div>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {roles
                          .filter((r) => !r.is_everyone)
                          .map((r) => {
                            const has = m.roles.includes(r.id);
                            return (
                              <button
                                key={r.id}
                                onClick={() =>
                                  void (has
                                    ? api.removeMemberRole(guild.id, m.user_id, r.id)
                                    : api.addMemberRole(guild.id, m.user_id, r.id))
                                }
                                className={`text-[11px] px-2 py-0.5 rounded-full border cursor-pointer ${
                                  has
                                    ? 'bg-[#5865f2]/25 border-[#5865f2] text-white'
                                    : 'bg-[#2b2d31] border-transparent text-[#949ba4]'
                                }`}
                              >
                                {r.name}
                              </button>
                            );
                          })}
                      </div>
                    </div>

                    {m.user_id !== guild.owner_id && (
                      <div className="flex gap-2 shrink-0">
                        <button
                          onClick={() => void api.removeMember(guild.id, m.user_id)}
                          className="px-2.5 py-1 rounded bg-[#2b2d31] hover:bg-[#404249] text-xs text-[#dbdee1] cursor-pointer"
                        >
                          Kick
                        </button>
                        <button
                          onClick={() => void api.banMember(guild.id, m.user_id, 'Banned by moderator')}
                          className="px-2.5 py-1 rounded bg-[#f23f43]/20 hover:bg-[#f23f43] text-xs text-[#f23f43] hover:text-white cursor-pointer"
                        >
                          Ban
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'invites' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-bold text-white">Active Invites</h2>
                <button
                  onClick={async () => {
                    const inv = await api.createInvite(guild.id);
                    setInvites((prev) => [inv, ...prev]);
                  }}
                  className="px-3.5 py-1.5 rounded bg-[#5865f2] text-white text-xs font-semibold cursor-pointer"
                >
                  Generate Invite
                </button>
              </div>
              {invites.map((inv) => (
                <div
                  key={inv.code}
                  className="flex items-center justify-between p-3 rounded bg-[#2b2d31] text-sm"
                >
                  <div>
                    <span className="font-mono font-bold text-white">{inv.code}</span>
                    <span className="ml-3 text-xs text-[#949ba4]">
                      Uses: {inv.uses} {inv.max_uses ? `/ ${inv.max_uses}` : '(unlimited)'}
                    </span>
                  </div>
                  <button
                    onClick={async () => {
                      await api.deleteInvite(inv.code);
                      setInvites((prev) => prev.filter((x) => x.code !== inv.code));
                    }}
                    className="text-[#f23f43] hover:underline text-xs cursor-pointer"
                  >
                    Revoke
                  </button>
                </div>
              ))}
            </div>
          )}

          {tab === 'webhooks' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-bold text-white">Webhooks</h2>
                {channels[0] && (
                  <button
                    onClick={async () => {
                      const h = await api.createWebhook(channels[0].id, 'Clamor Bot Hook');
                      setWebhooks((prev) => [h, ...prev]);
                    }}
                    className="px-3.5 py-1.5 rounded bg-[#5865f2] text-white text-xs font-semibold cursor-pointer"
                  >
                    New Webhook (#{channels[0].name})
                  </button>
                )}
              </div>
              {webhooks.map((h) => (
                <div key={h.id} className="p-3 rounded bg-[#2b2d31] space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white text-sm">{h.name}</span>
                    <button
                      onClick={async () => {
                        await api.deleteWebhook(h.id);
                        setWebhooks((prev) => prev.filter((x) => x.id !== h.id));
                      }}
                      className="text-xs text-[#f23f43] hover:underline cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>
                  <code className="block text-[11px] bg-[#1e1f22] p-2 rounded text-[#949ba4] break-all">
                    POST {window.location.origin}/api/v1/webhooks/{h.id}/{h.token}
                  </code>
                </div>
              ))}
            </div>
          )}

          {tab === 'bans' && (
            <div className="space-y-3">
              <h2 className="text-xl font-bold text-white">Banned Users</h2>
              {bans.length === 0 ? (
                <p className="text-sm text-[#949ba4]">No banned users.</p>
              ) : (
                bans.map((b) => (
                  <div key={b.user_id} className="flex items-center justify-between p-3 rounded bg-[#2b2d31]">
                    <div>
                      <div className="text-sm font-semibold text-white">{b.user.username}</div>
                      <div className="text-xs text-[#949ba4]">{b.reason || 'No reason provided'}</div>
                    </div>
                    <button
                      onClick={async () => {
                        await api.unbanMember(guild.id, b.user_id);
                        setBans((prev) => prev.filter((x) => x.user_id !== b.user_id));
                      }}
                      className="px-3 py-1 rounded bg-[#404249] text-xs text-white cursor-pointer"
                    >
                      Unban
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'audit' && (
            <div className="space-y-2.5">
              <h2 className="text-xl font-bold text-white">Audit Log</h2>
              {auditLogs.map((entry) => (
                <div key={entry.id} className="p-3 rounded bg-[#2b2d31] flex items-center justify-between text-xs">
                  <div>
                    <span className="font-semibold text-white">
                      {entry.actor?.display_name || entry.actor?.username || 'System'}
                    </span>{' '}
                    <span className="px-1.5 py-0.5 rounded bg-[#1e1f22] text-[#949cf7] font-mono">
                      {entry.action}
                    </span>
                    {entry.reason && <span className="ml-2 text-[#949ba4]">({entry.reason})</span>}
                  </div>
                  <span className="text-[#949ba4]">{formatTimestamp(entry.created_at)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      {pendingCropFile && (
        <ImageCropModal
          file={pendingCropFile}
          title="Edit Server Icon"
          shape="rounded"
          onCancel={() => setPendingCropFile(null)}
          onConfirm={handleIconCropped}
        />
      )}
    </div>
  );
}
