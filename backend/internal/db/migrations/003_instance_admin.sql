-- Migration 003: Instance Super-Admin & Global User Bans

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS is_banned BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS ban_reason TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS banned_at TIMESTAMPTZ;

-- Automatically promote the earliest non-bot user to instance admin if no admin exists yet.
UPDATE users
SET is_admin = TRUE
WHERE id = (
    SELECT id FROM users WHERE is_bot = FALSE ORDER BY created_at ASC LIMIT 1
)
AND NOT EXISTS (SELECT 1 FROM users WHERE is_admin = TRUE);
