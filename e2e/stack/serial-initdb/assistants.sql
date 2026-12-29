-- Non-superuser role for the assistant service in the DB-contention E2E runs.
--
-- PostgreSQL ignores CONNECTION LIMIT for superusers, and the Compose
-- bootstrap user (admin) is exactly that. The app services therefore run as
-- this plain role (MUCGPT_ASSISTANT_DB__USER in docker-compose.e2e.yml), so
-- the connection-limit specs can refuse its new connections with FATAL 53300
-- while the superuser helpers (locks, sweeps, limits) keep full access.
-- Migrations keep running as admin and own the schema; the default
-- privileges let the app work with everything they create.
CREATE ROLE assistant_e2e LOGIN PASSWORD 'admin' NOSUPERUSER;
GRANT USAGE ON SCHEMA public TO assistant_e2e;
ALTER DEFAULT PRIVILEGES FOR ROLE admin IN SCHEMA public GRANT ALL ON TABLES TO assistant_e2e;
ALTER DEFAULT PRIVILEGES FOR ROLE admin IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO assistant_e2e;
