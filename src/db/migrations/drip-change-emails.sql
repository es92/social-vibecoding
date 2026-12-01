-- 1 Dec 2026: the drip's three emails about a person's change (services/
-- drip-mail.js): up for a vote, did not make it, and live. Each names the
-- change it was about, so drip_mail_sends keeps it beside the email:
--
--   session_id  the change (chat_sessions.id) the email was about; NULL for
--               an email about no change (the welcome), or once the change
--               is deleted.
ALTER TABLE drip_mail_sends ADD COLUMN IF NOT EXISTS session_id INTEGER REFERENCES chat_sessions(id) ON DELETE SET NULL;
