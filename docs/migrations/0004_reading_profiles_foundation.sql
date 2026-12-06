BEGIN;

-- Running upgrade 0003_user_display_name -> 0004_reading_profiles_foundation

ALTER TABLE reading_profiles ADD COLUMN profile_type VARCHAR(10) DEFAULT 'child' NOT NULL;

ALTER TABLE reading_profiles ADD COLUMN avatar_key VARCHAR(32) DEFAULT 'book' NOT NULL;

ALTER TABLE reading_profiles ADD COLUMN preferences JSONB DEFAULT '{}'::jsonb NOT NULL;

ALTER TABLE reading_profiles ADD COLUMN archived_at TIMESTAMP WITH TIME ZONE;

ALTER TABLE reading_profiles ADD CONSTRAINT ck_reading_profiles_type CHECK (profile_type IN ('adult', 'child'));

ALTER TABLE reading_profiles ADD CONSTRAINT ck_reading_profiles_avatar CHECK (avatar_key IN ('book','rabbit','fox','owl','deer','bird','flower'));

ALTER TABLE reading_profiles ADD CONSTRAINT ck_reading_profiles_preferences_object CHECK (jsonb_typeof(preferences) = 'object');

CREATE UNIQUE INDEX uq_reading_profiles_active_adult ON reading_profiles (user_id) WHERE profile_type = 'adult' AND archived_at IS NULL;

CREATE INDEX ix_reading_profiles_owner_archived ON reading_profiles (user_id, archived_at);

UPDATE alembic_version SET version_num='0004_reading_profiles_foundation' WHERE alembic_version.version_num = '0003_user_display_name';

COMMIT;

