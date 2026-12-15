-- v19: observações por cor que SAEM no orçamento para o cliente (as internas continuam em obs_interna)
alter table public.orcamentos_cores add column if not exists obs_cliente text;
