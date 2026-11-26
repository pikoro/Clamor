import React, { useEffect, useRef, useState } from 'react';
import { Bot, Check, ChevronDown, Copy, Globe, KeyRound, LogOut, Palette, Plus, RotateCcw, Trash2, Upload, User as UserIcon, X } from 'lucide-react';
import { api } from '../../lib/api';
import { getServerUrl } from '../../lib/server';
import {
  THEME_COLOR_FIELDS,
  THEME_PRESETS,
  type ThemeId,
} from '../../lib/themes';
import { useAuthStore } from '../../stores/authStore';
import { useChatStore } from '../../stores/chatStore';
import { useThemeStore } from '../../stores/themeStore';
import { useUIStore } from '../../stores/uiStore';
import type { BotAccount, UserStatus } from '../../types';
import { Avatar } from '../Common/Avatar';
import { ImageCropModal } from './ImageCropModal';

const STATUS_OPTIONS: { value: UserStatus; label: string; dotClass: string }[] = [
  { value: 'online', label: 'Online', dotClass: 'bg-[#23a55a]' },
  { value: 'idle', label: 'Idle', dotClass: 'bg-[#f0b232]' },
  { value: 'dnd', label: 'Do Not Disturb', dotClass: 'bg-[#f23f43]' },
  { value: 'offline', label: 'Invisible', dotClass: 'bg-[#80848e]' },
];

type SettingsTab = 'profile' | 'appearance' | 'bots';

export function UserSettingsModal() {
  const { user, updateProfile, logout } = useAuthStore();
  const { guilds } = useChatStore();
  const {
    themeId,
    customColors,
    setTheme,
    setCustomColor,
    loadPresetIntoCustom,
    resetCustomColors,
  } = useThemeStore();
  const { closeModal } = useUIStore();

  const [tab, setTab] = useState<SettingsTab>('profile');
  const [bots, setBots] = useState<BotAccount[]>([]);
  const [newBotName, setNewBotName] = useState('');
  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [targetGuildByBot, setTargetGuildByBot] = useState<Record<string, string>>({});

  useEffect(() => {
    if (tab === 'bots') {
      api.listMyBots().then(setBots).catch(() => {});
    }
  }, [tab]);
  const [displayName, setDisplayName] = useState(user?.display_name || '');
  const [customStatus, setCustomStatus] = useState(user?.custom_status || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatar_url || '');
  const [pendingCropFile, setPendingCropFile] = useState<File | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<UserStatus>(user?.status || 'online');
  const [statusOpen, setStatusOpen] = useState(false);
  const [saved, setSaved] = useState(false);

  if (!user) return null;

  const handleAvatarSelected = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      alert('Please select an image file (PNG, JPG, GIF, WebP).');
      return;
    }
    setPendingCropFile(file);
    if (avatarInputRef.current) avatarInputRef.current.value = '';
  };

  const handleAvatarCropped = async (croppedFile: File) => {
    setUploadingAvatar(true);
    try {
      const uploaded = await api.uploadFile(croppedFile);
      setAvatarUrl(uploaded.url);
      setPendingCropFile(null);
    } catch (err: any) {
      alert(err.message || 'Failed to upload avatar');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateProfile({
      display_name: displayName,
      custom_status: customStatus,
      bio,
      avatar_url: avatarUrl,
      status,
    });
    setSaved(true);
    window.setTimeout(() => setSaved(false), 2000);
  };

  const backgroundFields = THEME_COLOR_FIELDS.filter((f) => f.group === 'backgrounds');
  const foregroundFields = THEME_COLOR_FIELDS.filter((f) => f.group === 'foregrounds');

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-2 sm:p-4">
      <div className="w-full max-w-3xl max-h-[92dvh] sm:max-h-[88vh] bg-[#313338] rounded-xl shadow-2xl border border-[#1e1f22] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3 sm:py-4 border-b border-[#1e1f22] flex items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0">
            <h2 className="text-lg font-bold text-white">User Settings</h2>
            <div className="flex items-center gap-1 bg-[#2b2d31] p-1 rounded-lg border border-[#1e1f22]">
              <button
                type="button"
                onClick={() => setTab('profile')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded text-xs font-semibold transition-colors cursor-pointer ${
                  tab === 'profile'
                    ? 'bg-[#5865f2] text-white'
                    : 'text-[#949ba4] hover:text-white'
                }`}
              >
                <UserIcon className="w-3.5 h-3.5" />
                Profile
              </button>
              <button
                type="button"
                onClick={() => setTab('appearance')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded text-xs font-semibold transition-colors cursor-pointer ${
                  tab === 'appearance'
                    ? 'bg-[#5865f2] text-white'
                    : 'text-[#949ba4] hover:text-white'
                }`}
              >
                <Palette className="w-3.5 h-3.5" />
                Appearance
              </button>
              <button
                type="button"
                onClick={() => setTab('bots')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded text-xs font-semibold transition-colors cursor-pointer ${
                  tab === 'bots'
                    ? 'bg-[#5865f2] text-white'
                    : 'text-[#949ba4] hover:text-white'
                }`}
              >
                <Bot className="w-3.5 h-3.5" />
                Bots &amp; API
              </button>
            </div>
          </div>

          <button onClick={closeModal} className="text-[#949ba4] hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'profile' ? (
            <form onSubmit={handleSave} className="space-y-4">
              <div className="flex items-center gap-4 pb-3 border-b border-[#3f4147]">
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleAvatarSelected(e.target.files?.[0])}
                />
                <button
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                  title="Click to upload profile image"
                  className="relative group rounded-full cursor-pointer shrink-0"
                >
                  <Avatar name={displayName || user.username} url={avatarUrl} size="lg" status={status} showStatus />
                  <span className="absolute inset-0 rounded-full bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                    <Upload className="w-5 h-5 text-white" />
                  </span>
                </button>
                <div className="flex-1 min-w-0">
                  <div className="text-base font-bold text-white">{displayName || user.username}</div>
                  <div className="text-xs text-[#949ba4]">@{user.username} • {user.email}</div>
                  {getServerUrl() && (
                    <div className="text-[11px] text-[#5865f2] font-mono flex items-center gap-1 mt-0.5 truncate">
                      <Globe className="w-3 h-3 shrink-0" />
                      <span className="truncate">{getServerUrl()}</span>
                    </div>
                  )}
                  <div className="flex items-center gap-2 mt-2">
                    <button
                      type="button"
                      disabled={uploadingAvatar}
                      onClick={() => avatarInputRef.current?.click()}
                      className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#5865f2] hover:bg-[#4752c4] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {uploadingAvatar ? 'Uploading...' : 'Upload Avatar'}
                    </button>
                    {avatarUrl && (
                      <button
                        type="button"
                        onClick={() => setAvatarUrl('')}
                        className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#2b2d31] hover:bg-[#404249] text-xs text-[#dbdee1] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Reset Default
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold uppercase text-[#b5bac1] mb-1">Display Name</label>
                  <input
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full rounded bg-[#1e1f22] px-3 py-2 text-sm text-white outline-none focus:ring-2 focus:ring-[#5865f2]"
                  />
                </div>
                <div className="relative">
                  <label className="block text-xs font-bold uppercase text-[#b5bac1] mb-1">Presence</label>
                  <button
                    type="button"
                    onClick={() => setStatusOpen((o) => !o)}
                    className="w-full rounded bg-[#1e1f22] px-3 py-2 text-sm text-white flex items-center justify-between cursor-pointer hover:bg-[#232428] focus:ring-2 focus:ring-[#5865f2] outline-none"
                  >
                    <span className="flex items-center gap-2">
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${
                          STATUS_OPTIONS.find((s) => s.value === status)?.dotClass || 'bg-[#23a55a]'
                        }`}
                      />
                      <span>{STATUS_OPTIONS.find((s) => s.value === status)?.label || 'Online'}</span>
                    </span>
                    <ChevronDown className="w-4 h-4 text-[#949ba4]" />
                  </button>
                  {statusOpen && (
                    <div className="absolute left-0 right-0 mt-1 rounded-md bg-[#111214] border border-[#1e1f22] shadow-xl p-1 z-50 space-y-0.5">
                      {STATUS_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            setStatus(opt.value);
                            setStatusOpen(false);
                          }}
                          className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded text-sm text-left cursor-pointer ${
                            status === opt.value
                              ? 'bg-[#404249] text-white'
                              : 'text-[#dbdee1] hover:bg-[#5865f2] hover:text-white'
                          }`}
                        >
                          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${opt.dotClass}`} />
                          <span>{opt.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-[#b5bac1] mb-1">Custom Status</label>
                <input
                  value={customStatus}
                  onChange={(e) => setCustomStatus(e.target.value)}
                  placeholder="What are you up to?"
                  className="w-full rounded bg-[#1e1f22] px-3 py-2 text-sm text-white outline-none focus:ring-2 focus:ring-[#5865f2]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-[#b5bac1] mb-1">About Me</label>
                <textarea
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full rounded bg-[#1e1f22] px-3 py-2 text-sm text-white outline-none focus:ring-2 focus:ring-[#5865f2] resize-none"
                />
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-[#3f4147]">
                <button
                  type="button"
                  onClick={async () => {
                    closeModal();
                    await logout();
                  }}
                  className="flex items-center gap-1.5 px-3 py-2 rounded text-sm font-medium text-[#f23f43] hover:bg-[#f23f43]/15 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" /> Log Out
                </button>

                <div className="flex items-center gap-3">
                  {saved && <span className="text-xs text-[#23a55a] font-medium">Saved!</span>}
                  <button
                    type="submit"
                    className="px-5 py-2 rounded bg-[#23a55a] hover:bg-[#1a8245] text-white text-sm font-semibold cursor-pointer"
                  >
                    Save Changes
                  </button>
                </div>
              </div>
            </form>
          ) : tab === 'bots' ? (
            <div className="space-y-5">
              <div>
                <h3 className="text-base font-bold text-white mb-1">Discord-Compatible Bot Developer Portal</h3>
                <p className="text-xs text-[#949ba4]">
                  Create bot accounts and connect existing <code className="font-mono">discord.js</code>,{' '}
                  <code className="font-mono">discord.py</code>, or <code className="font-mono">discordgo</code> bots
                  to Clamor&apos;s <code className="font-mono">/api/v10</code> &amp; Gateway v10 API (including Slash Commands, Rich Embeds, and Buttons).
                </p>
              </div>

              {/* Create Bot Form */}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newBotName.trim()) return;
                  try {
                    const created = await api.createBot({ username: newBotName.trim() });
                    setBots((prev) => [created, ...prev]);
                    if (created.token) setRevealedToken(created.token);
                    setNewBotName('');
                  } catch (err: any) {
                    alert(err.message || 'Failed to create bot');
                  }
                }}
                className="flex gap-2"
              >
                <input
                  value={newBotName}
                  onChange={(e) => setNewBotName(e.target.value)}
                  placeholder="New bot username (e.g. helper_bot)"
                  className="flex-1 rounded bg-[#1e1f22] px-3 py-2 text-sm text-white outline-none focus:ring-2 focus:ring-[#5865f2]"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded bg-[#5865f2] hover:bg-[#4752c4] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Create Bot
                </button>
              </form>

              {revealedToken && (
                <div className="p-3 rounded-lg bg-[#23a55a]/15 border border-[#23a55a]/40 space-y-1.5">
                  <div className="text-xs font-bold text-[#23a55a]">
                    Bot Token (copy now — shown once):
                  </div>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 text-xs font-mono bg-[#1e1f22] px-2.5 py-1.5 rounded text-white break-all">
                      {revealedToken}
                    </code>
                    <button
                      type="button"
                      onClick={() => void navigator.clipboard.writeText(revealedToken)}
                      className="px-2.5 py-1.5 rounded bg-[#23a55a] text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" /> Copy
                    </button>
                  </div>
                </div>
              )}

              {/* My Bots List */}
              <div className="space-y-2.5">
                {bots.length === 0 ? (
                  <div className="text-xs text-[#949ba4] py-4 text-center bg-[#2b2d31] rounded-lg">
                    No bots created yet.
                  </div>
                ) : (
                  bots.map((bot) => (
                    <div
                      key={bot.id}
                      className="p-3 rounded-lg bg-[#2b2d31] border border-[#1e1f22] flex flex-wrap items-center justify-between gap-3"
                    >
                      <div>
                        <div className="text-sm font-semibold text-white flex items-center gap-2">
                          <span>{bot.display_name || bot.username}</span>
                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#5865f2] text-white font-bold">
                            BOT
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-[#949ba4]">
                          App ID: {bot.id} • @{bot.username}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {guilds.length > 0 && (
                          <div className="flex items-center gap-1">
                            <select
                              value={targetGuildByBot[bot.id] || guilds[0].id}
                              onChange={(e) =>
                                setTargetGuildByBot((s) => ({ ...s, [bot.id]: e.target.value }))
                              }
                              className="rounded bg-[#1e1f22] px-2 py-1 text-xs text-white outline-none"
                            >
                              {guilds.map((g) => (
                                <option key={g.id} value={g.id}>
                                  {g.name}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={async () => {
                                const gid = targetGuildByBot[bot.id] || guilds[0].id;
                                try {
                                  await api.addBotToGuild(gid, bot.id);
                                  alert('Bot added to server!');
                                } catch (err: any) {
                                  alert(err.message || 'Failed to add bot');
                                }
                              }}
                              className="px-2.5 py-1 rounded bg-[#23a55a] hover:bg-[#1a8245] text-white text-xs font-semibold cursor-pointer"
                            >
                              Add to Server
                            </button>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await api.resetBotToken(bot.id);
                            setRevealedToken(res.token);
                          }}
                          className="px-2.5 py-1 rounded bg-[#1e1f22] hover:bg-[#404249] text-xs text-[#dbdee1] flex items-center gap-1 cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5" /> Reset Token
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (confirm(`Delete bot @${bot.username}?`)) {
                              await api.deleteBot(bot.id);
                              setBots((prev) => prev.filter((x) => x.id !== bot.id));
                            }
                          }}
                          className="p-1.5 rounded text-[#f23f43] hover:bg-[#f23f43]/15 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* discord.js v14 Quick Start Snippet */}
              <div className="p-3 rounded-lg bg-[#1e1f22] border border-[#2b2d31] space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#949ba4]">
                  Connect a discord.js v14 Bot
                </div>
                <pre className="text-[11px] font-mono text-[#dbdee1] overflow-x-auto">
{`const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  rest: { api: "${getServerUrl() || window.location.origin}/api" },
});
client.login(process.env.CLAMOR_BOT_TOKEN);`}
                </pre>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Built-in + Custom Theme Selector */}
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#949ba4] mb-3">
                  Select Theme
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  {THEME_PRESETS.map((preset) => {
                    const active = themeId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setTheme(preset.id)}
                        className={`relative p-2.5 rounded-lg border-2 text-left transition-all cursor-pointer bg-[#2b2d31] ${
                          active ? 'border-[#5865f2]' : 'border-transparent hover:border-[#404249]'
                        }`}
                      >
                        <div className="flex items-center gap-1 mb-2">
                          <span
                            className="w-4 h-4 rounded-sm border border-black/20"
                            style={{ backgroundColor: preset.colors.bgRail }}
                          />
                          <span
                            className="w-4 h-4 rounded-sm border border-black/20"
                            style={{ backgroundColor: preset.colors.bgSidebar }}
                          />
                          <span
                            className="w-4 h-4 rounded-sm border border-black/20"
                            style={{ backgroundColor: preset.colors.bgPrimary }}
                          />
                          <span
                            className="w-4 h-4 rounded-sm border border-black/20"
                            style={{ backgroundColor: preset.colors.accent }}
                          />
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-white">{preset.name}</span>
                          {active && <Check className="w-3.5 h-3.5 text-[#5865f2]" />}
                        </div>
                      </button>
                    );
                  })}

                  {/* Custom Theme Card */}
                  <button
                    type="button"
                    onClick={() => setTheme('custom')}
                    className={`relative p-2.5 rounded-lg border-2 text-left transition-all cursor-pointer bg-[#2b2d31] ${
                      themeId === 'custom' ? 'border-[#5865f2]' : 'border-transparent hover:border-[#404249]'
                    }`}
                  >
                    <div className="flex items-center gap-1 mb-2">
                      <span
                        className="w-4 h-4 rounded-sm border border-black/20"
                        style={{ backgroundColor: customColors.bgRail }}
                      />
                      <span
                        className="w-4 h-4 rounded-sm border border-black/20"
                        style={{ backgroundColor: customColors.bgSidebar }}
                      />
                      <span
                        className="w-4 h-4 rounded-sm border border-black/20"
                        style={{ backgroundColor: customColors.bgPrimary }}
                      />
                      <span
                        className="w-4 h-4 rounded-sm border border-black/20"
                        style={{ backgroundColor: customColors.accent }}
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-white">Custom</span>
                      {themeId === 'custom' && <Check className="w-3.5 h-3.5 text-[#5865f2]" />}
                    </div>
                  </button>
                </div>
              </div>

              {/* Custom Theme Editor */}
              <div className="p-4 rounded-lg bg-[#2b2d31] border border-[#1e1f22] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-white">Custom Theme Colors</h3>
                    <p className="text-xs text-[#949ba4]">
                      Customize background and foreground colors for every visible element. Changes apply live.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => resetCustomColors()}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#1e1f22] hover:bg-[#404249] text-xs font-medium text-[#dbdee1] cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reset
                    </button>
                  </div>
                </div>

                {/* Quick Seed from Preset */}
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-[#949ba4] mr-1">Base custom on:</span>
                  {THEME_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => loadPresetIntoCustom(p.id as Exclude<ThemeId, 'custom'>)}
                      className="px-2 py-0.5 rounded bg-[#1e1f22] hover:bg-[#404249] text-[#dbdee1] cursor-pointer"
                    >
                      {p.name}
                    </button>
                  ))}
                </div>

                {/* Backgrounds */}
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#949ba4] mb-2">
                    Element Backgrounds
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {backgroundFields.map((field) => (
                      <label
                        key={field.key}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded bg-[#313338] border border-[#1e1f22]"
                      >
                        <span className="text-xs font-medium text-[#dbdee1] truncate">{field.label}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[11px] font-mono text-[#949ba4]">
                            {customColors[field.key]}
                          </span>
                          <input
                            type="color"
                            value={customColors[field.key]}
                            onChange={(e) => setCustomColor(field.key, e.target.value)}
                            className="w-7 h-6 rounded border-0 bg-transparent cursor-pointer"
                          />
                        </div>
                      </label>
                    ))}
                  </div>
                </div>

                {/* Foregrounds & Accents */}
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#949ba4] mb-2">
                    Foregrounds &amp; Accents
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {foregroundFields.map((field) => (
                      <label
                        key={field.key}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded bg-[#313338] border border-[#1e1f22]"
                      >
                        <span className="text-xs font-medium text-[#dbdee1] truncate">{field.label}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[11px] font-mono text-[#949ba4]">
                            {customColors[field.key]}
                          </span>
                          <input
                            type="color"
                            value={customColors[field.key]}
                            onChange={(e) => setCustomColor(field.key, e.target.value)}
                            className="w-7 h-6 rounded border-0 bg-transparent cursor-pointer"
                          />
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
      {pendingCropFile && (
        <ImageCropModal
          file={pendingCropFile}
          title="Edit Profile Avatar"
          shape="circle"
          onCancel={() => setPendingCropFile(null)}
          onConfirm={handleAvatarCropped}
        />
      )}
    </div>
  );
}
