-- =====================================================
-- v8: várias pessoas de contacto por cliente, observações nas amostras,
--     observações nas linhas do pedido e foto do cartão de visita
-- Colar no SQL Editor > Run (uma vez). Não apaga dados.
-- =====================================================
alter table public.clientes add column if not exists contactos jsonb not null default '[]'::jsonb;  -- [{nome, funcao, contacto, email}]

alter table public.amostras add column if not exists obs_cliente text;   -- observações que aparecem no pedido de cartazes
-- (as observações internas continuam na coluna "notas")

alter table public.cartazes_itens add column if not exists obs text;     -- observação da linha (vem da amostra; aparece no PDF)

alter table public.cartazes_pedidos add column if not exists cartao_foto text;  -- foto do cartão de visita (imagem JPEG reduzida)

notify pgrst, 'reload schema';
