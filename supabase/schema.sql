-- Synapse sem login: chave pessoal secreta, só o hash fica no banco.
-- Rodar no SQL Editor do projeto Supabase (ycmwvugwaretnkjtbwlz).
-- Quem abre o link público sem a chave pessoal não lê nem escreve nada:
-- a tabela não tem leitura direta pela chave pública (anon), só funções
-- RPC que exigem a chave pessoal e casam pelo hash dela.
create extension if not exists pgcrypto;

create table if not exists public.synapse_colecoes (
  chave_hash text not null,
  colecao text not null check (colecao in ('tarefas','listas-tarefas','habitos','journal','objetivos','capturas','home-blocos','financas')),
  dados jsonb not null default 'null'::jsonb,
  ts bigint not null default 0,
  atualizado_em timestamptz not null default now(),
  primary key (chave_hash, colecao)
);
-- tabela ja existente: atualiza a lista de colecoes permitidas
-- (home-blocos da Home personalizavel)
alter table public.synapse_colecoes
  drop constraint if exists synapse_colecoes_colecao_check;
alter table public.synapse_colecoes
  add constraint synapse_colecoes_colecao_check
  check (colecao in ('tarefas','listas-tarefas','habitos','journal','objetivos','capturas','home-blocos','financas'));

alter table public.synapse_colecoes enable row level security;
revoke all on public.synapse_colecoes from anon, authenticated;
-- sem policy pra anon/authenticated: leitura direta negada.
-- service_role (cofre, nunca no repo) continua com acesso total.

create or replace function public.synapse_puxar(p_chave text)
returns table (colecao text, dados jsonb, ts bigint)
language sql security definer set search_path = public, extensions as $$
  select c.colecao, c.dados, c.ts
  from public.synapse_colecoes c
  where length(p_chave) >= 32
    and c.chave_hash = encode(digest(p_chave, 'sha256'), 'hex');
$$;

create or replace function public.synapse_empurrar(p_chave text, p_colecao text, p_dados jsonb, p_ts bigint)
returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if length(p_chave) < 32 then raise exception 'chave invalida'; end if;
  insert into public.synapse_colecoes (chave_hash, colecao, dados, ts, atualizado_em)
  values (encode(digest(p_chave, 'sha256'), 'hex'), p_colecao, p_dados, p_ts, now())
  on conflict (chave_hash, colecao) do update
    set dados = excluded.dados, ts = excluded.ts, atualizado_em = now()
    where excluded.ts > public.synapse_colecoes.ts;
end;
$$;

revoke all on function public.synapse_puxar(text) from public;
revoke all on function public.synapse_empurrar(text, text, jsonb, bigint) from public;
grant execute on function public.synapse_puxar(text) to anon;
grant execute on function public.synapse_empurrar(text, text, jsonb, bigint) to anon;
