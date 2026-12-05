-- Used only by scripts/test-database.mjs in the disposable oscc_test database.
drop schema if exists public cascade;
drop schema if exists private cascade;
drop schema if exists auth cascade;
create schema public;
create schema auth;
do $$ begin
  if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end $$;
grant usage on schema public, auth to anon, authenticated, service_role;
create table auth.users(id uuid primary key, raw_user_meta_data jsonb default '{}');
create table auth.identities(id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), provider_id text not null, provider text not null, identity_data jsonb not null, unique(provider_id,provider));
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid; $$;
grant execute on function auth.uid() to anon, authenticated, service_role;
