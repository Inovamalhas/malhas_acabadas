-- v11: comerciais (lista), comercial por cliente / encomenda / pedido de cartazes, nome da encomenda
create table if not exists public.comerciais (
  id            uuid primary key default gen_random_uuid(),
  nome          text not null,
  email         text,
  telefone      text,
  ativo         boolean not null default true,
  criado_por    uuid default auth.uid() references auth.users(id),
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
alter table public.comerciais enable row level security;
drop policy if exists "comerciais_autenticados" on public.comerciais;
create policy "comerciais_autenticados" on public.comerciais
  for all to authenticated using (true) with check (true);

alter table public.clientes         add column if not exists comercial_id uuid references public.comerciais(id) on delete set null;
alter table public.encomendas       add column if not exists comercial_id uuid references public.comerciais(id) on delete set null;
alter table public.encomendas       add column if not exists nome text;   -- nome / identificação interna da encomenda
alter table public.cartazes_pedidos add column if not exists comercial_id uuid references public.comerciais(id) on delete set null;
alter table public.cartazes_pedidos add column if not exists comercial text;  -- nome guardado no pedido (fica mesmo se o comercial for apagado)
notify pgrst, 'reload schema';
