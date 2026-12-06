BEGIN;

-- Running upgrade 0002_user_role -> 0003_user_display_name

ALTER TABLE users ADD COLUMN display_name VARCHAR(80);

UPDATE alembic_version SET version_num='0003_user_display_name' WHERE alembic_version.version_num = '0002_user_role';

COMMIT;

