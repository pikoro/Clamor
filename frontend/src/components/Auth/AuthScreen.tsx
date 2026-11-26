import React, { useEffect, useState } from 'react';
import { CheckCircle2, Globe, MessageSquare, Shield, Video, XCircle, Zap } from 'lucide-react';
import {
  getRecentServers,
  getServerUrl,
  isDesktopApp,
  setServerUrl,
  testServerConnection,
} from '../../lib/server';
import { useAuthStore } from '../../stores/authStore';

export function AuthScreen() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [serverInput, setServerInput] = useState(() => getServerUrl());
  const [recentServers, setRecentServers] = useState<string[]>(() => getRecentServers());
  const [connStatus, setConnStatus] = useState<'idle' | 'checking' | 'ok' | 'err'>('idle');
  const [connError, setConnError] = useState<string>('');
  const [showServerConfig, setShowServerConfig] = useState(() => isDesktopApp() || Boolean(getServerUrl()));

  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const { login, register, error } = useAuthStore();

  const checkServer = async (target: string) => {
    setConnStatus('checking');
    setConnError('');
    const res = await testServerConnection(target);
    if (res.ok) {
      setConnStatus('ok');
      const saved = setServerUrl(target);
      setServerInput(saved);
      setRecentServers(getRecentServers());
    } else {
      setConnStatus('err');
      setConnError(res.error || 'Unreachable');
    }
  };

  useEffect(() => {
    if (showServerConfig && serverInput) {
      void checkServer(serverInput);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (showServerConfig) {
      setServerUrl(serverInput);
    }
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else {
        await register(username, displayName || username, email, password);
      }
    } catch {
      // handled in store
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="h-[100dvh] w-full overflow-y-auto overflow-x-hidden bg-gradient-to-br from-[#1e1f22] via-[#2b2d31] to-[#1e1f22]">
      <div className="min-h-full w-full flex items-start md:items-center justify-center p-3 sm:p-4">
        <div className="w-full max-w-4xl grid md:grid-cols-5 bg-[#313338] rounded-xl shadow-2xl overflow-hidden border border-[#1e1f22]">
          {/* Brand Panel */}
          <div className="md:col-span-2 bg-[#5865f2] p-6 sm:p-8 flex flex-col justify-between text-white">
          <div>
            <div className="flex items-center gap-2.5 mb-6">
              <img
                src="/clamor-icon.png"
                alt="Clamor"
                className="w-11 h-11 rounded-xl shadow-md"
              />
              <span className="text-2xl font-extrabold tracking-tight">Clamor</span>
            </div>
            <h2 className="text-xl font-bold leading-snug mb-3">
              Self-hosted chat, voice &amp; video without limits.
            </h2>
            <p className="text-sm text-white/80 leading-relaxed">
              Connect to any self-hosted Clamor instance. Your servers, your data, your rules.
            </p>
          </div>
          <div className="space-y-3 mt-8 text-xs text-white/90">
            <div className="flex items-center gap-2.5">
              <MessageSquare className="w-4 h-4 shrink-0" />
              <span>Real-time channels, threads, DMs &amp; search</span>
            </div>
            <div className="flex items-center gap-2.5">
              <Video className="w-4 h-4 shrink-0" />
              <span>Low-latency WebRTC voice, video &amp; screen share</span>
            </div>
            <div className="flex items-center gap-2.5">
              <Shield className="w-4 h-4 shrink-0" />
              <span>Granular 64-bit role permissions &amp; audit logs</span>
            </div>
            <div className="flex items-center gap-2.5">
              <Zap className="w-4 h-4 shrink-0" />
              <span>Horizontally scalable via Redis Pub/Sub</span>
            </div>
          </div>
        </div>

        {/* Auth Form */}
        <div className="md:col-span-3 p-8 flex flex-col justify-center">
          <div className="flex items-center justify-between mb-1">
            <h1 className="text-2xl font-bold text-white">
              {mode === 'login' ? 'Welcome back!' : 'Create an account'}
            </h1>
            {!isDesktopApp() && (
              <button
                type="button"
                onClick={() => setShowServerConfig((v) => !v)}
                className="text-xs text-[#949ba4] hover:text-white flex items-center gap-1 cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5" />
                {showServerConfig ? 'Use Same Origin' : 'Custom Server'}
              </button>
            )}
          </div>
          <p className="text-sm text-[#b5bac1] mb-5">
            {mode === 'login'
              ? 'We are so excited to see you again.'
              : 'Join your self-hosted Clamor instance.'}
          </p>

          {/* Server Instance Picker */}
          {showServerConfig && (
            <div className="mb-5 p-3 rounded-lg bg-[#2b2d31] border border-[#1e1f22] space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold uppercase tracking-wide text-[#b5bac1] flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-[#5865f2]" />
                  Server Instance URL
                </label>
                {connStatus === 'checking' && (
                  <span className="text-[11px] text-[#949ba4]">Checking...</span>
                )}
                {connStatus === 'ok' && (
                  <span className="text-[11px] text-[#23a55a] flex items-center gap-1 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Connected
                  </span>
                )}
                {connStatus === 'err' && (
                  <span className="text-[11px] text-[#f23f43] flex items-center gap-1 font-medium">
                    <XCircle className="w-3.5 h-3.5" /> {connError}
                  </span>
                )}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={serverInput}
                  onChange={(e) => {
                    setServerInput(e.target.value);
                    setConnStatus('idle');
                  }}
                  placeholder="http://localhost:3000"
                  className="flex-1 min-w-0 rounded bg-[#1e1f22] px-2.5 py-1.5 text-xs font-mono text-white outline-none focus:ring-2 focus:ring-[#5865f2]"
                />
                <button
                  type="button"
                  onClick={() => void checkServer(serverInput)}
                  className="px-3 py-1.5 rounded bg-[#404249] hover:bg-[#4e5058] text-xs font-semibold text-white cursor-pointer"
                >
                  Test
                </button>
              </div>
              {recentServers.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {recentServers.map((url) => (
                    <button
                      key={url}
                      type="button"
                      onClick={() => {
                        setServerInput(url);
                        void checkServer(url);
                      }}
                      className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#1e1f22] hover:bg-[#383a40] text-[#b5bac1] cursor-pointer"
                    >
                      {url}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="mb-4 rounded-md bg-[#f23f43]/15 border border-[#f23f43]/40 px-3.5 py-2.5 text-sm text-[#fa777c]">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {mode === 'register' && (
              <>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wide text-[#b5bac1] mb-1.5">
                    Username <span className="text-[#f23f43]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="cool_user"
                    className="w-full rounded bg-[#1e1f22] px-3 py-2 text-sm text-white outline-none focus:ring-2 focus:ring-[#5865f2]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wide text-[#b5bac1] mb-1.5">
                    Display Name
                  </label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Cool User"
                    className="w-full rounded bg-[#1e1f22] px-3 py-2 text-sm text-white outline-none focus:ring-2 focus:ring-[#5865f2]"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-bold uppercase tracking-wide text-[#b5bac1] mb-1.5">
                {mode === 'login' ? 'Email or Username' : 'Email'} <span className="text-[#f23f43]">*</span>
              </label>
              <input
                type={mode === 'login' ? 'text' : 'email'}
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded bg-[#1e1f22] px-3 py-2 text-sm text-white outline-none focus:ring-2 focus:ring-[#5865f2]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wide text-[#b5bac1] mb-1.5">
                Password <span className="text-[#f23f43]">*</span>
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded bg-[#1e1f22] px-3 py-2 text-sm text-white outline-none focus:ring-2 focus:ring-[#5865f2]"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded bg-[#5865f2] hover:bg-[#4752c4] disabled:opacity-50 py-2.5 text-sm font-semibold text-white transition-colors cursor-pointer"
            >
              {submitting ? 'Please wait...' : mode === 'login' ? 'Log In' : 'Continue'}
            </button>
          </form>

          <div className="mt-4 text-sm text-[#949ba4]">
            {mode === 'login' ? (
              <>
                Need an account?{' '}
                <button
                  type="button"
                  onClick={() => setMode('register')}
                  className="text-[#00a8fc] hover:underline font-medium cursor-pointer"
                >
                  Register
                </button>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => setMode('login')}
                  className="text-[#00a8fc] hover:underline font-medium cursor-pointer"
                >
                  Log In
                </button>
              </>
            )}
          </div>
        </div>
        </div>
      </div>
    </div>
  );
}
