-- Read-only login role for nightly pg_dump (D016). Run as an ADMIN role, once, from your own computer:
--
--   psql "$ADMIN_DATABASE_URL" -v backup_role=monolith_backup -f infra/vps/backup-role.sql
--   psql "$ADMIN_DATABASE_URL" -c '\password monolith_backup'        # sets the password, prompts, no echo
--
-- Optional: -v schema_owner=<role that runs migrations> (default: the role you connect as). Tables that
-- role creates later (new migrations) are then readable by the backup role automatically.
--
-- Create the role with SQL, as here. A role created in the Neon Console/API joins neon_superuser and
-- has admin privileges, which is not read-only. One transaction: any failed check below rolls it all back.
\set ON_ERROR_STOP on
\if :{?backup_role}
\else
  \echo 'Pass the backup role: -v backup_role=<role>'
  \quit
\endif
\if :{?schema_owner}
\else
  \set schema_owner :USER
\endif

BEGIN;

SELECT format('CREATE ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT CONNECTION LIMIT 2', :'backup_role')
  WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'backup_role') \gexec
-- Even a bug or a stolen password cannot write: every session of this role starts read-only.
ALTER ROLE :"backup_role" SET default_transaction_read_only = on;
ALTER ROLE :"backup_role" SET statement_timeout = '30min';

SELECT format('GRANT CONNECT ON DATABASE %I TO %I', current_database(), :'backup_role') \gexec
GRANT USAGE ON SCHEMA public TO :"backup_role";
GRANT SELECT ON ALL TABLES IN SCHEMA public TO :"backup_role";
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO :"backup_role";
ALTER DEFAULT PRIVILEGES FOR ROLE :"schema_owner" IN SCHEMA public GRANT SELECT ON TABLES TO :"backup_role";
ALTER DEFAULT PRIVILEGES FOR ROLE :"schema_owner" IN SCHEMA public GRANT SELECT ON SEQUENCES TO :"backup_role";

-- Verify the EFFECTIVE privileges (inherited and PUBLIC grants included); abort on any surprise.
SELECT set_config('monolith.backup_role', :'backup_role', true);
DO $$
DECLARE r text := current_setting('monolith.backup_role'); t record; bad text[] := '{}';
BEGIN
  IF (SELECT rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls FROM pg_roles WHERE rolname = r) THEN
    bad := bad || 'role has superuser/createdb/createrole/replication/bypassrls';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'neon_superuser') AND pg_has_role(r, 'neon_superuser', 'member') THEN
    bad := bad || 'role is a member of neon_superuser';
  END IF;
  IF pg_has_role(r, 'pg_write_all_data', 'member') THEN bad := bad || 'role is a member of pg_write_all_data'; END IF;
  IF has_schema_privilege(r, 'public', 'CREATE') THEN bad := bad || 'role can CREATE in schema public'; END IF;
  FOR t IN SELECT c.oid, c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') LOOP
    IF NOT has_table_privilege(r, t.oid, 'SELECT') THEN bad := bad || ('cannot SELECT ' || t.relname); END IF;
    IF has_table_privilege(r, t.oid, 'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') THEN
      bad := bad || ('can write ' || t.relname);
    END IF;
  END LOOP;
  -- Beyond tables: other privileged built-in roles, creating anything in the database or any non-system
  -- schema, and sequences (UPDATE on one allows nextval()/setval()).
  FOR t IN SELECT rolname FROM pg_roles WHERE rolname IN ('pg_execute_server_program','pg_read_server_files',
           'pg_write_server_files','pg_signal_backend','pg_database_owner') LOOP
    IF pg_has_role(r, t.rolname, 'member') THEN bad := bad || ('member of ' || t.rolname); END IF;
  END LOOP;
  IF has_database_privilege(r, current_database(), 'CREATE') THEN bad := bad || 'role can CREATE in the database'; END IF;
  FOR t IN SELECT nspname FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname <> 'information_schema' LOOP
    IF has_schema_privilege(r, t.nspname, 'CREATE') THEN bad := bad || ('role can CREATE in schema ' || t.nspname); END IF;
  END LOOP;
  FOR t IN SELECT c.oid, c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind = 'S' LOOP
    IF has_sequence_privilege(r, t.oid, 'UPDATE') THEN bad := bad || ('can update sequence ' || t.relname); END IF;
  END LOOP;
  IF array_length(bad, 1) IS NOT NULL THEN
    RAISE EXCEPTION 'backup role verification failed for %: %', r, array_to_string(bad, '; ');
  END IF;
  RAISE NOTICE 'backup role verification passed for %', r;
END $$;

COMMIT;
