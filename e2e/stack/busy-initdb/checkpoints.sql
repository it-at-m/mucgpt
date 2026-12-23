-- Non-superuser role for the core service in the DB-contention E2E runs.
--
-- PostgreSQL ignores CONNECTION LIMIT for superusers, and the Compose
-- bootstrap user (admin) is exactly that. The core service therefore runs as
-- this plain role in the busy stack (MUCGPT_CORE_DB__USER in
-- docker-compose.busy.yml), so the connection-limit specs can refuse its new
-- connections with FATAL 53300 while the superuser helpers (locks, sweeps,
-- limits) keep full access. Migrations keep running as admin and own the
-- schema; the grants below let the app work with everything they create,
-- including the LangGraph checkpointer/store setup.
CREATE ROLE core_e2e LOGIN PASSWORD 'admin' NOSUPERUSER;
GRANT USAGE, CREATE ON SCHEMA public TO core_e2e;
GRANT ALL ON ALL TABLES IN SCHEMA public TO core_e2e;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO core_e2e;
ALTER DEFAULT PRIVILEGES FOR ROLE admin IN SCHEMA public GRANT ALL ON TABLES TO core_e2e;
ALTER DEFAULT PRIVILEGES FOR ROLE admin IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO core_e2e;
