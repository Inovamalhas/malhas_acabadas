-- =====================================================
-- v5: CARTAZES (seleção de amostras na visita ao cliente + email)
-- Para quem já tem a v4: colar no SQL Editor > Run (uma vez). Não apaga dados.
-- =====================================================

create table if not exists public.cartazes_pedidos (
  id                uuid primary key default gen_random_uuid(),
  cliente           text not null,
  email             text not null,                 -- email do cliente
  contacto          text,                          -- nome da pessoa de contacto
  assunto           text,
  mensagem          text,                          -- texto do email (editável antes de enviar)
  notas             text,
  estado            text not null default 'rascunho'
                      check (estado in ('rascunho','a_preparar','enviado')),
  email_enviado_em  timestamptz,
  email_erro        text,
  criado_por        uuid default auth.uid() references auth.users(id),
  criado_em         timestamptz not null default now(),
  atualizado_em     timestamptz not null default now()
);

-- amostras escolhidas (guarda também referência/descrição, para o histórico sobreviver se a amostra for apagada)
create table if not exists public.cartazes_itens (
  id          uuid primary key default gen_random_uuid(),
  pedido_id   uuid not null references public.cartazes_pedidos(id) on delete cascade,
  amostra_id  uuid references public.amostras(id) on delete set null,
  referencia  text not null,
  descricao   text,
  composicao  text,
  criado_em   timestamptz not null default now()
);
create index if not exists cartazes_itens_pedido_idx on public.cartazes_itens(pedido_id);

drop trigger if exists trg_cartazes_atualizado on public.cartazes_pedidos;
create trigger trg_cartazes_atualizado
  before update on public.cartazes_pedidos
  for each row execute function public.set_atualizado_em();

-- Segurança: só utilizadores com login
alter table public.cartazes_pedidos enable row level security;
alter table public.cartazes_itens   enable row level security;
drop policy if exists "cartazes_pedidos_autenticados" on public.cartazes_pedidos;
create policy "cartazes_pedidos_autenticados" on public.cartazes_pedidos
  for all to authenticated using (true) with check (true);
drop policy if exists "cartazes_itens_autenticados" on public.cartazes_itens;
create policy "cartazes_itens_autenticados" on public.cartazes_itens
  for all to authenticated using (true) with check (true);

notify pgrst, 'reload schema';
