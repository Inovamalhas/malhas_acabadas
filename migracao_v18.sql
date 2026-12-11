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
