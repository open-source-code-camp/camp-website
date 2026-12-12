-- Testing gate passcode stored in Supabase (readable only via service_role).

create table public.camp_access_settings (
  id boolean primary key default true check (id),
  passcode text not null default '',
  updated_at timestamptz not null default now()
);

insert into public.camp_access_settings (id, passcode)
values (true, '')
on conflict (id) do nothing;

alter table public.camp_access_settings enable row level security;

revoke all on table public.camp_access_settings from public, anon, authenticated;
grant select, insert, update on table public.camp_access_settings to service_role;
