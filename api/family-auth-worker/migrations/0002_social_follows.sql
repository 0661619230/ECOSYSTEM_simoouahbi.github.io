CREATE TABLE IF NOT EXISTS follow_requests (
  id TEXT PRIMARY KEY NOT NULL,
  requester_user_id TEXT NOT NULL REFERENCES protected_users(id) ON DELETE CASCADE,
  recipient_login TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS follow_requests_one_pending_idx
  ON follow_requests(requester_user_id, recipient_login)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS follow_requests_recipient_status_idx
  ON follow_requests(recipient_login, status, created_at);

CREATE TABLE IF NOT EXISTS follows (
  follower_user_id TEXT NOT NULL REFERENCES protected_users(id) ON DELETE CASCADE,
  followed_user_id TEXT NOT NULL REFERENCES protected_users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (follower_user_id, followed_user_id),
  CHECK (follower_user_id <> followed_user_id)
);

CREATE INDEX IF NOT EXISTS follows_followed_user_id_idx
  ON follows(followed_user_id, created_at);
