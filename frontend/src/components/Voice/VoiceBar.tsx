import { Monitor, PhoneOff, Signal, Video, VideoOff } from 'lucide-react';
import { useVoiceStore } from '../../stores/voiceStore';

export function VoiceBar() {
  const {
    connectedChannelId,
    connectedChannelName,
    selfVideo,
    selfStream,
    leaveChannel,
    toggleVideo,
    toggleScreenShare,
  } = useVoiceStore();

  if (!connectedChannelId) return null;

  return (
    <div className="bg-[#232428] border-t border-[#1e1f22] px-3 py-2 space-y-2">
      <div className="flex items-center justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#23a55a]">
            <Signal className="w-3.5 h-3.5" />
            <span>Voice Connected</span>
          </div>
          <div className="text-[11px] text-[#949ba4] truncate">{connectedChannelName}</div>
        </div>
        <button
          onClick={leaveChannel}
          title="Disconnect"
          className="p-1.5 rounded hover:bg-[#35373c] text-[#b5bac1] hover:text-[#f23f43] transition-colors cursor-pointer"
        >
          <PhoneOff className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <button
          onClick={() => void toggleVideo()}
          className={`flex items-center justify-center gap-1.5 py-1.5 rounded text-xs font-medium transition-colors cursor-pointer ${
            selfVideo
              ? 'bg-[#23a55a] text-white'
              : 'bg-[#2b2d31] hover:bg-[#35373c] text-[#dbdee1]'
          }`}
        >
          {selfVideo ? <Video className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5" />}
          <span>Video</span>
        </button>
        <button
          onClick={() => void toggleScreenShare()}
          className={`flex items-center justify-center gap-1.5 py-1.5 rounded text-xs font-medium transition-colors cursor-pointer ${
            selfStream
              ? 'bg-[#5865f2] text-white'
              : 'bg-[#2b2d31] hover:bg-[#35373c] text-[#dbdee1]'
          }`}
        >
          <Monitor className="w-3.5 h-3.5" />
          <span>Screen</span>
        </button>
      </div>
    </div>
  );
}
