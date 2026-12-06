"""Server-held parental confirmation: single-use challenges and short session grants.

Both tables are born closed to the Supabase Data API (explicit REVOKE + RLS without
policies), even if the default ACL of the target was not closed by 0006. No
password, password hash or token is stored. See docs/family-parental-authorization.md.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = '0007_parental_grants'
down_revision = '0006_editorial_tables_hardening'
branch_labels = None
depends_on = None

TABLES = ('parental_challenges', 'parental_grants')

CLOSE_TABLES = """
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
$parental_hardening$;
"""


def common_columns():
    return [
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column('account_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
        sa.Column('subject', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('session_id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('scopes', postgresql.JSONB(), nullable=False),
    ]


def upgrade():
    op.execute("SET LOCAL lock_timeout='5s'")
    op.execute("SET LOCAL statement_timeout='30s'")
    op.create_table(
        'parental_challenges', *common_columns(),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('consumed_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('succeeded', sa.Boolean(), nullable=True),
        sa.CheckConstraint('expires_at > created_at', name='ck_parental_challenges_expiry'),
        sa.CheckConstraint("jsonb_typeof(scopes) = 'array'", name='ck_parental_challenges_scopes_array'),
    )
    op.create_index('ix_parental_challenges_account_consumed', 'parental_challenges', ['account_id', 'consumed_at'])
    op.create_table(
        'parental_grants', *common_columns(),
        sa.Column('password_verified_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('issued_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('revoked_at', sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint('password_verified_at <= issued_at AND issued_at < expires_at', name='ck_parental_grants_order'),
        sa.CheckConstraint("expires_at <= password_verified_at + interval '5 minutes'", name='ck_parental_grants_max_age'),
        sa.CheckConstraint("jsonb_typeof(scopes) = 'array'", name='ck_parental_grants_scopes_array'),
    )
    op.create_index('ix_parental_grants_session', 'parental_grants', ['account_id', 'session_id', 'revoked_at'])
    op.execute(sa.text(CLOSE_TABLES))


def downgrade():
    # Only short-lived confirmation records; profiles and reading data are untouched.
    op.drop_index('ix_parental_grants_session', table_name='parental_grants')
    op.drop_table('parental_grants')
    op.drop_index('ix_parental_challenges_account_consumed', table_name='parental_challenges')
    op.drop_table('parental_challenges')
