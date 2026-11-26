import { useState } from 'react';
import { Hash, Search, Volume2 } from 'lucide-react';
import { useChatStore } from '../../stores/chatStore';
import { useUIStore } from '../../stores/uiStore';
import { ChannelType } from '../../types';

export function QuickSwitcherModal() {
  const { guilds, channelsByGuild, dms, selectGuild, selectChannel } = useChatStore();
  const { closeModal } = useUIStore();
  const [q, setQ] = useState('');

  const query = q.trim().toLowerCase();

  const items: { id: string; label: string; sub: string; kind: 'guild' | 'channel' | 'dm'; guildId?: string; isVoice?: boolean }[] = [];

  for (const g of guilds) {
    if (!query || g.name.toLowerCase().includes(query)) {
      items.push({ id: g.id, label: g.name, sub: 'Server', kind: 'guild' });
    }
    for (const c of channelsByGuild[g.id] || []) {
      if (c.type === ChannelType.CATEGORY) continue;
      if (!query || c.name.toLowerCase().includes(query)) {
        items.push({
          id: c.id,
          label: c.name,
          sub: g.name,
          kind: 'channel',
          guildId: g.id,
          isVoice: c.type === ChannelType.VOICE,
        });
      }
    }
  }

  for (const dm of dms) {
    const label = dm.name || (dm.recipients || []).map((r) => r.display_name || r.username).join(', ');
    if (!query || label.toLowerCase().includes(query)) {
      items.push({ id: dm.id, label, sub: 'Direct Message', kind: 'dm' });
    }
  }

  return (
    <div onClick={closeModal} className="fixed inset-0 z-50 bg-black/70 flex items-start justify-center pt-24 p-4">
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-[#2b2d31] rounded-xl shadow-2xl border border-[#1e1f22] overflow-hidden"
      >
        <div className="p-3 border-b border-[#1e1f22] flex items-center gap-2.5">
          <Search className="w-5 h-5 text-[#949ba4]" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Where would you like to go?"
            className="flex-1 bg-transparent text-base text-white outline-none"
          />
          <kbd className="text-[11px] px-1.5 py-0.5 rounded bg-[#1e1f22] text-[#949ba4]">ESC</kbd>
        </div>

        <div className="max-h-72 overflow-y-auto p-2 space-y-0.5">
          {items.slice(0, 20).map((item) => (
            <button
              key={`${item.kind}-${item.id}`}
              onClick={async () => {
                closeModal();
                if (item.kind === 'guild') {
                  await selectGuild(item.id);
                } else if (item.kind === 'channel' && item.guildId) {
                  await selectGuild(item.guildId);
                  await selectChannel(item.id);
                } else if (item.kind === 'dm') {
                  await selectGuild(null);
                  await selectChannel(item.id);
                }
              }}
              className="w-full flex items-center justify-between px-3 py-2 rounded hover:bg-[#404249] text-left cursor-pointer"
            >
              <div className="flex items-center gap-2 text-sm text-white font-medium">
                {item.kind === 'channel' &&
                  (item.isVoice ? <Volume2 className="w-4 h-4 text-[#949ba4]" /> : <Hash className="w-4 h-4 text-[#949ba4]" />)}
                <span>{item.label}</span>
              </div>
              <span className="text-xs text-[#949ba4]">{item.sub}</span>
            </button>
          ))}
          {items.length === 0 && (
            <div className="py-8 text-center text-sm text-[#949ba4]">No results found.</div>
          )}
        </div>
      </div>
    </div>
  );
}
