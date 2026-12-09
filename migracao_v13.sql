-- v13: informações gerais para o cliente (orçamento) e referência do estampado (artigo)
alter table public.orcamentos add column if not exists info_cliente text;
alter table public.orcamentos_artigos add column if not exists estampado_ref text;
notify pgrst, 'reload schema';
