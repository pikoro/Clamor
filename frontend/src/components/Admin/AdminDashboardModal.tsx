import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  ChevronDown,
  ChevronRight,
  Cpu,
  Database,
  FileText,
  Gavel,
  HardDrive,
  Hash,
  Network,
  RefreshCw,
  Search,
  Server,
  Shield,
  Trash2,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { api } from '../../lib/api';
import { formatFileSize, formatTimestamp } from '../../lib/format';
import { resolveMediaUrl } from '../../lib/server';
import { useAuthStore } from '../../stores/authStore';
import { useUIStore } from '../../stores/uiStore';
import { ChannelType } from '../../types';
import { Avatar } from '../Common/Avatar';

type AdminTab = 'telemetry' | 'servers' | 'users' | 'bots';
type AuditSubTab = 'guilds' | 'messages' | 'uploads' | 'actions';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(val >= 100 ? 0 : 1)} ${units[idx]}`;
}

function formatUptime(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  return `${m}m ${s}s`;
}

function Sparkline({
  values,
  max = 100,
  color = '#5865f2',
}: {
  values: number[];
  max?: number;
  color?: string;
}) {
  if (values.length < 2) {
    return <div className="h-14 flex items-center justify-center text-[11px] text-[#949ba4]">Collecting...</div>;
  }
  const w = 240;
  const h = 56;
  const peak = Math.max(max, ...values, 1);
  const points = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * w;
      const y = h - (Math.min(v, peak) / peak) * (h - 6) - 3;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const areaPoints = `0,${h} ${points} ${w},${h}`;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-14 overflow-visible">
      <polygon points={areaPoints} fill={color} fillOpacity="0.18" />
      <polyline fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" points={points} />
    </svg>
  );
}

export function AdminDashboardModal() {
  const { user: currentUser } = useAuthStore();
  const { closeModal } = useUIStore();

  const [tab, setTab] = useState<AdminTab>('telemetry');
  const [overview, setOverview] = useState<any>(null);
  const [guilds, setGuilds] = useState<any[]>([]);
  const [expandedGuild, setExpandedGuild] = useState<Record<string, boolean>>({});
  const [users, setUsers] = useState<any[]>([]);
  const [userQuery, setUserQuery] = useState('');
  const [selectedAudit, setSelectedAudit] = useState<any>(null);
  const [auditTab, setAuditTab] = useState<AuditSubTab>('guilds');
  const [botStats, setBotStats] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const loadOverview = useCallback(async () => {
    try {
      const data = await api.adminOverview();
      setOverview(data);
      setError(null);
    } catch (e: any) {
      setError(e.message || 'Failed to load telemetry');
    }
  }, []);

  const loadGuilds = useCallback(async () => {
    setLoading(true);
    try {
      setGuilds(await api.adminListGuilds());
    } catch (e: any) {
      setError(e.message || 'Failed to load servers');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadUsers = useCallback(async (q = '') => {
    setLoading(true);
    try {
      setUsers(await api.adminListUsers(q));
    } catch (e: any) {
      setError(e.message || 'Failed to load users');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadBots = useCallback(async () => {
    setLoading(true);
    try {
      setBotStats(await api.adminBotStats());
    } catch (e: any) {
      setError(e.message || 'Failed to load bot stats');
    } finally {
      setLoading(false);
    }
  }, []);

  const openUserAudit = async (userId: string) => {
    try {
      const data = await api.adminUserAudit(userId);
      setSelectedAudit(data);
      setAuditTab('guilds');
    } catch (e: any) {
      alert(e.message || 'Failed to load user audit');
    }
  };

  // Real-time 2s polling when Telemetry tab is open
  useEffect(() => {
    if (tab !== 'telemetry') return;
    void loadOverview();
    const timer = window.setInterval(() => void loadOverview(), 2000);
    return () => clearInterval(timer);
  }, [tab, loadOverview]);

  useEffect(() => {
    if (tab === 'servers') void loadGuilds();
    if (tab === 'users') void loadUsers(userQuery);
    if (tab === 'bots') void loadBots();
  }, [tab, loadGuilds, loadUsers, loadBots, userQuery]);

  const hist: any[] = overview?.history || [];
  const cur = overview?.current;
  const totals = overview?.totals;

  const tabs: { id: AdminTab; label: string; icon: React.ReactNode }[] = [
    { id: 'telemetry', label: 'System & Telemetry', icon: <Activity className="w-4 h-4" /> },
    { id: 'servers', label: 'Servers', icon: <Server className="w-4 h-4" /> },
    { id: 'users', label: 'Users & Audit', icon: <Users className="w-4 h-4" /> },
    { id: 'bots', label: 'Bots & Stats', icon: <Bot className="w-4 h-4" /> },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-[#313338] flex flex-col md:flex-row">
      {/* Sidebar */}
      <aside className="w-full md:w-60 bg-[#2b2d31] border-b md:border-b-0 md:border-r border-[#1e1f22] p-3 md:p-4 flex flex-col shrink-0">
        <div className="flex items-center justify-between px-2 mb-3">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-[#f0b232]" />
            <span className="font-bold text-sm text-white">Instance Admin</span>
          </div>
          <button
            onClick={closeModal}
            className="md:hidden p-1 rounded text-[#949ba4] hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex md:flex-col gap-1 overflow-x-auto md:overflow-visible thin-scrollbar">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => {
                setTab(t.id);
                setSelectedAudit(null);
              }}
              className={`shrink-0 md:w-full flex items-center gap-2.5 px-3 py-2 rounded text-sm font-medium transition-colors cursor-pointer ${
                tab === t.id ? 'bg-[#5865f2] text-white' : 'text-[#b5bac1] hover:bg-[#35373c]'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {overview && (
          <div className="hidden md:block mt-auto pt-4 border-t border-[#1e1f22] text-[11px] text-[#949ba4] space-y-1 px-2">
            <div className="flex justify-between">
              <span>Node ID</span>
              <span className="font-mono text-white">#{overview.node_id}</span>
            </div>
            <div className="flex justify-between">
              <span>Uptime</span>
              <span className="font-mono text-white">{formatUptime(cur?.uptime_seconds || 0)}</span>
            </div>
            <div className="flex justify-between">
              <span>Online</span>
              <span className="font-mono text-[#23a55a]">{overview.online_users} users</span>
            </div>
            {overview.debug_mode && (
              <div className="mt-2 px-2 py-1 rounded bg-[#f0b232]/15 border border-[#f0b232]/40 text-[#f0b232] text-[10px] font-bold uppercase tracking-wider text-center">
                Debug Mode Active
              </div>
            )}
          </div>
        )}
      </aside>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto p-4 md:p-7 relative">
        <button
          onClick={closeModal}
          className="hidden md:flex fixed top-5 right-7 w-9 h-9 rounded-full border-2 border-[#949ba4] text-[#949ba4] hover:text-white hover:border-white items-center justify-center cursor-pointer z-20"
        >
          <X className="w-5 h-5" />
        </button>

        {error && (
          <div className="mb-4 p-3 rounded-lg bg-[#f23f43]/15 border border-[#f23f43]/40 text-sm text-[#fa777c]">
            {error}
          </div>
        )}

        {/* TAB 1: SYSTEM & TELEMETRY */}
        {tab === 'telemetry' && (
          <div className="max-w-6xl space-y-6">
            <div className="flex items-center justify-between pr-12">
              <div>
                <h2 className="text-xl font-bold text-white flex items-center gap-2">
                  Real-Time Server Telemetry
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#23a55a]/20 text-[#23a55a]">
                    <span className="w-2 h-2 rounded-full bg-[#23a55a] animate-pulse" /> LIVE (2s)
                  </span>
                </h2>
                <p className="text-xs text-[#949ba4]">
                  Live CPU, memory, disk, network, WebSocket gateway, and WebRTC SFU utilization.
                </p>
              </div>
              <button
                onClick={() => void loadOverview()}
                className="px-3 py-1.5 rounded bg-[#2b2d31] hover:bg-[#404249] text-xs font-medium text-[#dbdee1] flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
            </div>

            {/* 4 Live Resource Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl bg-[#2b2d31] border border-[#1e1f22] space-y-2">
                <div className="flex items-center justify-between text-xs text-[#949ba4]">
                  <span className="flex items-center gap-1.5 font-semibold uppercase">
                    <Cpu className="w-4 h-4 text-[#5865f2]" /> CPU
                  </span>
                  <span>{cur?.cpu_cores || 0} cores</span>
                </div>
                <div className="text-2xl font-bold text-white">{cur ? `${cur.cpu_percent.toFixed(1)}%` : '—'}</div>
                <Sparkline values={hist.map((s) => s.cpu_percent)} max={100} color="#5865f2" />
                <div className="text-[11px] text-[#949ba4]">Load avg (1m): {cur?.load_avg_1?.toFixed(2) ?? '0.00'}</div>
              </div>

              <div className="p-4 rounded-xl bg-[#2b2d31] border border-[#1e1f22] space-y-2">
                <div className="flex items-center justify-between text-xs text-[#949ba4]">
                  <span className="flex items-center gap-1.5 font-semibold uppercase">
                    <Database className="w-4 h-4 text-[#23a55a]" /> Memory
                  </span>
                  <span>{cur ? `${formatBytes(cur.mem_used_bytes)} / ${formatBytes(cur.mem_total_bytes)}` : '—'}</span>
                </div>
                <div className="text-2xl font-bold text-white">{cur ? `${cur.mem_percent.toFixed(1)}%` : '—'}</div>
                <Sparkline values={hist.map((s) => s.mem_percent)} max={100} color="#23a55a" />
                <div className="text-[11px] text-[#949ba4]">
                  Go Heap: {formatBytes(cur?.go_heap_bytes || 0)} • {cur?.go_goroutines || 0} goroutines
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[#2b2d31] border border-[#1e1f22] space-y-2">
                <div className="flex items-center justify-between text-xs text-[#949ba4]">
                  <span className="flex items-center gap-1.5 font-semibold uppercase">
                    <HardDrive className="w-4 h-4 text-[#f0b232]" /> Disk
                  </span>
                  <span>{cur ? `${formatBytes(cur.disk_used_bytes)} / ${formatBytes(cur.disk_total_bytes)}` : '—'}</span>
                </div>
                <div className="text-2xl font-bold text-white">{cur ? `${cur.disk_percent.toFixed(1)}%` : '—'}</div>
                <Sparkline values={hist.map((s) => s.disk_percent)} max={100} color="#f0b232" />
                <div className="text-[11px] text-[#949ba4]">
                  Uploads stored: {formatBytes(totals?.upload_bytes || 0)}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[#2b2d31] border border-[#1e1f22] space-y-2">
                <div className="flex items-center justify-between text-xs text-[#949ba4]">
                  <span className="flex items-center gap-1.5 font-semibold uppercase">
                    <Network className="w-4 h-4 text-[#00a8fc]" /> Network
                  </span>
                  <span>RX / TX</span>
                </div>
                <div className="text-lg font-bold text-white leading-tight">
                  ↓ {formatBytes(cur?.net_rx_bytes_sec || 0)}/s
                  <span className="block text-sm text-[#00a8fc]">↑ {formatBytes(cur?.net_tx_bytes_sec || 0)}/s</span>
                </div>
                <Sparkline
                  values={hist.map((s) => (s.net_rx_bytes_sec || 0) + (s.net_tx_bytes_sec || 0))}
                  max={1024}
                  color="#00a8fc"
                />
                <div className="text-[11px] text-[#949ba4]">
                  Total: ↓{formatBytes(cur?.net_rx_total_bytes || 0)} / ↑{formatBytes(cur?.net_tx_total_bytes || 0)}
                </div>
              </div>
            </div>

            {/* Live Gateway, Voice & Instance Counters */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {[
                { label: 'Active WS Conns', value: overview?.ws_conns ?? 0 },
                { label: 'Online Users', value: overview?.online_users ?? 0 },
                { label: 'Voice Rooms / Peers', value: `${overview?.voice_rooms ?? 0} / ${overview?.voice_peers ?? 0}` },
                { label: 'Servers', value: totals?.guilds ?? 0 },
                { label: 'Channels', value: totals?.channels ?? 0 },
                { label: 'Total Messages', value: totals?.messages ?? 0 },
                { label: 'Human Users', value: totals?.users ?? 0 },
                { label: 'Banned Users', value: totals?.banned_users ?? 0 },
                { label: 'Bots', value: totals?.bots ?? 0 },
                { label: 'Attachments', value: totals?.attachments ?? 0 },
                { label: 'Slash Commands', value: totals?.commands ?? 0 },
                { label: 'Bot Interactions', value: totals?.interactions ?? 0 },
              ].map((stat) => (
                <div key={stat.label} className="p-3 rounded-lg bg-[#2b2d31] border border-[#1e1f22]">
                  <div className="text-[11px] text-[#949ba4]">{stat.label}</div>
                  <div className="text-lg font-bold text-white mt-0.5">{stat.value}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 2: SERVERS */}
        {tab === 'servers' && (
          <div className="max-w-5xl space-y-4">
            <div className="flex items-center justify-between pr-12">
              <h2 className="text-xl font-bold text-white">Servers ({guilds.length})</h2>
              <button
                onClick={() => void loadGuilds()}
                className="px-3 py-1.5 rounded bg-[#2b2d31] hover:bg-[#404249] text-xs font-medium text-[#dbdee1] flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
            </div>

            {loading && guilds.length === 0 ? (
              <div className="text-sm text-[#949ba4]">Loading servers...</div>
            ) : (
              <div className="space-y-2.5">
                {guilds.map((g) => {
                  const open = Boolean(expandedGuild[g.id]);
                  return (
                    <div key={g.id} className="rounded-xl bg-[#2b2d31] border border-[#1e1f22] overflow-hidden">
                      <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                        <button
                          onClick={() => setExpandedGuild((s) => ({ ...s, [g.id]: !s[g.id] }))}
                          className="flex items-center gap-3 text-left cursor-pointer min-w-0 flex-1"
                        >
                          {open ? (
                            <ChevronDown className="w-4 h-4 text-[#949ba4] shrink-0" />
                          ) : (
                            <ChevronRight className="w-4 h-4 text-[#949ba4] shrink-0" />
                          )}
                          <Avatar name={g.name} url={g.icon_url} size="sm" />
                          <div className="min-w-0">
                            <div className="font-bold text-white text-sm truncate">{g.name}</div>
                            <div className="text-xs text-[#949ba4]">
                              Owner: @{g.owner_username || 'unknown'} • ID: <span className="font-mono">{g.id}</span>
                            </div>
                          </div>
                        </button>

                        <div className="flex flex-wrap items-center gap-3 text-xs text-[#dbdee1]">
                          <span className="px-2 py-1 rounded bg-[#1e1f22]">{g.member_count} users</span>
                          <span className="px-2 py-1 rounded bg-[#1e1f22]">{g.channel_count} channels</span>
                          <span className="px-2 py-1 rounded bg-[#1e1f22]">{g.message_count} msgs</span>
                          <span className="px-2 py-1 rounded bg-[#1e1f22]">{g.upload_count} uploads</span>
                          {g.voice_users > 0 && (
                            <span className="px-2 py-1 rounded bg-[#23a55a]/20 text-[#23a55a] font-semibold">
                              {g.voice_users} in voice
                            </span>
                          )}
                          <button
                            onClick={async () => {
                              if (confirm(`Force-delete server "${g.name}" permanently?`)) {
                                await api.adminDeleteGuild(g.id);
                                await loadGuilds();
                              }
                            }}
                            title="Delete Server"
                            className="p-1.5 rounded text-[#f23f43] hover:bg-[#f23f43]/15 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {open && (
                        <div className="border-t border-[#1e1f22] bg-[#232428] px-4 py-3">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-[#949ba4] mb-2">
                            Channels ({g.channels?.length || 0})
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                            {(g.channels || []).map((c: any) => (
                              <div
                                key={c.id}
                                className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#2b2d31] text-xs"
                              >
                                <span className="flex items-center gap-1.5 text-[#dbdee1] truncate">
                                  {c.type === ChannelType.VOICE ? (
                                    <Volume2 className="w-3.5 h-3.5 text-[#23a55a] shrink-0" />
                                  ) : (
                                    <Hash className="w-3.5 h-3.5 text-[#949ba4] shrink-0" />
                                  )}
                                  <span className="truncate">{c.name}</span>
                                </span>
                                <span className="text-[#949ba4] font-mono shrink-0 ml-2">
                                  {c.message_count} msgs
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: USERS & PER-USER AUDIT */}
        {tab === 'users' && (
          <div className="max-w-6xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pr-12">
              <h2 className="text-xl font-bold text-white">Users &amp; Per-User Audit ({users.length})</h2>
              <div className="flex items-center gap-2 bg-[#1e1f22] px-3 py-1.5 rounded-lg border border-[#3f4147]">
                <Search className="w-4 h-4 text-[#949ba4]" />
                <input
                  value={userQuery}
                  onChange={(e) => setUserQuery(e.target.value)}
                  placeholder="Search username or email..."
                  className="bg-transparent text-sm text-white outline-none w-56"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
              {/* Users Table */}
              <div className={`${selectedAudit ? 'lg:col-span-2' : 'lg:col-span-5'} space-y-2`}>
                {users.map((u) => (
                  <div
                    key={u.id}
                    className={`p-3 rounded-lg bg-[#2b2d31] border flex flex-wrap items-center justify-between gap-2 ${
                      selectedAudit?.user?.id === u.id ? 'border-[#5865f2]' : 'border-[#1e1f22]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar name={u.display_name || u.username} url={u.avatar_url} size="sm" status={u.status} showStatus />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white flex items-center gap-1.5 flex-wrap">
                          <span className="truncate">{u.display_name || u.username}</span>
                          {u.is_admin && (
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#f0b232]/20 text-[#f0b232] font-bold">
                              ADMIN
                            </span>
                          )}
                          {u.is_bot && (
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#5865f2] text-white font-bold">
                              BOT
                            </span>
                          )}
                          {u.is_banned && (
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#f23f43] text-white font-bold">
                              BANNED
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#949ba4] truncate">
                          @{u.username} • {u.guild_count} servers • {u.message_count} msgs • {u.upload_count} uploads ({formatBytes(u.upload_bytes)})
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => void openUserAudit(u.id)}
                        className="px-2.5 py-1 rounded bg-[#5865f2] hover:bg-[#4752c4] text-white text-xs font-semibold cursor-pointer"
                      >
                        Audit
                      </button>
                      {u.id !== currentUser?.id && (
                        <>
                          {!u.is_bot && (
                            <button
                              onClick={async () => {
                                await api.adminSetUserAdmin(u.id, !u.is_admin);
                                await loadUsers(userQuery);
                              }}
                              className="px-2 py-1 rounded bg-[#1e1f22] hover:bg-[#404249] text-xs text-[#dbdee1] cursor-pointer"
                            >
                              {u.is_admin ? 'Revoke Admin' : 'Make Admin'}
                            </button>
                          )}
                          {u.is_banned ? (
                            <button
                              onClick={async () => {
                                await api.adminUnbanUser(u.id);
                                await loadUsers(userQuery);
                                if (selectedAudit?.user?.id === u.id) await openUserAudit(u.id);
                              }}
                              className="px-2.5 py-1 rounded bg-[#23a55a] text-white text-xs font-semibold cursor-pointer"
                            >
                              Unban
                            </button>
                          ) : (
                            <button
                              onClick={async () => {
                                const reason = window.prompt(`Global ban reason for @${u.username}:`, '');
                                if (reason !== null) {
                                  await api.adminBanUser(u.id, reason);
                                  await loadUsers(userQuery);
                                  if (selectedAudit?.user?.id === u.id) await openUserAudit(u.id);
                                }
                              }}
                              className="px-2.5 py-1 rounded bg-[#f23f43]/20 hover:bg-[#f23f43] text-[#f23f43] hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                            >
                              <Gavel className="w-3.5 h-3.5" /> Ban
                            </button>
                          )}
                          {overview?.debug_mode && (
                            <button
                              onClick={async () => {
                                if (
                                  window.confirm(
                                    `Permanently delete @${u.username}?\n\nThis will also delete any servers and bots they own and cannot be undone.`,
                                  )
                                ) {
                                  await api.adminDeleteUser(u.id);
                                  if (selectedAudit?.user?.id === u.id) setSelectedAudit(null);
                                  await loadUsers(userQuery);
                                }
                              }}
                              title={`Delete @${u.username} (Debug Mode)`}
                              className="px-2 py-1 rounded bg-[#f23f43]/15 hover:bg-[#f23f43] text-[#f23f43] hover:text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Delete
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Per-User Audit Dossier */}
              {selectedAudit && (
                <div className="lg:col-span-3 rounded-xl bg-[#2b2d31] border border-[#1e1f22] p-4 space-y-4 self-start">
                  <div className="flex items-center justify-between border-b border-[#1e1f22] pb-3">
                    <div className="flex items-center gap-3">
                      <Avatar
                        name={selectedAudit.user.display_name || selectedAudit.user.username}
                        url={selectedAudit.user.avatar_url}
                        size="md"
                      />
                      <div>
                        <div className="font-bold text-white">{selectedAudit.user.display_name || selectedAudit.user.username}</div>
                        <div className="text-xs text-[#949ba4]">
                          @{selectedAudit.user.username} • {selectedAudit.user.email}
                        </div>
                        {selectedAudit.user.is_banned && (
                          <div className="text-xs text-[#f23f43] mt-0.5">
                            Globally Banned: {selectedAudit.user.ban_reason || 'No reason provided'}
                          </div>
                        )}
                      </div>
                    </div>
                    <button
                      onClick={() => setSelectedAudit(null)}
                      className="text-[#949ba4] hover:text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Audit Sub-Tabs */}
                  <div className="flex gap-1.5 border-b border-[#1e1f22] pb-2 text-xs">
                    {(
                      [
                        ['guilds', `Servers (${selectedAudit.guilds.length})`],
                        ['messages', `Messages (${selectedAudit.messages.length})`],
                        ['uploads', `Uploads (${selectedAudit.uploads.length})`],
                        ['actions', `Actions (${selectedAudit.actions.length})`],
                      ] as [AuditSubTab, string][]
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        onClick={() => setAuditTab(id)}
                        className={`px-2.5 py-1 rounded font-semibold cursor-pointer ${
                          auditTab === id ? 'bg-[#5865f2] text-white' : 'bg-[#1e1f22] text-[#b5bac1]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="max-h-[55vh] overflow-y-auto space-y-2 pr-1">
                    {auditTab === 'guilds' &&
                      (selectedAudit.guilds.length === 0 ? (
                        <div className="text-xs text-[#949ba4]">Not a member of any server.</div>
                      ) : (
                        selectedAudit.guilds.map((g: any) => (
                          <div key={g.guild_id} className="p-2.5 rounded bg-[#313338] flex justify-between text-xs">
                            <div>
                              <span className="font-semibold text-white">{g.guild_name}</span>
                              {g.nickname && <span className="ml-2 text-[#949ba4]">(nick: {g.nickname})</span>}
                            </div>
                            <span className="text-[#949ba4]">Joined {formatTimestamp(g.joined_at)}</span>
                          </div>
                        ))
                      ))}

                    {auditTab === 'messages' &&
                      (selectedAudit.messages.length === 0 ? (
                        <div className="text-xs text-[#949ba4]">No messages recorded.</div>
                      ) : (
                        selectedAudit.messages.map((m: any) => (
                          <div key={m.id} className="p-2.5 rounded bg-[#313338] text-xs space-y-1">
                            <div className="flex justify-between text-[#949ba4]">
                              <span className="font-semibold text-[#dbdee1]">
                                {m.guild_name} / #{m.channel_name}
                              </span>
                              <span>{formatTimestamp(m.created_at)}</span>
                            </div>
                            <div className="text-[#dbdee1] whitespace-pre-wrap break-words">{m.content || '(attachment/embed)'}</div>
                          </div>
                        ))
                      ))}

                    {auditTab === 'uploads' &&
                      (selectedAudit.uploads.length === 0 ? (
                        <div className="text-xs text-[#949ba4]">No uploads recorded.</div>
                      ) : (
                        selectedAudit.uploads.map((u: any) => (
                          <a
                            key={u.id}
                            href={resolveMediaUrl(u.url)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-2.5 rounded bg-[#313338] hover:bg-[#383a40] flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <FileText className="w-4 h-4 text-[#5865f2] shrink-0" />
                              <div className="min-w-0">
                                <div className="text-[#00a8fc] font-medium truncate">{u.filename}</div>
                                <div className="text-[11px] text-[#949ba4]">
                                  {u.content_type} • {formatFileSize(u.size)} • {u.guild_name} / #{u.channel_name}
                                </div>
                              </div>
                            </div>
                            <span className="text-[#949ba4] shrink-0">{formatTimestamp(u.created_at)}</span>
                          </a>
                        ))
                      ))}

                    {auditTab === 'actions' &&
                      (selectedAudit.actions.length === 0 ? (
                        <div className="text-xs text-[#949ba4]">No audit log actions recorded.</div>
                      ) : (
                        selectedAudit.actions.map((a: any) => (
                          <div key={a.id} className="p-2.5 rounded bg-[#313338] flex items-center justify-between text-xs gap-2">
                            <div>
                              <span className="px-1.5 py-0.5 rounded bg-[#1e1f22] text-[#949cf7] font-mono mr-2">
                                {a.action}
                              </span>
                              <span className="text-[#dbdee1]">
                                ({a.role}) in <strong>{a.guild_name}</strong>
                              </span>
                              {a.reason && <span className="ml-1.5 text-[#949ba4]">— {a.reason}</span>}
                            </div>
                            <span className="text-[#949ba4] shrink-0">{formatTimestamp(a.created_at)}</span>
                          </div>
                        ))
                      ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: BOTS & AUTOMATION */}
        {tab === 'bots' && (
          <div className="max-w-5xl space-y-5">
            <div className="flex items-center justify-between pr-12">
              <h2 className="text-xl font-bold text-white">Bot Statistics</h2>
              <button
                onClick={() => void loadBots()}
                className="px-3 py-1.5 rounded bg-[#2b2d31] hover:bg-[#404249] text-xs font-medium text-[#dbdee1] flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
            </div>

            {botStats && (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3.5 rounded-lg bg-[#2b2d31] border border-[#1e1f22]">
                    <div className="text-xs text-[#949ba4]">Total Bots</div>
                    <div className="text-2xl font-bold text-white mt-0.5">{botStats.total_bots}</div>
                  </div>
                  <div className="p-3.5 rounded-lg bg-[#2b2d31] border border-[#1e1f22]">
                    <div className="text-xs text-[#949ba4]">Online Bots</div>
                    <div className="text-2xl font-bold text-[#23a55a] mt-0.5">{botStats.online_bots}</div>
                  </div>
                  <div className="p-3.5 rounded-lg bg-[#2b2d31] border border-[#1e1f22]">
                    <div className="text-xs text-[#949ba4]">Bot Messages</div>
                    <div className="text-2xl font-bold text-white mt-0.5">
                      {(botStats.bots || []).reduce((acc: number, b: any) => acc + (b.message_count || 0), 0)}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-lg bg-[#2b2d31] border border-[#1e1f22]">
                    <div className="text-xs text-[#949ba4]">Interactions (24h / Total)</div>
                    <div className="text-2xl font-bold text-white mt-0.5">
                      {(botStats.bots || []).reduce((acc: number, b: any) => acc + (b.interaction_24h || 0), 0)} /{' '}
                      {(botStats.bots || []).reduce((acc: number, b: any) => acc + (b.interaction_total || 0), 0)}
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {(botStats.bots || []).length === 0 ? (
                    <div className="p-6 text-center text-sm text-[#949ba4] bg-[#2b2d31] rounded-xl">
                      No bots registered on this instance yet.
                    </div>
                  ) : (
                    (botStats.bots || []).map((b: any) => (
                      <div key={b.id} className="p-4 rounded-xl bg-[#2b2d31] border border-[#1e1f22] space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <Avatar name={b.display_name || b.username} url={b.avatar_url} size="sm" status={b.status} showStatus />
                            <div>
                              <div className="font-bold text-white text-sm flex items-center gap-2">
                                <span>{b.display_name || b.username}</span>
                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#5865f2] text-white font-bold">BOT</span>
                                {b.is_banned && (
                                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#f23f43] text-white font-bold">BANNED</span>
                                )}
                              </div>
                              <div className="text-xs text-[#949ba4]">
                                Owner: @{b.owner_username} • ID: <span className="font-mono">{b.id}</span>
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="px-2 py-1 rounded bg-[#1e1f22] text-[#dbdee1]">{b.guild_count} servers</span>
                            <span className="px-2 py-1 rounded bg-[#1e1f22] text-[#dbdee1]">{b.message_count} msgs</span>
                            <span className="px-2 py-1 rounded bg-[#1e1f22] text-[#dbdee1]">
                              {b.interaction_24h} / {b.interaction_total} interactions
                            </span>
                            <button
                              onClick={() => {
                                setTab('users');
                                void openUserAudit(b.id);
                              }}
                              className="px-2.5 py-1 rounded bg-[#5865f2] text-white font-semibold cursor-pointer"
                            >
                              Audit
                            </button>
                          </div>
                        </div>

                        {b.commands && b.commands.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {b.commands.map((cmd: string) => (
                              <span
                                key={cmd}
                                className="text-[11px] font-mono px-2 py-0.5 rounded bg-[#1e1f22] text-[#949cf7]"
                              >
                                {cmd}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
