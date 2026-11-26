import { getAccessToken } from './api';
import { wsGatewayUrl } from './server';

export const GatewayOp = {
  DISPATCH: 0,
  HEARTBEAT: 1,
  IDENTIFY: 2,
  PRESENCE_UPDATE: 3,
  VOICE_STATE_UPDATE: 4,
  VOICE_SIGNAL: 5,
  HELLO: 10,
  HEARTBEAT_ACK: 11,
} as const;

export interface GatewayPacket {
  op: number;
  t?: string;
  d?: any;
}

type DispatchListener = (event: string, data: any) => void;
type VoiceSignalListener = (data: any) => void;

class GatewayClient {
  private ws: WebSocket | null = null;
  private heartbeatTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private intentionalClose = false;
  private dispatchListeners = new Set<DispatchListener>();
  private voiceSignalListeners = new Set<VoiceSignalListener>();

  connect() {
    const token = getAccessToken();
    if (!token) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.intentionalClose = false;

    const url = wsGatewayUrl();
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onmessage = (ev) => {
      try {
        const pkt: GatewayPacket = JSON.parse(ev.data);
        if (pkt.op === GatewayOp.HELLO) {
          const interval = pkt.d?.heartbeat_interval ?? 30000;
          this.startHeartbeat(interval);
          this.send({ op: GatewayOp.IDENTIFY, d: { token: getAccessToken() } });
        } else if (pkt.op === GatewayOp.DISPATCH && pkt.t) {
          this.dispatchListeners.forEach((fn) => fn(pkt.t!, pkt.d));
        } else if (pkt.op === GatewayOp.VOICE_SIGNAL) {
          this.voiceSignalListeners.forEach((fn) => fn(pkt.d));
        }
      } catch {
        // ignore malformed packets
      }
    };

    ws.onclose = () => {
      this.stopHeartbeat();
      this.ws = null;
      if (!this.intentionalClose && getAccessToken()) {
        this.reconnectTimer = window.setTimeout(() => this.connect(), 2500);
      }
    };

    ws.onerror = () => {
      ws.close();
    };
  }

  disconnect() {
    this.intentionalClose = true;
    this.stopHeartbeat();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  send(pkt: GatewayPacket) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(pkt));
    }
  }

  updatePresence(status: string, customStatus: string) {
    this.send({
      op: GatewayOp.PRESENCE_UPDATE,
      d: { status, custom_status: customStatus },
    });
  }

  sendVoiceState(payload: {
    guild_id: string;
    channel_id: string | null;
    self_mute: boolean;
    self_deaf: boolean;
    self_video: boolean;
    self_stream: boolean;
  }) {
    this.send({ op: GatewayOp.VOICE_STATE_UPDATE, d: payload });
  }

  sendVoiceSignal(payload: {
    channel_id: string;
    type: 'offer' | 'answer' | 'candidate' | 'renegotiate';
    sdp?: string;
    candidate?: RTCIceCandidateInit;
  }) {
    this.send({ op: GatewayOp.VOICE_SIGNAL, d: payload });
  }

  onDispatch(fn: DispatchListener): () => void {
    this.dispatchListeners.add(fn);
    return () => this.dispatchListeners.delete(fn);
  }

  onVoiceSignal(fn: VoiceSignalListener): () => void {
    this.voiceSignalListeners.add(fn);
    return () => this.voiceSignalListeners.delete(fn);
  }

  private startHeartbeat(intervalMs: number) {
    this.stopHeartbeat();
    this.heartbeatTimer = window.setInterval(() => {
      this.send({ op: GatewayOp.HEARTBEAT });
    }, intervalMs);
  }

  private stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }
}

export const gateway = new GatewayClient();
