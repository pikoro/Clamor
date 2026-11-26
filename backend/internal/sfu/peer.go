package sfu

import (
	"encoding/json"
	"fmt"
	"log"
	"sync"

	"github.com/clamor-chat/clamor/internal/gateway"
	"github.com/pion/webrtc/v4"
)

type Peer struct {
	userID int64
	room   *Room
	pc     *webrtc.PeerConnection

	mu         sync.Mutex
	senders    map[string]*webrtc.RTPSender
	pendingICE []webrtc.ICECandidateInit
	closed     bool
}

func newPeer(userID int64, room *Room, pc *webrtc.PeerConnection) *Peer {
	return &Peer{
		userID:  userID,
		room:    room,
		pc:      pc,
		senders: make(map[string]*webrtc.RTPSender),
	}
}

func (p *Peer) Close() {
	p.mu.Lock()
	if p.closed {
		p.mu.Unlock()
		return
	}
	p.closed = true
	p.mu.Unlock()
	_ = p.pc.Close()
}

func (p *Peer) getSenders() map[string]*webrtc.RTPSender {
	p.mu.Lock()
	defer p.mu.Unlock()
	cp := make(map[string]*webrtc.RTPSender, len(p.senders))
	for k, v := range p.senders {
		cp[k] = v
	}
	return cp
}

func (p *Peer) hasSender(key string) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	_, ok := p.senders[key]
	return ok
}

func (p *Peer) addTrack(key string, track webrtc.TrackLocal) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return fmt.Errorf("peer closed")
	}
	sender, err := p.pc.AddTrack(track)
	if err != nil {
		return err
	}
	p.senders[key] = sender
	// Drain RTCP packets from sender so Pion's internal buffers don't stall.
	go func() {
		buf := make([]byte, 1500)
		for {
			if _, _, err := sender.Read(buf); err != nil {
				return
			}
		}
	}()
	return nil
}

func (p *Peer) removeSender(key string, sender *webrtc.RTPSender) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return nil
	}
	delete(p.senders, key)
	return p.pc.RemoveTrack(sender)
}

func (p *Peer) renegotiate() {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed || p.pc.SignalingState() != webrtc.SignalingStateStable {
		return
	}
	offer, err := p.pc.CreateOffer(nil)
	if err != nil {
		log.Printf("sfu: create offer error (user=%d): %v", p.userID, err)
		return
	}
	if err := p.pc.SetLocalDescription(offer); err != nil {
		log.Printf("sfu: set local description error (user=%d): %v", p.userID, err)
		return
	}
	p.room.manager.hub.SendDirectPacket(p.userID, gateway.OpVoiceSignal, "", gateway.VoiceSignalPayload{
		ChannelID: fmt.Sprintf("%d", p.room.channelID),
		Type:      "offer",
		SDP:       offer.SDP,
	})
}

func (p *Peer) handleSignal(payload gateway.VoiceSignalPayload) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return fmt.Errorf("peer closed")
	}

	switch payload.Type {
	case "offer":
		if err := p.pc.SetRemoteDescription(webrtc.SessionDescription{
			Type: webrtc.SDPTypeOffer,
			SDP:  payload.SDP,
		}); err != nil {
			return fmt.Errorf("set remote offer: %w", err)
		}
		p.flushPendingICE()
		answer, err := p.pc.CreateAnswer(nil)
		if err != nil {
			return fmt.Errorf("create answer: %w", err)
		}
		if err := p.pc.SetLocalDescription(answer); err != nil {
			return fmt.Errorf("set local answer: %w", err)
		}
		p.room.manager.hub.SendDirectPacket(p.userID, gateway.OpVoiceSignal, "", gateway.VoiceSignalPayload{
			ChannelID: fmt.Sprintf("%d", p.room.channelID),
			Type:      "answer",
			SDP:       answer.SDP,
		})
		return nil

	case "answer":
		if err := p.pc.SetRemoteDescription(webrtc.SessionDescription{
			Type: webrtc.SDPTypeAnswer,
			SDP:  payload.SDP,
		}); err != nil {
			return fmt.Errorf("set remote answer: %w", err)
		}
		p.flushPendingICE()
		return nil

	case "candidate":
		var cand webrtc.ICECandidateInit
		if err := json.Unmarshal(payload.Candidate, &cand); err != nil {
			return fmt.Errorf("unmarshal candidate: %w", err)
		}
		if p.pc.RemoteDescription() == nil {
			p.pendingICE = append(p.pendingICE, cand)
			return nil
		}
		return p.pc.AddICECandidate(cand)

	case "renegotiate":
		go p.renegotiate()
		return nil
	}
	return nil
}

func (p *Peer) flushPendingICE() {
	for _, c := range p.pendingICE {
		_ = p.pc.AddICECandidate(c)
	}
	p.pendingICE = nil
}
