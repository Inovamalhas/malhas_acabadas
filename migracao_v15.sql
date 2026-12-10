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
