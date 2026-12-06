BEGIN;

-- Running upgrade 0007_parental_grants -> 0008_reading_progress_mode

SET LOCAL lock_timeout='5s';

SET LOCAL statement_timeout='30s';

ALTER TABLE reading_progress ADD COLUMN reader_mode VARCHAR(20) DEFAULT 'immersive' NOT NULL;

ALTER TABLE reading_progress ADD CONSTRAINT ck_progress_reader_mode CHECK (reader_mode IN ('immersive','traditional'));

UPDATE alembic_version SET version_num='0008_reading_progress_mode' WHERE alembic_version.version_num = '0007_parental_grants';

COMMIT;

