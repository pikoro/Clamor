import { gateway } from './ws';

export interface RemoteStreamEntry {
  userId: string;
  stream: MediaStream;
}

type StreamCallback = (streams: RemoteStreamEntry[]) => void;

/**
 * WebRTC SFU Client for Clamor voice, webcam video, and screen sharing.
 * Communicates with the Go Pion SFU over the Gateway VOICE_SIGNAL opcode.
 */
export class ClamorRTCClient {
  private pc: RTCPeerConnection | null = null;
  private channelId: string | null = null;
  private localAudioStream: MediaStream | null = null;
  private localVideoStream: MediaStream | null = null;
  private localScreenStream: MediaStream | null = null;
  private videoSender: RTCRtpSender | null = null;
  private screenSender: RTCRtpSender | null = null;
  private remoteStreams = new Map<string, MediaStream>();
  private unsubSignal: (() => void) | null = null;
  private onStreamsChange: StreamCallback;

  constructor(onStreamsChange: StreamCallback) {
    this.onStreamsChange = onStreamsChange;
  }

  async join(channelId: string): Promise<MediaStream | null> {
    this.leave();
    this.channelId = channelId;

    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    this.pc = pc;

    pc.onicecandidate = (ev) => {
      if (ev.candidate && this.channelId) {
        gateway.sendVoiceSignal({
          channel_id: this.channelId,
          type: 'candidate',
          candidate: ev.candidate.toJSON(),
        });
      }
    };

    pc.ontrack = (ev) => {
      const stream = ev.streams[0] || new MediaStream([ev.track]);
      // Stream ID from Pion SFU is "user-<userID>"
      const userId = stream.id.startsWith('user-') ? stream.id.slice(5) : stream.id;
      const existing = this.remoteStreams.get(userId);
      if (existing) {
        if (!existing.getTrackById(ev.track.id)) {
          existing.addTrack(ev.track);
        }
      } else {
        this.remoteStreams.set(userId, stream);
      }
      ev.track.onended = () => {
        const s = this.remoteStreams.get(userId);
        if (s) {
          s.removeTrack(ev.track);
          if (s.getTracks().length === 0) {
            this.remoteStreams.delete(userId);
          }
          this.emitStreams();
        }
      };
      this.emitStreams();
    };

    this.unsubSignal = gateway.onVoiceSignal((payload) => {
      if (payload.channel_id === this.channelId) {
        void this.handleSignal(payload);
      }
    });

    // Request microphone audio (gracefully continue as listen-only if denied or unavailable)
    try {
      this.localAudioStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      for (const track of this.localAudioStream.getAudioTracks()) {
        pc.addTrack(track, this.localAudioStream);
      }
    } catch {
      this.localAudioStream = null;
    }

    // Send initial SDP Offer to the SFU
    await this.negotiate();
    return this.localAudioStream;
  }

  setMuted(muted: boolean) {
    if (!this.localAudioStream) return;
    for (const track of this.localAudioStream.getAudioTracks()) {
      track.enabled = !muted;
    }
  }

  async toggleCamera(enable: boolean): Promise<MediaStream | null> {
    if (!this.pc) return null;
    if (enable) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
        });
        this.localVideoStream = stream;
        const track = stream.getVideoTracks()[0];
        this.videoSender = this.pc.addTrack(track, stream);
        await this.negotiate();
        return stream;
      } catch {
        return null;
      }
    } else {
      if (this.videoSender) {
        this.pc.removeTrack(this.videoSender);
        this.videoSender = null;
      }
      this.localVideoStream?.getTracks().forEach((t) => t.stop());
      this.localVideoStream = null;
      await this.negotiate();
      return null;
    }
  }

  async toggleScreenShare(enable: boolean): Promise<MediaStream | null> {
    if (!this.pc) return null;
    if (enable) {
      try {
        const stream = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: { ideal: 30 } },
          audio: true,
        });
        this.localScreenStream = stream;
        const track = stream.getVideoTracks()[0];
        this.screenSender = this.pc.addTrack(track, stream);
        await this.negotiate();
        return stream;
      } catch {
        return null;
      }
    } else {
      if (this.screenSender) {
        this.pc.removeTrack(this.screenSender);
        this.screenSender = null;
      }
      this.localScreenStream?.getTracks().forEach((t) => t.stop());
      this.localScreenStream = null;
      await this.negotiate();
      return null;
    }
  }

  leave() {
    this.unsubSignal?.();
    this.unsubSignal = null;
    this.localAudioStream?.getTracks().forEach((t) => t.stop());
    this.localVideoStream?.getTracks().forEach((t) => t.stop());
    this.localScreenStream?.getTracks().forEach((t) => t.stop());
    this.localAudioStream = null;
    this.localVideoStream = null;
    this.localScreenStream = null;
    this.videoSender = null;
    this.screenSender = null;
    if (this.pc) {
      this.pc.close();
      this.pc = null;
    }
    this.channelId = null;
    this.remoteStreams.clear();
    this.emitStreams();
  }

  private async negotiate() {
    if (!this.pc || !this.channelId) return;
    if (this.pc.signalingState !== 'stable') return;
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    gateway.sendVoiceSignal({
      channel_id: this.channelId,
      type: 'offer',
      sdp: offer.sdp,
    });
  }

  private async handleSignal(payload: { type: string; sdp?: string; candidate?: RTCIceCandidateInit }) {
    if (!this.pc || !this.channelId) return;
    try {
      if (payload.type === 'offer' && payload.sdp) {
        await this.pc.setRemoteDescription({ type: 'offer', sdp: payload.sdp });
        const answer = await this.pc.createAnswer();
        await this.pc.setLocalDescription(answer);
        gateway.sendVoiceSignal({
          channel_id: this.channelId,
          type: 'answer',
          sdp: answer.sdp,
        });
      } else if (payload.type === 'answer' && payload.sdp) {
        await this.pc.setRemoteDescription({ type: 'answer', sdp: payload.sdp });
      } else if (payload.type === 'candidate' && payload.candidate) {
        await this.pc.addIceCandidate(payload.candidate);
      }
    } catch (err) {
      console.warn('WebRTC signal error:', err);
    }
  }

  private emitStreams() {
    const entries: RemoteStreamEntry[] = [];
    this.remoteStreams.forEach((stream, userId) => {
      entries.push({ userId, stream });
    });
    this.onStreamsChange(entries);
  }
}
