import { useEffect, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { api } from '../../lib/api';
import { useUIStore } from '../../stores/uiStore';
import type { Invite } from '../../types';

export function InviteModal() {
  const { modalPayload, closeModal } = useUIStore();
  const guildId: string = modalPayload?.guildId;
  const [invite, setInvite] = useState<Invite | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!guildId) return;
    api.createInvite(guildId, { max_age_seconds: 86400 * 7 }).then(setInvite).catch(() => {});
  }, [guildId]);

  const copyCode = () => {
    if (!invite) return;
    void navigator.clipboard.writeText(invite.code);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#313338] rounded-xl shadow-2xl border border-[#1e1f22] p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-bold text-white">Invite Friends to Server</h2>
          <button onClick={closeModal} className="text-[#949ba4] hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-xs text-[#949ba4] mb-3">
          Share this invite code with friends. They can enter it in the &ldquo;Add or Join a Server&rdquo; modal.
        </p>

        <div className="flex items-center gap-2 bg-[#1e1f22] p-2 rounded-lg border border-[#3f4147]">
          <input
            readOnly
            value={invite ? invite.code : 'Generating...'}
            className="flex-1 bg-transparent px-2 text-sm font-mono text-white outline-none"
          />
          <button
            onClick={copyCode}
            disabled={!invite}
            className="px-3.5 py-1.5 rounded bg-[#5865f2] hover:bg-[#4752c4] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>

        <p className="text-[11px] text-[#949ba4] mt-3">
          Your invite code expires in 7 days.
        </p>
      </div>
    </div>
  );
}
