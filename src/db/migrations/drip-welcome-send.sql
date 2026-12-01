-- 1 Dec 2026: the drip's first email, the welcome (services/drip-mail.js),
-- goes an hour after a new account first signs in. Two tables make that.
--
-- account_first_sign_ins: when each account first signed in. Every way in
-- (an email code, a password, Google, Apple, the phone app) makes a
-- `sessions` row, so a trigger on that table writes it, once, whichever path
-- it was. Sessions expire and are deleted, so the first one cannot be read
-- back later; this keeps its time.
--
-- Every account already here is written in as signed in before today, from
-- its oldest session still kept, else when it was made. The welcome goes
-- only within 48 hours of the first sign-in, so none of them is welcomed.
--
-- drip_mail_sends: one row a person an email of the drip, written when the
-- email is claimed (the compare-and-set that keeps it to once) and removed
-- again when the mailer refused it before any provider had it.
--
-- Both are staging:private: when somebody signed in and what Homeroom mailed
-- them is personal history.
CREATE TABLE IF NOT EXISTS account_first_sign_ins (
  user_id       INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  signed_in_at  TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_account_first_sign_ins_at ON account_first_sign_ins (signed_in_at);
COMMENT ON TABLE account_first_sign_ins IS 'staging:private';

INSERT INTO account_first_sign_ins (user_id, signed_in_at)
SELECT u.id, COALESCE(s.first_at, u.created_at, NOW())
  FROM users u
  LEFT JOIN (SELECT user_id, MIN(created_at) AS first_at FROM sessions GROUP BY user_id) s ON s.user_id = u.id
ON CONFLICT (user_id) DO NOTHING;

CREATE OR REPLACE FUNCTION record_account_first_sign_in() RETURNS TRIGGER AS $$
BEGIN
  IF NEW.user_id IS NOT NULL THEN
    INSERT INTO account_first_sign_ins (user_id, signed_in_at)
    VALUES (NEW.user_id, COALESCE(NEW.created_at, NOW()))
    ON CONFLICT (user_id) DO NOTHING;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS sessions_record_first_sign_in ON sessions;
CREATE TRIGGER sessions_record_first_sign_in
  AFTER INSERT ON sessions
  FOR EACH ROW EXECUTE FUNCTION record_account_first_sign_in();

CREATE TABLE IF NOT EXISTS drip_mail_sends (
  user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind     TEXT NOT NULL,
  sent_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, kind)
);
COMMENT ON TABLE drip_mail_sends IS 'staging:private';
