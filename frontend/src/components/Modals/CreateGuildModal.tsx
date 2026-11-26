import React, { useRef, useState } from 'react';
import { Trash2, Upload, X } from 'lucide-react';
import { api } from '../../lib/api';
import { getInitials } from '../../lib/format';
import { resolveMediaUrl } from '../../lib/server';
import { useChatStore } from '../../stores/chatStore';
import { useUIStore } from '../../stores/uiStore';
import { ImageCropModal } from './ImageCropModal';

export function CreateGuildModal() {
  const { closeModal } = useUIStore();
  const { selectGuild, loadInitialData } = useChatStore();
  const [tab, setTab] = useState<'create' | 'join'>('create');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [iconUrl, setIconUrl] = useState('');
  const [pendingCropFile, setPendingCropFile] = useState<File | null>(null);
  const [uploadingIcon, setUploadingIcon] = useState(false);
  const iconInputRef = useRef<HTMLInputElement>(null);
  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleIconSelected = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please select an image file (PNG, JPG, GIF, WebP).');
      return;
    }
    setError('');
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
      setError(err.message || 'Failed to upload server icon');
    } finally {
      setUploadingIcon(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (tab === 'create') {
        const g = await api.createGuild({
          name: name.trim(),
          description: description.trim(),
          icon_url: iconUrl || undefined,
        });
        await loadInitialData();
        await selectGuild(g.id);
        closeModal();
      } else {
        const code = inviteCode.trim().split('/').pop() || '';
        const g = await api.acceptInvite(code);
        await loadInitialData();
        await selectGuild(g.id);
        closeModal();
      }
    } catch (err: any) {
      setError(err.message || 'Operation failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#313338] rounded-xl shadow-2xl border border-[#1e1f22] overflow-hidden">
        <div className="p-5 pb-3 flex items-center justify-between">
          <h2 className="text-xl font-bold text-white">
            {tab === 'create' ? 'Create Your Server' : 'Join a Server'}
          </h2>
          <button onClick={closeModal} className="text-[#949ba4] hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 flex gap-2 mb-4">
          <button
            type="button"
            onClick={() => setTab('create')}
            className={`flex-1 py-1.5 rounded text-sm font-semibold cursor-pointer ${
              tab === 'create' ? 'bg-[#5865f2] text-white' : 'bg-[#2b2d31] text-[#b5bac1]'
            }`}
          >
            Create New
          </button>
          <button
            type="button"
            onClick={() => setTab('join')}
            className={`flex-1 py-1.5 rounded text-sm font-semibold cursor-pointer ${
              tab === 'join' ? 'bg-[#5865f2] text-white' : 'bg-[#2b2d31] text-[#b5bac1]'
            }`}
          >
            Join via Invite
          </button>
        </div>

        <form onSubmit={handleSubmit} className="px-5 pb-5 space-y-4">
          {error && (
            <div className="rounded bg-[#f23f43]/15 border border-[#f23f43]/40 px-3 py-2 text-xs text-[#fa777c]">
              {error}
            </div>
          )}

          {tab === 'create' ? (
            <>
              <div className="flex flex-col items-center gap-2 pt-1">
                <input
                  ref={iconInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleIconSelected(e.target.files?.[0])}
                />
                <button
                  type="button"
                  disabled={uploadingIcon}
                  onClick={() => iconInputRef.current?.click()}
                  className="relative group w-20 h-20 rounded-full overflow-hidden bg-[#1e1f22] border-2 border-dashed border-[#4e5058] hover:border-[#5865f2] flex flex-col items-center justify-center text-xs text-[#949ba4] cursor-pointer"
                >
                  {iconUrl ? (
                    <img
                      src={resolveMediaUrl(iconUrl)}
                      alt="Server Icon"
                      className="w-full h-full object-cover"
                    />
                  ) : name.trim() ? (
                    <span className="text-lg font-bold text-white">{getInitials(name.trim())}</span>
                  ) : (
                    <>
                      <Upload className="w-5 h-5 mb-0.5" />
                      <span className="text-[10px] font-semibold uppercase">Upload</span>
                    </>
                  )}
                  <span className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                    <Upload className="w-5 h-5 text-white" />
                  </span>
                </button>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-[#949ba4]">
                    {uploadingIcon ? 'Uploading icon...' : 'Optional server icon'}
                  </span>
                  {iconUrl && (
                    <button
                      type="button"
                      onClick={() => setIconUrl('')}
                      className="text-[11px] text-[#f23f43] hover:underline flex items-center gap-0.5 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" /> Remove
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-[#b5bac1] mb-1.5">
                  Server Name
                </label>
                <input
                  autoFocus
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="My Awesome Community"
                  className="w-full rounded bg-[#1e1f22] px-3 py-2 text-sm text-white outline-none focus:ring-2 focus:ring-[#5865f2]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-[#b5bac1] mb-1.5">
                  Description (Optional)
                </label>
                <input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="A place to hang out"
                  className="w-full rounded bg-[#1e1f22] px-3 py-2 text-sm text-white outline-none focus:ring-2 focus:ring-[#5865f2]"
                />
              </div>
            </>
          ) : (
            <div>
              <label className="block text-xs font-bold uppercase text-[#b5bac1] mb-1.5">
                Invite Code or Link
              </label>
              <input
                autoFocus
                required
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                placeholder="e.g. A1B2C3D4"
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
              {submitting ? 'Working...' : tab === 'create' ? 'Create Server' : 'Join Server'}
            </button>
          </div>
        </form>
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
