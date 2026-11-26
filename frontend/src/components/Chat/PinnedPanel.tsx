import { useEffect, useState } from 'react';
import { Pin, X } from 'lucide-react';
import { api } from '../../lib/api';
import { formatTimestamp } from '../../lib/format';
import { useChatStore } from '../../stores/chatStore';
import { useUIStore } from '../../stores/uiStore';
import type { Message } from '../../types';
import { Avatar } from '../Common/Avatar';

export function PinnedPanel() {
  const { activeChannelId } = useChatStore();
  const { setRightDrawer } = useUIStore();
  const [pins, setPins] = useState<Message[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!activeChannelId) return;
    setLoading(true);
    api
      .listPinned(activeChannelId)
      .then(setPins)
      .finally(() => setLoading(false));
  }, [activeChannelId]);

  if (!activeChannelId) return null;

  return (
    <aside className="w-80 shrink-0 bg-[#2b2d31] border-l border-[#1e1f22] flex flex-col">
      <div className="h-12 px-4 flex items-center justify-between border-b border-[#1e1f22]">
        <div className="flex items-center gap-2 font-semibold text-sm text-white">
          <Pin className="w-4 h-4 text-[#f0b232]" />
          <span>Pinned Messages</span>
        </div>
        <button
          onClick={() => setRightDrawer('members')}
          className="p-1 rounded hover:bg-[#35373c] text-[#b5bac1] hover:text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {loading && <div className="text-xs text-[#949ba4] text-center py-4">Loading...</div>}
        {!loading && pins.length === 0 && (
          <div className="text-xs text-[#949ba4] text-center py-8">
            This channel has no pinned messages yet.
          </div>
        )}
        {pins.map((m) => (
          <div key={m.id} className="p-3 rounded-lg bg-[#313338] border border-[#1e1f22]">
            <div className="flex items-center gap-2 mb-1.5">
              <Avatar
                name={m.author?.display_name || m.author?.username || 'User'}
                url={m.author?.avatar_url}
                size="xs"
              />
              <span className="text-xs font-semibold text-white truncate">
                {m.author?.display_name || m.author?.username}
              </span>
              <span className="text-[10px] text-[#949ba4] ml-auto">
                {formatTimestamp(m.created_at)}
              </span>
            </div>
            <p className="text-xs text-[#dbdee1] whitespace-pre-wrap">{m.content}</p>
          </div>
        ))}
      </div>
    </aside>
  );
}
