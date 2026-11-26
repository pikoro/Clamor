import { Headphones, HeadphoneOff, Mic, MicOff, Settings } from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import { useUIStore } from '../../stores/uiStore';
import { useVoiceStore } from '../../stores/voiceStore';
import { Avatar } from '../Common/Avatar';

export function UserPanel() {
  const { user } = useAuthStore();
  const { selfMute, selfDeaf, toggleMute, toggleDeaf } = useVoiceStore();
  const { openModal } = useUIStore();

  if (!user) return null;

  return (
    <div className="h-[52px] shrink-0 bg-[#232428] px-2 flex items-center justify-between gap-1 border-t border-[#1e1f22]">
      <button
        onClick={() => openModal('user_settings')}
        className="flex items-center gap-2 min-w-0 flex-1 rounded px-1.5 py-1 hover:bg-[#35373c] transition-colors text-left cursor-pointer"
      >
        <Avatar
          name={user.display_name || user.username}
          url={user.avatar_url}
          size="sm"
          status={user.status}
          showStatus
        />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-white truncate leading-tight">
            {user.display_name || user.username}
          </div>
          <div className="text-[11px] text-[#949ba4] truncate leading-tight">
            {user.custom_status || `@${user.username}`}
          </div>
        </div>
      </button>

      <div className="flex items-center shrink-0">
        <button
          onClick={toggleMute}
          title={selfMute ? 'Unmute' : 'Mute'}
          className={`p-1.5 rounded hover:bg-[#35373c] transition-colors cursor-pointer ${
            selfMute || selfDeaf ? 'text-[#f23f43]' : 'text-[#b5bac1] hover:text-[#dbdee1]'
          }`}
        >
          {selfMute || selfDeaf ? <MicOff className="w-[18px] h-[18px]" /> : <Mic className="w-[18px] h-[18px]" />}
        </button>
        <button
          onClick={toggleDeaf}
          title={selfDeaf ? 'Undeafen' : 'Deafen'}
          className={`p-1.5 rounded hover:bg-[#35373c] transition-colors cursor-pointer ${
            selfDeaf ? 'text-[#f23f43]' : 'text-[#b5bac1] hover:text-[#dbdee1]'
          }`}
        >
          {selfDeaf ? <HeadphoneOff className="w-[18px] h-[18px]" /> : <Headphones className="w-[18px] h-[18px]" />}
        </button>
        <button
          onClick={() => openModal('user_settings')}
          title="User Settings"
          className="p-1.5 rounded hover:bg-[#35373c] text-[#b5bac1] hover:text-[#dbdee1] transition-colors cursor-pointer"
        >
          <Settings className="w-[18px] h-[18px]" />
        </button>
      </div>
    </div>
  );
}
