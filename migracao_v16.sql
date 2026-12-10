-- v16: links de imagens (OneDrive) em artigos de encomendas e amostras estampadas (um link por linha)
alter table public.artigos  add column if not exists imagens_links text;
alter table public.amostras add column if not exists estampada boolean not null default false;
alter table public.amostras add column if not exists imagens_links text;
notify pgrst, 'reload schema';
