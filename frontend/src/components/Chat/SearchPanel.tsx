import React, { useState } from 'react';
import { Search, X } from 'lucide-react';
import { api } from '../../lib/api';
import { formatTimestamp } from '../../lib/format';
import { useChatStore } from '../../stores/chatStore';
import { useUIStore } from '../../stores/uiStore';
import type { Message } from '../../types';
import { Avatar } from '../Common/Avatar';

export function SearchPanel() {
  const { activeGuildId, selectChannel } = useChatStore();
  const { setRightDrawer } = useUIStore();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Message[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);

  if (!activeGuildId) return null;

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setLoading(true);
    try {
      const res = await api.searchMessages(activeGuildId, { q: query.trim() });
      setResults(res.messages);
      setSearched(true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <aside className="w-80 shrink-0 bg-[#2b2d31] border-l border-[#1e1f22] flex flex-col">
      <div className="h-12 px-4 flex items-center justify-between border-b border-[#1e1f22]">
        <span className="font-semibold text-sm text-white">Search Server</span>
        <button
          onClick={() => setRightDrawer('members')}
          className="p-1 rounded hover:bg-[#35373c] text-[#b5bac1] hover:text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSearch} className="p-3 border-b border-[#1e1f22]">
        <div className="flex items-center gap-2 rounded bg-[#1e1f22] px-2.5 py-1.5">
          <Search className="w-4 h-4 text-[#949ba4]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search messages..."
            className="flex-1 bg-transparent text-sm text-white outline-none"
          />
        </div>
      </form>

      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {loading && <div className="text-xs text-[#949ba4] text-center py-4">Searching...</div>}
        {!loading && searched && results.length === 0 && (
          <div className="text-xs text-[#949ba4] text-center py-6">No matching messages found.</div>
        )}
        {results.map((m) => (
          <button
            key={m.id}
            onClick={() => void selectChannel(m.channel_id)}
            className="w-full text-left p-2.5 rounded-lg bg-[#313338] hover:bg-[#383a40] transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2 mb-1">
              <Avatar
                name={m.author?.display_name || m.author?.username || 'User'}
                url={m.author?.avatar_url}
                size="xs"
              />
              <span className="text-xs font-semibold text-white truncate">
                {m.author?.display_name || m.author?.username}
              </span>
              <span className="text-[10px] text-[#949ba4] ml-auto shrink-0">
                {formatTimestamp(m.created_at)}
              </span>
            </div>
            <p className="text-xs text-[#dbdee1] line-clamp-3">{m.content}</p>
          </button>
        ))}
      </div>
    </aside>
  );
}
