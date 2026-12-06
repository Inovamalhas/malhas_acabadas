-- v10: observações internas no pedido de cartazes (não vão para o cliente).
alter table public.cartazes_pedidos add column if not exists obs_internas text;
notify pgrst, 'reload schema';
