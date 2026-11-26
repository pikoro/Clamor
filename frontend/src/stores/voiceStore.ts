import { create } from 'zustand';
import { ClamorRTCClient, type RemoteStreamEntry } from '../lib/webrtc';
import { gateway } from '../lib/ws';
import type { VoiceState } from '../types';

interface VoiceStoreState {
  connectedGuildId: string | null;
  connectedChannelId: string | null;
  connectedChannelName: string | null;
  selfMute: boolean;
  selfDeaf: boolean;
  selfVideo: boolean;
  selfStream: boolean;
  localVideoStream: MediaStream | null;
  localScreenStream: MediaStream | null;
  remoteStreams: RemoteStreamEntry[];
  voiceStatesByChannel: Record<string, VoiceState[]>;

  joinChannel: (guildId: string, channelId: string, channelName: string) => Promise<void>;
  leaveChannel: () => void;
  toggleMute: () => void;
  toggleDeaf: () => void;
  toggleVideo: () => Promise<void>;
  toggleScreenShare: () => Promise<void>;
  hydrateVoiceStates: (states: VoiceState[]) => void;
  handleVoiceStateEvent: (state: VoiceState) => void;
}

let rtcClient: ClamorRTCClient | null = null;

function ensureClient(set: (fn: (s: VoiceStoreState) => Partial<VoiceStoreState>) => void): ClamorRTCClient {
  if (!rtcClient) {
    rtcClient = new ClamorRTCClient((streams) => {
      set(() => ({ remoteStreams: streams }));
    });
  }
  return rtcClient;
}

export const useVoiceStore = create<VoiceStoreState>((set, get) => ({
  connectedGuildId: null,
  connectedChannelId: null,
  connectedChannelName: null,
  selfMute: false,
  selfDeaf: false,
  selfVideo: false,
  selfStream: false,
  localVideoStream: null,
  localScreenStream: null,
  remoteStreams: [],
  voiceStatesByChannel: {},

  joinChannel: async (guildId, channelId, channelName) => {
    const client = ensureClient(set);
    set({
      connectedGuildId: guildId,
      connectedChannelId: channelId,
      connectedChannelName: channelName,
      selfVideo: false,
      selfStream: false,
      localVideoStream: null,
      localScreenStream: null,
    });

    const { selfMute, selfDeaf } = get();
    gateway.sendVoiceState({
      guild_id: guildId,
      channel_id: channelId,
      self_mute: selfMute,
      self_deaf: selfDeaf,
      self_video: false,
      self_stream: false,
    });

    await client.join(channelId);
    client.setMuted(selfMute || selfDeaf);
  },

  leaveChannel: () => {
    const { connectedGuildId } = get();
    rtcClient?.leave();
    if (connectedGuildId) {
      gateway.sendVoiceState({
        guild_id: connectedGuildId,
        channel_id: null,
        self_mute: false,
        self_deaf: false,
        self_video: false,
        self_stream: false,
      });
    }
    set({
      connectedGuildId: null,
      connectedChannelId: null,
      connectedChannelName: null,
      selfVideo: false,
      selfStream: false,
      localVideoStream: null,
      localScreenStream: null,
      remoteStreams: [],
    });
  },

  toggleMute: () => {
    const s = get();
    const nextMute = !s.selfMute;
    rtcClient?.setMuted(nextMute || s.selfDeaf);
    set({ selfMute: nextMute });
    if (s.connectedGuildId && s.connectedChannelId) {
      gateway.sendVoiceState({
        guild_id: s.connectedGuildId,
        channel_id: s.connectedChannelId,
        self_mute: nextMute,
        self_deaf: s.selfDeaf,
        self_video: s.selfVideo,
        self_stream: s.selfStream,
      });
    }
  },

  toggleDeaf: () => {
    const s = get();
    const nextDeaf = !s.selfDeaf;
    rtcClient?.setMuted(s.selfMute || nextDeaf);
    set({ selfDeaf: nextDeaf });
    if (s.connectedGuildId && s.connectedChannelId) {
      gateway.sendVoiceState({
        guild_id: s.connectedGuildId,
        channel_id: s.connectedChannelId,
        self_mute: s.selfMute,
        self_deaf: nextDeaf,
        self_video: s.selfVideo,
        self_stream: s.selfStream,
      });
    }
  },

  toggleVideo: async () => {
    const s = get();
    if (!rtcClient || !s.connectedGuildId || !s.connectedChannelId) return;
    const nextVideo = !s.selfVideo;
    const stream = await rtcClient.toggleCamera(nextVideo);
    const enabled = Boolean(stream);
    set({ selfVideo: enabled, localVideoStream: stream });
    gateway.sendVoiceState({
      guild_id: s.connectedGuildId,
      channel_id: s.connectedChannelId,
      self_mute: s.selfMute,
      self_deaf: s.selfDeaf,
      self_video: enabled,
      self_stream: s.selfStream,
    });
  },

  toggleScreenShare: async () => {
    const s = get();
    if (!rtcClient || !s.connectedGuildId || !s.connectedChannelId) return;
    const nextStream = !s.selfStream;
    const stream = await rtcClient.toggleScreenShare(nextStream);
    const enabled = Boolean(stream);
    set({ selfStream: enabled, localScreenStream: stream });
    gateway.sendVoiceState({
      guild_id: s.connectedGuildId,
      channel_id: s.connectedChannelId,
      self_mute: s.selfMute,
      self_deaf: s.selfDeaf,
      self_video: s.selfVideo,
      self_stream: enabled,
    });
  },

  hydrateVoiceStates: (states) => {
    const byChannel: Record<string, VoiceState[]> = {};
    for (const st of states) {
      if (!st.channel_id) continue;
      if (!byChannel[st.channel_id]) byChannel[st.channel_id] = [];
      byChannel[st.channel_id].push(st);
    }
    set({ voiceStatesByChannel: byChannel });
  },

  handleVoiceStateEvent: (st) => {
    set((s) => {
      const next: Record<string, VoiceState[]> = {};
      for (const [cid, list] of Object.entries(s.voiceStatesByChannel)) {
        const filtered = list.filter((x) => x.user_id !== st.user_id);
        if (filtered.length > 0) next[cid] = filtered;
      }
      if (st.channel_id) {
        next[st.channel_id] = [...(next[st.channel_id] || []), st];
      }
      return { voiceStatesByChannel: next };
    });
  },
}));
