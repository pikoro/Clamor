import { useEffect, useRef } from 'react';
import {
  Headphones,
  HeadphoneOff,
  Menu,
  Mic,
  MicOff,
  Monitor,
  PhoneOff,
  Video,
  VideoOff,
  Volume2,
} from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import { useUIStore } from '../../stores/uiStore';
import { useVoiceStore } from '../../stores/voiceStore';
import type { Channel } from '../../types';
import { Avatar } from '../Common/Avatar';

function MediaStreamTile({
  stream,
  label,
  avatarUrl,
  muted = false,
  isAudioOnly = false,
}: {
  stream: MediaStream | null;
  label: string;
  avatarUrl?: string;
  muted?: boolean;
  isAudioOnly?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hasVideo = Boolean(stream && stream.getVideoTracks().some((t) => t.readyState === 'live'));

  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
    }
  }, [stream, hasVideo]);

  return (
    <div className="relative rounded-xl bg-[#1e1f22] border border-[#2b2d31] aspect-video flex items-center justify-center overflow-hidden shadow-lg">
      {stream && (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={muted}
          className={hasVideo && !isAudioOnly ? 'w-full h-full object-cover' : 'hidden'}
        />
      )}
      {(!hasVideo || isAudioOnly) && (
        <div className="flex flex-col items-center gap-3">
          <Avatar name={label} url={avatarUrl} size="xl" />
        </div>
      )}
      <div className="absolute bottom-3 left-3 px-2.5 py-1 rounded-md bg-black/60 backdrop-blur text-xs font-medium text-white">
        {label}
      </div>
    </div>
  );
}

export function VoiceStage({ channel }: { channel: Channel }) {
  const { user } = useAuthStore();
  const { setMobileNavOpen } = useUIStore();
  const {
    connectedChannelId,
    selfMute,
    selfDeaf,
    selfVideo,
    selfStream,
    localVideoStream,
    localScreenStream,
    remoteStreams,
    voiceStatesByChannel,
    joinChannel,
    leaveChannel,
    toggleMute,
    toggleDeaf,
    toggleVideo,
    toggleScreenShare,
  } = useVoiceStore();

  const isConnectedHere = connectedChannelId === channel.id;
  const participants = voiceStatesByChannel[channel.id] || [];
  const remoteMap = new Map(remoteStreams.map((r) => [r.userId, r.stream]));

  return (
    <div className="flex-1 flex flex-col bg-[#111214] min-w-0">
      {/* Header */}
      <div className="h-12 px-3 md:px-4 flex items-center justify-between border-b border-[#1e1f22] bg-[#1e1f22]/60 gap-2">
        <div className="flex items-center gap-2 text-white font-semibold min-w-0">
          <button
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open navigation"
            className="md:hidden p-1.5 -ml-1 rounded hover:bg-[#3f4147] text-[#b5bac1] hover:text-white shrink-0 cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>
          <Volume2 className="w-5 h-5 text-[#23a55a] shrink-0" />
          <span className="truncate">{channel.name}</span>
          <span className="hidden sm:inline text-xs text-[#949ba4] font-normal ml-2 shrink-0">
            {participants.length} {participants.length === 1 ? 'participant' : 'participants'}
          </span>
        </div>
        {!isConnectedHere && channel.guild_id && (
          <button
            onClick={() => void joinChannel(channel.guild_id!, channel.id, channel.name)}
            className="px-4 py-1.5 rounded bg-[#23a55a] hover:bg-[#1a8245] text-white text-sm font-semibold cursor-pointer"
          >
            Join Voice
          </button>
        )}
      </div>

      {/* Stage Grid */}
      <div className="flex-1 p-6 overflow-y-auto flex items-center justify-center">
        {participants.length === 0 ? (
          <div className="text-center max-w-sm">
            <div className="w-16 h-16 rounded-full bg-[#2b2d31] mx-auto mb-4 flex items-center justify-center">
              <Volume2 className="w-8 h-8 text-[#949ba4]" />
            </div>
            <h3 className="text-lg font-bold text-white mb-1">{channel.name}</h3>
            <p className="text-sm text-[#949ba4] mb-4">
              Nobody is in this voice channel yet. Hop in to start talking, share your camera, or stream your screen!
            </p>
            {channel.guild_id && (
              <button
                onClick={() => void joinChannel(channel.guild_id!, channel.id, channel.name)}
                className="px-5 py-2 rounded-md bg-[#23a55a] hover:bg-[#1a8245] text-white text-sm font-semibold cursor-pointer"
              >
                Join Voice Channel
              </button>
            )}
          </div>
        ) : (
          <div className="w-full max-w-5xl grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {participants.map((p) => {
              const isMe = p.user_id === user?.id;
              const stream = isMe
                ? localScreenStream || localVideoStream
                : remoteMap.get(p.user_id) || null;
              const label = p.user?.display_name || p.user?.username || 'Participant';

              return (
                <MediaStreamTile
                  key={p.user_id}
                  stream={stream}
                  label={isMe ? `${label} (You)` : label}
                  avatarUrl={p.user?.avatar_url}
                  muted={isMe || selfDeaf}
                />
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Controls */}
      {isConnectedHere && (
        <div className="h-20 flex items-center justify-center gap-3 bg-[#1e1f22]/90 border-t border-[#2b2d31]">
          <button
            onClick={toggleMute}
            title={selfMute ? 'Unmute' : 'Mute'}
            className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              selfMute ? 'bg-white text-[#1e1f22]' : 'bg-[#2b2d31] hover:bg-[#35373c] text-white'
            }`}
          >
            {selfMute ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </button>

          <button
            onClick={toggleDeaf}
            title={selfDeaf ? 'Undeafen' : 'Deafen'}
            className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              selfDeaf ? 'bg-white text-[#1e1f22]' : 'bg-[#2b2d31] hover:bg-[#35373c] text-white'
            }`}
          >
            {selfDeaf ? <HeadphoneOff className="w-5 h-5" /> : <Headphones className="w-5 h-5" />}
          </button>

          <button
            onClick={() => void toggleVideo()}
            title={selfVideo ? 'Turn Off Camera' : 'Turn On Camera'}
            className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              selfVideo ? 'bg-[#23a55a] text-white' : 'bg-[#2b2d31] hover:bg-[#35373c] text-white'
            }`}
          >
            {selfVideo ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
          </button>

          <button
            onClick={() => void toggleScreenShare()}
            title={selfStream ? 'Stop Sharing Screen' : 'Share Screen'}
            className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              selfStream ? 'bg-[#5865f2] text-white' : 'bg-[#2b2d31] hover:bg-[#35373c] text-white'
            }`}
          >
            <Monitor className="w-5 h-5" />
          </button>

          <button
            onClick={leaveChannel}
            title="Disconnect"
            className="w-12 h-12 rounded-full bg-[#f23f43] hover:bg-[#d83539] text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <PhoneOff className="w-5 h-5" />
          </button>
        </div>
      )}
    </div>
  );
}
