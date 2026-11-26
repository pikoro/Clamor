import React, { useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { api } from '../../lib/api';
import { useUIStore } from '../../stores/uiStore';
import { ChannelType, type Channel } from '../../types';

export function EditChannelModal() {
  const { modalPayload, closeModal } = useUIStore();
  const channel: Channel | undefined = modalPayload?.channel;

  const [name, setName] = useState(channel?.name || '');
  const [topic, setTopic] = useState(channel?.topic || '');
  const [nsfw, setNsfw] = useState(Boolean(channel?.nsfw));
  const [slowmode, setSlowmode] = useState(channel?.rate_limit_per_user || 0);
  const [saving, setSaving] = useState(false);

  if (!channel) return null;
  const isCategory = channel.type === ChannelType.CATEGORY;
  const isVoice = channel.type === ChannelType.VOICE;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      await api.updateChannel(channel.id, {
        name: name.trim(),
        topic: topic.trim(),
        nsfw,
        rate_limit_per_user: slowmode,
      });
      closeModal();
    } catch (err: any) {
      alert(err.message || 'Failed to update channel');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!confirm(`Delete "${channel.name}" permanently?`)) return;
    try {
      await api.deleteChannel(channel.id);
      closeModal();
    } catch (err: any) {
      alert(err.message || 'Failed to delete channel');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#313338] rounded-xl shadow-2xl border border-[#1e1f22] overflow-hidden">
        <div className="p-5 pb-3 flex items-center justify-between border-b border-[#1e1f22]">
          <h2 className="text-lg font-bold text-white">
            Edit {isCategory ? 'Category' : 'Channel'}
          </h2>
          <button onClick={closeModal} className="text-[#949ba4] hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-bold uppercase text-[#b5bac1] mb-1.5">Name</label>
            <input
              autoFocus
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded bg-[#1e1f22] px-3 py-2 text-sm text-white outline-none focus:ring-2 focus:ring-[#5865f2]"
            />
          </div>

          {!isCategory && !isVoice && (
            <>
              <div>
                <label className="block text-xs font-bold uppercase text-[#b5bac1] mb-1.5">
                  Channel Topic
                </label>
                <textarea
                  rows={2}
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="Let everyone know how to use this channel!"
                  className="w-full rounded bg-[#1e1f22] px-3 py-2 text-sm text-white outline-none focus:ring-2 focus:ring-[#5865f2] resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3 items-center">
                <div>
                  <label className="block text-xs font-bold uppercase text-[#b5bac1] mb-1.5">
                    Slowmode (seconds)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={21600}
                    value={slowmode}
                    onChange={(e) => setSlowmode(Number(e.target.value) || 0)}
                    className="w-full rounded bg-[#1e1f22] px-3 py-2 text-sm text-white outline-none focus:ring-2 focus:ring-[#5865f2]"
                  />
                </div>
                <label className="flex items-center gap-2 text-sm text-[#dbdee1] pt-5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={nsfw}
                    onChange={(e) => setNsfw(e.target.checked)}
                    className="w-4 h-4 accent-[#5865f2]"
                  />
                  Age-Restricted (NSFW)
                </label>
              </div>
            </>
          )}

          <div className="flex items-center justify-between pt-3 border-t border-[#3f4147]">
            <button
              type="button"
              onClick={() => void handleDelete()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold text-[#f23f43] hover:bg-[#f23f43]/15 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </button>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={closeModal}
                className="px-3.5 py-1.5 rounded text-sm text-[#dbdee1] hover:underline cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-1.5 rounded bg-[#23a55a] hover:bg-[#1a8245] disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
