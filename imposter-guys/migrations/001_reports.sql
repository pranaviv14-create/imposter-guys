-- Player reports (see server/reports-pg.ts and OPERATIONS.md "Moderation").
-- Kept: time, room, reporter and reported player (in-room seat id + display name), reason,
-- an optional note (<= 200 chars) and the reported player's last 5 chat lines.
-- Never stored: IP addresses, session tokens, device secrets, audio, video, the secret word.

CREATE TABLE IF NOT EXISTS reports (
  id             bigserial PRIMARY KEY,
  created_at     timestamptz NOT NULL DEFAULT now(),
  room_code      text        NOT NULL,
  -- one live room; room codes are reused over time, this id is not
  room_instance  uuid        NOT NULL,
  reporter_seat  text        NOT NULL,
  reporter_name  text        NOT NULL,
  target_seat    text        NOT NULL,
  target_name    text        NOT NULL,
  reason         text        NOT NULL,
  details        text        NOT NULL DEFAULT '' CHECK (char_length(details) <= 200),
  recent_chat    jsonb       NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(recent_chat) = 'array' AND jsonb_array_length(recent_chat) <= 5),
  -- the client's id for one report submission; a retry reuses it
  request_id     text        NOT NULL,
  -- moderation workflow
  review_status  text        NOT NULL DEFAULT 'open' CHECK (review_status IN ('open', 'in_review', 'actioned', 'dismissed')),
  review_owner   text,
  reviewed_at    timestamptz,
  review_note    text CHECK (review_note IS NULL OR char_length(review_note) <= 500),
  -- one row per submission: a retry of a saved report can never create a second row
  CONSTRAINT reports_submission_unique UNIQUE (room_instance, reporter_seat, request_id)
);

CREATE INDEX IF NOT EXISTS reports_created_at_idx ON reports (created_at);
CREATE INDEX IF NOT EXISTS reports_open_idx ON reports (review_status, created_at) WHERE review_status IN ('open', 'in_review');
