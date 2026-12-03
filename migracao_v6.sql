-- =====================================================
-- v6: CLIENTES + PEDIDOS DE CARTAZES (linhas com nº de cartazes e metros)
-- Para quem já tem a v5: colar no SQL Editor > Run (uma vez). Não apaga dados.
-- =====================================================

-- Lista de clientes (só entram aqui quando o utilizador confirma)
create table if not exists public.clientes (
  id                uuid primary key default gen_random_uuid(),
  nome              text not null,
  morada            text,
  pessoa_contacto   text,
  contacto          text,            -- telefone / telemóvel
  email             text,
  nif               text,
  notas             text,
  ativo             boolean not null default true,
  criado_por        uuid default auth.uid() references auth.users(id),
  criado_em         timestamptz not null default now(),
  atualizado_em     timestamptz not null default now()
);

drop trigger if exists trg_clientes_atualizado on public.clientes;
create trigger trg_clientes_atualizado
  before update on public.clientes
  for each row execute function public.set_atualizado_em();

alter table public.clientes enable row level security;
drop policy if exists "clientes_autenticados" on public.clientes;
create policy "clientes_autenticados" on public.clientes
  for all to authenticated using (true) with check (true);

-- Pedido de cartazes: ligação ao cliente (ou cliente provisório, só guardado no pedido)
alter table public.cartazes_pedidos add column if not exists cliente_id  uuid references public.clientes(id) on delete set null;
alter table public.cartazes_pedidos add column if not exists provisorio  boolean not null default false;
alter table public.cartazes_pedidos add column if not exists morada      text;
alter table public.cartazes_pedidos add column if not exists telefone    text;
alter table public.cartazes_pedidos alter column email drop not null;

-- Linhas do pedido: nº de cartazes e (opcional) metros de malha
alter table public.cartazes_itens add column if not exists cartazes integer not null default 1;
alter table public.cartazes_itens add column if not exists metros   numeric;

notify pgrst, 'reload schema';
