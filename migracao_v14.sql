-- v14: estampado por linha de cor (a mesma cor pode ter linhas com e sem estampado; cada cor com o seu estampado)
alter table public.orcamentos_cores add column if not exists estampado boolean not null default false;
alter table public.orcamentos_cores add column if not exists estampado_ref text;
alter table public.orcamentos_cores add column if not exists estampado_link text;
-- dados criados com a versão anterior (estampado ao nível do artigo): passam para todas as cores desse artigo
update public.orcamentos_cores c set estampado = true, estampado_ref = a.estampado_ref, estampado_link = a.estampado_link
  from public.orcamentos_artigos a where a.id = c.artigo_id and a.estampado = true and c.estampado = false;
notify pgrst, 'reload schema';
