BEGIN;

-- Running upgrade 0006_editorial_tables_hardening -> 0007_parental_grants

SET LOCAL lock_timeout='5s';

SET LOCAL statement_timeout='30s';

CREATE TABLE parental_challenges (
    id UUID NOT NULL, 
    account_id UUID NOT NULL, 
    subject UUID NOT NULL, 
    session_id UUID NOT NULL, 
    scopes JSONB NOT NULL, 
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL, 
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    consumed_at TIMESTAMP WITH TIME ZONE, 
    succeeded BOOLEAN, 
    PRIMARY KEY (id), 
    CONSTRAINT ck_parental_challenges_expiry CHECK (expires_at > created_at), 
    CONSTRAINT ck_parental_challenges_scopes_array CHECK (jsonb_typeof(scopes) = 'array'), 
    FOREIGN KEY(account_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX ix_parental_challenges_account_consumed ON parental_challenges (account_id, consumed_at);

CREATE TABLE parental_grants (
    id UUID NOT NULL, 
    account_id UUID NOT NULL, 
    subject UUID NOT NULL, 
    session_id UUID NOT NULL, 
    scopes JSONB NOT NULL, 
    password_verified_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    issued_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL, 
    revoked_at TIMESTAMP WITH TIME ZONE, 
    PRIMARY KEY (id), 
    CONSTRAINT ck_parental_grants_order CHECK (password_verified_at <= issued_at AND issued_at < expires_at), 
    CONSTRAINT ck_parental_grants_max_age CHECK (expires_at <= password_verified_at + interval '5 minutes'), 
    CONSTRAINT ck_parental_grants_scopes_array CHECK (jsonb_typeof(scopes) = 'array'), 
    FOREIGN KEY(account_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX ix_parental_grants_session ON parental_grants (account_id, session_id, revoked_at);

DO $parental_hardening$
DECLARE
    table_name text;
    web_role text;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') OR
       NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
        RAISE EXCEPTION 'Expected client roles missing; review target';
    END IF;
    FOREACH table_name IN ARRAY ARRAY['parental_challenges','parental_grants'] LOOP
        EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM PUBLIC, anon, authenticated', table_name);
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
        FOREACH web_role IN ARRAY ARRAY['anon','authenticated'] LOOP
            IF has_table_privilege(web_role, format('public.%I', table_name), 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR
               has_any_column_privilege(web_role, format('public.%I', table_name), 'SELECT,INSERT,UPDATE,REFERENCES') THEN
                RAISE EXCEPTION 'Residual client privileges on parental tables; transaction must roll back';
            END IF;
        END LOOP;
    END LOOP;
END;
$parental_hardening$;;

UPDATE alembic_version SET version_num='0007_parental_grants' WHERE alembic_version.version_num = '0006_editorial_tables_hardening';

COMMIT;

