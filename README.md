# Clamor — Self-Hosted Discord Clone

**Clamor** is a full-featured, horizontally scalable, self-hosted Discord clone written in **Go** (backend + WebSocket Gateway + built-in Pion WebRTC SFU) and **React + TypeScript + Tailwind CSS** (frontend).

## Features

- **Authentication & Profiles**: Argon2id password hashing, JWT access tokens + rotating refresh tokens, display names, avatars, bios, custom statuses, and live presence (`online`, `idle`, `dnd`, `offline`).
- **Servers (Guilds)**: Create, edit, and delete servers, custom icons & descriptions, invite codes with expiration & max-use limits, member kicking, banning/unbanning, and server audit logs.
- **Channels & Categories**: Text, Announcement, Voice, and Category channels with per-channel permission overwrites, slowmode, NSFW flags, and topics.
- **64-Bit Discord RBAC Permissions**: Full bitfield permission engine (`Administrator`, `ManageGuild`, `ManageRoles`, `ManageChannels`, `KickMembers`, `BanMembers`, `ManageMessages`, `CreatePublicThreads`, `Connect`, `Speak`, `Video`, etc.), role hierarchy, role colors, and channel overwrites.
- **Rich Real-Time Messaging**:
  - Cursor-based Snowflake ID pagination (`before` / `after`)
  - Markdown rendering (bold, italic, underline, strikethrough, inline code, fenced code blocks, blockquotes, spoilers `||spoiler||`, URLs, `@mentions`)
  - Message replies, editing, deletion, pinning, emoji reactions, and public threads
  - File & image uploads backed by MinIO / S3 (with drag-and-drop & clipboard paste)
  - Full-text message search powered by PostgreSQL `tsvector` + GIN indexes
  - Typing indicators & read-state tracking
  - Channel Webhooks (`POST /api/v1/webhooks/:id/:token`)
- **Friends & Direct Messages**: Friend requests (send, accept, remove, block), 1-on-1 DMs, and Group DMs.
- **Built-in WebRTC SFU Voice, Video & Screen Share**:
  - Powered by **Pion WebRTC v4** directly inside the Go backend — no external media server required
  - Multi-participant voice channels, webcam video, screen sharing, mute/deafen controls, and automatic PLI keyframe forwarding
- **Horizontal Scalability**:
  - Distributed 64-bit Snowflake IDs (`NODE_ID` per replica)
  - Redis Pub/Sub real-time event fanout across multiple backend nodes
  - Redis-backed live presence with automatic TTL expiration

## Quick Start (Docker Compose)

```bash
cp .env.example .env
# Edit .env and set a strong JWT_SECRET (and WEBRTC_PUBLIC_IP if hosting on a VPS)
docker compose up -d --build
```

Open **http://localhost** in your browser, register your first account, and create your first server!

### Horizontal Scaling

To run multiple Go backend replicas behind Nginx:

```bash
docker compose up -d --scale backend=3
```

*(Note: when scaling beyond 1 replica with WebRTC UDP ports, remove the host `50000-50100:50000-50100/udp` port binding or route voice traffic to a dedicated voice node.)*

## Local Development

```bash
# 1. Start PostgreSQL, Redis, and MinIO
make dev-infra

# 2. Run the Go backend (auto-applies embedded SQL migrations)
make dev-backend

# 3. Run the Vite React frontend (proxies /api and /ws to :8080)
make dev-frontend
```

## Standalone Desktop Client (Tauri v2 / Rust)

Clamor includes a native standalone desktop client in `desktop/` that embeds the React frontend and connects to any self-hosted Clamor server URL (with live health checking and saved recent servers).

```bash
# Build the standalone native binary
make build-desktop

# Launch the standalone client
./desktop/src-tauri/target/release/clamor-desktop
```

When launched, enter your Clamor server URL (e.g. `http://localhost:3000` or `https://clamor.yourdomain.com`) on the login screen, click **Test**, and log in.

## Architecture

```
Browser (React + TS + Zustand + WebRTC)
   │
   ▼
Nginx Reverse Proxy (:80)
   ├── /            ──► Static React SPA
   ├── /api/v1/*    ──► Go REST API (Chi)
   └── /ws          ──► Go WebSocket Gateway + Pion WebRTC SFU
                           │
           ┌───────────────┼───────────────┐
           ▼               ▼               ▼
      PostgreSQL 16     Redis 7          MinIO / S3
     (Snowflake IDs,   (Pub/Sub Bus,    (Attachments,
      FTS GIN index)    Presence TTL)    Avatars)
```
