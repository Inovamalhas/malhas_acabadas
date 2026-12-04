-- v9: preço mínimo (interno) nas amostras. "preco" passa a ser o preço de tabela.
alter table public.amostras add column if not exists preco_minimo numeric;
notify pgrst, 'reload schema';
