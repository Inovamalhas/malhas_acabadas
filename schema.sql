-- =====================================================
-- Malhas Acabadas - esquema da base de dados (Supabase) - VERSÃO 2
-- INSTALAÇÃO NOVA: colar no Supabase > SQL Editor > New query > Run
-- (Se já tinha corrido a versão 1, use antes o ficheiro migracao_v2.sql)
-- =====================================================

-- Encomenda (cabeçalho)
create table if not exists public.encomendas (
  id             uuid primary key default gen_random_uuid(),
  numero         text not null,        -- N.º Encomenda
  ref_cliente    text,                 -- Ref. Cliente
  cliente        text not null,
  notas          text,
  criado_por     uuid default auth.uid() references auth.users(id),
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now()
);

-- Artigos (linhas) de cada encomenda: cada um com as suas etapas, locais e datas
create table if not exists public.artigos (
  id                          uuid primary key default gen_random_uuid(),
  encomenda_id                uuid not null references public.encomendas(id) on delete cascade,
  descricao                   text not null,            -- artigo / malha
  cor                         text,
  quantidade_kg               numeric,

  origem_malha                text not null default 'interna'
                                check (origem_malha in ('interna','subcontratada')),
  malharia                    text,                     -- subcontratado (se aplicável)
  tinturaria                  text,
  tem_estamparia              boolean not null default false,
  estamparia                  text,

  estado                      text not null default 'producao'
                                check (estado in ('producao','tinturaria','estamparia','entrega','concluida')),

  data_pedida_cliente         date,   -- data que o cliente quer a malha
  data_prev_fim_malha         date,   -- previsão fim da produção da malha
  data_prev_envio_tinturaria  date,   -- previsão envio para a tinturaria
  data_prev_rececao_tinturaria date,  -- previsão receção da tinturaria (regresso)
  data_prev_rececao_estamparia date,  -- previsão receção da estamparia (regresso)
  data_prev_entrega_cliente   date,   -- previsão entrega ao cliente

  notas                       text,
  criado_por                  uuid default auth.uid() references auth.users(id),
  criado_em                   timestamptz not null default now(),
  atualizado_em               timestamptz not null default now()
);

-- Guias de transporte / remessa (da encomenda, opcionalmente de um artigo)
create table if not exists public.guias (
  id             uuid primary key default gen_random_uuid(),
  encomenda_id   uuid not null references public.encomendas(id) on delete cascade,
  artigo_id      uuid references public.artigos(id) on delete set null,
  tipo           text not null default 'transporte' check (tipo in ('transporte','remessa')),
  destino        text not null default 'tinturaria' check (destino in ('tinturaria','estamparia','cliente','outro')),
  numero         text not null,
  data           date not null default current_date,
  origem_local   text,
  quantidade_kg  numeric,
  notas          text,
  criado_por     uuid default auth.uid() references auth.users(id),
  criado_em      timestamptz not null default now()
);

create index if not exists artigos_encomenda_idx on public.artigos(encomenda_id);
create index if not exists artigos_estado_idx    on public.artigos(estado);
create index if not exists guias_encomenda_idx   on public.guias(encomenda_id);

-- atualizar "atualizado_em" automaticamente
create or replace function public.set_atualizado_em()
returns trigger language plpgsql as $$
begin
  new.atualizado_em = now();
  return new;
end $$;

drop trigger if exists trg_encomendas_atualizado on public.encomendas;
create trigger trg_encomendas_atualizado
  before update on public.encomendas
  for each row execute function public.set_atualizado_em();

drop trigger if exists trg_artigos_atualizado on public.artigos;
create trigger trg_artigos_atualizado
  before update on public.artigos
  for each row execute function public.set_atualizado_em();

-- =====================================================
-- SEGURANÇA: só utilizadores com login têm acesso
-- =====================================================
alter table public.encomendas enable row level security;
alter table public.artigos    enable row level security;
alter table public.guias      enable row level security;

drop policy if exists "encomendas_autenticados" on public.encomendas;
create policy "encomendas_autenticados" on public.encomendas
  for all to authenticated using (true) with check (true);

drop policy if exists "artigos_autenticados" on public.artigos;
create policy "artigos_autenticados" on public.artigos
  for all to authenticated using (true) with check (true);

drop policy if exists "guias_autenticados" on public.guias;
create policy "guias_autenticados" on public.guias
  for all to authenticated using (true) with check (true);

-- (utilizadores anónimos não têm nenhuma policy => não veem nada)

-- (garante as colunas de receção mesmo que a tabela já existisse)
alter table public.artigos add column if not exists data_prev_rececao_tinturaria date;
alter table public.artigos add column if not exists data_prev_rececao_estamparia date;

-- pede ao Supabase para atualizar o que conhece da base de dados
notify pgrst, 'reload schema';

-- ===== v4: amostras =====
-- Amostras: uma linha por referência
create table if not exists public.amostras (
  id              uuid primary key default gen_random_uuid(),
  referencia      text not null unique,        -- referência da amostra
  descricao       text not null,               -- nome / descrição do artigo
  composicao      text,                        -- ex.: 95% CO 5% EA
  gramagem        numeric,                     -- g/m2
  largura_cm      numeric,
  ligamento       text,                        -- tipo de malha (jersey, interlock, felpa...)
  acabamento      text,
  cores           text,                        -- cores disponíveis / do cartaz
  preco           numeric,
  preco_unidade   text not null default 'm' check (preco_unidade in ('m','kg')),
  stock_minimo_m  numeric,                     -- alerta de stock baixo
  localizacao     text,                        -- onde está guardada
  fornecedor      text,
  notas           text,
  ativa           boolean not null default true,
  criado_por      uuid default auth.uid() references auth.users(id),
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now()
);

-- Movimentos de stock (metros): entradas positivas, saídas negativas.
-- O stock atual de cada amostra é a soma dos seus movimentos.
create table if not exists public.amostra_movimentos (
  id           uuid primary key default gen_random_uuid(),
  amostra_id   uuid not null references public.amostras(id) on delete cascade,
  data         date not null default current_date,
  metros       numeric not null,
  motivo       text,
  notas        text,
  criado_por   uuid default auth.uid() references auth.users(id),
  criado_em    timestamptz not null default now()
);
create index if not exists amostra_mov_idx on public.amostra_movimentos(amostra_id);

-- Ligação do artigo da encomenda à amostra + características copiadas (editáveis)
alter table public.artigos add column if not exists amostra_id  uuid references public.amostras(id) on delete set null;
alter table public.artigos add column if not exists composicao  text;
alter table public.artigos add column if not exists gramagem    numeric;
alter table public.artigos add column if not exists largura_cm  numeric;
create index if not exists artigos_amostra_idx on public.artigos(amostra_id);

drop trigger if exists trg_amostras_atualizado on public.amostras;
create trigger trg_amostras_atualizado
  before update on public.amostras
  for each row execute function public.set_atualizado_em();

-- Segurança: só utilizadores com login
alter table public.amostras           enable row level security;
alter table public.amostra_movimentos enable row level security;
drop policy if exists "amostras_autenticados" on public.amostras;
create policy "amostras_autenticados" on public.amostras
  for all to authenticated using (true) with check (true);
drop policy if exists "amostra_mov_autenticados" on public.amostra_movimentos;
create policy "amostra_mov_autenticados" on public.amostra_movimentos
  for all to authenticated using (true) with check (true);

notify pgrst, 'reload schema';

-- ===== v5: cartazes =====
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

-- ===== v6: clientes + pedidos de cartazes =====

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

-- ===== v7: cor e preço nas linhas do pedido de cartazes =====
alter table public.cartazes_itens add column if not exists cor            text;
alter table public.cartazes_itens add column if not exists preco          numeric;
alter table public.cartazes_itens add column if not exists preco_unidade  text;

notify pgrst, 'reload schema';

-- ===== v8: contactos do cliente, observações, foto do cartão =====
alter table public.clientes add column if not exists contactos jsonb not null default '[]'::jsonb;  -- [{nome, funcao, contacto, email}]

alter table public.amostras add column if not exists obs_cliente text;   -- observações que aparecem no pedido de cartazes
-- (as observações internas continuam na coluna "notas")

alter table public.cartazes_itens add column if not exists obs text;     -- observação da linha (vem da amostra; aparece no PDF)

alter table public.cartazes_pedidos add column if not exists cartao_foto text;  -- foto do cartão de visita (imagem JPEG reduzida)

notify pgrst, 'reload schema';

-- v9: preço mínimo (interno) nas amostras. "preco" = preço de tabela (aparece no pedido de cartazes).
alter table public.amostras add column if not exists preco_minimo numeric;
notify pgrst, 'reload schema';

-- v10: observações internas no pedido de cartazes (não vão para o cliente).
alter table public.cartazes_pedidos add column if not exists obs_internas text;
notify pgrst, 'reload schema';

-- v11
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

-- v12
create table if not exists public.orcamentos (
  id                     uuid primary key default gen_random_uuid(),
  seq                    bigint generated by default as identity,     -- n.º sequencial (ORC-ano/001)
  cliente_id             uuid references public.clientes(id) on delete set null,
  provisorio             boolean not null default false,
  cliente                text not null,
  morada                 text,
  contacto               text,          -- pessoa de contacto
  telefone               text,
  email                  text,
  comercial_id           uuid references public.comerciais(id) on delete set null,
  comercial              text,
  estado                 text not null default 'rascunho' check (estado in ('rascunho','submetido','aprovado','enviado')),
  obs_internas           text,
  aprov_comercial_por    text,
  aprov_comercial_em     timestamptz,
  aprov_orcamentista_por text,
  aprov_orcamentista_em  timestamptz,
  email_enviado_em       timestamptz,
  email_erro             text,
  criado_por             uuid default auth.uid() references auth.users(id),
  criado_em              timestamptz not null default now(),
  atualizado_em          timestamptz not null default now()
);
create table if not exists public.orcamentos_artigos (
  id             uuid primary key default gen_random_uuid(),
  orcamento_id   uuid not null references public.orcamentos(id) on delete cascade,
  posicao        integer not null default 0,
  amostra_id     uuid references public.amostras(id) on delete set null,
  referencia     text,
  descricao      text not null,
  tipo_malha     text,
  composicao     text,
  gramagem       numeric,
  largura_cm     numeric,
  acabamento     text,
  estampado      boolean not null default false,
  estampado_link text,                    -- ligação para a imagem na OneDrive
  obs            text,
  preco_unidade  text not null default 'm' check (preco_unidade in ('m','kg')),
  criado_em      timestamptz not null default now()
);
create table if not exists public.orcamentos_cores (
  id           uuid primary key default gen_random_uuid(),
  artigo_id    uuid not null references public.orcamentos_artigos(id) on delete cascade,
  posicao      integer not null default 0,
  tipo         text not null check (tipo in ('branco','meio_branco','claras','escuras','branco_optico','especifica')),
  cor_nome     text,                      -- só para "cor específica"
  preco_min    numeric check (preco_min is null or preco_min >= 0),
  preco_max    numeric,
  preco_final  numeric,
  incluir      boolean not null default false,   -- selecionada para enviar ao cliente
  criado_em    timestamptz not null default now(),
  constraint orc_cor_max_ge_min   check (preco_max   is null or preco_min is null or preco_max   >= preco_min),
  constraint orc_cor_final_ge_min check (preco_final is null or preco_min is null or preco_final >= preco_min)  -- nunca abaixo do mínimo
);
create index if not exists orcamentos_artigos_orc_idx on public.orcamentos_artigos(orcamento_id);
create index if not exists orcamentos_cores_art_idx   on public.orcamentos_cores(artigo_id);

alter table public.orcamentos         enable row level security;
alter table public.orcamentos_artigos enable row level security;
alter table public.orcamentos_cores   enable row level security;
drop policy if exists "orcamentos_autenticados"         on public.orcamentos;
drop policy if exists "orcamentos_artigos_autenticados" on public.orcamentos_artigos;
drop policy if exists "orcamentos_cores_autenticados"   on public.orcamentos_cores;
create policy "orcamentos_autenticados"         on public.orcamentos         for all to authenticated using (true) with check (true);
create policy "orcamentos_artigos_autenticados" on public.orcamentos_artigos for all to authenticated using (true) with check (true);
create policy "orcamentos_cores_autenticados"   on public.orcamentos_cores   for all to authenticated using (true) with check (true);
notify pgrst, 'reload schema';

-- v13: informações gerais para o cliente (orçamento) e referência do estampado (artigo)
alter table public.orcamentos add column if not exists info_cliente text;
alter table public.orcamentos_artigos add column if not exists estampado_ref text;
notify pgrst, 'reload schema';

-- v14: estampado por linha de cor (a mesma cor pode ter linhas com e sem estampado; cada cor com o seu estampado)
alter table public.orcamentos_cores add column if not exists estampado boolean not null default false;
alter table public.orcamentos_cores add column if not exists estampado_ref text;
alter table public.orcamentos_cores add column if not exists estampado_link text;
-- dados criados com a versão anterior (estampado ao nível do artigo): passam para todas as cores desse artigo
update public.orcamentos_cores c set estampado = true, estampado_ref = a.estampado_ref, estampado_link = a.estampado_link
  from public.orcamentos_artigos a where a.id = c.artigo_id and a.estampado = true and c.estampado = false;
notify pgrst, 'reload schema';
-- v15: orçamentos – tipos de cor (Cores Médias), preço sempre por kg, registo da gerência por linha,
--      acabamento e observações INTERNOS por linha de cor
do $$
declare c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.orcamentos_cores'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%tipo%'
  loop
    execute format('alter table public.orcamentos_cores drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.orcamentos_cores add constraint orcamentos_cores_tipo_check
  check (tipo in ('branco','meio_branco','claras','medias','escuras','branco_optico','especifica'));
alter table public.orcamentos_cores add column if not exists acab_interno text;
alter table public.orcamentos_cores add column if not exists obs_interna text;
alter table public.orcamentos_cores add column if not exists gerencia_aprovado_por text;
alter table public.orcamentos_cores add column if not exists gerencia_aprovado_em timestamptz;
alter table public.orcamentos_artigos alter column preco_unidade set default 'kg';
notify pgrst, 'reload schema';
-- v16: links de imagens (OneDrive) em artigos de encomendas e amostras estampadas (um link por linha)
alter table public.artigos  add column if not exists imagens_links text;
alter table public.amostras add column if not exists estampada boolean not null default false;
alter table public.amostras add column if not exists imagens_links text;
notify pgrst, 'reload schema';
-- v17: preços das amostras sempre por kg. Converte os preços que estavam em €/m (quando há gramagem e largura):
--      €/kg = €/m ÷ (gramagem × largura(m) ÷ 1000)
update public.amostras
   set preco        = case when preco is null then null else round((preco / (gramagem * (largura_cm / 100) / 1000))::numeric, 2) end,
       preco_minimo = case when preco_minimo is null then null else round((preco_minimo / (gramagem * (largura_cm / 100) / 1000))::numeric, 2) end,
       preco_unidade = 'kg'
 where preco_unidade = 'm' and coalesce(gramagem, 0) > 0 and coalesce(largura_cm, 0) > 0;
-- amostras que ficam por converter (preço em €/m sem gramagem/largura): a app avisa ao abrir a ficha
alter table public.amostras alter column preco_unidade set default 'kg';
select referencia, preco, preco_minimo from public.amostras where preco_unidade = 'm' and (preco is not null or preco_minimo is not null) order by referencia;
notify pgrst, 'reload schema';
-- v18: orçamentos – nova cor "Cru" nos tipos de cor
do $$
declare c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.orcamentos_cores'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%tipo%'
  loop
    execute format('alter table public.orcamentos_cores drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.orcamentos_cores add constraint orcamentos_cores_tipo_check
  check (tipo in ('branco','cru','meio_branco','claras','medias','escuras','branco_optico','especifica'));
notify pgrst, 'reload schema';
-- v19: observações por cor que SAEM no orçamento para o cliente (as internas continuam em obs_interna)
alter table public.orcamentos_cores add column if not exists obs_cliente text;
