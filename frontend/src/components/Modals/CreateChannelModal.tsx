import React, { useState } from 'react';
import { Folder, Hash, Megaphone, Volume2, X } from 'lucide-react';
import { api } from '../../lib/api';
import { useUIStore } from '../../stores/uiStore';
import { ChannelType } from '../../types';

export function CreateChannelModal() {
  const { modalPayload, closeModal } = useUIStore();
  const guildId: string = modalPayload?.guildId;
  const parentId: string | null = modalPayload?.parentId ?? null;

  const [type, setType] = useState<number>(ChannelType.TEXT);
  const [name, setName] = useState('');
  const [topic, setTopic] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guildId || !name.trim()) return;
    setSubmitting(true);
    try {
      await api.createChannel(guildId, {
        name: name.trim(),
        type,
        parent_id: type === ChannelType.CATEGORY ? null : parentId,
        topic: topic.trim(),
      });
      closeModal();
    } catch (err: any) {
      alert(err.message || 'Failed to create channel');
    } finally {
      setSubmitting(false);
    }
  };

  const types = [
    { value: ChannelType.TEXT, label: 'Text', desc: 'Send messages, images, code & threads', icon: Hash },
    { value: ChannelType.VOICE, label: 'Voice', desc: 'Hang out with voice, video & screen share', icon: Volume2 },
    { value: ChannelType.ANNOUNCEMENT, label: 'Announcement', desc: 'Important updates for your community', icon: Megaphone },
    { value: ChannelType.CATEGORY, label: 'Category', desc: 'Group related channels together', icon: Folder },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#313338] rounded-xl shadow-2xl border border-[#1e1f22] overflow-hidden">
        <div className="p-5 pb-3 flex items-center justify-between">
          <h2 className="text-xl font-bold text-white">Create Channel</h2>
          <button onClick={closeModal} className="text-[#949ba4] hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="px-5 pb-5 space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-bold uppercase text-[#b5bac1]">Channel Type</label>
            {types.map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => setType(t.value)}
                  className={`w-full flex items-center gap-3 p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                    type === t.value
                      ? 'bg-[#404249] border-[#5865f2] text-white'
                      : 'bg-[#2b2d31] border-transparent hover:bg-[#35373c] text-[#dbdee1]'
                  }`}
                >
                  <Icon className="w-5 h-5 text-[#b5bac1] shrink-0" />
                  <div>
                    <div className="text-sm font-semibold">{t.label}</div>
                    <div className="text-xs text-[#949ba4]">{t.desc}</div>
                  </div>
                </button>
              );
            })}
          </div>

          <div>
            <label className="block text-xs font-bold uppercase text-[#b5bac1] mb-1.5">
              Channel Name
            </label>
            <input
              autoFocus
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={type === ChannelType.VOICE ? 'Gaming Room' : 'new-channel'}
              className="w-full rounded bg-[#1e1f22] px-3 py-2 text-sm text-white outline-none focus:ring-2 focus:ring-[#5865f2]"
            />
          </div>

          {type !== ChannelType.CATEGORY && type !== ChannelType.VOICE && (
            <div>
              <label className="block text-xs font-bold uppercase text-[#b5bac1] mb-1.5">
                Topic (Optional)
              </label>
              <input
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="What is this channel about?"
                className="w-full rounded bg-[#1e1f22] px-3 py-2 text-sm text-white outline-none focus:ring-2 focus:ring-[#5865f2]"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={closeModal}
              className="px-4 py-2 rounded text-sm text-[#dbdee1] hover:underline cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded bg-[#5865f2] hover:bg-[#4752c4] disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
            >
              {submitting ? 'Creating...' : 'Create Channel'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
