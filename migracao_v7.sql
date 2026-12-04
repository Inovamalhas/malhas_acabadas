-- =====================================================
-- v7: linhas do pedido de cartazes com COR e PREÇO (para o PDF institucional)
-- Colar no SQL Editor > Run (uma vez). Não apaga dados.
-- =====================================================
alter table public.cartazes_itens add column if not exists cor            text;
alter table public.cartazes_itens add column if not exists preco          numeric;
alter table public.cartazes_itens add column if not exists preco_unidade  text;

notify pgrst, 'reload schema';
