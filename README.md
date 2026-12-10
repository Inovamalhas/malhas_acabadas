# Malhas Acabadas – app de gestão (telemóvel e PC)

App web simples (HTML + JavaScript) com base de dados e login no **Supabase**, alojada no **GitHub Pages**.
Funciona no browser do PC e do telemóvel e pode ser instalada no ecrã inicial (PWA).

## O que faz
- Cada encomenda tem **N.º Encomenda, Ref. Cliente e Cliente** e pode ter **vários artigos**. Cada artigo tem as suas etapas, locais (malharia, tinturaria, estamparia) e datas.
- O cartão da encomenda mostra, sem abrir nada, a **posição de cada artigo** (etapa, local e datas). Tocar num artigo abre-o para editar; tocar no cabeçalho abre a encomenda.
- Etapas coloridas: **1 Produção da malha (azul)** → **2 Tinturaria (roxo)** → **3 Estamparia (laranja, opcional)** → **4 Entrega ao cliente (verde)** → Concluída (cinza).
- Produção **interna** ou **subcontratada** (com nome do subcontratado).
- Datas (todas editáveis): pedida pelo cliente, fim da malha, envio para a tinturaria, entrega ao cliente. Ficam a **vermelho** quando passam do prazo.
- Guias de transporte e de remessa por encomenda (nº, data, destino, kg, notas).
- Pesquisa, filtro por etapa e filtro "só atrasadas". Botão "Avançar etapa".
- Só utilizadores com login acedem aos dados (Supabase Auth + RLS).

---

## Novidades da v8 (sobre a v7)

**Atualizar:** (1) SQL Editor do Supabase → correr `migracao_v7.sql`; (2) no GitHub, substituir `index.html`, `app.js`, `styles.css`, `sw.js`, `schema.sql`, `README.md` e **acrescentar `logo.js`** (e `migracao_v7.sql`). Não mexer no `config.js`. A função de email não mudou.

- **PDF institucional do pedido de cartazes:** cabeçalho com o **papel timbrado da empresa** (imagem `logo.js`), nas cores da apresentação da empresa (azul-marinho, azul, terracota e cinza claro). Inclui o cliente com os dados da ficha de cliente (nome, morada, pessoa de contacto, contacto, email e NIF), a tabela **Referência · Artigo · Cor · Composição · Preço · N.º Cartazes · Metros**, os totais e a nota **"Preços gerais de tabela"**.
- **Cor e preço nas linhas:** ao adicionar uma amostra, a cor (campo "Cores" da amostra) e o preço vêm da ficha; a cor pode ser ajustada em cada linha. O preço fica registado no pedido (não muda se a amostra for alterada depois).
- **Texto do email** (fixo): "Exmos. Senhores, / Obrigado pela disponibilidade. / Segue em anexo o pedido de cartazes. / Assim que possível enviaremos o pedido. / Com os melhores cumprimentos, / Departamento Comercial".

## Novidades da v7 (sobre a v6)

**Atualizar:** substituir `index.html`, `app.js`, `styles.css`, `sw.js` e `README.md` no GitHub (não mexer no `config.js`). **Não há SQL novo** se já correu `migracao_v5.sql` e `migracao_v6.sql` (se não correu, corra-os por esta ordem no SQL Editor). Para o envio por email é preciso instalar a função (ver abaixo).

- **Menu independente:** Encomendas | Amostras | **Pedidos de cartazes** (com "+ Novo pedido" e 👥 Clientes).
- **Ficha da amostra em 3 painéis a cores:** 1 · Identificação (azul) · 2 · Composição e acabamento (violeta) · 3 · Preço e stock (laranja, com o stock em metros e as encomendas onde é usada). Todos os campos anteriores mantêm-se.
- **Cores nas listas:** barra verde/amarela/vermelha nas amostras conforme o stock; chips de composição, medidas e acabamento; pedidos com barra cinza (rascunho), laranja (confirmado) e verde (enviado).
- **Eliminar:** botão 🗑 em cada cartão (amostras e pedidos) e "Eliminar" dentro da ficha, sempre com confirmação. Eliminar uma amostra apaga o seu stock; as encomendas mantêm-se.
- **Etiquetas A4 (24 iguais):** Referência, Artigo, Composição, Gramagem, Largura + QR (o QR só abre dentro da app, com a câmara 📷).
- **Pedido de cartazes → email com PDF anexo:** o botão **✉ Enviar por email** gera o PDF do pedido (cliente, morada, contacto, linhas, totais, observações) e envia **ao email do cliente**, com cópia para **quem fez o pedido** (email do login) e para **geral@inovamalhas.pt** (campo "Cópia também para", editável; pode juntar mais, separados por vírgula). O corpo do email é curto; o pedido vai só no PDF.
- **⬇ PDF:** descarrega o mesmo PDF para o enviar à mão (por exemplo, se o envio automático falhar).

### Ativar o envio de email (uma única vez)
O GitHub Pages não pode enviar emails em segurança, por isso o envio passa por uma função do Supabase + um serviço de email (Resend, com plano gratuito):
1. Criar conta em https://resend.com e **verificar o domínio** `inovamalhas.pt` (Domains → Add Domain e acrescentar os registos DNS indicados). Sem domínio verificado o Resend só envia para o seu próprio email.
2. Resend → **API Keys** → criar uma chave.
3. Supabase → **Edge Functions → Deploy a new function → Via Editor**, nome exato **`enviar-email-cartazes`**, colar o conteúdo de `supabase/functions/enviar-email-cartazes/index.ts` → Deploy. (Se já tinha instalado a versão anterior, substitua o código e volte a fazer Deploy.)
4. Em **Edge Functions → Secrets** acrescentar:
   - `RESEND_API_KEY` = a chave do Resend
   - `EMAIL_FROM` = remetente do domínio verificado, ex.: `Inova Malhas <cartazes@inovamalhas.pt>`
   - `EMAIL_BCC` = (opcional) cópia oculta adicional
5. Testar com um pedido para o seu próprio email. As respostas do cliente vão para o email de quem enviou (Reply-To).
- Se aparecer **"Invalid JWT"**: na função, desligar *Verify JWT* (a própria função valida o login).
- Erros do serviço (ex.: domínio não verificado) aparecem na janela do pedido; use então **⬇ PDF**.
- O email por defeito da cópia pode ser mudado em `config.js` com `EMAIL_GERAL: "outro@inovamalhas.pt"` (opcional).

## Resumo da v6 – Etiquetas, clientes e pedidos de cartazes

- **Etiquetas:** na ficha da amostra, **🏷 Etiquetas (folha A4)**; 3 × 8 = 24 iguais, "saltar etiquetas já usadas" e ajuste de colunas/linhas/margem. Imprimir a 100 %, sem margens nem cabeçalhos.
- **QR:** só tem um código interno (sem endereço web); só abre dentro da app (📷, com login).
- **Clientes:** nome, morada, pessoa de contacto, contacto, email, NIF, notas. Num pedido pode escolher um cliente da lista ou **"Novo cliente (provisório)"**, que só entra na lista se carregar em **✔ Confirmar e guardar na lista de clientes**.
- **Linhas do pedido:** 📷 Ler QR e adicionar (o leitor fica aberto) ou pesquisa manual; por linha, nº de cartazes e metros de malha (opcional).
- Estados: Rascunho → Confirmado → Enviado.

## Novidades da v4 – Amostras e stock em metros
- Dois menus no topo: **Encomendas** (por defeito) e **Amostras**.
- **Amostras:** referência, descrição, composição, gramagem, largura, ligamento, acabamento, cores, preço (€/m ou €/kg), stock mínimo, localização, fornecedor e notas.
- **Stock em metros** calculado a partir de movimentos (entradas e saídas, com data e motivo). Fica a amarelo abaixo do mínimo e a vermelho sem stock. Filtro "só stock baixo".
- **Ligação à encomenda:** no artigo há o campo **Amostra**; ao escolher a referência, preenche artigo, composição, gramagem e largura. A cor fica livre. Na ficha da amostra vê-se em que encomendas foi usada.
- As cópias de segurança (💾) incluem amostras e movimentos; há também exportação do stock para Excel.
- Se já tinha a v3: corra só `migracao_v4.sql` no SQL Editor (não apaga dados).

## Novidades da v3
- Lista ordenada por **N.º de encomenda** (ordem numérica; pode alternar ↓/↑ ou ordenar pela data pedida) e **filtro por cliente**.
- Datas de **receção da tinturaria** e **receção da estamparia** (regresso do material), além do envio para a tinturaria.
- **Estado automático:** ao lançar uma guia com destino tinturaria ou estamparia, o artigo (ou todos, se escolher "Toda a encomenda") passa a essa etapa. Só avança, nunca recua. A alteração manual continua possível.
- Botão 💾 (topo): **cópia de segurança** (.json), exportação para Excel (.csv) e **reposição** a partir de uma cópia.
- Se já tinha a v2 instalada: corra só `migracao_v3.sql` no SQL Editor (não apaga dados).

## PARTE 1 – Supabase (base de dados + utilizadores)

1. Ir a https://supabase.com → **Start your project** → entrar (pode ser com a conta GitHub).
2. **New project**: dar um nome (ex.: `malhas`), definir e guardar a palavra-passe da base de dados, escolher a região **West EU (Ireland)** ou **Frankfurt** → Create.
3. Quando o projeto estiver pronto: menu **SQL Editor** → **New query** → abrir o ficheiro `schema.sql`, copiar tudo, colar e carregar em **Run**. Deve aparecer "Success".
   (Em **Table Editor** passam a existir as tabelas `encomendas` e `guias`.)
4. **Impedir registos abertos**: **Authentication → Sign In / Providers** (ou *Settings*) → desativar **"Allow new users to sign up"**. Assim só entra quem vocês criarem.
5. **Criar utilizadores**: **Authentication → Users → Add user → Create new user**. Colocar email e palavra-passe, marcar **Auto Confirm User**. Criar um para si e um para o comercial.
6. **Copiar as chaves**: **Project Settings → API** (ou *Data API*):
   - **Project URL** (ex.: `https://abcdxyz.supabase.co`)
   - **anon / public key** (ou *publishable key*)
7. Abrir o ficheiro `config.js` e substituir os dois valores. (A chave *anon* é pública por desenho; quem protege os dados é o login + as regras RLS do `schema.sql`. **Nunca** usar a chave `service_role` aqui.)

### Já tinha instalado a versão anterior?
Não corra o `schema.sql`. Corra apenas `migracao_v2.sql` (uma vez) no SQL Editor: converte as encomendas existentes (cada uma fica com 1 artigo; o antigo "referência" passa a N.º Encomenda).

## PARTE 2 – GitHub (código + alojamento gratuito)

1. Criar conta em https://github.com se ainda não tiver.
2. **New repository** (botão + no canto superior direito): nome `malhas-acabadas`, **Public** (o GitHub Pages gratuito exige repositório público; os dados continuam protegidos pelo login), Create repository.
3. **Carregar os ficheiros**: na página do repositório → **Add file → Upload files** → arrastar todos os ficheiros desta pasta (`index.html`, `styles.css`, `app.js`, `config.js`, `manifest.json`, `sw.js`, `icon.svg`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`, `schema.sql`, `migracao_v2.sql`, `migracao_v3.sql`, `migracao_v4.sql`, `migracao_v5.sql`, `migracao_v6.sql`, `README.md`) → **Commit changes**.
   *(Alternativa com git: `git init`, `git add .`, `git commit -m "app malhas"`, `git branch -M main`, `git remote add origin https://github.com/SEU-UTILIZADOR/malhas-acabadas.git`, `git push -u origin main`.)*
4. **Publicar**: **Settings → Pages** → em *Build and deployment* escolher **Deploy from a branch**, branch **main**, pasta **/ (root)** → Save.
5. Ao fim de 1–2 minutos o endereço aparece no topo da página, no formato `https://SEU-UTILIZADOR.github.io/malhas-acabadas/`.

## PARTE 3 – Ligar tudo e instalar

1. No Supabase: **Authentication → URL Configuration** → em **Site URL** colocar o endereço do GitHub Pages (e também em *Redirect URLs*).
2. Abrir o endereço no PC e entrar com o utilizador criado.
3. **No telemóvel**: abrir o endereço no Chrome (Android) → menu ⋮ → **Instalar aplicação / Adicionar ao ecrã inicial**. No iPhone: Safari → Partilhar → **Adicionar ao ecrã principal**.

## Alterações futuras
Para mudar algo na app, editar o ficheiro no GitHub (lápis ✏️ → Commit). O site atualiza sozinho em ~1 minuto.

## Notas
- Projetos gratuitos do Supabase ficam em pausa após cerca de 1 semana sem utilização; é só retomar no painel. Para uso diário não é problema.
- Neste momento qualquer utilizador com login vê e edita todas as encomendas. Se quiserem que o comercial só **veja** (sem editar), ou só veja as suas encomendas, ajusta-se nas regras (policies) do `schema.sql`.
- Cópias de segurança: use o botão 💾 da app (sugestão: semanalmente) e guarde o ficheiro .json fora do Supabase. O plano gratuito do Supabase não inclui cópias automáticas descarregáveis.

## Versão 9 – atualização

**Passos (por esta ordem):**
1. Supabase → SQL Editor → executar `migracao_v8.sql` (novos campos: contactos do cliente, observações da amostra, observação por linha, foto do cartão).
2. Substituir no GitHub: `index.html`, `app.js`, `logo.js`, `styles.css`, `sw.js`, `schema.sql`, `README.md`.
3. Recarregar a app (cache `malhas-v10`).

**Novidades**
- PDF com o novo cabeçalho (inclui os certificados da imagem), sem o texto "Cliente", linhas/tabela no azul do papel timbrado, sem vermelhos, nota a cinzento: "Preços gerais de tabela a confirmar após consulta".
- Ficha de cliente com várias pessoas de contacto (nome, função, telefone, email). No pedido escolhe-se a pessoa; o PDF mostra só nome do cliente, morada, pessoa, contacto e email.
- Amostras: "Observações internas" (só nós) e "Observações para o cliente" (vão para o pedido/PDF, por linha editáveis); "Cores disponíveis" passou a "Cor"; Acabamento é uma caixa de texto livre.
- 📇 Foto do cartão de visita no pedido: guarda-se um rascunho "Cliente por identificar" só com a foto e preenche-se depois (a foto fica guardada na base de dados, reduzida).

## Versão 10 – atualização
1. Supabase → SQL Editor → executar `migracao_v9.sql` (campo `preco_minimo`; antes devem estar feitas as anteriores, incl. a v8).
2. Substituir `index.html`, `app.js`, `styles.css`, `sw.js`, `schema.sql`, `README.md`.
- Amostra: **Preço de tabela** (vai para o pedido de cartazes) e **🔒 Preço mínimo** (só na ficha, nunca no pedido/PDF); painel Preço (verde) e painel Stock (cinza) separados; "Tipo de malha" no painel 1 a seguir ao fornecedor; botão **🖨 Ficha técnica** (A4, inclui dados internos, para arquivo).

## Versão 11 – atualização
1. Supabase → SQL Editor → executar `migracao_v10.sql` (campo `obs_internas`).
2. Supabase → Edge Functions → `enviar-email-cartazes` → colar o novo `supabase/functions/enviar-email-cartazes/index.ts` e fazer Deploy.
3. Substituir no GitHub: `index.html`, `app.js`, `logo.js`, `styles.css`, `sw.js`, `schema.sql`, `README.md`.
- Envio: o **cliente** recebe um email só para ele (texto exato, PDF, sem observações internas). A **equipa** (utilizador + geral@ + davide.rocha@, editável) recebe um segundo email "[Cópia interna]" com o mesmo PDF e as observações internas no corpo.
- Pedido: duas caixas destacadas — 👁 Observações PARA O CLIENTE (azul) e 🔒 Observações INTERNAS (laranja tracejado).
- Leitor de QR: som de confirmação (2 toques agudos) e mensagem verde "Cartaz adicionado ao pedido"; toque grave se já estava no pedido.
- Etiquetas com o logótipo ao lado do QR (QR reduzido só 1,5 mm); PDF com o cabeçalho dentro das margens.

## Versão 12 – atualização
Substituir `index.html`? (não mudou) → substituir `app.js`, `styles.css`, `sw.js`, `README.md` e colar de novo a função `enviar-email-cartazes/index.ts` (Deploy). Não há migração SQL.
- Etiqueta: logo no canto superior esquerdo, referência a seguir; QR volta ao tamanho total.
- Pedido no telemóvel: cada linha passa a cartão (cor / cartazes / metros em 3 colunas) sem sair do ecrã.
- Email interno: "Pedido feito por: <utilizador>" por cima das observações internas; caixa tracejada azul (#103E62) com largura máx. 600 px (cabe numa folha A4).

## Versão 13 – Comerciais
1. Supabase → SQL Editor → executar `migracao_v11.sql` (tabela `comerciais`; `comercial_id` em clientes, encomendas e pedidos; `nome` da encomenda).
2. Supabase → Edge Functions → `enviar-email-cartazes` → colar o novo `index.ts` → Deploy.
3. Substituir no GitHub: `index.html`, `app.js`, `styles.css`, `sw.js`, `schema.sql`, `README.md`.
- 💼 Comerciais: lista (botão nas Encomendas e nos Pedidos de cartazes); cada cliente tem o seu comercial.
- Encomendas: mostram nome da encomenda, comercial (o da encomenda, ou o do cliente se não houver) e referência(s) da amostra; filtro por comercial.
- Pedidos de cartazes: campo Comercial (sugerido pelo cliente), visível e filtrável na lista; aparece no email interno antes do "Pedido feito por".

## Versão 14 – Etiquetas 14 por folha
Folha A4 com 14 etiquetas (2 × 7, 105 × 42,4 mm) sem margem; tamanhos de letra, logo e QR ajustados. Substituir `index.html`, `app.js`, `styles.css`, `sw.js`. Ao imprimir: escala 100 % (sem "ajustar à página") e margens "nenhuma".

## Versão 15 – Orçamentos

Novo menu **Orçamentos** (comercial → orçamentista → aprovação dos dois → envio).

**Para atualizar (por esta ordem):**
1. Supabase → SQL Editor → executar `migracao_v12.sql` (cria `orcamentos`, `orcamentos_artigos`, `orcamentos_cores`).
2. Supabase → Edge Functions → criar `enviar-email-orcamento` com o conteúdo de `supabase/functions/enviar-email-orcamento/index.ts` (usa os mesmos segredos: RESEND_API_KEY, EMAIL_FROM, opcional EMAIL_BCC).
3. GitHub → substituir `index.html`, `app.js`, `styles.css`, `sw.js`, `schema.sql`, `README.md` e recarregar a app (Ctrl+F5).

**Como funciona:** 1) o comercial escolhe cliente (da lista ou novo/provisório), adiciona artigos (de amostras ou novos) e marca as cores (Branco, 1/2 Branco, Cores Claras, Cores Escuras, Branco Óptico, Cores específicas), com acabamento, estampado (link OneDrive) e observações → "Submeter para preços". 2) o orçamentista define mínimo e máximo por cor; o comercial ajusta o preço final com − / + ou deslizando (nunca abaixo do mínimo; pode passar o máximo). 3) Selecionam-se as linhas a enviar (só com preço final), aprovam os dois e envia-se: PDF com papel timbrado, numerado (1., 1.1, 1.2…), por email para o utilizador, geral@ e joao.castro@ (o cliente só recebe se marcado). Alterar o orçamento anula as aprovações.

### Atualização 15b (orçamentos)
- Executar `migracao_v13.sql` (colunas `info_cliente` e `estampado_ref`).
- **Submeter para preços** envia email (utilizador + geral@ + joao.castro@) com o PDF provisório "Aguarda indicação de preços". Requer a função `enviar-email-orcamento` **atualizada** (novo ficheiro `index.ts`).
- Novo quadro "Informações gerais para o cliente" (aparece no PDF); estampado com referência + link da imagem/foto; quadros mais largos no PC em todos os menus.

### Atualização 15c (orçamentos)
- Executar `migracao_v14.sql` (estampado por linha de cor). Atualizar a função `enviar-email-orcamento` (novo `index.ts`: "gerência").
- "Submeter para preços" envia sempre o email de aviso. Aprovação (comercial + gerência) no fim do quadro 2. Estampado por linha de cor (a mesma cor pode ter linha lisa e linha estampada: botão "⧉ + mesma cor"). Preço final começa no máximo. Botão "✕ Fechar" também no fim de todas as janelas.

### Atualização 16 – Importar amostras (CSV)
Menu Amostras → **⬆ Importar**. Substituir `index.html`, `app.js`, `styles.css`, `sw.js`, `README.md` (não requer alterações no Supabase). Ficheiro CSV (Excel → Guardar como → CSV UTF-8); a referência identifica a amostra; existentes: só atualiza campos preenchidos e diferentes; novas: criadas (com movimento de stock inicial se houver "Stock (m)"); stock das existentes nunca é alterado (só alerta).

## Atualização 18 – Listas em linhas e novo desenho dos Orçamentos

1. **SQL (Supabase → SQL Editor):** executar `migracao_v15.sql` (nova cor "Cores Médias", registo da gerência por linha, acabamento/observações internos por linha). Pode ser executado mais de uma vez.
2. **Função de email:** voltar a publicar `supabase/functions/enviar-email-orcamento/index.ts` (Edge Functions → enviar-email-orcamento → colar e *Deploy*). Passa a exigir a aprovação do comercial e todas as linhas a enviar registadas pela gerência; o email interno inclui o acabamento/observações internos por linha.
3. Substituir no GitHub: `index.html`, `app.js`, `styles.css`, `sw.js` (e `schema.sql`); Ctrl+F5.

O que mudou:
- **Todos os menus em linhas** (encomendas: n.º, ref. cliente, cliente, comercial, situação, artigo, data do cliente, prazo de entrega).
- **Orçamentos:** cores 1/2 Branco, Branco Óptico, Cores Claras, Cores Médias, Cores Escuras, Cores Especiais; preço sempre em €/kg com caixa não editável do equivalente em €/m (= €/kg × gramagem × largura(m) ÷ 1000); o quadro de preços separado desapareceu: cada linha de cor tem o seu bloco (gerência: mín./máx. + **Registar**/**Editar**; comercial: barra, − / + e campo de preço livre acima do limite da barra); acabamento e observações internos por linha; nota por defeito "Preços válidos por 3 meses"; aprovação do comercial no fim do quadro 1.
- **Guardar e enviar por email** com "Enviar também ao cliente": gera o PDF e um rascunho `.eml` (abre no Outlook com o PDF anexado); o cliente nunca recebe nada automaticamente.

## Atualização 19
- Encomendas: nova coluna **Cor**; com vários artigos na mesma encomenda, n.º/ref./cliente/comercial aparecem só na primeira linha.
- Orçamentos: **vários links de imagem** por linha de estampado (👁 Ver abre a imagem, 🗑 remove, ＋ Outro link, 💾 Guardar). Cores dos blocos mais distintas.
- **Reiniciar a numeração dos orçamentos** (apaga os orçamentos de teste): executar `reiniciar_orcamentos.sql` no SQL Editor do Supabase. O próximo será ORC-ano/001.

## Atualização 20 – Links de imagens (OneDrive)
- **SQL:** executar `migracao_v16.sql` (colunas `imagens_links` em artigos e amostras, `estampada` em amostras).
- Artigos de encomenda com estamparia e amostras marcadas "Amostra estampada" aceitam vários links; os já guardados ficam bloqueados até premir **✎ Editar**. Igual nos orçamentos.

## Atualização 21 – Preços das amostras sempre por kg
- **SQL:** executar `migracao_v17.sql` (converte os preços que estavam em €/m, quando há gramagem e largura; mostra no fim as amostras que ficaram por converter).
- Ficha da amostra: sem escolha €/m ou €/kg; caixas automáticas (não editáveis) com o preço por metro. Importação CSV: se a coluna Unidade for €/m, converte para €/kg.
