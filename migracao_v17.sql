-- v17: preços das amostras sempre por kg. Converte os preços que estavam em €/m (quando há gramagem e largura):
--      €/kg = €/m ÷ (gramagem × largura(m) ÷ 1000)
update public.amostras
   set preco        = case when preco is null then null else round((preco / (gramagem * (largura_cm / 100) / 1000))::numeric, 2) end,
       preco_minimo = case when preco_minimo is null then null else round((preco_minimo / (gramagem * (largura_cm / 100) / 1000))::numeric, 2) end,
       preco_unidade = 'kg'
 where preco_unidade = 'm' and coalesce(gramagem, 0) > 0 and coalesce(largura_cm, 0) > 0;
-- amostras que ficam por converter (preço em €/m sem gramagem/largura): a app avisa ao abrir a ficha
alter table public.amostras alter column preco_unidade set default 'kg';
select referencia, preco, preco_minimo from public.amostras where preco_unidade = 'm' and (preco is not null or preco_minimo is not null) order by referencia;
notify pgrst, 'reload schema';
