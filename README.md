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

## Novidades da v6 – Etiquetas com QR, clientes e pedidos de cartazes

**Como atualizar:**
1. No Supabase → **SQL Editor**: correr `migracao_v5.sql` (se ainda não correu) e depois `migracao_v6.sql`. Não apagam dados e podem ser repetidos.
2. No GitHub, substituir `index.html`, `app.js`, `styles.css`, `sw.js`, `schema.sql`, `README.md` e acrescentar `migracao_v5.sql` e `migracao_v6.sql`. **Não substituir o seu `config.js`.**
3. Abrir a app e recarregar a página (no telemóvel, fechar e reabrir a app).

### Etiquetas (folha A4 com 24 iguais)
- Ao criar uma amostra, a ficha fica aberta: botão **🏷 Etiquetas (folha A4)**. Também existe **🏷 Etiquetas** na lista de Amostras.
- Cada etiqueta tem **referência, artigo, acabamento, largura, gramagem** e **QR code**. Por defeito imprime uma folha de 3 × 8 = 24 etiquetas iguais.
- "Saltar etiquetas já usadas" permite aproveitar folhas já começadas; em "Ajustar folha" muda colunas, linhas e margem se o seu papel autocolante for diferente.
- Na impressão: escala **100 %**, sem margens nem cabeçalhos/rodapés.

### QR que só abre dentro da app
- O QR **não tem endereço web**: guarda apenas um código interno. Lido com outra app ou com a câmara do telemóvel não abre nada.
- Para abrir a ficha do artigo: botão **📷** no topo da app → apontar à etiqueta (a câmara é usada dentro da app). É sempre preciso ter login para ver os dados.
- Precisa de permissão da câmara no browser (a app já está em https). Se a câmara falhar, há um campo para escrever a referência.

### Clientes
- Em **Amostras → 👥 Clientes**: lista com nome, morada, pessoa de contacto, contacto (telefone), email, NIF e notas. Pode acrescentar, editar, desativar ou apagar.

### Pedido de cartazes (em Amostras)
- Botão **📋 Pedido de cartazes**, ao lado de "+ Nova amostra". **📋 Pedidos de cartazes** (na lista de Amostras) mostra os pedidos feitos.
- **Cliente:** escolhe da lista, ou **"Novo cliente (provisório)"**. O provisório fica só guardado nesse pedido; só entra na lista de clientes se carregar em **✔ Confirmar e guardar na lista de clientes**.
- **Linhas:** **📷 Ler QR e adicionar** (o leitor fica aberto e cada QR acrescenta uma linha) ou pesquisa manual. Em cada linha altera o **nº de cartazes** e, se o cliente quiser, os **metros de malha**.
- **Guardar rascunho** ou **✔ Confirmar pedido** (fica "Confirmado"; depois pode passar a "Enviado" no campo Estado).
- **📄 PDF:** abre a janela de impressão; escolha **"Guardar como PDF"** e partilhe o ficheiro por email (no telemóvel, pelo menu de partilha). O PDF tem cliente, morada, contacto, linhas, totais, observações e assinatura.
- **✉ Email:** abre o seu programa de email com o texto já escrito e o destinatário preenchido (anexe o PDF). A assinatura pode ser definida em `config.js` com `ASSINATURA: "O seu nome\nEmpresa"` (opcional).
- Envio automático de email diretamente pela app: não está incluído (exige serviço de email externo); fica para depois se fizer falta.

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
