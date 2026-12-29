-- Synapse: tabelas com RLS. Rodar no SQL Editor do projeto Supabase dele.
create extension if not exists pgcrypto;
create table if not exists public.synapse_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  tipo text not null check (tipo in ('tarefa','habito','journal','objetivo','captura')),
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
alter table public.synapse_items enable row level security;
grant select, insert, update, delete on public.synapse_items to authenticated;
drop policy if exists "dono le" on public.synapse_items;
drop policy if exists "dono cria" on public.synapse_items;
drop policy if exists "dono altera" on public.synapse_items;
drop policy if exists "dono apaga" on public.synapse_items;
create policy "dono le" on public.synapse_items for select to authenticated using ((select auth.uid()) = user_id);
create policy "dono cria" on public.synapse_items for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "dono altera" on public.synapse_items for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "dono apaga" on public.synapse_items for delete to authenticated using ((select auth.uid()) = user_id);
create index if not exists synapse_items_user_tipo_idx on public.synapse_items(user_id, tipo, atualizado_em desc);
