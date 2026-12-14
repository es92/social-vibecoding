-- Null preserves the original assignment (including never assigned).
ALTER TABLE homeroom_bot_first_versions ADD COLUMN IF NOT EXISTS creation_contract_version smallint;
