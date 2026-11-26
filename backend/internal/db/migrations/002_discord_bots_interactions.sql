-- Migration 002: Discord Bot API v10 (Tier 1) & Interactions/Slash Commands (Tier 2)

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS is_bot BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS bot_owner_id BIGINT REFERENCES users(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_users_bot_owner_id ON users (bot_owner_id) WHERE is_bot = TRUE;

CREATE TABLE IF NOT EXISTS bot_tokens (
    id BIGINT PRIMARY KEY,
    bot_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bot_tokens_bot_user_id ON bot_tokens (bot_user_id);

-- Rich embeds, interactive message components (buttons/selects), and message flags
ALTER TABLE messages
    ADD COLUMN IF NOT EXISTS embeds JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS components JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS interaction_id BIGINT,
    ADD COLUMN IF NOT EXISTS flags INTEGER NOT NULL DEFAULT 0;

-- Registered Slash Commands (global when guild_id IS NULL, guild-scoped otherwise)
CREATE TABLE IF NOT EXISTS application_commands (
    id BIGINT PRIMARY KEY,
    application_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    guild_id BIGINT REFERENCES guilds(id) ON DELETE CASCADE,
    type SMALLINT NOT NULL DEFAULT 1,
    name VARCHAR(32) NOT NULL,
    description VARCHAR(100) NOT NULL DEFAULT '',
    options JSONB NOT NULL DEFAULT '[]'::jsonb,
    default_member_permissions TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_app_commands_unique
    ON application_commands (application_id, COALESCE(guild_id, 0), LOWER(name));
CREATE INDEX IF NOT EXISTS idx_app_commands_guild_id ON application_commands (guild_id);

-- Live Interactions (slash command invocations, button clicks, select menu choices)
CREATE TABLE IF NOT EXISTS interactions (
    id BIGINT PRIMARY KEY,
    token VARCHAR(128) NOT NULL UNIQUE,
    application_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    guild_id BIGINT REFERENCES guilds(id) ON DELETE CASCADE,
    channel_id BIGINT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message_id BIGINT,
    type SMALLINT NOT NULL,
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    responded BOOLEAN NOT NULL DEFAULT FALSE,
    response_message_id BIGINT,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_interactions_token ON interactions (token);
