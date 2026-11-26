package sfu

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"sync"
	"time"

	"github.com/clamor-chat/clamor/internal/gateway"
	"github.com/pion/rtcp"
	"github.com/pion/webrtc/v4"
)

type publishedTrack struct {
	ownerID int64
	local   *webrtc.TrackLocalStaticRTP
	ssrc    webrtc.SSRC
	kind    webrtc.RTPCodecType
}

// Room is a single voice/video channel's Selective Forwarding Unit.
type Room struct {
	channelID int64
	guildID   int64
	manager   *Manager

	mu     sync.RWMutex
	peers  map[int64]*Peer
	tracks map[string]*publishedTrack // key = "<ownerID>:<trackID>"
}

func newRoom(channelID, guildID int64, manager *Manager) *Room {
	return &Room{
		channelID: channelID,
		guildID:   guildID,
		manager:   manager,
		peers:     make(map[int64]*Peer),
		tracks:    make(map[string]*publishedTrack),
	}
}

func (r *Room) PeerCount() int {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return len(r.peers)
}

func (r *Room) AddPeer(userID int64) (*Peer, error) {
	pc, err := r.manager.api.NewPeerConnection(r.manager.iceConfig())
	if err != nil {
		return nil, err
	}

	peer := newPeer(userID, r, pc)

	// Allow receiving audio + multiple video streams (camera + screen share).
	for _, kind := range []webrtc.RTPCodecType{webrtc.RTPCodecTypeAudio, webrtc.RTPCodecTypeVideo} {
		if _, err := pc.AddTransceiverFromKind(kind, webrtc.RTPTransceiverInit{
			Direction: webrtc.RTPTransceiverDirectionRecvonly,
		}); err != nil {
			_ = pc.Close()
			return nil, err
		}
	}

	pc.OnICECandidate(func(c *webrtc.ICECandidate) {
		if c == nil {
			return
		}
		candJSON, err := json.Marshal(c.ToJSON())
		if err != nil {
			return
		}
		r.manager.hub.SendDirectPacket(userID, gateway.OpVoiceSignal, "", gateway.VoiceSignalPayload{
			ChannelID: fmt.Sprintf("%d", r.channelID),
			Type:      "candidate",
			Candidate: candJSON,
		})
	})

	pc.OnTrack(func(remote *webrtc.TrackRemote, receiver *webrtc.RTPReceiver) {
		r.handleIncomingTrack(userID, remote)
	})

	pc.OnConnectionStateChange(func(state webrtc.PeerConnectionState) {
		if state == webrtc.PeerConnectionStateFailed || state == webrtc.PeerConnectionStateClosed {
			r.RemovePeer(userID)
		}
	})

	r.mu.Lock()
	if old, exists := r.peers[userID]; exists {
		old.Close()
	}
	r.peers[userID] = peer
	r.mu.Unlock()

	// Sync existing room tracks to the new peer.
	r.syncPeerTracks()
	return peer, nil
}

func (r *Room) RemovePeer(userID int64) {
	r.mu.Lock()
	peer, ok := r.peers[userID]
	if !ok {
		r.mu.Unlock()
		return
	}
	delete(r.peers, userID)

	for key, tr := range r.tracks {
		if tr.ownerID == userID {
			delete(r.tracks, key)
		}
	}
	r.mu.Unlock()

	peer.Close()
	r.syncPeerTracks()
}

func (r *Room) handleIncomingTrack(ownerID int64, remote *webrtc.TrackRemote) {
	streamID := fmt.Sprintf("user-%d", ownerID)
	trackID := fmt.Sprintf("%d-%s", ownerID, remote.ID())

	localTrack, err := webrtc.NewTrackLocalStaticRTP(remote.Codec().RTPCodecCapability, trackID, streamID)
	if err != nil {
		log.Printf("sfu: create local track error: %v", err)
		return
	}

	key := fmt.Sprintf("%d:%s", ownerID, remote.ID())
	pt := &publishedTrack{
		ownerID: ownerID,
		local:   localTrack,
		ssrc:    remote.SSRC(),
		kind:    remote.Kind(),
	}

	r.mu.Lock()
	r.tracks[key] = pt
	r.mu.Unlock()

	r.syncPeerTracks()

	// Request periodic keyframes for video streams so late joiners decode immediately.
	stopPLI := make(chan struct{})
	if remote.Kind() == webrtc.RTPCodecTypeVideo {
		go func() {
			ticker := time.NewTicker(3 * time.Second)
			defer ticker.Stop()
			for {
				select {
				case <-stopPLI:
					return
				case <-ticker.C:
					r.sendPLI(ownerID, remote.SSRC())
				}
			}
		}()
	}

	buf := make([]byte, 1500)
	for {
		n, _, readErr := remote.Read(buf)
		if readErr != nil {
			if readErr != io.EOF {
				log.Printf("sfu: track read ended (user=%d): %v", ownerID, readErr)
			}
			break
		}
		if _, writeErr := localTrack.Write(buf[:n]); writeErr != nil && writeErr != io.ErrClosedPipe {
			break
		}
	}

	close(stopPLI)
	r.mu.Lock()
	delete(r.tracks, key)
	r.mu.Unlock()
	r.syncPeerTracks()
}

func (r *Room) sendPLI(ownerID int64, ssrc webrtc.SSRC) {
	r.mu.RLock()
	peer := r.peers[ownerID]
	r.mu.RUnlock()
	if peer == nil {
		return
	}
	_ = peer.pc.WriteRTCP([]rtcp.Packet{
		&rtcp.PictureLossIndication{MediaSSRC: uint32(ssrc)},
	})
}

// syncPeerTracks reconciles every peer's outgoing senders with all other peers' published tracks.
func (r *Room) syncPeerTracks() {
	r.mu.RLock()
	peers := make([]*Peer, 0, len(r.peers))
	for _, p := range r.peers {
		peers = append(peers, p)
	}
	tracks := make(map[string]*publishedTrack, len(r.tracks))
	for k, v := range r.tracks {
		tracks[k] = v
	}
	r.mu.RUnlock()

	for _, p := range peers {
		changed := false

		// Remove senders whose tracks no longer exist.
		for key, sender := range p.getSenders() {
			if _, ok := tracks[key]; !ok {
				if err := p.removeSender(key, sender); err == nil {
					changed = true
				}
			}
		}

		// Add missing tracks from other peers.
		for key, pt := range tracks {
			if pt.ownerID == p.userID {
				continue
			}
			if !p.hasSender(key) {
				if err := p.addTrack(key, pt.local); err == nil {
					changed = true
					if pt.kind == webrtc.RTPCodecTypeVideo {
						r.sendPLI(pt.ownerID, pt.ssrc)
					}
				}
			}
		}

		if changed {
			p.renegotiate()
		}
	}
}

func (r *Room) HandleSignal(userID int64, payload gateway.VoiceSignalPayload) error {
	r.mu.RLock()
	peer := r.peers[userID]
	r.mu.RUnlock()
	if peer == nil {
		return fmt.Errorf("peer %d not in room %d", userID, r.channelID)
	}
	return peer.handleSignal(payload)
}
