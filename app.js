/* Malhas Acabadas v2 - encomenda > artigos > guias (HTML + JS + Supabase) */
const { SUPABASE_URL, SUPABASE_ANON_KEY } = window.APP_CONFIG;
const db = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const ETAPAS = ["producao", "tinturaria", "estamparia", "entrega", "concluida"];
const NOMES = {
  producao: "1 · Produção", tinturaria: "2 · Tinturaria", estamparia: "3 · Estamparia",
  entrega: "4 · Entrega", concluida: "Concluída"
};
const CORES = {
  producao: "var(--producao)", tinturaria: "var(--tinturaria)", estamparia: "var(--estamparia)",
  entrega: "var(--entrega)", concluida: "var(--concluida)"
};

let encomendas = [];
let filtro = "ativas";
let atual = null;     // encomenda aberta
let vista = "enc";    // "enc" (por defeito) ou "amo"
let amostras = [];    // amostras com os seus movimentos de stock
let amoAtual = null;  // amostra aberta (null = nova)
let pedidos = [];     // pedidos de cartazes (visitas a clientes) com os seus itens
let artAtual = null;  // artigo aberto (null = novo)

const $ = (s) => document.querySelector(s);
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const hoje = () => new Date().toISOString().slice(0, 10);
const fmtData = (d) => (d ? d.split("-").reverse().slice(0, 2).join("/") + "/" + d.slice(2, 4) : "—");

function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.classList.remove("hidden");
  setTimeout(() => t.classList.add("hidden"), 2500);
}

let userEmail = "";
/* ---------- Autenticação ---------- */
async function arrancar() {
  const { data } = await db.auth.getSession();
  userEmail = data.session?.user?.email || "";
  mostrar(!!data.session);
  db.auth.onAuthStateChange((_e, s) => { userEmail = s?.user?.email || ""; mostrar(!!s); });
}
function mostrar(logado) {
  $("#login").classList.toggle("hidden", logado);
  $("#app").classList.toggle("hidden", !logado);
  if (logado) carregar();
}
$("#loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("#loginErro").textContent = "";
  const { error } = await db.auth.signInWithPassword({
    email: $("#loginEmail").value.trim(), password: $("#loginPass").value
  });
  if (error) $("#loginErro").textContent = "Email ou palavra-passe incorretos.";
});
$("#btnSair").addEventListener("click", () => db.auth.signOut());

/* ---------- Dados ---------- */
async function carregar() {
  const { data, error } = await db.from("encomendas").select("*, artigos(*)").order("criado_em", { ascending: false });
  if (error) { toast("Erro a carregar: " + error.message); return; }
  data.forEach((e) => { e.artigos = (e.artigos || []).sort((a, b) => a.criado_em.localeCompare(b.criado_em)); });
  // ordena pela data pedida pelo cliente mais próxima (artigos não concluídos)
  const prox = (e) => e.artigos.filter((a) => a.estado !== "concluida" && a.data_pedida_cliente)
    .map((a) => a.data_pedida_cliente).sort()[0] || "9999";
  data.sort((a, b) => prox(a).localeCompare(prox(b)));
  encomendas = data;
  await carregarAmostras();
  await carregarComerciais();
  await carregarClientes();
  await carregarPedidos();
  await carregarOrcamentos();
  if (atual) atual = encomendas.find((e) => e.id === atual.id) || atual;
  desenhar();
  desenharAmostras();
  desenharCartazes();
  desenharOrcamentos();
  refrescarModal();
  atualizarModalAmo();
}

async function carregarAmostras() {
  const { data, error } = await db.from("amostras").select("*, amostra_movimentos(metros)").order("referencia");
  if (error) {
    amostras = [];
    toast("Amostras: " + error.message + " (já correu o migracao_v4.sql no Supabase?)");
    return;
  }
  amostras = data;
}
const stockDe = (am) => (am.amostra_movimentos || []).reduce((s, m) => s + Number(m.metros), 0);
const refAmostra = (a) => (amostras.find((x) => x.id === a.amostra_id) || {}).referencia;

const idx = (a) => ETAPAS.indexOf(a.estado);
// a partir de que posição da etapa cada data já está "cumprida"
const FEITO_A_PARTIR = {
  data_prev_fim_malha: 1, data_prev_envio_tinturaria: 1,
  data_prev_rececao_tinturaria: 2, data_prev_rececao_estamparia: 3, data_prev_entrega_cliente: 4
};
const feitoCampo = (a, c) => idx(a) >= FEITO_A_PARTIR[c];
const feitoEntrega = (a) => idx(a) >= 4;
function atrasado(a, campo) {
  return !feitoCampo(a, campo) && a[campo] && a[campo] < hoje();
}
function foraDoPedido(a) {
  return !feitoEntrega(a) && a.data_pedida_cliente && a.data_prev_entrega_cliente && a.data_prev_entrega_cliente > a.data_pedida_cliente;
}
const artComAtraso = (a) => Object.keys(FEITO_A_PARTIR).some((c) => atrasado(a, c));
const encComAtraso = (e) => e.artigos.some(artComAtraso);

/* ---------- Lista ---------- */
function desenhar() {
  const arts = (e) => e.artigos;
  const ativa = (e) => !arts(e).length || arts(e).some((a) => a.estado !== "concluida");
  const naEtapa = (s) => (e) => arts(e).some((a) => a.estado === s); // inclui "concluida"
  // filtro por cliente (a lista de clientes é construída a partir das encomendas)
  const selCli = $("#filtroCliente"), cliAtual = selCli.value;
  const clientes = [...new Set(encomendas.map((e) => e.cliente))].sort((a, b) => a.localeCompare(b, "pt"));
  selCli.innerHTML = `<option value="">Todos os clientes</option>` + clientes.map((c) => `<option>${esc(c)}</option>`).join("");
  selCli.value = clientes.includes(cliAtual) ? cliAtual : "";
  opcoesFiltroCom($("#filtroComercial"), new Set(encomendas.map(comIdEnc).filter(Boolean)));
  const fCom = $("#filtroComercial").value;
  const base = encomendas.filter((e) => (!selCli.value || e.cliente === selCli.value) && passaCom(fCom, comIdEnc(e)));
  const conta = (f) => base.filter(f).length;

  const tabs = [
    { id: "ativas", nome: "Ativas", cor: "#374151", f: ativa },
    { id: "todas", nome: "Todas", cor: "#374151", f: () => true },
    ...ETAPAS.map((s) => ({ id: s, nome: NOMES[s], cor: CORES[s], f: naEtapa(s) }))
  ];
  $("#tabs").innerHTML = tabs.map((t) =>
    `<button class="tab ${filtro === t.id ? "ativo" : ""}" style="--c:${t.cor}" data-tab="${t.id}">${t.nome} (${conta(t.f)})</button>`).join("");

  const fTab = tabs.find((t) => t.id === filtro).f;
  const q = $("#pesquisa").value.trim().toLowerCase();
  const so = $("#soAtrasadas").checked;
  const lista = base.filter((e) => {
    if (!fTab(e)) return false;
    if (so && !encComAtraso(e)) return false;
    if (!q) return true;
    const txt = [e.numero, e.ref_cliente, e.cliente, e.nome, comNome(comIdEnc(e)), ...e.artigos.flatMap((a) => [a.descricao, a.cor, a.malharia, a.tinturaria, a.estamparia, a.composicao, refAmostra(a)])];
    return txt.some((v) => (v || "").toLowerCase().includes(q));
  });
  const ord = $("#ordem").value;
  const porNum = (a, b) => (a.numero || "").localeCompare(b.numero || "", "pt", { numeric: true });
  const proxPedida = (e) => e.artigos.filter((a) => a.estado !== "concluida" && a.data_pedida_cliente)
    .map((a) => a.data_pedida_cliente).sort()[0] || "9999";
  lista.sort(ord === "num_asc" ? porNum : ord === "pedida" ? (a, b) => proxPedida(a).localeCompare(proxPedida(b)) || porNum(a, b) : (a, b) => porNum(b, a));
  $("#lista").innerHTML = lista.length ? CAB_ENC + lista.map(linhasEnc).join("") : `<div class="vazio">Sem encomendas.</div>`;
}

function passo(a, titulo, campo, cor) {
  const feito = feitoCampo(a, campo);
  const mau = atrasado(a, campo) || (campo === "data_prev_entrega_cliente" && foraDoPedido(a));
  return `<div class="passo ${feito ? "feito" : mau ? "atraso" : ""}" style="--c:${cor}"><b>${titulo}</b><span class="d">${fmtData(a[campo])}</span></div>`;
}

function rota(a) {
  const p = [`Malha: ${a.origem_malha === "subcontratada" ? esc(a.malharia || "subcontratada") : "interna"}`];
  p.push(`Tint.: ${esc(a.tinturaria || "—")}`);
  if (a.tem_estamparia) p.push(`Est.: ${esc(a.estamparia || "—")}`);
  return p.join(" → ");
}

function ondeEsta(a) {
  if (a.estado === "producao") return a.origem_malha === "subcontratada" ? (a.malharia || "Malha subcontratada") : "Malha interna";
  if (a.estado === "tinturaria") return a.tinturaria || "Tinturaria";
  if (a.estado === "estamparia") return a.estamparia || "Estamparia";
  if (a.estado === "entrega") return "A entregar ao cliente";
  return "Concluída";
}

function blocoArtigo(a) {
  const detalhe = [a.cor, a.quantidade_kg ? a.quantidade_kg + " kg" : "", a.gramagem ? a.gramagem + " g/m²" : "",
    refAmostra(a) ? "Amostra " + refAmostra(a) : ""].filter(Boolean).map(esc).join(" · ");
  return `<div class="art estado-${a.estado}" data-art="${a.id}">
    <div class="linha1"><span class="art-nome">${esc(a.descricao)}${detalhe ? ` <span class="muted">· ${detalhe}</span>` : ""}</span>
      <span class="badge">${NOMES[a.estado]}</span></div>
    <div class="rota">📍 ${rota(a)}</div>
    <div class="compacto ${artComAtraso(a) || foraDoPedido(a) ? "mau" : ""}">
      <span>📍 ${esc(ondeEsta(a))}</span>
      <span>Pedido ${fmtData(a.data_pedida_cliente)} · Entrega <b>${fmtData(a.data_prev_entrega_cliente)}</b>${artComAtraso(a) || foraDoPedido(a) ? " ⚠" : ""}</span>
    </div>
    <div class="passos">
      <div class="passo pedida"><b>Cliente quer</b><span class="d">${fmtData(a.data_pedida_cliente)}</span></div>
      ${passo(a, "Fim malha", "data_prev_fim_malha", "var(--producao)")}
      ${passo(a, "Envio tint.", "data_prev_envio_tinturaria", "var(--tinturaria)")}
      ${passo(a, "Receção tint.", "data_prev_rececao_tinturaria", "var(--tinturaria)")}
      ${a.tem_estamparia ? passo(a, "Receção estamp.", "data_prev_rececao_estamparia", "var(--estamparia)") : ""}
      ${passo(a, "Entrega", "data_prev_entrega_cliente", "var(--entrega)")}
    </div>
    <div class="rodape">
      ${a.estado !== "producao" ? `<button class="btn small" data-recuar="${a.id}">${a.estado === "concluida" ? "↩ Reabrir" : "← Recuar"}</button>` : ""}
      ${a.estado !== "concluida" ? `<button class="btn small" data-avancar="${a.id}">Avançar etapa →</button>` : ""}
    </div>
  </div>`;
}

const refsAmostras = (e) => [...new Set(e.artigos.map(refAmostra).filter(Boolean))].join(", ");
const CAB_ENC = `<div class="lin-cab lin-enc"><span>N.º enc.</span><span>Ref. cliente</span><span>Cliente</span><span>Comercial</span><span>Situação</span><span>Artigo</span><span>Cor</span><span>Data cliente</span><span>Prazo entrega</span></div>`;
// uma linha por artigo (só o essencial; o resto vê-se ao abrir a encomenda)
function linhasEnc(e) {
  const vis = ETAPAS.includes(filtro) ? e.artigos.filter((a) => a.estado === filtro) : e.artigos;
  const com = comNome(comIdEnc(e)), cab = () => `<span class="c-num" data-l="Enc."><b>${esc(e.numero)}</b></span><span data-l="Ref.">${esc(e.ref_cliente || "—")}</span><span class="c-cli">${esc(e.cliente)}</span><span data-l="💼">${esc(com || "—")}</span>`;
  if (!vis.length) return `<div class="lin lin-enc ${encComAtraso(e) ? "mau" : ""}" data-id="${e.id}">${cab()}<span class="muted">—</span><span class="muted c-art">Sem artigos</span><span>—</span><span>—</span><span>—</span></div>`;
  // um bloco por encomenda: n.º, ref., cliente e comercial ficam unidos (uma só célula) e cada artigo é uma linha
  const mau = vis.some((a) => artComAtraso(a) || foraDoPedido(a));
  return `<div class="lin lin-enc grp ${mau ? "mau" : ""}" data-id="${e.id}" style="--n:${vis.length};--c:${vis.length > 1 ? "#103e62" : CORES[vis[0].estado]}"><div class="g-head">${cab()}</div>` + vis.map((a, k) => {
    const m = artComAtraso(a) || foraDoPedido(a);
    return `<div class="g-art ${k ? "nx" : ""}" style="--r:${k + 1}"><span><span class="situ" style="--c:${CORES[a.estado]}">${esc(NOMES[a.estado].replace(/^\d · /, ""))}</span></span>
      <span class="c-art">${esc(a.descricao)}</span><span class="c-cor" data-l="Cor">${esc(a.cor || "—")}</span><span data-l="Cliente">${fmtData(a.data_pedida_cliente)}</span><span data-l="Entrega"><b>${fmtData(a.data_prev_entrega_cliente)}</b>${m ? " ⚠" : ""}</span></div>`;
  }).join("") + `</div>`;
}

function mudarFiltro(id) {
  filtro = id; desenhar();
  window.scrollTo({ top: 0, behavior: "smooth" });
}
// separadores do topo (Ativas, Todas, etapas, Concluída)
$("#tabs").addEventListener("click", (ev) => {
  const t = ev.target.closest("[data-tab]");
  if (t) { filtro = t.dataset.tab; desenhar(); }
});

$("#lista").addEventListener("click", (ev) => {
  const l = ev.target.closest(".lin[data-id]");
  if (l) abrirEnc(encomendas.find((x) => x.id === l.dataset.id));
});

async function avancar(id) {
  const a = encomendas.flatMap((e) => e.artigos).find((x) => x.id === id);
  let i = ETAPAS.indexOf(a.estado) + 1;
  if (ETAPAS[i] === "estamparia" && !a.tem_estamparia) i++;
  const { error } = await db.from("artigos").update({ estado: ETAPAS[i] }).eq("id", id);
  if (error) return toast("Erro: " + error.message);
  toast("Passou para: " + NOMES[ETAPAS[i]]);
  carregar();
}

// volta uma etapa atrás (ou reabre um artigo concluído para ajuste/repetição)
async function recuar(id) {
  const a = encomendas.flatMap((e) => e.artigos).find((x) => x.id === id);
  let i = ETAPAS.indexOf(a.estado) - 1;
  if (i < 0) return;
  if (ETAPAS[i] === "estamparia" && !a.tem_estamparia) i--;
  const { error } = await db.from("artigos").update({ estado: ETAPAS[i] }).eq("id", id);
  if (error) return toast("Erro: " + error.message);
  toast("Voltou para: " + NOMES[ETAPAS[i]]);
  carregar();
}

$("#pesquisa").addEventListener("input", desenhar);
$("#soAtrasadas").addEventListener("change", desenhar);
$("#filtroCliente").addEventListener("change", desenhar);
$("#filtroComercial").addEventListener("change", desenhar);
$("#ordem").addEventListener("change", desenhar);

/* ---------- Encomenda (cabeçalho) ---------- */
const formEnc = $("#formEnc");
const CAMPOS_ENC = ["numero", "ref_cliente", "cliente", "nome", "notas"];

function abrirEnc(e) {
  atual = e || null;
  formEnc.reset();
  $("#formErro").textContent = "";
  $("#modalTitulo").textContent = e ? "Encomenda " + e.numero : "Nova encomenda";
  $("#listaClientesEnc").innerHTML = clientes.filter((c) => c.ativo).map((c) => `<option value="${esc(c.nome)}">`).join("");
  opcoesComerciais(formEnc.comercial_id, e ? e.comercial_id : null);
  if (e) CAMPOS_ENC.forEach((c) => formEnc[c].value = e[c] ?? "");
  $("#btnApagar").classList.toggle("hidden", !e);
  $("#artBox").classList.toggle("hidden", !e);
  $("#guiasBox").classList.toggle("hidden", !e);
  if (!$("#modal").open) $("#modal").showModal();
  if (e) { $("#guiaForm").data.value = hoje(); refrescarModal(); carregarGuias(); }
}
formEnc.cliente.addEventListener("change", () => { // cliente da lista com comercial: sugere-o se ainda não houver
  const c = cliPorNome(formEnc.cliente.value);
  if (c && c.comercial_id && !formEnc.comercial_id.value) opcoesComerciais(formEnc.comercial_id, c.comercial_id);
});
$("#btnNova").onclick = () => (vista === "amo" ? abrirAmo(null) : vista === "car" ? abrirCar(null) : vista === "orc" ? abrirOrc(null) : abrirEnc(null));
$("#btnFechar").onclick = () => $("#modal").close();

formEnc.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const dados = {};
  CAMPOS_ENC.forEach((c) => { const v = formEnc[c].value.trim(); dados[c] = v === "" ? null : v; });
  dados.comercial_id = formEnc.comercial_id.value || null;
  $("#btnGuardar").disabled = true;
  const novo = !atual;
  const q = novo ? db.from("encomendas").insert(dados).select().single()
                 : db.from("encomendas").update(dados).eq("id", atual.id).select().single();
  const { data, error } = await q;
  $("#btnGuardar").disabled = false;
  if (error) { $("#formErro").textContent = error.message; return; }
  toast("Guardado");
  atual = { ...data, artigos: [] };
  await carregar();
  if (novo) { abrirEnc(atual); abrirArt(null); } // segue logo para o 1.º artigo
  else $("#modal").close();
});

$("#btnApagar").onclick = async () => {
  if (!atual || !confirm("Apagar esta encomenda, os seus artigos e guias?")) return;
  const { error } = await db.from("encomendas").delete().eq("id", atual.id);
  if (error) return toast("Erro: " + error.message);
  atual = null; $("#modal").close(); toast("Apagada"); carregar();
};

/* artigos listados dentro da encomenda + select das guias */
function refrescarModal() {
  if (!atual || !$("#modal").open) return;
  $("#artLista").innerHTML = atual.artigos.length
    ? atual.artigos.map((a) => `<div class="art estado-${a.estado} clic" data-art="${a.id}">
        <div class="linha1"><span class="art-nome">${esc(a.descricao)}${a.cor ? ` <span class="muted">· ${esc(a.cor)}</span>` : ""}</span><span class="badge">${NOMES[a.estado]}</span></div>
        <div class="rota">📍 ${rota(a)}</div></div>`).join("")
    : `<p class="muted">Ainda sem artigos.</p>`;
  const sel = $("#guiaForm").artigo_id, v = sel.value;
  sel.innerHTML = `<option value="">Toda a encomenda</option>` +
    atual.artigos.map((a) => `<option value="${a.id}">${esc(a.descricao)}${a.cor ? " · " + esc(a.cor) : ""}</option>`).join("");
  sel.value = v || (atual.artigos.length === 1 ? atual.artigos[0].id : "");
}
$("#artLista").addEventListener("click", (ev) => {
  const el = ev.target.closest("[data-art]");
  if (el) abrirArt(atual.artigos.find((a) => a.id === el.dataset.art));
});
$("#btnNovoArt").onclick = () => abrirArt(null);

/* ---------- links de imagens (OneDrive): os já guardados ficam bloqueados até premir "Editar" ---------- */
function criarLinksEd(host) {
  let L = [""], B = [false];
  const valido = (u) => /^https?:\/\/\S+$/i.test(u);
  const desenhar = () => {
    host.innerHTML = `<b>Imagens do estampado (links do OneDrive)</b>` + L.map((l, k) => B[k]
      ? `<div class="orc-lk bloq"><input value="${esc(l)}" readonly aria-label="Link ${k + 1} (bloqueado)"><button type="button" class="btn small" data-v="${k}" title="Abrir a imagem noutro separador">👁 Ver</button><button type="button" class="btn small" data-e="${k}">✎ Editar</button></div>`
      : `<div class="orc-lk"><input type="url" data-i="${k}" value="${esc(l)}" placeholder="https://…" aria-label="Link ${k + 1}"><button type="button" class="btn small" data-v="${k}" title="Abrir a imagem noutro separador">👁 Ver</button><button type="button" class="btn-lixo" data-r="${k}" title="Remover este link" aria-label="Remover link">🗑</button></div>`).join("")
      + `<div class="orc-lk-b"><button type="button" class="btn small" data-add>＋ Outro link</button><small class="muted">Os links são guardados com o botão Guardar da janela.</small></div>`;
  };
  host.addEventListener("input", (ev) => { const i = ev.target.dataset.i; if (i !== undefined) L[+i] = ev.target.value.trim(); });
  host.addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    if (b.dataset.v !== undefined) { const u = L[+b.dataset.v] || ""; if (!valido(u)) return toast("Escreva primeiro um link válido (começa por https://)"); window.open(u, "_blank", "noopener,noreferrer"); return; }
    if (b.dataset.e !== undefined) { B[+b.dataset.e] = false; desenhar(); const i = host.querySelector(`[data-i="${b.dataset.e}"]`); if (i) i.focus(); return; }
    if (b.dataset.r !== undefined) { L.splice(+b.dataset.r, 1); B.splice(+b.dataset.r, 1); if (!L.length) { L = [""]; B = [false]; } desenhar(); return; }
    if (b.dataset.add !== undefined) { L.push(""); B.push(false); desenhar(); const t = host.querySelectorAll("[data-i]"); if (t.length) t[t.length - 1].focus(); }
  });
  return {
    set(txt) { L = String(txt || "").split(/\s*\n\s*/).filter(Boolean); if (!L.length) L = [""]; B = L.map(Boolean); desenhar(); },
    get() { return L.filter(Boolean).join("\n"); },
    invalido() { return L.some((u) => u && !valido(u)); },
  };
}
const linksArt = criarLinksEd($("#linksArt")), linksAmo = criarLinksEd($("#linksAmo"));

/* ---------- Artigo ---------- */
const formArt = $("#formArt");
function ajustarCampos() {
  $("#lblMalharia").classList.toggle("hidden", formArt.origem_malha.value !== "subcontratada");
  $("#boxEstamparia").classList.toggle("hidden", !formArt.tem_estamparia.checked);
}
formArt.origem_malha.addEventListener("change", ajustarCampos);
formArt.tem_estamparia.addEventListener("change", ajustarCampos);

// Ao escolher uma amostra, copia as características para o artigo (a cor fica livre, para o cliente)
formArt.amostra_id.addEventListener("change", () => {
  const am = amostras.find((x) => x.id === formArt.amostra_id.value);
  if (!am) return;
  formArt.descricao.value = am.descricao;
  formArt.composicao.value = am.composicao ?? "";
  formArt.gramagem.value = am.gramagem ?? "";
  formArt.largura_cm.value = am.largura_cm ?? "";
  toast("Características preenchidas a partir da amostra " + am.referencia);
});
function preencherSelectAmostras(idAtual) {
  const opcoes = amostras.filter((a) => a.ativa || a.id === idAtual)
    .sort((a, b) => a.referencia.localeCompare(b.referencia, "pt", { numeric: true }));
  formArt.amostra_id.innerHTML = `<option value="">— sem amostra —</option>` +
    opcoes.map((a) => `<option value="${a.id}">${esc(a.referencia)} · ${esc(a.descricao)} (stock ${numPT(stockDe(a))} m)</option>`).join("");
}

const CAMPOS_ART = ["amostra_id", "composicao", "gramagem", "largura_cm", "descricao", "cor", "quantidade_kg", "data_pedida_cliente", "estado", "origem_malha", "malharia",
  "data_prev_fim_malha", "tinturaria", "data_prev_envio_tinturaria", "data_prev_rececao_tinturaria",
  "estamparia", "data_prev_rececao_estamparia", "data_prev_entrega_cliente", "notas"];

function abrirArt(a) {
  artAtual = a || null;
  formArt.reset();
  $("#artErro").textContent = "";
  $("#artTitulo").textContent = a ? "Artigo – " + a.descricao : "Novo artigo" + (atual ? " · enc. " + atual.numero : "");
  preencherSelectAmostras(a ? a.amostra_id : null);
  linksArt.set("");
  if (a) {
    CAMPOS_ART.forEach((c) => formArt[c].value = a[c] ?? "");
    formArt.tem_estamparia.checked = !!a.tem_estamparia;
    linksArt.set(a.imagens_links);
  } else if (atual && atual.artigos.length) {
    // novo artigo: sugere a data pedida do artigo anterior (editável)
    formArt.data_pedida_cliente.value = atual.artigos[atual.artigos.length - 1].data_pedida_cliente ?? "";
  }
  $("#btnApagarArt").classList.toggle("hidden", !a);
  ajustarCampos();
  if (!$("#modalArt").open) $("#modalArt").showModal();
}
$("#btnFecharArt").onclick = () => $("#modalArt").close();

formArt.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const dados = {};
  CAMPOS_ART.forEach((c) => { const v = formArt[c].value; dados[c] = v === "" ? null : v; });
  ["quantidade_kg", "gramagem", "largura_cm"].forEach((c) => { dados[c] = dados[c] === null ? null : Number(dados[c]); });
  dados.tem_estamparia = formArt.tem_estamparia.checked;
  if (linksArt.invalido()) { $("#artErro").textContent = "Os links das imagens devem começar por https://"; return; }
  dados.imagens_links = linksArt.get() || null;
  if (dados.origem_malha !== "subcontratada") dados.malharia = null;
  if (!dados.tem_estamparia) { dados.estamparia = null; dados.data_prev_rececao_estamparia = null; }
  if (dados.estado === "estamparia" && !dados.tem_estamparia) {
    $("#artErro").textContent = "Marque 'tem estamparia' ou escolha outro estado."; return;
  }
  $("#btnGuardarArt").disabled = true;
  const q = artAtual ? db.from("artigos").update(dados).eq("id", artAtual.id)
                     : db.from("artigos").insert({ ...dados, encomenda_id: atual.id });
  const { error } = await q;
  $("#btnGuardarArt").disabled = false;
  if (error) { $("#artErro").textContent = error.message; return; }
  toast("Artigo guardado");
  $("#modalArt").close();
  await carregar();
  if (!$("#modal").open) abrirEnc(atual); // veio do cartão: mostra a encomenda
});

$("#btnApagarArt").onclick = async () => {
  if (!artAtual || !confirm("Apagar este artigo?")) return;
  const { error } = await db.from("artigos").delete().eq("id", artAtual.id);
  if (error) return toast("Erro: " + error.message);
  $("#modalArt").close(); toast("Artigo apagado"); carregar();
};

/* ---------- Guias ---------- */
async function carregarGuias() {
  const { data, error } = await db.from("guias").select("*").eq("encomenda_id", atual.id).order("data", { ascending: false });
  if (error) { $("#guiasLista").textContent = error.message; return; }
  const nome = (id) => { const a = atual.artigos.find((x) => x.id === id); return a ? a.descricao : "Toda a encomenda"; };
  $("#guiasLista").innerHTML = data.length ? data.map((g) => `
    <div class="guia d-${g.destino}">
      <span><span class="tag">→ ${esc(g.destino)}</span><b>${esc(g.tipo === "remessa" ? "Remessa" : "Transporte")} ${esc(g.numero)}</b>
      · ${g.data.split("-").reverse().join("/")} · ${esc(nome(g.artigo_id))}${g.quantidade_kg ? " · " + g.quantidade_kg + " kg" : ""}${g.notas ? " · " + esc(g.notas) : ""}</span>
      <button class="btn small danger" data-gdel="${g.id}">✕</button>
    </div>`).join("") : `<p class="muted">Ainda sem guias.</p>`;
  document.querySelectorAll("[data-gdel]").forEach((b) => b.onclick = async () => {
    if (!confirm("Apagar esta guia?")) return;
    await db.from("guias").delete().eq("id", b.dataset.gdel); carregarGuias();
  });
}
$("#guiaForm").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const f = ev.target;
  const { error } = await db.from("guias").insert({
    encomenda_id: atual.id, artigo_id: f.artigo_id.value || null, tipo: f.tipo.value, destino: f.destino.value,
    numero: f.numero.value.trim(), data: f.data.value,
    quantidade_kg: f.quantidade_kg.value === "" ? null : Number(f.quantidade_kg.value),
    notas: f.notas.value.trim() || null
  });
  if (error) return toast("Erro: " + error.message);
  f.numero.value = ""; f.quantidade_kg.value = ""; f.notas.value = "";
  toast("Guia adicionada"); carregarGuias();
  await atualizarEstadoPorGuia(f.artigo_id.value, f.destino.value);
});

// Guia para tinturaria/estamparia => o(s) artigo(s) passa(m) automaticamente a essa etapa
// (só avança; nunca recua um artigo que já esteja mais adiante)
async function atualizarEstadoPorGuia(artigoId, destino) {
  if (destino !== "tinturaria" && destino !== "estamparia") return;
  const alvo = artigoId ? atual.artigos.filter((a) => a.id === artigoId) : atual.artigos;
  const ids = alvo.filter((a) => ETAPAS.indexOf(a.estado) < ETAPAS.indexOf(destino)).map((a) => a.id);
  if (!ids.length) return;
  const upd = destino === "estamparia" ? { estado: destino, tem_estamparia: true } : { estado: destino };
  const { error } = await db.from("artigos").update(upd).in("id", ids);
  if (error) return toast("Guia guardada, mas o estado não mudou: " + error.message);
  toast(`Estado → ${NOMES[destino]} (${ids.length} artigo${ids.length > 1 ? "s" : ""})`);
  await carregar();
}

/* ---------- Menu (Encomendas / Amostras) ---------- */
function mudarVista(v) {
  vista = v;
  $("#vEnc").classList.toggle("hidden", v !== "enc");
  $("#vAmo").classList.toggle("hidden", v !== "amo");
  $("#vCar").classList.toggle("hidden", v !== "car");
  $("#vOrc").classList.toggle("hidden", v !== "orc");
  document.querySelectorAll("[data-vista]").forEach((b) => b.classList.toggle("ativo", b.dataset.vista === v));
  $("#btnNova").innerHTML = "+ Nov" + (v === "car" ? 'o<span class="so-pc"> pedido</span>' : v === "orc" ? 'o<span class="so-pc"> orçamento</span>' : 'a<span class="so-pc"> ' + (v === "enc" ? "encomenda" : "amostra") + "</span>");
  if (v === "amo") desenharAmostras();
  if (v === "car") desenharCartazes();
  if (v === "orc") desenharOrcamentos();
  window.scrollTo({ top: 0 });
}
document.querySelectorAll("[data-vista]").forEach((b) => b.onclick = () => mudarVista(b.dataset.vista));

/* ---------- Amostras ---------- */
const numPT = (n, d = 2) => Number(n).toLocaleString("pt-PT", { maximumFractionDigits: d });
const porRef = (a, b) => a.referencia.localeCompare(b.referencia, "pt", { numeric: true });

function estadoStock(am) {
  const s = stockDe(am);
  if (s <= 0) return "zero";
  if (am.stock_minimo_m != null && s <= Number(am.stock_minimo_m)) return "baixo";
  return "ok";
}
const usosDe = (am) => encomendas.flatMap((e) => e.artigos.filter((a) => a.amostra_id === am.id).map((a) => ({ e, a })));

function desenharAmostras() {
  const ativas = amostras.filter((a) => a.ativa);
  $("#nAmostras").textContent = "";
  const q = $("#pesqAmo").value.trim().toLowerCase();
  const baixo = $("#soBaixo").checked, inat = $("#verInativas").checked;
  const lista = amostras.filter((am) => {
    if (!am.ativa && !inat) return false;
    if (baixo && estadoStock(am) === "ok") return false;
    if (!q) return true;
    return [am.referencia, am.descricao, am.composicao, am.ligamento, am.acabamento, am.cores, am.fornecedor, am.localizacao]
      .some((v) => (v || "").toLowerCase().includes(q));
  }).sort(porRef);
  const nBaixo = ativas.filter((a) => estadoStock(a) === "baixo").length;
  const nZero = ativas.filter((a) => estadoStock(a) === "zero").length;
  const total = ativas.reduce((s, a) => s + Math.max(0, stockDe(a)), 0);
  $("#resumoAmo").innerHTML = `<span><b>${ativas.length}</b> referências ativas</span>
    <span class="s-baixo"><b>${nBaixo}</b> com stock baixo</span><span class="s-zero"><b>${nZero}</b> sem stock</span>
    <span><b>${numPT(total, 1)} m</b> em stock</span>`;
  $("#listaAmo").innerHTML = lista.length ? CAB_AMO + lista.map(cartaoAmo).join("")
    : `<div class="vazio">${amostras.length ? "Nenhuma amostra com estes filtros." : "Ainda não há amostras. Toque em “+ Nova amostra”."}</div>`;
}

const CAB_AMO = `<div class="lin-cab lin-amo"><span>Ref.</span><span>Artigo</span><span>Tipo de malha</span><span>Composição</span><span>g/m²</span><span>Largura</span><span>Cor</span><span>Preço tabela</span><span>Stock</span><span></span></div>`;
function cartaoAmo(am) {
  const st = estadoStock(am), s = stockDe(am), tip = st === "zero" ? "Sem stock" : st === "baixo" ? `Stock baixo (mínimo ${numPT(am.stock_minimo_m)} m)` : "";
  return `<div class="lin lin-amo s-${st} ${am.ativa ? "" : "inativa"}" data-amo="${am.id}">
    <span class="c-num" data-l="Ref."><b>${esc(am.referencia)}</b></span><span class="c-cli">${esc(am.descricao)}${am.ativa ? "" : " · inativa"}</span>
    <span data-l="Malha">${esc(am.ligamento || "—")}</span><span data-l="Comp.">${esc(am.composicao || "—")}</span>
    <span data-l="g/m²">${am.gramagem ? numPT(am.gramagem, 1) + " g/m²" : "—"}</span><span data-l="Larg.">${am.largura_cm ? numPT(am.largura_cm, 1) + " cm" : "—"}</span>
    <span data-l="Cor">${esc(am.cores || "—")}</span><span class="c-preco" data-l="Preço">${am.preco != null ? `<b>${eurTxt(am.preco, "kg")}</b><small class="muted">${esc(mTxt(am, am.preco))}</small>` : "—"}</span>
    <span class="stock s-${st}" title="${esc(tip)}">${numPT(s)} m</span>
    <span><button type="button" class="btn-lixo" data-del-amo="${am.id}" title="Eliminar amostra" aria-label="Eliminar amostra ${esc(am.referencia)}">🗑</button></span></div>`;
}

$("#pesqAmo").addEventListener("input", desenharAmostras);
$("#soBaixo").addEventListener("change", desenharAmostras);
$("#verInativas").addEventListener("change", desenharAmostras);
$("#listaAmo").addEventListener("click", (ev) => {
  const d = ev.target.closest("[data-del-amo]");
  if (d) { ev.stopPropagation(); return apagarAmostra(amostras.find((x) => x.id === d.dataset.delAmo)); }
  const c = ev.target.closest("[data-amo]");
  if (c) abrirAmo(amostras.find((x) => x.id === c.dataset.amo));
});

/* ficha da amostra */
const formAmo = $("#formAmo");
const CAMPOS_AMO = ["referencia", "descricao", "composicao", "gramagem", "largura_cm", "ligamento", "acabamento", "cores",
  "preco", "preco_minimo", "stock_minimo_m", "localizacao", "fornecedor", "notas", "obs_cliente"];
formAmo.estampada.addEventListener("change", () => $("#boxLinksAmo").classList.toggle("hidden", !formAmo.estampada.checked));
const NUM_AMO = ["gramagem", "largura_cm", "preco", "preco_minimo", "stock_minimo_m"];

// preços por kg: escreve-se o número e, ao dar Enter (ou sair do campo), fica "10,00 €/kg"
const lerPreco = (s) => { let t = String(s ?? "").replace(/[^\d,.\-]/g, ""); if (t.includes(",")) t = t.replace(/\./g, "").replace(",", "."); const v = parseFloat(t); return Number.isNaN(v) ? null : v; };
const fmtKg = (v) => (v === null || v === undefined || v === "" ? "" : Number(v).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €/kg");
["preco", "preco_minimo"].forEach((n) => {
  const el = formAmo[n], fixar = () => { const v = lerPreco(el.value); el.value = v === null ? "" : fmtKg(v); atualizarPrecosM(); };
  el.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); fixar(); } });
  el.addEventListener("change", fixar); el.addEventListener("blur", fixar); el.addEventListener("focus", () => el.select());
});
function atualizarPrecosM() { // €/m = €/kg × gramagem(g/m²) × largura(m) ÷ 1000 (caixas não editáveis)
  const g = nz(formAmo.gramagem.value), l = nz(formAmo.largura_cm.value), f = (v) => { const k = lerPreco(v); return k === null || !g || !l ? "—" : (k * g * (l / 100) / 1000).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €/m"; };
  $("#amoPrecoM").value = f(formAmo.preco.value); $("#amoMinM").value = f(formAmo.preco_minimo.value);
}
["preco", "preco_minimo", "gramagem", "largura_cm"].forEach((n) => formAmo[n].addEventListener("input", atualizarPrecosM));
function abrirAmo(am) {
  amoAtual = am || null;
  formAmo.reset();
  $("#amoErro").textContent = "";
  $("#amoTitulo").textContent = am ? "Amostra " + am.referencia : "Nova amostra";
  if (am) { CAMPOS_AMO.forEach((c) => formAmo[c].value = am[c] ?? ""); formAmo.ativa.checked = !!am.ativa; formAmo.estampada.checked = !!am.estampada; linksAmo.set(am.imagens_links); ["preco", "preco_minimo"].forEach((n) => { formAmo[n].value = fmtKg(am[n]); }); }
  else { formAmo.ativa.checked = true; linksAmo.set(""); }
  $("#boxLinksAmo").classList.toggle("hidden", !formAmo.estampada.checked);
  atualizarPrecosM();
  { const av = $("#amoAvisoPreco"), velho = am && am.preco_unidade === "m" && (am.preco != null || am.preco_minimo != null);
    av.classList.toggle("hidden", !velho);
    if (velho) av.textContent = `Atenção: o preço desta amostra estava em €/m (${[am.preco != null ? "tabela " + numPT(am.preco) : "", am.preco_minimo != null ? "mínimo " + numPT(am.preco_minimo) : ""].filter(Boolean).join(", ")}). Preencha a gramagem e a largura e escreva o preço por kg.`; }
  $("#btnApagarAmo").classList.toggle("hidden", !am);
  $("#stockBox").classList.toggle("hidden", !am);
  $("#usoBox").classList.toggle("hidden", !am);
  if (!$("#modalAmo").open) $("#modalAmo").showModal();
  if (am) { $("#movForm").data.value = hoje(); atualizarModalAmo(); carregarMovimentos(); }
}
$("#btnFecharAmo").onclick = () => $("#modalAmo").close();

formAmo.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const dados = {};
  CAMPOS_AMO.forEach((c) => { const v = formAmo[c].value.trim(); dados[c] = v === "" ? null : v; });
  ["preco", "preco_minimo"].forEach((c) => { dados[c] = lerPreco(dados[c]); });
  NUM_AMO.forEach((c) => { if (dados[c] !== null) dados[c] = Number(dados[c]); });
  dados.ativa = formAmo.ativa.checked; dados.preco_unidade = "kg";
  if (linksAmo.invalido()) { $("#amoErro").textContent = "Os links das imagens devem começar por https://"; return; }
  dados.estampada = formAmo.estampada.checked; dados.imagens_links = linksAmo.get() || null;
  $("#btnGuardarAmo").disabled = true;
  const novo = !amoAtual;
  const q = novo ? db.from("amostras").insert(dados).select().single()
                 : db.from("amostras").update(dados).eq("id", amoAtual.id).select().single();
  const { data, error } = await q;
  $("#btnGuardarAmo").disabled = false;
  if (error) { $("#amoErro").textContent = error.code === "23505" ? "Já existe uma amostra com esta referência." : error.message; return; }
  toast(novo ? "Amostra guardada – já pode imprimir as etiquetas (🏷 Etiquetas)" : "Amostra guardada");
  amoAtual = data;
  await carregar();
  amoAtual = amostras.find((x) => x.id === data.id) || data;
  if (novo) abrirAmo(amoAtual); // fica aberta para registar o stock inicial
  else $("#modalAmo").close();
});

async function apagarAmostra(am) {
  if (!am) return;
  const n = usosDe(am).length;
  if (!confirm(`Eliminar a amostra ${am.referencia} e todo o seu histórico de stock?\n\nNão é possível desfazer.` +
      (n ? `\n\nEstá ligada a ${n} artigo(s) de encomendas; as encomendas mantêm-se, só perdem a ligação à amostra.` : ""))) return;
  const { error } = await db.from("amostras").delete().eq("id", am.id);
  if (error) return toast("Erro: " + error.message);
  if (amoAtual && amoAtual.id === am.id) { amoAtual = null; $("#modalAmo").close(); }
  toast("Amostra eliminada"); carregar();
}
$("#btnApagarAmo").onclick = () => apagarAmostra(amoAtual);

function atualizarModalAmo() {
  if (!amoAtual || !$("#modalAmo").open) return;
  amoAtual = amostras.find((x) => x.id === amoAtual.id) || amoAtual;
  $("#stockAtual").innerHTML = `<span class="stock s-${estadoStock(amoAtual)}">${numPT(stockDe(amoAtual))} m</span>`;
  const usos = usosDe(amoAtual);
  $("#usoLista").innerHTML = usos.length
    ? usos.map(({ e, a }) => `<div class="guia"><span><b>${esc(e.numero)}</b> · ${esc(e.cliente)} · ${esc(a.descricao)}${a.cor ? " · " + esc(a.cor) : ""} · <span class="muted">${NOMES[a.estado]}</span></span></div>`).join("")
    : `<p class="muted">Ainda não foi usada em nenhuma encomenda.</p>`;
}

/* movimentos de stock (metros) */
async function carregarMovimentos() {
  const { data, error } = await db.from("amostra_movimentos").select("*").eq("amostra_id", amoAtual.id)
    .order("data", { ascending: false }).order("criado_em", { ascending: false });
  if (error) { $("#movLista").textContent = error.message; return; }
  $("#movLista").innerHTML = data.length ? data.map((m) => `
    <div class="guia mov ${m.metros >= 0 ? "entrada" : "saida"}">
      <span><b>${m.metros >= 0 ? "＋" : "－"}${numPT(Math.abs(m.metros))} m</b> · ${m.data.split("-").reverse().join("/")}${m.motivo ? " · " + esc(m.motivo) : ""}${m.notas ? " · " + esc(m.notas) : ""}</span>
      <button class="btn small danger" data-mdel="${m.id}">✕</button>
    </div>`).join("") : `<p class="muted">Ainda sem movimentos. Registe abaixo o stock inicial.</p>`;
  if (!data.length) $("#movForm").motivo.value = "Stock inicial";
  document.querySelectorAll("[data-mdel]").forEach((b) => b.onclick = async () => {
    if (!confirm("Apagar este movimento? O stock será recalculado.")) return;
    const { error: e2 } = await db.from("amostra_movimentos").delete().eq("id", b.dataset.mdel);
    if (e2) return toast("Erro: " + e2.message);
    await carregar(); carregarMovimentos();
  });
}
$("#movForm").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const f = ev.target, m = Number(f.metros.value), sinal = Number(f.sinal.value);
  if (!(m > 0)) return;
  if (sinal < 0 && m > stockDe(amoAtual) &&
      !confirm(`A saída (${numPT(m)} m) é superior ao stock atual (${numPT(stockDe(amoAtual))} m). Registar mesmo assim?`)) return;
  const { error } = await db.from("amostra_movimentos").insert({
    amostra_id: amoAtual.id, data: f.data.value, metros: sinal * m, motivo: f.motivo.value.trim() || null
  });
  if (error) return toast("Erro: " + error.message);
  f.metros.value = ""; f.motivo.value = "";
  toast(sinal > 0 ? "Entrada registada" : "Saída registada");
  await carregar(); carregarMovimentos();
});

/* ---------- QR: bibliotecas (carregadas só quando são precisas) ---------- */
const LIBS = {
  qrcode: ["https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js", "https://unpkg.com/qrcode-generator@1.4.4/qrcode.js",
    "https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js"],
  jsQR: ["https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js", "https://unpkg.com/jsqr@1.4.0/dist/jsQR.js",
    "https://cdnjs.cloudflare.com/ajax/libs/jsQR/1.4.0/jsQR.js"]
};
const libPromessas = {};
function garantirLib(nome) {
  if (typeof window[nome] === "function") return Promise.resolve();
  if (libPromessas[nome]) return libPromessas[nome];
  libPromessas[nome] = (async () => {
    for (const url of LIBS[nome]) { // tenta cada servidor até um funcionar
      try {
        await new Promise((ok, falha) => {
          const s = document.createElement("script");
          s.src = url; s.onload = ok; s.onerror = falha; document.head.appendChild(s);
        });
        if (typeof window[nome] === "function") return;
      } catch { /* tenta o seguinte */ }
    }
    delete libPromessas[nome];
    throw new Error("Não foi possível carregar a biblioteca de QR (sem ligação à internet?)");
  })();
  return libPromessas[nome];
}

// O QR contém apenas um código opaco ("MA:" + id da amostra), nunca um endereço web.
// Lido fora da app mostra só esse texto; os dados só abrem dentro da app, com login.
const qrTexto = (am) => "MA:" + am.id;
const idDeQR = (t) => {
  const m = /^MA:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(String(t).trim());
  return m ? m[1].toLowerCase() : null;
};
function qrSvg(texto) {
  const qr = qrcode(0, "M");
  qr.addData(texto); qr.make();
  const n = qr.getModuleCount(); let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c},${r}h1v1h-1z`;
  const m = 3, t = n + 2 * m; // margem de silêncio de 3 módulos
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-m} ${-m} ${t} ${t}" shape-rendering="crispEdges"><rect x="${-m}" y="${-m}" width="${t}" height="${t}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

/* ---------- Etiquetas ---------- */
const ETQ_KEY = "malhas_etiquetas_v2"; // v2: folha de 14 (2 × 7) sem margem
let etqSel = new Map(); // id da amostra -> nº de cópias
const ETQ_CAMPOS = ["etqCols", "etqRows", "etqMargem", "etqSaltar"];

// Folha A4 autocolante: por defeito 2 × 7 = 14 etiquetas iguais (105 × 42,4 mm), sem margem
function cfgEtq() {
  const n = (id, def, min, max) => { const v = parseFloat(String($(id).value).replace(",", ".")); return Math.min(max, Math.max(min, isNaN(v) ? def : v)); };
  const c = { cols: Math.round(n("#etqCols", 2, 1, 8)), rows: Math.round(n("#etqRows", 7, 1, 20)), margem: n("#etqMargem", 0, 0, 30) };
  c.w = (210 - 2 * c.margem) / c.cols; c.h = (297 - 2 * c.margem) / c.rows;
  c.saltar = Math.min(Math.round(n("#etqSaltar", 0, 0, 200)), c.cols * c.rows - 1);
  c.porFolha = c.cols * c.rows;
  return c;
}
function guardarCfgEtq() {
  try {
    const o = {}; ["etqCols", "etqRows", "etqMargem"].forEach((id) => o[id] = $("#" + id).value);
    localStorage.setItem(ETQ_KEY, JSON.stringify(o));
  } catch { /* sem armazenamento: ignora */ }
}
function lerCfgEtq() {
  try {
    const o = JSON.parse(localStorage.getItem(ETQ_KEY) || "null");
    if (o) ["etqCols", "etqRows", "etqMargem"].forEach((id) => { if (o[id] != null) $("#" + id).value = o[id]; });
  } catch { /* ignora */ }
}

// etiqueta: logotipo grande à esquerda | dados alinhados (referência, artigo, malha, g, l, cor, acabamento) | QR pequeno à direita
function celulaEtq(am, c) {
  const pad = Math.min(4, Math.max(2.5, c.h * 0.07 + 1)); // +1 mm de margem (a impressora cortava) // folha sem margem: folga interior para o corte/desvio da impressora
  const inner = c.h - 2 * pad, linha = inner / 6.5; // 6 linhas fixas (a do artigo vale 1,5): o que falta não desloca as outras
  const qr = Math.max(9, Math.min(inner * 0.8, c.w * 0.26, 28)), logoH = Math.min(inner * 0.75, (c.w * 0.2) / 0.8); // logotipo e QR equilibrados
  const f1 = Math.min(13, Math.max(6.5, linha * 2.5)), f2 = Math.min(10, Math.max(5, linha * 2));
  const t = (v) => (v === null || v === undefined || String(v).trim() === "" ? "" : esc(String(v).trim()));
  const n = (v) => (v === null || v === undefined || v === "" ? "" : esc(numPT(v, 2)));
  const ln = (rot, v) => `<div class="etq-l">${v ? (rot ? rot + " " : "") + v : ""}</div>`;
  return `<div class="etq" style="width:${c.w}mm;height:${c.h}mm;padding:${pad}mm ${pad + 0.5}mm;--qr:${qr}mm;--f1:${f1}pt;--f2:${f2}pt;--logoh:${logoH}mm;--inner:${inner}mm">
    ${window.LOGO_ETQ ? `<img class="etq-logo" src="${window.LOGO_ETQ}" alt="">` : ""}
    <div class="etq-grelha"><div class="etq-l etq-ref">${t(am.descricao)}</div>
      ${ln("", t(am.referencia))}${ln("", t(am.ligamento))}${ln("", t(am.composicao))}${ln("", n(am.gramagem) && n(am.gramagem) + " g/m²")}${ln("", n(am.largura_cm) && n(am.largura_cm) + " cm")}</div>
    <div class="etq-qr">${qrSvg(qrTexto(am))}</div></div>`;
}
function paginasEtq(c) {
  const celulas = [];
  for (const [id, n] of etqSel) {
    const am = amostras.find((x) => x.id === id);
    if (am) for (let i = 0; i < n; i++) celulas.push(celulaEtq(am, c));
  }
  const vazias = Array.from({ length: c.saltar }, () => `<div class="etq etq-vazia" style="width:${c.w}mm;height:${c.h}mm"></div>`);
  const todas = [...vazias, ...celulas], paginas = [];
  for (let i = 0; i < todas.length; i += c.porFolha) {
    paginas.push(`<div class="pagina a4" style="padding:${c.margem}mm;grid-template-columns:repeat(${c.cols},${c.w}mm);grid-auto-rows:${c.h}mm">${todas.slice(i, i + c.porFolha).join("")}</div>`);
  }
  return paginas;
}

function desenharListaEtq() {
  const q = $("#etqPesq").value.trim().toLowerCase(), por = cfgEtq().porFolha;
  const lista = amostras.filter((a) => (a.ativa || etqSel.has(a.id)) &&
    (!q || [a.referencia, a.descricao, a.composicao].some((v) => (v || "").toLowerCase().includes(q)))).sort(porRef);
  $("#etqLista").innerHTML = lista.length ? lista.map((a) => `<div class="sel-item ${etqSel.has(a.id) ? "marcada" : ""}">
      <label><input type="checkbox" data-etq="${a.id}" ${etqSel.has(a.id) ? "checked" : ""}> <b>${esc(a.referencia)}</b> <span>${esc(a.descricao)}</span> <small class="muted">${esc(a.composicao || "")}</small></label>
      <input type="number" class="copias" min="1" max="99" value="${etqSel.get(a.id) || por}" data-copias="${a.id}" title="Etiquetas">
    </div>`).join("") : `<p class="muted" style="padding:.5rem">Sem amostras.</p>`;
}
// pré-visualização, total e botão: não mexe na lista (para não tirar o foco ao campo que se está a editar)
function atualizarEtq() {
  const c = cfgEtq(), total = [...etqSel.values()].reduce((s, n) => s + n, 0);
  const prim = [...etqSel.keys()].map((id) => amostras.find((x) => x.id === id)).find(Boolean);
  try { $("#etqPreview").innerHTML = prim ? celulaEtq(prim, c) : `<p class="muted">Selecione uma amostra para ver a etiqueta.</p>`; }
  catch (e) { $("#etqPreview").innerHTML = `<p class="erro">${esc(e.message)}</p>`; }
  const folhas = Math.ceil((total + c.saltar) / c.porFolha);
  $("#etqTotal").textContent = total ? `${total} etiqueta${total === 1 ? "" : "s"} · ${folhas} folha${folhas === 1 ? "" : "s"} A4` : "Nenhuma etiqueta selecionada";
  $("#btnImprimirEtq").disabled = !total;
}
const desenharEtq = () => { desenharListaEtq(); atualizarEtq(); };

async function abrirEtq(ids = []) {
  lerCfgEtq();
  etqSel = new Map(ids.map((id) => [id, cfgEtq().porFolha])); // por defeito: uma folha inteira da mesma amostra
  $("#etqPesq").value = ""; $("#etqSaltar").value = 0;
  if (!$("#modalEtiq").open) $("#modalEtiq").showModal();
  try { await garantirLib("qrcode"); } catch (e) { $("#etqPreview").innerHTML = `<p class="erro">${esc(e.message)}</p>`; $("#btnImprimirEtq").disabled = true; return; }
  desenharEtq();
}
$("#btnEtiquetas").onclick = () => abrirEtq([]);
function fichaTecnicaHtml(am) {
  const s = stockDe(am), eur = (v) => v == null ? "—" : `${Number(v).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €/${am.preco_unidade}`;
  const L = (k, v) => `<tr><th>${k}</th><td>${v == null || v === "" ? "—" : esc(String(v)).replace(/\n/g, "<br>")}</td></tr>`;
  return `<div class="ficha-tec"><h1>Ficha técnica · ${esc(am.referencia)}</h1>
    <p class="ft-sub">${esc(am.descricao)} · impressa em ${new Date().toLocaleDateString("pt-PT")}${am.ativa ? "" : " · amostra inativa"}</p>
    <h2>Identificação</h2><table>${L("Referência", am.referencia)}${L("Artigo", am.descricao)}${L("Localização", am.localizacao)}${L("Fornecedor / malharia", am.fornecedor)}${L("Tipo de malha", am.ligamento)}</table>
    <h2>Composição e acabamento</h2><table>${L("Composição", am.composicao)}${L("Gramagem", am.gramagem != null ? numPT(am.gramagem) + " g/m²" : null)}${L("Largura", am.largura_cm != null ? numPT(am.largura_cm) + " cm" : null)}${L("Acabamento", am.acabamento)}${L("Cor", am.cores)}</table>
    <h2>Preço</h2><table>${L("Preço de tabela", eur(am.preco))}${L("Preço mínimo (interno)", eur(am.preco_minimo))}</table>
    <h2>Stock</h2><table>${L("Stock atual", numPT(s) + " m")}${L("Stock mínimo", am.stock_minimo_m != null ? numPT(am.stock_minimo_m) + " m" : null)}</table>
    <h2>Observações</h2><table>${L("Internas", am.notas)}${L("Para o cliente", am.obs_cliente)}</table></div>`;
}
$("#btnFichaAmo").onclick = () => { if (amoAtual) imprimirHtml(fichaTecnicaHtml(amoAtual), "@page{size:A4;margin:15mm}"); };
$("#btnEtiquetaAmo").onclick = () => { if (amoAtual) abrirEtq([amoAtual.id]); };
$("#btnFecharEtq").onclick = () => $("#modalEtiq").close();
$("#etqPesq").addEventListener("input", desenharEtq);
ETQ_CAMPOS.forEach((id) => $("#" + id).addEventListener("change", () => { guardarCfgEtq(); atualizarEtq(); }));
$("#etqLista").addEventListener("change", (ev) => {
  const ck = ev.target.closest("[data-etq]"), cp = ev.target.closest("[data-copias]");
  if (!ck && !cp) return;
  if (ck) {
    const n = Math.max(1, Math.min(99, parseInt(ck.closest(".sel-item").querySelector(".copias").value) || 1));
    if (ck.checked) etqSel.set(ck.dataset.etq, n); else etqSel.delete(ck.dataset.etq);
  } else { // alterar as etiquetas seleciona a amostra, se ainda não estiver
    const v = Math.max(1, Math.min(99, parseInt(cp.value) || 1));
    cp.value = v; etqSel.set(cp.dataset.copias, v);
    cp.closest(".sel-item").querySelector("[data-etq]").checked = true;
  }
  const item = (ck || cp).closest(".sel-item");
  item.classList.toggle("marcada", etqSel.has(item.querySelector("[data-etq]").dataset.etq));
  atualizarEtq();
});
$("#etqNenhuma").onclick = () => { etqSel.clear(); desenharEtq(); };

// imprime o que estiver em #areaImpressao com a folha dada (CSS de @page)
function imprimirHtml(html, css) {
  $("#estiloImpressao").textContent = css;
  $("#areaImpressao").innerHTML = html;
  window.print();
}
function imprimirEtq() {
  const pags = paginasEtq(cfgEtq());
  if (pags.length) imprimirHtml(pags.join(""), `@page{size:A4;margin:0}.pagina.a4{width:210mm;height:296.8mm}`);
}
$("#btnImprimirEtq").onclick = imprimirEtq;
window.addEventListener("afterprint", () => { $("#areaImpressao").innerHTML = ""; $("#estiloImpressao").textContent = ""; });

/* ---------- Leitor de QR (câmara, dentro da app) ---------- */
let scanStream = null, scanRAF = 0, scanCb = null, scanContinuo = false, scanUltimo = { id: "", t: 0 }, scanAviso = 0;

function pararCamera() {
  cancelAnimationFrame(scanRAF); scanRAF = 0;
  if (scanStream) { scanStream.getTracks().forEach((t) => t.stop()); scanStream = null; }
  const v = $("#scanVideo"); v.pause?.(); v.srcObject = null;
}
$("#modalScan").addEventListener("close", pararCamera);
$("#btnFecharScan").onclick = () => $("#modalScan").close();

let audioCtx = null;
function prepararSom() { try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume?.(); } catch { audioCtx = null; } }
function bip(tipo) { // "ok": dois toques agudos · "aviso": um toque grave (já estava / erro)
  if (!audioCtx) return;
  const notas = tipo === "ok" ? [[880, 0, 0.11], [1320, 0.13, 0.16]] : [[260, 0, 0.28]];
  notas.forEach(([f, ini, dur]) => {
    const o = audioCtx.createOscillator(), g = audioCtx.createGain(), t0 = audioCtx.currentTime + ini;
    o.type = tipo === "ok" ? "sine" : "square"; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.35, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(audioCtx.destination); o.start(t0); o.stop(t0 + dur + 0.02);
  });
  window.__bips = (window.__bips || []).concat(tipo);
}
function resultadoScan(id) {
  navigator.vibrate?.(60);
  if (!scanContinuo) { $("#modalScan").close(); scanCb && scanCb(id); return; }
  const agora = Date.now();
  if (id === scanUltimo.id && agora - scanUltimo.t < 2500) return; // evita repetir a mesma etiqueta
  scanUltimo = { id, t: agora };
  scanCb && scanCb(id);
}

async function abrirScanner(cb, continuo = false) {
  prepararSom(); scanCb = cb; scanContinuo = continuo; scanUltimo = { id: "", t: 0 };
  $("#scanErro").textContent = ""; $("#scanUltimo").textContent = ""; $("#scanRef").value = "";
  if (!$("#modalScan").open) $("#modalScan").showModal();
  try { await garantirLib("jsQR"); } catch (e) { $("#scanErro").textContent = e.message; return; }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    $("#scanErro").textContent = "A câmara só funciona numa ligação segura (https) e num browser compatível."; return;
  }
  try {
    scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false });
  } catch (e) {
    $("#scanErro").textContent = e.name === "NotAllowedError"
      ? "Acesso à câmara recusado. Permita a câmara nas definições do browser para este site."
      : "Não foi possível abrir a câmara (" + e.name + "). Pode escrever a referência abaixo.";
    return;
  }
  if (!$("#modalScan").open) { pararCamera(); return; } // fechou enquanto pedia permissão
  const v = $("#scanVideo"); v.srcObject = scanStream; v.setAttribute("playsinline", ""); v.muted = true;
  try { await v.play(); } catch { /* o browser arranca o vídeo sozinho */ }
  const cv = document.createElement("canvas"), ctx = cv.getContext("2d", { willReadFrequently: true });
  let ultimo = 0;
  const ciclo = (t) => {
    if (!scanStream) return;
    if (t - ultimo > 110 && v.readyState >= 2 && v.videoWidth) {
      ultimo = t;
      const w = 640, h = Math.round(w * v.videoHeight / v.videoWidth);
      cv.width = w; cv.height = h; ctx.drawImage(v, 0, 0, w, h);
      const r = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "dontInvert" });
      if (r && r.data) {
        const id = idDeQR(r.data);
        if (id) { resultadoScan(id); if (!scanStream) return; }
        else if (Date.now() - scanAviso > 2500) { scanAviso = Date.now(); $("#scanErro").textContent = "Este QR não pertence a esta app."; setTimeout(() => { $("#scanErro").textContent = ""; }, 2500); }
      }
    }
    scanRAF = requestAnimationFrame(ciclo);
  };
  scanRAF = requestAnimationFrame(ciclo);
}

function abrirAmostraPorId(id) {
  const am = amostras.find((x) => x.id === id);
  if (!am) return toast("Amostra não encontrada (pode ter sido apagada).");
  if (vista !== "amo") mudarVista("amo");
  abrirAmo(am);
}
$("#btnScan").onclick = () => abrirScanner(abrirAmostraPorId);
$("#scanForm").addEventListener("submit", (ev) => {
  ev.preventDefault();
  const ref = $("#scanRef").value.trim().toLowerCase();
  const am = amostras.find((x) => x.referencia.toLowerCase() === ref);
  if (!am) { $("#scanErro").textContent = "Não existe nenhuma amostra com essa referência."; return; }
  $("#scanErro").textContent = "";
  resultadoScan(am.id);
});

/* ---------- Clientes ---------- */
let clientes = [], cliAtual = null;
/* ---------- Comerciais ---------- */
let comerciais = [];
async function carregarComerciais() {
  const { data, error } = await db.from("comerciais").select("*").order("nome");
  if (error) { comerciais = []; toast("Comerciais: " + error.message + " (já correu o migracao_v11.sql no Supabase?)"); return; }
  comerciais = data;
}
const comNome = (id) => (comerciais.find((c) => c.id === id) || {}).nome || "";
const cliPorNome = (nome) => clientes.find((c) => (c.nome || "").trim().toLowerCase() === (nome || "").trim().toLowerCase());
const comIdEnc = (e) => e.comercial_id || (cliPorNome(e.cliente) || {}).comercial_id || null; // sem comercial na encomenda: o do cliente
function opcoesComerciais(sel, valor, vazio) {
  const l = comerciais.filter((c) => c.ativo || c.id === valor);
  sel.innerHTML = `<option value="">${vazio || "— sem comercial —"}</option>` + l.map((c) => `<option value="${c.id}">${esc(c.nome)}${c.ativo ? "" : " (inativo)"}</option>`).join("");
  sel.value = valor && l.some((c) => c.id === valor) ? valor : "";
}
function opcoesFiltroCom(sel, ids) { // filtro: comerciais ativos ou em uso + "sem comercial"
  const atual = sel.value, usados = comerciais.filter((c) => c.ativo || ids.has(c.id));
  sel.innerHTML = `<option value="">Todos os comerciais</option>` + usados.map((c) => `<option value="${c.id}">${esc(c.nome)}</option>`).join("") + `<option value="__nenhum">Sem comercial</option>`;
  sel.value = [...sel.options].some((o) => o.value === atual) ? atual : "";
}
const passaCom = (f, id) => !f || (f === "__nenhum" ? !id : id === f);
function desenharComerciais() {
  const n = (c) => encomendas.filter((e) => comIdEnc(e) === c.id).length, nc = (c) => clientes.filter((x) => x.comercial_id === c.id).length;
  $("#listaComerciais").innerHTML = comerciais.length ? comerciais.map((c) => `<div class="sel-item ${c.ativo ? "" : "inativo"}" data-com="${c.id}">
      <div class="sel-t"><b>${esc(c.nome)}</b>${c.ativo ? "" : ' <span class="badge">inativo</span>'} <small class="muted">${esc([c.email, c.telefone].filter(Boolean).join(" · "))}</small></div>
      <div class="muted">${nc(c)} cliente${nc(c) === 1 ? "" : "s"} · ${n(c)} encomenda${n(c) === 1 ? "" : "s"}</div></div>`).join("")
    : `<div class="vazio">Ainda não há comerciais. Toque em “+ Novo comercial”.</div>`;
}
let comAtual = null;
function abrirComercial(c) {
  comAtual = c || null; const f = $("#formComercial"); f.reset(); $("#comErro").textContent = "";
  $("#comTitulo").textContent = c ? c.nome : "Novo comercial";
  if (c) { f.nome.value = c.nome; f.email.value = c.email ?? ""; f.telefone.value = c.telefone ?? ""; f.ativo.checked = !!c.ativo; }
  $("#btnApagarComercial").classList.toggle("hidden", !c);
  $("#modalComercial").showModal();
}
$("#btnComerciais").onclick = $("#btnComerciais2").onclick = () => { desenharComerciais(); $("#modalComerciais").showModal(); };
$("#btnFecharComerciais").onclick = () => $("#modalComerciais").close();
$("#btnFecharComercial").onclick = () => $("#modalComercial").close();
$("#btnNovoComercial").onclick = () => abrirComercial(null);
$("#listaComerciais").addEventListener("click", (ev) => { const i = ev.target.closest("[data-com]"); if (i) abrirComercial(comerciais.find((c) => c.id === i.dataset.com)); });
$("#formComercial").addEventListener("submit", async (ev) => {
  ev.preventDefault(); const f = ev.target, nome = f.nome.value.trim(), email = f.email.value.trim();
  if (!nome) { $("#comErro").textContent = "Indique o nome."; return; }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { $("#comErro").textContent = "Email inválido."; return; }
  const d = { nome, email: email || null, telefone: f.telefone.value.trim() || null, ativo: f.ativo.checked };
  const { error } = await (comAtual ? db.from("comerciais").update(d).eq("id", comAtual.id) : db.from("comerciais").insert(d));
  if (error) { $("#comErro").textContent = error.message; return; }
  toast("Comercial guardado"); $("#modalComercial").close(); await carregar(); desenharComerciais();
});
$("#btnApagarComercial").onclick = async () => {
  if (!comAtual || !confirm(`Apagar o comercial ${comAtual.nome}? Os clientes e encomendas ficam sem comercial (nada mais é apagado).`)) return;
  const { error } = await db.from("comerciais").delete().eq("id", comAtual.id);
  if (error) return toast("Erro: " + error.message);
  toast("Comercial apagado"); $("#modalComercial").close(); await carregar(); desenharComerciais();
};

async function carregarClientes() {
  const { data, error } = await db.from("clientes").select("*").order("nome");
  if (error) { clientes = []; toast("Clientes: " + error.message + " (já correu o migracao_v6.sql no Supabase?)"); return; }
  clientes = data;
}
const porNome = (a, b) => a.nome.localeCompare(b.nome, "pt");
const pessoasDe = (c) => { // pessoas de contacto da ficha (com compatibilidade com o campo antigo)
  const l = (Array.isArray(c.contactos) ? c.contactos : []).filter((x) => x && x.nome);
  return l.length || !c.pessoa_contacto ? l : [{ nome: c.pessoa_contacto, funcao: "", contacto: c.contacto || "", email: c.email || "" }];
};
const cliSub = (c) => { const ps = pessoasDe(c); return [c.comercial_id ? "💼 " + comNome(c.comercial_id) : "", ps.length ? ps.map((p) => p.nome).join(", ") : "", c.contacto, c.morada].filter(Boolean).join(" · "); };

function desenharClientes() {
  const q = $("#pesqCli").value.trim().toLowerCase();
  const lista = clientes.filter((c) => !q || [c.nome, c.morada, c.contacto, c.email, c.nif, ...pessoasDe(c).map((p) => p.nome)]
    .some((v) => (v || "").toLowerCase().includes(q))).sort(porNome);
  $("#listaCli").innerHTML = lista.length ? lista.map((c) => `<div class="sel-item" data-cli="${c.id}" style="cursor:pointer">
      <span><b>${esc(c.nome)}</b>${c.ativo ? "" : ' <small class="muted">(inativo)</small>'}<span class="cli-sub">${esc(cliSub(c))}</span></span></div>`).join("")
    : `<p class="muted" style="padding:.6rem">${clientes.length ? "Nenhum cliente com esta pesquisa." : "Ainda não há clientes. Toque em “+ Novo cliente”."}</p>`;
}
function abrirClientes() { $("#pesqCli").value = ""; desenharClientes(); if (!$("#modalClientes").open) $("#modalClientes").showModal(); }
$("#btnClientes2").onclick = abrirClientes;
$("#btnFecharClientes").onclick = () => $("#modalClientes").close();
$("#pesqCli").addEventListener("input", desenharClientes);
$("#listaCli").addEventListener("click", (ev) => {
  const e = ev.target.closest("[data-cli]");
  if (e) abrirCli(clientes.find((x) => x.id === e.dataset.cli));
});
$("#btnNovoCli").onclick = () => abrirCli(null);

const formCli = $("#formCli");
const CAMPOS_CLI = ["nome", "morada", "contacto", "email", "nif", "notas"];
let cliPessoas = [];
function abrirCli(c) {
  cliAtual = c || null;
  formCli.reset(); $("#cliErro").textContent = "";
  $("#cliTitulo").textContent = c ? "Cliente – " + c.nome : "Novo cliente";
  opcoesComerciais(formCli.comercial_id, c ? c.comercial_id : null);
  if (c) { CAMPOS_CLI.forEach((k) => formCli[k].value = c[k] ?? ""); formCli.ativo.checked = !!c.ativo; }
  cliPessoas = c ? pessoasDe(c).map((p) => ({ nome: p.nome || "", funcao: p.funcao || "", contacto: p.contacto || "", email: p.email || "" })) : [];
  if (!cliPessoas.length) cliPessoas.push({ nome: "", funcao: "", contacto: "", email: "" });
  desenharPessoasCli();
  $("#btnApagarCli").classList.toggle("hidden", !c);
  $("#modalCli").showModal();
}
function desenharPessoasCli() {
  $("#cliPessoas").innerHTML = cliPessoas.map((p, i) => `<div class="pessoa-linha">
      <input data-i="${i}" data-k="nome" value="${esc(p.nome)}" placeholder="Nome *" aria-label="Nome da pessoa ${i + 1}">
      <input data-i="${i}" data-k="funcao" value="${esc(p.funcao)}" placeholder="Função" aria-label="Função">
      <input data-i="${i}" data-k="contacto" value="${esc(p.contacto)}" placeholder="Telefone" aria-label="Telefone">
      <input data-i="${i}" data-k="email" type="email" value="${esc(p.email)}" placeholder="Email" aria-label="Email">
      <button type="button" class="btn ghost small" data-rem-p="${i}" title="Remover pessoa">✕</button></div>`).join("");
}
$("#cliPessoas").addEventListener("input", (ev) => { const i = ev.target.dataset.i; if (i !== undefined) cliPessoas[i][ev.target.dataset.k] = ev.target.value; });
$("#cliPessoas").addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-rem-p]"); if (!b) return;
  cliPessoas.splice(+b.dataset.remP, 1); if (!cliPessoas.length) cliPessoas.push({ nome: "", funcao: "", contacto: "", email: "" }); desenharPessoasCli();
});
$("#btnCliAddPessoa").onclick = () => { cliPessoas.push({ nome: "", funcao: "", contacto: "", email: "" }); desenharPessoasCli(); $("#cliPessoas").querySelector(".pessoa-linha:last-child input").focus(); };
$("#btnFecharCli").onclick = () => $("#modalCli").close();
formCli.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const d = {}; CAMPOS_CLI.forEach((k) => { const v = formCli[k].value.trim(); d[k] = v === "" ? null : v; });
  d.ativo = formCli.ativo.checked; d.comercial_id = formCli.comercial_id.value || null;
  if (!d.nome) { $("#cliErro").textContent = "Indique o nome."; return; }
  const pessoas = cliPessoas.map((p) => ({ nome: p.nome.trim(), funcao: p.funcao.trim(), contacto: p.contacto.trim(), email: p.email.trim() })).filter((p) => p.nome || p.funcao || p.contacto || p.email);
  if (pessoas.some((p) => !p.nome)) { $("#cliErro").textContent = "Cada pessoa de contacto precisa de nome."; return; }
  const mau = pessoas.find((p) => p.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email));
  if (mau) { $("#cliErro").textContent = "Email inválido em " + mau.nome + "."; return; }
  d.contactos = pessoas; d.pessoa_contacto = pessoas.length ? pessoas[0].nome : null;
  const q = cliAtual ? db.from("clientes").update(d).eq("id", cliAtual.id).select().single() : db.from("clientes").insert(d).select().single();
  const { error } = await q;
  if (error) { $("#cliErro").textContent = error.message; return; }
  toast("Cliente guardado");
  $("#modalCli").close();
  await carregarClientes(); desenharClientes(); preencherSelectClientes();
});
$("#btnApagarCli").onclick = async () => {
  if (!cliAtual || !confirm(`Apagar o cliente ${cliAtual.nome}?\n\nOs pedidos de cartazes já feitos mantêm os dados do cliente.`)) return;
  const { error } = await db.from("clientes").delete().eq("id", cliAtual.id);
  if (error) return toast("Erro: " + error.message);
  $("#modalCli").close(); toast("Cliente apagado");
  await carregarClientes(); desenharClientes(); preencherSelectClientes(); await carregarPedidos(); desenharCartazes();
};

/* ---------- Pedidos de cartazes ---------- */
const ESTADOS_CAR = { rascunho: "Rascunho", a_preparar: "Confirmado", enviado: "Enviado" };
const assinatura = () => (window.APP_CONFIG && window.APP_CONFIG.ASSINATURA) || "Departamento Comercial";
const formCar = $("#formCar");
let carAtual = null, carSel = new Map(), carCliId = null, avisouV5 = false;

async function carregarPedidos() {
  const { data, error } = await db.from("cartazes_pedidos").select("id,cliente_id,provisorio,cliente,email,contacto,telefone,morada,assunto,mensagem,notas,obs_internas,comercial_id,comercial,estado,email_enviado_em,email_erro,criado_em,atualizado_em, cartazes_itens(*)").order("criado_em", { ascending: false });
  if (error) {
    pedidos = [];
    if (!avisouV5) { avisouV5 = true; toast("Cartazes: " + error.message + " (já correu o migracao_v6.sql?)"); }
    return;
  }
  pedidos = data;
}
const totalCartazes = (p) => (p.cartazes_itens || []).reduce((s, i) => s + (Number(i.cartazes) || 1), 0);

function desenharCartazes() {
  { const por = pedidos.filter((p) => p.estado !== "enviado").length; $("#nCartazes").textContent = por ? `(${por})` : ""; } // só os por resolver
  const q = $("#pesqCar").value.trim().toLowerCase(), est = $("#filtroCar").value;
  opcoesFiltroCom($("#filtroComCar"), new Set(pedidos.map((p) => p.comercial_id).filter(Boolean)));
  const fCom = $("#filtroComCar").value;
  const lista = pedidos.filter((p) => {
    if (est && p.estado !== est) return false;
    if (!passaCom(fCom, p.comercial_id)) return false;
    if (!q) return true;
    return [p.cliente, p.contacto, p.comercial, ...(p.cartazes_itens || []).flatMap((i) => [i.referencia, i.descricao])]
      .some((v) => (v || "").toLowerCase().includes(q));
  });
  $("#listaCar").innerHTML = lista.length ? CAB_CAR + lista.map(cartaoCar).join("")
    : `<div class="vazio">${pedidos.length ? "Nenhum pedido com estes filtros." : "Ainda não há pedidos de cartazes. Toque em “📋 Pedido de cartazes”."}</div>`;
}
const CAB_CAR = `<div class="lin-cab lin-car"><span>Cliente</span><span>Comercial</span><span>Estado</span><span>Data</span><span>Referências</span><span>Cartazes</span><span>Email</span><span></span></div>`;
function cartaoCar(p) {
  const it = [...(p.cartazes_itens || [])].sort(porRef), n = totalCartazes(p);
  return `<div class="lin lin-car est-${p.estado}" data-car="${p.id}">
    <span class="c-cli"><b>${p.cliente === SEM_NOME ? "📇 " : ""}${esc(p.cliente)}</b>${p.cliente === SEM_NOME ? ' <span class="badge prov">Dados por preencher</span>' : p.cliente_id ? "" : ' <span class="badge prov">Provisório</span>'}</span>
    <span data-l="💼">${esc(p.comercial || "—")}</span><span><span class="situ car-${p.estado}">${esc(ESTADOS_CAR[p.estado] || p.estado)}</span></span>
    <span data-l="Data">${new Date(p.criado_em).toLocaleDateString("pt-PT")}</span>
    <span data-l="Refs." title="${esc(it.map((i) => i.referencia).join(", "))}">${esc(it.slice(0, 4).map((i) => i.referencia).join(", "))}${it.length > 4 ? " +" + (it.length - 4) : ""}</span>
    <span data-l="Cartazes">${n}</span><span>${p.email_enviado_em ? `<span class="env-ok">✉ ${new Date(p.email_enviado_em).toLocaleDateString("pt-PT")}</span>` : "—"}</span>
    <span><button type="button" class="btn-lixo" data-del-car="${p.id}" title="Eliminar pedido" aria-label="Eliminar pedido de ${esc(p.cliente)}">🗑</button></span></div>`;
}
$("#pesqCar").addEventListener("input", desenharCartazes);
$("#filtroCar").addEventListener("change", desenharCartazes);
$("#filtroComCar").addEventListener("change", desenharCartazes);
$("#listaCar").addEventListener("click", (ev) => {
  const d = ev.target.closest("[data-del-car]");
  if (d) { ev.stopPropagation(); return apagarPedido(pedidos.find((x) => x.id === d.dataset.delCar)); }
  const c = ev.target.closest("[data-car]");
  if (c) abrirCar(pedidos.find((x) => x.id === c.dataset.car));
});

/* -- cliente dentro do pedido: da lista, ou provisório até ser confirmado -- */
const CAMPOS_CLI_CAR = ["cliente", "contacto", "telefone", "email", "morada"];
function preencherSelectClientes() {
  const sel = $("#carCliSel"), atual = sel.value;
  sel.innerHTML = `<option value="">— Escolher cliente da lista —</option>` +
    clientes.filter((c) => c.ativo || c.id === carCliId).sort(porNome).map((c) => `<option value="${c.id}">${esc(c.nome)}</option>`).join("") +
    `<option value="__novo">➕ Novo cliente (provisório)</option>`;
  sel.value = [...sel.options].some((o) => o.value === atual) ? atual : "";
}
function modoCliente(modo) { // "lista" (campos bloqueados) | "provisorio" (editáveis) | "" (nada escolhido)
  const ed = modo === "provisorio";
  CAMPOS_CLI_CAR.forEach((k) => { formCar[k].readOnly = !ed; });
  $("#carProvBox").classList.toggle("hidden", !ed);
  $("#carProv").classList.toggle("hidden", !ed);
  if (modo !== "lista") $("#carPessoaBox").classList.add("hidden");
}
function preencherPessoas(c, atual, aplicar) { // lista as pessoas de contacto da ficha; escolher uma preenche contacto e email
  const ps = pessoasDe(c), sel = $("#carPessoaSel");
  $("#carPessoaBox").classList.toggle("hidden", !ps.length);
  sel.innerHTML = ps.map((p, i) => `<option value="${i}">${esc(p.nome)}${p.funcao ? " – " + esc(p.funcao) : ""}</option>`).join("") + `<option value="-1">— Sem pessoa específica —</option>`;
  const k = ps.findIndex((p) => p.nome === atual);
  sel.value = String(k >= 0 ? k : (aplicar ? 0 : -1));
  if (aplicar) aplicarPessoa(c);
}
function aplicarPessoa(c) {
  const p = pessoasDe(c)[+$("#carPessoaSel").value];
  formCar.contacto.value = p ? p.nome : "";
  formCar.telefone.value = (p && p.contacto) || c.contacto || "";
  formCar.email.value = (p && p.email) || c.email || "";
  mostrarDestinos();
}
$("#carPessoaSel").addEventListener("change", () => { const c = clientes.find((x) => x.id === carCliId); if (c) aplicarPessoa(c); });
$("#carCliSel").addEventListener("change", () => {
  const v = $("#carCliSel").value;
  if (v === "__novo") { carCliId = null; CAMPOS_CLI_CAR.forEach((k) => formCar[k].value = ""); modoCliente("provisorio"); formCar.cliente.focus(); }
  else if (v) {
    const c = clientes.find((x) => x.id === v); if (!c) return;
    carCliId = c.id;
    formCar.cliente.value = c.nome; formCar.morada.value = c.morada || "";
    modoCliente("lista"); preencherPessoas(c, "", true);
    if (c.comercial_id) opcoesComerciais($("#carComercial"), c.comercial_id); // comercial do cliente
  } else { carCliId = null; CAMPOS_CLI_CAR.forEach((k) => formCar[k].value = ""); modoCliente(""); }
});
$("#btnCarConfirmaCli").onclick = async () => { // o cliente provisório só entra na lista se confirmar
  const f = formCar, nome = f.cliente.value.trim(), erro = (m) => { $("#carErro").textContent = m; };
  if (!nome) return erro("Indique o nome do cliente.");
  if (f.email.value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.value.trim())) return erro("O email do cliente não é válido.");
  if (clientes.some((c) => c.nome.trim().toLowerCase() === nome.toLowerCase())) return erro("Já existe um cliente com este nome na lista – escolha-o na lista.");
  $("#carErro").textContent = "";
  const pessoa = f.contacto.value.trim();
  const d = { nome, morada: f.morada.value.trim() || null, pessoa_contacto: pessoa || null,
    contactos: pessoa ? [{ nome: pessoa, funcao: "", contacto: f.telefone.value.trim(), email: f.email.value.trim() }] : [],
    contacto: f.telefone.value.trim() || null, email: f.email.value.trim() || null };
  const { data, error } = await db.from("clientes").insert(d).select().single();
  if (error) return erro(error.message);
  await carregarClientes();
  carCliId = data.id; preencherSelectClientes(); $("#carCliSel").value = data.id; modoCliente("lista");
  { const c = clientes.find((x) => x.id === data.id); if (c) preencherPessoas(c, pessoa, false); }
  toast("Cliente guardado na lista");
};

/* -- linhas do pedido -- */
const novaLinha = (am) => ({ amostra_id: am.id, referencia: am.referencia, descricao: am.descricao, composicao: am.composicao,
  cor: am.cores || "", obs: am.obs_cliente || "", preco: am.preco ?? null, preco_unidade: am.preco_unidade || "kg", cartazes: 1, metros: null });
function desenharLinhas() {
  $("#carErro").textContent = "";
  const linhas = [...carSel.entries()].sort((a, b) => porRef(a[1], b[1]));
  $("#carN").textContent = carSel.size;
  $("#carLinhas").innerHTML = linhas.length ? linhas.map(([k, l]) => `<tr>
      <td><b>${esc(l.referencia)}</b><small>${esc(l.descricao || "")}</small>
        <input type="text" class="in-obs" value="${esc(l.obs || "")}" data-lin="${k}" data-campo="obs" placeholder="observação no pedido (opcional)" aria-label="Observação ${esc(l.referencia)}"></td>
      <td data-rot="Cor"><input type="text" class="in-cor" value="${esc(l.cor || "")}" data-lin="${k}" data-campo="cor" placeholder="cor" aria-label="Cor ${esc(l.referencia)}"></td>
      <td data-rot="Cartazes"><input type="number" min="1" max="999" step="1" value="${l.cartazes}" data-lin="${k}" data-campo="cartazes" aria-label="Cartazes ${esc(l.referencia)}"></td>
      <td data-rot="Metros"><input type="number" min="0" step="any" value="${l.metros ?? ""}" placeholder="—" data-lin="${k}" data-campo="metros" aria-label="Metros ${esc(l.referencia)}"></td>
      <td><button type="button" class="btn ghost small" data-rem="${k}" title="Remover">✕</button></td></tr>`).join("")
    : `<tr><td colspan="5" class="vazio-linhas">Ainda sem linhas. Leia o QR de uma amostra ou pesquise acima.</td></tr>`;
}
function lerLinha(inp) {
  const l = carSel.get(inp.dataset.lin); if (!l) return;
  if (inp.dataset.campo === "cor") l.cor = inp.value.trim();
  else if (inp.dataset.campo === "obs") l.obs = inp.value.trim();
  else if (inp.dataset.campo === "cartazes") l.cartazes = Math.max(1, Math.min(999, parseInt(inp.value) || 1));
  else { const v = parseFloat(String(inp.value).replace(",", ".")); l.metros = isNaN(v) || v <= 0 ? null : v; }
}
$("#carLinhas").addEventListener("input", (ev) => { if (ev.target.dataset.lin) lerLinha(ev.target); });
$("#carLinhas").addEventListener("change", (ev) => {
  const i = ev.target; if (!i.dataset.lin) return;
  lerLinha(i); const l = carSel.get(i.dataset.lin);
  if (l && i.dataset.campo !== "cor" && i.dataset.campo !== "obs") i.value = i.dataset.campo === "cartazes" ? l.cartazes : (l.metros ?? "");
});
$("#carLinhas").addEventListener("click", (ev) => {
  const b = ev.target.closest("[data-rem]"); if (b) { carSel.delete(b.dataset.rem); desenharLinhas(); }
});
function adicionarAmostra(am) {
  if (carSel.has(am.id)) return false;
  carSel.set(am.id, novaLinha(am)); desenharLinhas(); return true;
}
function desenharPesquisa() {
  const q = $("#carPesq").value.trim().toLowerCase(), box = $("#carLista");
  box.classList.toggle("hidden", !q);
  if (!q) return;
  const lista = amostras.filter((a) => a.ativa && [a.referencia, a.descricao, a.acabamento].some((v) => (v || "").toLowerCase().includes(q))).sort(porRef).slice(0, 30);
  box.innerHTML = lista.length ? lista.map((a) => `<div class="sel-item ${carSel.has(a.id) ? "marcada" : ""}" data-add="${a.id}" style="cursor:pointer">
      <span><b>${esc(a.referencia)}</b> ${esc(a.descricao)} <small class="muted">${esc((a.acabamento || "").split("\n")[0])}</small></span><span>${carSel.has(a.id) ? "✓ já adicionada" : "+ adicionar"}</span></div>`).join("")
    : `<p class="muted" style="padding:.5rem">Nenhuma amostra com esta pesquisa.</p>`;
}
$("#carPesq").addEventListener("input", desenharPesquisa);
$("#carLista").addEventListener("click", (ev) => {
  const e = ev.target.closest("[data-add]"); if (!e) return;
  const am = amostras.find((x) => x.id === e.dataset.add);
  if (am && adicionarAmostra(am)) { $("#carPesq").value = ""; desenharPesquisa(); }
});
$("#btnCarScan").onclick = () => abrirScanner((id) => { // leitura contínua: cada QR acrescenta uma linha
  const am = amostras.find((x) => x.id === id);
  const msg = (t, ok) => { const e = $("#scanUltimo"); e.textContent = t; e.classList.toggle("aviso", !ok); e.classList.remove("flash"); void e.offsetWidth; e.classList.add("flash"); };
  if (!am || !am.ativa) { bip("aviso"); $("#scanErro").textContent = "Amostra não encontrada ou inativa."; return; }
  if (!adicionarAmostra(am)) { bip("aviso"); msg(`${am.referencia} já está no pedido.`, false); return; }
  bip("ok"); $("#scanErro").textContent = "";
  msg(`✓ Cartaz adicionado ao pedido: ${am.referencia} – ${am.descricao} (${carSel.size} no pedido)`, true);
}, true);

/* -- foto do cartão de visita (para preencher os dados mais tarde) -- */
const SEM_NOME = "Cliente por identificar";
let carFoto = null, carFotoMudou = false;
async function reduzirFoto(file) { // reduz a foto (máx. 1400 px, JPEG) para ficar leve na base de dados
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((ok, ko) => { img.onload = ok; img.onerror = () => ko(new Error("Não foi possível ler a imagem.")); img.src = url; });
    const k = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.72);
  } finally { URL.revokeObjectURL(url); }
}
function mostrarFoto() {
  $("#carFotoBox").classList.toggle("hidden", !carFoto);
  if (carFoto) $("#carFotoImg").src = carFoto;
  $("#btnCarFoto").textContent = carFoto ? "📇 Trocar foto do cartão" : "📇 Foto do cartão de visita";
}
$("#btnCarFoto").onclick = () => $("#carFotoInput").click();
$("#carFotoInput").addEventListener("change", async (ev) => {
  const f = ev.target.files[0]; ev.target.value = ""; if (!f) return;
  try { carFoto = await reduzirFoto(f); carFotoMudou = true; mostrarFoto(); $("#carErro").textContent = ""; }
  catch (e) { $("#carErro").textContent = e.message; }
});
$("#btnCarFotoRem").onclick = () => { carFoto = null; carFotoMudou = true; mostrarFoto(); };
$("#carFotoImg").onclick = () => { $("#fotoGrande").src = carFoto; $("#modalFoto").showModal(); };
$("#btnFecharFoto").onclick = () => $("#modalFoto").close();
async function carregarFotoPedido(id) { // a foto não vem na lista (é pesada): vai buscar-se ao abrir o pedido
  const { data } = await db.from("cartazes_pedidos").select("cartao_foto").eq("id", id).single();
  const foto = data && !Array.isArray(data) ? data.cartao_foto : Array.isArray(data) && data[0] ? data[0].cartao_foto : null;
  if (carAtual && carAtual.id === id && !carFotoMudou) { carFoto = foto || null; mostrarFoto(); }
}

/* -- abrir / guardar -- */
function abrirCar(p) {
  carAtual = p || null;
  formCar.reset(); $("#carErro").textContent = "";
  carFoto = null; carFotoMudou = false; mostrarFoto();
  opcoesComerciais($("#carComercial"), p ? p.comercial_id : null);
  carSel = new Map();
  (p ? p.cartazes_itens || [] : []).forEach((i) => carSel.set(i.amostra_id || "x" + i.id,
    { amostra_id: i.amostra_id, referencia: i.referencia, descricao: i.descricao, composicao: i.composicao,
      cor: i.cor ?? "", obs: i.obs ?? "", preco: i.preco ?? null, preco_unidade: i.preco_unidade || "m", cartazes: i.cartazes || 1, metros: i.metros ?? null }));
  carCliId = p ? p.cliente_id : null;
  preencherSelectClientes();
  if (p) {
    CAMPOS_CLI_CAR.forEach((k) => formCar[k].value = p[k] ?? "");
    if (p.cliente === SEM_NOME) formCar.cliente.value = ""; // cliente ainda por identificar (só há a foto do cartão)
    formCar.estado.value = p.estado; formCar.notas.value = p.notas ?? ""; formCar.obs_internas.value = p.obs_internas ?? "";
    if (p.cliente_id && clientes.some((c) => c.id === p.cliente_id)) {
      $("#carCliSel").value = p.cliente_id; modoCliente("lista");
      preencherPessoas(clientes.find((c) => c.id === p.cliente_id), p.contacto, false);
    }
    else { $("#carCliSel").value = "__novo"; carCliId = null; modoCliente("provisorio"); }
  } else { $("#carCliSel").value = ""; modoCliente(""); }
  $("#carPesq").value = ""; desenharPesquisa();
  $("#carTitulo").textContent = p ? "Pedido de cartazes – " + p.cliente : "Novo pedido de cartazes";
  $("#btnApagarCar").classList.toggle("hidden", !p);
  $("#carInfo").textContent = "";
  $("#carCopias").value = copiasPadrao(); mostrarDestinos();
  desenharLinhas();
  if (!$("#modalCar").open) $("#modalCar").showModal();
  if (p) carregarFotoPedido(p.id);
}
$("#btnFecharCar").onclick = () => $("#modalCar").close();

async function guardarCar(estado, exigeLinhas) {
  const f = formCar, erro = (m) => { $("#carErro").textContent = m; return null; };
  let nome = f.cliente.value.trim(); const email = f.email.value.trim();
  if (!nome && carFoto && !exigeLinhas) nome = SEM_NOME; // rascunho só com a foto do cartão: dados a preencher depois
  if (!nome) return erro(carFoto ? "Preencha os dados do cliente a partir do cartão de visita (foto guardada)." : "Escolha um cliente da lista ou registe um novo.");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return erro("O email do cliente não é válido.");
  if (exigeLinhas && !carSel.size) return erro("Adicione pelo menos uma amostra ao pedido.");
  $("#carErro").textContent = "";
  const dados = { cliente_id: carCliId, provisorio: !carCliId, cliente: nome, contacto: f.contacto.value.trim() || null,
    telefone: f.telefone.value.trim() || null, email: email || null, morada: f.morada.value.trim() || null,
    notas: f.notas.value.trim() || null, obs_internas: f.obs_internas.value.trim() || null, estado: estado || f.estado.value };
  dados.comercial_id = $("#carComercial").value || null; dados.comercial = comNome(dados.comercial_id) || null;
  if (carFotoMudou || !carAtual) dados.cartao_foto = carFoto; // só envia a foto quando é nova/alterada
  const q = carAtual ? db.from("cartazes_pedidos").update(dados).eq("id", carAtual.id).select().single()
                     : db.from("cartazes_pedidos").insert(dados).select().single();
  const { data, error } = await q;
  if (error) return erro(error.message);
  if (carAtual) { // substitui as linhas
    const e1 = (await db.from("cartazes_itens").delete().eq("pedido_id", data.id)).error;
    if (e1) return erro(e1.message);
  }
  if (carSel.size) {
    const itens = [...carSel.values()].map((s) => ({ pedido_id: data.id, amostra_id: s.amostra_id || null, referencia: s.referencia,
      descricao: s.descricao || null, composicao: s.composicao || null, cor: s.cor || null, obs: s.obs || null, preco: s.preco ?? null,
      preco_unidade: s.preco_unidade || null, cartazes: s.cartazes || 1, metros: s.metros }));
    const e2 = (await db.from("cartazes_itens").insert(itens)).error;
    if (e2) return erro(e2.message);
  }
  carAtual = data; carFotoMudou = false;
  await carregar();
  carAtual = pedidos.find((x) => x.id === data.id) || data;
  formCar.estado.value = carAtual.estado;
  return carAtual;
}
formCar.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  if (await guardarCar(null, false)) { toast("Rascunho guardado"); $("#modalCar").close(); }
});
$("#btnCarConfirmar").onclick = async () => {
  if (await guardarCar("a_preparar", true)) { toast("Pedido confirmado"); $("#modalCar").close(); }
};
async function apagarPedido(p) {
  if (!p || !confirm(`Eliminar o pedido de cartazes de ${p.cliente}?\n\nNão é possível desfazer.`)) return;
  const { error } = await db.from("cartazes_pedidos").delete().eq("id", p.id);
  if (error) return toast("Erro: " + error.message);
  if (carAtual && carAtual.id === p.id) { carAtual = null; $("#modalCar").close(); }
  toast("Pedido eliminado"); carregar();
}
$("#btnApagarCar").onclick = () => apagarPedido(carAtual);

/* -- PDF do pedido: gerado na própria app (sem bibliotecas externas), com fontes padrão Helvetica -- */
const linhasOrdenadas = () => [...carSel.values()].sort(porRef);
function novoPdf() {
  const W = 595.28, H = 841.89, paginas = [];
  const cx = document.createElement("canvas").getContext("2d");
  const WIN = { "–": 0x96, "—": 0x97, "€": 0x80, "•": 0x95, "“": 0x93, "”": 0x94, "‘": 0x91, "’": 0x92, "…": 0x85 };
  const lat = (s) => String(s).replace(/[\r\n\t]+/g, " ").replace(/[^\x20-\x7e\xa0-\xff]/g, (c) => (WIN[c] ? String.fromCharCode(WIN[c]) : "?"))
    .replace(/[\\()]/g, "\\$&");
  const cor = (c) => c.map((v) => (v / 255).toFixed(3)).join(" ");
  const ops = () => paginas[paginas.length - 1];
  const fnt = (neg, serif) => (serif ? "F3" : neg ? "F2" : "F1");
  let imagem = null; // JPEG (string Latin-1 com os bytes) usado no cabeçalho
  const api = {
    W, H,
    imagem(jpeg, w, h) { imagem = { jpeg, w, h }; },
    desenharImagem(x, y, w, h) { ops().push(`q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${(H - y - h).toFixed(2)} cm /Im1 Do Q`); },
    pagina() { paginas.push([]); },
    larg(t, sz, neg, serif) {
      cx.font = `${neg ? "bold " : ""}${sz}px ${serif ? '"Times New Roman", Times, serif' : "Arial, Helvetica, sans-serif"}`;
      return cx.measureText(String(t)).width;
    },
    quebrar(t, max, sz, neg) { // parte o texto em linhas que cabem em "max" (palavras muito longas são cortadas)
      const out = [];
      for (const par of String(t).split(/\n/)) {
        let linha = "";
        for (let pal of par.split(/\s+/).filter(Boolean)) {
          while (api.larg(pal, sz, neg) > max && pal.length > 1) { // palavra maior que a coluna
            let k = pal.length; while (k > 1 && api.larg(pal.slice(0, k), sz, neg) > max) k--;
            if (linha) { out.push(linha); linha = ""; }
            out.push(pal.slice(0, k)); pal = pal.slice(k);
          }
          const prova = linha ? linha + " " + pal : pal;
          if (api.larg(prova, sz, neg) <= max || !linha) linha = prova; else { out.push(linha); linha = pal; }
        }
        out.push(linha);
      }
      return out;
    },
    texto(x, y, t, { sz = 10, neg = false, serif = false, c = [31, 42, 68], dir = false } = {}) { // y = linha de base, medido a partir do topo
      const px = dir ? x - api.larg(t, sz, neg, serif) : x;
      ops().push(`BT /${fnt(neg, serif)} ${sz} Tf ${cor(c)} rg ${px.toFixed(2)} ${(H - y).toFixed(2)} Td (${lat(t)}) Tj ET`);
    },
    rect(x, y, w, h, c) { ops().push(`${cor(c)} rg ${x.toFixed(2)} ${(H - y - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`); },
    caixa(x, y, w, h, c, esp = 0.8) { ops().push(`${cor(c)} RG ${esp} w ${x.toFixed(2)} ${(H - y - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S`); },
    linha(x1, y1, x2, y2, c, esp = 0.6) { ops().push(`${cor(c)} RG ${esp} w ${x1.toFixed(2)} ${(H - y1).toFixed(2)} m ${x2.toFixed(2)} ${(H - y2).toFixed(2)} l S`); },
    n: () => paginas.length,
    ops_(i) { return paginas[i]; },
    ficheiro() { // todos os caracteres são Latin-1 (1 byte), por isso length = nº de bytes
      let out = "%PDF-1.4\n"; const off = [], n = paginas.length;
      const add = (k, s) => { off[k] = out.length; out += `${k} 0 obj\n${s}\nendobj\n`; };
      add(1, "<< /Type /Catalog /Pages 2 0 R >>");
      add(2, `<< /Type /Pages /Kids [${paginas.map((_, i) => `${7 + 2 * i} 0 R`).join(" ")}] /Count ${n} >>`);
      add(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
      add(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
      add(5, "<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold /Encoding /WinAnsiEncoding >>");
      if (imagem) add(6, `<< /Type /XObject /Subtype /Image /Width ${imagem.w} /Height ${imagem.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imagem.jpeg.length} >>\nstream\n${imagem.jpeg}\nendstream`);
      else add(6, "<< >>");
      paginas.forEach((o, i) => {
        const c = o.join("\n");
        add(6 + 2 * i + 1 + 1, `<< /Length ${c.length} >>\nstream\n${c}\nendstream`);
        add(7 + 2 * i, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> /XObject << /Im1 6 0 R >> >> /Contents ${8 + 2 * i} 0 R >>`);
      });
      const N = 7 + 2 * n, xr = out.length;
      out += `xref\n0 ${N}\n0000000000 65535 f \n`;
      for (let i = 1; i < N; i++) out += String(off[i]).padStart(10, "0") + " 00000 n \n";
      out += `trailer\n<< /Size ${N} /Root 1 0 R >>\nstartxref\n${xr}\n%%EOF`;
      return out;
    },
  };
  return api;
}
const pdfBase64 = (s) => btoa(s);
const pdfBlob = (s) => new Blob([Uint8Array.from(s, (c) => c.charCodeAt(0))], { type: "application/pdf" });

const EMPRESA = { nome: "INOVAMALHAS, LDA.", morada: "Rua de Santo André, 158 - 4710-596 Adaúfe, Braga", nif: "513 791 850", tel: "+351 253 607 850", email: "geral@inovamalhas.pt" };
// cliente do pedido: se estiver ligado à lista usa os dados da ficha de cliente; se for provisório, os que foram escritos no pedido
function dadosCliente(p) {
  const c = p.cliente_id ? clientes.find((x) => x.id === p.cliente_id) : null;
  return { nome: c ? c.nome : p.cliente, morada: c ? c.morada : p.morada, pessoa: p.contacto, tel: p.telefone, email: p.email }; // pessoa/contacto/email: os do pedido (pessoa escolhida)
}
const precoTxt = (l) => (l.preco === null || l.preco === undefined || l.preco === "" ? "—" : `${Number(l.preco).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €/${l.preco_unidade === "kg" ? "kg" : "m"}`);

// PDF institucional: cabeçalho de papel timbrado da empresa e azul do papel timbrado (#103E62) + cinzentos, sem vermelhos
function pdfPedido(p, linhas) {
  const pdf = novoPdf(), { W, H } = pdf, M = 36, CW = W - 2 * M;
  const BLUE = [16, 62, 98], NAVY = [31, 42, 68], CLARO = [233, 234, 237], ZEBRA = [244, 246, 249], BR = [255, 255, 255], CINZA = [107, 114, 128], CINZA2 = [75, 85, 99];
  const cli = dadosCliente(p);
  if (window.LOGO_PDF) pdf.imagem(atob(window.LOGO_PDF.b64), window.LOGO_PDF.w, window.LOGO_PDF.h);
  const lim = H - 56; // limite inferior do conteúdo (rodapé abaixo)
  // colunas: Referência, Artigo, Cor, Composição, Gramagem, Largura, Preço €/kg, Preço €/m, N.º Cartazes, Metros (o cabeçalho "Preço" cobre as duas colunas de preço)
  const larguras = [44, 72, 52, 96, 42, 38, 52, 46, 36, 45]; const xs = []; let acc = M; larguras.forEach((w) => { xs.push(acc); acc += w; });
  const PAD = 4, dir = [false, false, false, false, true, true, true, true, true, true];
  const colX = (i) => (dir[i] ? xs[i] + larguras[i] - PAD : xs[i] + PAD), colW = (i) => larguras[i] - 2 * PAD;
  let y = 0;
  const rotulos = ["Referência", "Artigo", "Cor", "Composição", "Gramagem", "Largura", null, null, "N.º Cartazes", "Metros"];
  const ajusta = (t, w, sz0) => { let sz = sz0; while (sz > 5.5 && t.split(" ").some((p) => pdf.larg(p, sz, true) > w)) sz -= 0.25; return sz; }; // encolhe o tipo de letra até a palavra caber
  const cabecalhoTabela = () => {
    pdf.rect(M, y, CW, 30, BLUE);
    rotulos.forEach((r, i) => { if (!r) return; const sz = ajusta(r, colW(i), 8.5); pdf.quebrar(r, colW(i), sz, true).forEach((t, k, arr) =>
      pdf.texto(colX(i), y + (arr.length > 1 ? 12 : 19) + k * 10, t, { sz, neg: true, c: BR, dir: dir[i] })); });
    pdf.texto(xs[6] + (larguras[6] + larguras[7]) / 2 - pdf.larg("Preço", 8.5, true) / 2, y + 19, "Preço", { sz: 8.5, neg: true, c: BR });
    y += 30;
  };
  const novaPagina = () => { // páginas seguintes: faixa fina azul com o nome da empresa
    pdf.pagina(); pdf.rect(0, 0, W, 30, BLUE);
    pdf.texto(M, 20, EMPRESA.nome, { sz: 11, neg: true, serif: true, c: BR }); pdf.texto(W - M, 20, "Pedido de cartazes", { sz: 9, c: CLARO, dir: true }); y = 56;
  };
  pdf.pagina();
  // ---- cabeçalho: papel timbrado da empresa (imagem a toda a largura) ----
  const lh = CW * window.LOGO_PDF.h / window.LOGO_PDF.w, HB = M + lh; // cabeçalho dentro das margens
  pdf.desenharImagem(M, M, CW, lh);
  pdf.rect(M, HB, CW, 3, BLUE);
  // ---- título ----
  y = HB + 40;
  pdf.texto(M, y, "Pedido de cartazes", { sz: 21, neg: true, serif: true, c: BLUE });
  pdf.texto(W - M, y, "Data: " + new Date(p.criado_em || Date.now()).toLocaleDateString("pt-PT"), { sz: 10.5, c: CINZA, dir: true });
  pdf.rect(M, y + 9, 44, 3, BLUE); y += 30;
  // ---- cliente: nome, morada, pessoa de contacto, contacto e email ----
  const campos = [["Pessoa de contacto", cli.pessoa], ["Contacto", cli.tel], ["Email", cli.email]].filter((c) => c[1]);
  const mor = cli.morada ? pdf.quebrar(cli.morada, CW - 40 - 56, 10, false) : [];
  const nLin = Math.ceil(campos.length / 2), hCli = 40 + (mor.length ? mor.length * 13 + 2 : 0) + nLin * 15 + 10;
  pdf.rect(M, y, CW, hCli, CLARO); pdf.rect(M, y, 5, hCli, BLUE);
  pdf.texto(M + 18, y + 27, cli.nome, { sz: 14.5, neg: true, serif: true, c: NAVY });
  let yy = y + 47;
  if (mor.length) { pdf.texto(M + 18, yy, "Morada:", { sz: 9.5, neg: true, c: BLUE }); mor.forEach((t, k) => pdf.texto(M + 18 + 56, yy + k * 13, t, { sz: 10, c: NAVY })); yy += mor.length * 13 + 2; }
  campos.forEach((c, i) => {
    const x = M + 18 + (i % 2) * (CW / 2 - 4), ly = yy + Math.floor(i / 2) * 15;
    pdf.texto(x, ly, c[0] + ":", { sz: 9.5, neg: true, c: BLUE });
    pdf.texto(x + pdf.larg(c[0] + ":", 9.5, true) + 5, ly, String(c[1]), { sz: 10, c: NAVY });
  });
  y += hCli + 24;
  // ---- tabela ----
  cabecalhoTabela();
  linhas.forEach((l, i) => {
    const art = [...pdf.quebrar(l.descricao || "", colW(1), 9, false).map((x) => [x, 9, NAVY]), ...(l.obs ? pdf.quebrar(l.obs, colW(1), 8, false).map((x) => [x, 8, CINZA2]) : [])];
    const one = (x, sz = 9, c = NAVY) => [[x, sz, c]];
    const dois = (txt, col) => { let sz = 9, ls = pdf.quebrar(txt || "—", colW(col), sz, false); while (ls.length > 2 && sz > 6.5) { sz -= 0.5; ls = pdf.quebrar(txt || "—", colW(col), sz, false); } return ls.map((x) => [x, sz, x === "—" ? CINZA : NAVY]); }; // no máximo 2 linhas: reduz a letra se for preciso
    const am = amostras.find((x) => x.id === l.amostra_id) || {}, f = am.gramagem && am.largura_cm ? am.gramagem * (am.largura_cm / 100) / 1000 : 0; // kg por metro
    const pv = l.preco === null || l.preco === undefined || l.preco === "" ? null : Number(l.preco), kg = pv === null ? null : l.preco_unidade === "kg" ? pv : f ? pv / f : null, pm = pv === null ? null : l.preco_unidade === "kg" ? (f ? pv * f : null) : pv;
    const eu = (v, un, col) => { const t = v === null ? "—" : Number(v).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €/" + un; return [[t, Math.min(9, ajusta(t, colW(col), 9)), NAVY]]; };
    const cel = [[[l.referencia, 9.5, NAVY]], art, dois(l.cor, 2),
      dois(l.composicao, 3),
      one(am.gramagem ? numPT(am.gramagem, 1) + " g/m²" : "—", Math.min(9, ajusta(am.gramagem ? numPT(am.gramagem, 1) + " g/m²" : "—", colW(4), 9))), one(am.largura_cm ? numPT(am.largura_cm, 1) + " cm" : "—"),
      eu(kg, "kg", 6), eu(pm, "m", 7), one(String(l.cartazes), 10), one(l.metros ? numPT(l.metros, 2) + " m" : "—", Math.min(9, ajusta(l.metros ? numPT(l.metros, 2) + " m" : "—", colW(9), 9)))];
    const h = Math.max(...cel.map((c) => c.length)) * 12 + 11;
    if (y + h > lim) { novaPagina(); cabecalhoTabela(); }
    if (i % 2 === 0) pdf.rect(M, y, CW, h, ZEBRA);
    cel.forEach((ls, ci) => ls.forEach(([tx, sz, c], k) => pdf.texto(colX(ci), y + 15 + k * 12, tx, { sz, neg: ci === 0 || ci === 8, dir: dir[ci], c: tx === "—" ? CINZA : c })));
    pdf.linha(M, y + h, M + CW, y + h, [209, 213, 219], 0.4);
    y += h;
  });
  const nCart = linhas.reduce((s, l) => s + l.cartazes, 0), nMet = linhas.reduce((s, l) => s + (l.metros || 0), 0);
  if (y + 30 > lim) novaPagina();
  pdf.rect(M, y, CW, 26, BLUE);
  pdf.texto(colX(0), y + 17, `Total · ${linhas.length} referência${linhas.length === 1 ? "" : "s"}`, { sz: 10.5, neg: true, c: BR });
  pdf.texto(colX(8), y + 17, String(nCart), { sz: 11, neg: true, c: BR, dir: true });
  pdf.texto(colX(9), y + 17, nMet ? numPT(nMet, 2) + " m" : "—", { sz: 11, neg: true, c: BR, dir: true });
  y += 26 + 18;
  // ---- nota (cinzento) ----
  if (y + 30 > lim) novaPagina();
  { const NOTAS = ["Preços gerais de tabela a confirmar após consulta", "Preços para quantidades acima de 300 metros", "Preço de amostras corresponde ao dobro do preço de tabela."], hN = 14 + NOTAS.length * 14;
    if (y + hN > lim) novaPagina();
    pdf.rect(M, y, CW, hN, [243, 244, 246]); pdf.rect(M, y, 5, hN, [156, 163, 175]);
    pdf.texto(M + 16, y + 19, "Nota:", { sz: 10.5, neg: true, c: CINZA2 });
    NOTAS.forEach((t, k) => pdf.texto(M + 16 + pdf.larg("Nota:", 10.5, true) + 6, y + 19 + k * 14, t, { sz: 10.5, c: CINZA2 }));
    y += hN + 16; }
  if (p.notas) {
    const nl = pdf.quebrar(p.notas, CW - 16, 10, false);
    if (y + 30 + nl.length * 13 > lim) novaPagina();
    pdf.texto(M, y, "Observações", { sz: 10, neg: true, c: BLUE }); y += 15;
    nl.forEach((t) => { pdf.texto(M + 8, y, t, { sz: 10, c: NAVY }); y += 13; });
  }
  // ---- rodapé em todas as páginas ----
  const total = pdf.n(), pt = (t, x, dirx) => { /* texto simples Helvetica 8 cinza */
    const px = dirx ? x - pdf.larg(t, 8) : x;
    return `BT /F1 8 Tf 0.420 0.447 0.502 rg ${px.toFixed(2)} 26 Td (${t.replace(/[^\x20-\x7e\xa0-\xff]/g, "?").replace(/[\\()]/g, "\\$&")}) Tj ET`;
  };
  for (let i = 0; i < total; i++) {
    const o = pdf.ops_(i);
    o.push(`0.063 0.243 0.384 RG 0.8 w ${M} 40 m ${W - M} 40 l S`);
    o.push(pt(`${EMPRESA.nome} · ${EMPRESA.morada} · ${EMPRESA.email}`, M, false));
    o.push(pt(`Página ${i + 1}/${total}`, W - M, true));
  }
  return pdf.ficheiro();
}
const nomePdf = (p) => "Pedido-cartazes-" + p.cliente.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") + "-" +
  new Date(p.criado_em || Date.now()).toISOString().slice(0, 10) + ".pdf";

$("#btnCarPdf").onclick = async () => {
  const p = await guardarCar(null, true); if (!p) return;
  const url = URL.createObjectURL(pdfBlob(pdfPedido(p, linhasOrdenadas())));
  const a = document.createElement("a"); a.href = url; a.download = nomePdf(p); document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  $("#carInfo").textContent = "PDF descarregado: " + nomePdf(p);
};

/* -- envio por email com o PDF em anexo (função do Supabase + Resend) -- */
const EMAIL_RE = /^[^\s@<>(),;]+@[^\s@<>(),;]+\.[^\s@<>(),;]+$/;
const COPIAS_KEY = "malhas_copias_email_v2";
const COPIAS_BASE = "geral@inovamalhas.pt, davide.rocha@inovamalhas.pt";
const copiasPadrao = () => {
  try { const v = localStorage.getItem(COPIAS_KEY); if (v !== null) return v; } catch { /* ignora */ }
  return COPIAS_BASE;
};
function destinosEmail() { // cliente (para), utilizador + cópias (cc)
  const cliente = formCar.email.value.trim().toLowerCase();
  const lista = $("#carCopias").value.split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
  const invalidos = lista.filter((e) => !EMAIL_RE.test(e));
  const copias = [...new Set(lista.filter((e) => EMAIL_RE.test(e) && e !== cliente && e !== userEmail.toLowerCase()))];
  return { cliente, copias, invalidos, eu: userEmail };
}
function mostrarDestinos() {
  const d = destinosEmail();
  $("#carDestinos").innerHTML = `Cliente: <b>${esc(d.cliente || "— (falta o email do cliente)")}</b><br>Equipa (recebe também as observações internas): <b>${esc([d.eu, ...d.copias].filter(Boolean).join(", ") || "—")}</b>`;
}
["input", "change"].forEach((ev) => { $("#carCopias").addEventListener(ev, mostrarDestinos); formCar.email.addEventListener(ev, mostrarDestinos); });
$("#carCliSel").addEventListener("change", mostrarDestinos);

async function erroFuncao(error) {
  try { const j = await error.context.json(); if (j && j.erro) return j.erro; } catch { /* sem corpo */ }
  const m = String(error.message || error);
  if (/Failed to send a request|404|not found/i.test(m)) return "A função de envio de email ainda não está instalada no Supabase (veja o README, passo “Ativar o envio de email”).";
  return m;
}
$("#btnCarEmail").onclick = async () => {
  const f = formCar, btn = $("#btnCarEmail"), erro = (m) => { $("#carErro").textContent = m; };
  const d = destinosEmail();
  if (!d.cliente) return erro("Indique o email do cliente para poder enviar o pedido.");
  if (d.invalidos.length) return erro("Email inválido nas cópias: " + d.invalidos.join(", "));
  if (!confirm(`Enviar o pedido de cartazes em PDF para:\n\n• ${d.cliente} (cliente)\n• ${[d.eu, ...d.copias].filter(Boolean).join("\n• ")} (equipa – com observações internas)`)) return;
  btn.disabled = true; btn.textContent = "A enviar…";
  try {
    const p = await guardarCar(null, true); if (!p) return;
    const linhas = linhasOrdenadas(), nCart = linhas.reduce((s, l) => s + l.cartazes, 0);
    const assunto = `Pedido de cartazes – ${p.cliente}`;
    const mensagem = "Exmos. Senhores,\n\nObrigado pela disponibilidade.\n\nSegue em anexo o pedido de cartazes.\n\nAssim que possível enviaremos o pedido.\n\nCom os melhores cumprimentos,\nDepartamento Comercial";
    const { data, error } = await db.functions.invoke("enviar-email-cartazes", {
      body: { pedido_id: p.id, copias: d.copias, obs_internas: p.obs_internas || "", comercial: p.comercial || "", assunto, mensagem, pdf_nome: nomePdf(p), pdf_base64: pdfBase64(pdfPedido(p, linhas)) },
    });
    if (error || !data || !data.ok) { erro((error ? await erroFuncao(error) : (data && data.erro) || "Falha no envio.") + " Pode usar “⬇ PDF” e enviar manualmente."); return; }
    try { localStorage.setItem(COPIAS_KEY, $("#carCopias").value.trim()); } catch { /* ignora */ }
    toast(data.aviso ? "Enviado ao cliente. Atenção: " + data.aviso : "Pedido enviado por email"); $("#modalCar").close(); await carregar();
  } finally { btn.disabled = false; btn.textContent = "✉ Enviar por email"; }
};

/* ---------- Cópia de segurança ---------- */
$("#btnBackup").onclick = () => $("#modalBackup").showModal();
$("#btnFecharBackup").onclick = () => $("#modalBackup").close();

function descarregar(nome, conteudo, tipo) {
  const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
  const a = document.createElement("a");
  a.href = url; a.download = nome; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const carimbo = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "").replace(/^(\d{8})(\d{4})$/, "$1_$2");

async function lerTudo() {
  const out = {};
  for (const t of ["comerciais", "clientes", "amostras", "amostra_movimentos", "cartazes_pedidos", "cartazes_itens", "encomendas", "artigos", "guias", "orcamentos", "orcamentos_artigos", "orcamentos_cores"]) {
    let todos = [], de = 0;
    for (;;) { // o Supabase devolve no máximo 1000 linhas por pedido
      const { data, error } = await db.from(t).select("*").order("id").range(de, de + 999);
      if (error) throw new Error(t + ": " + error.message);
      todos = todos.concat(data);
      if (data.length < 1000) break;
      de += 1000;
    }
    out[t] = todos;
  }
  return out;
}

$("#btnExportJson").onclick = async () => {
  try {
    const d = await lerTudo();
    descarregar(`malhas_copia_${carimbo()}.json`,
      JSON.stringify({ app: "malhas-acabadas", versao: 6, criado_em: new Date().toISOString(), ...d }, null, 1), "application/json");
    toast(`Cópia guardada: ${d.encomendas.length} encomendas, ${d.artigos.length} artigos, ${d.guias.length} guias, ${d.amostras.length} amostras`);
  } catch (e) { toast("Erro: " + e.message); }
};

$("#btnExportCsv").onclick = () => {
  const cab = ["N.º Encomenda", "Ref. Cliente", "Cliente", "Artigo", "Cor", "Amostra", "Composição", "Gramagem (g/m²)", "Largura (cm)", "Kg", "Estado", "Origem malha", "Malharia", "Tinturaria",
    "Estamparia", "Data pedida cliente", "Fim malha", "Envio tinturaria", "Receção tinturaria", "Receção estamparia", "Entrega", "Notas"];
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const linhas = [cab.map(q).join(";")];
  encomendas.forEach((e) => e.artigos.forEach((a) => linhas.push([
    e.numero, e.ref_cliente, e.cliente, a.descricao, a.cor, refAmostra(a), a.composicao, a.gramagem, a.largura_cm, a.quantidade_kg, NOMES[a.estado], a.origem_malha, a.malharia, a.tinturaria,
    a.estamparia, a.data_pedida_cliente, a.data_prev_fim_malha, a.data_prev_envio_tinturaria, a.data_prev_rececao_tinturaria,
    a.data_prev_rececao_estamparia, a.data_prev_entrega_cliente, a.notas].map(q).join(";"))));
  descarregar(`malhas_${carimbo()}.csv`, "﻿" + linhas.join("\r\n"), "text/csv;charset=utf-8");
};

// stock de amostras para Excel: uma linha por referência
$("#btnExportCsvAmo").onclick = () => {
  const cab = ["Referência", "Descrição", "Composição", "Gramagem (g/m²)", "Largura (cm)", "Ligamento", "Acabamento", "Cor", "Preço de tabela", "Preço mínimo",
    "Unidade", "Stock (m)", "Stock mínimo (m)", "Localização", "Fornecedor", "Ativa", "Observações internas", "Observações para o cliente"];
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const linhas = [cab.map(q).join(";")];
  [...amostras].sort(porRef).forEach((a) => linhas.push([a.referencia, a.descricao, a.composicao, a.gramagem, a.largura_cm, a.ligamento,
    a.acabamento, a.cores, a.preco, a.preco_minimo, "€/" + a.preco_unidade, stockDe(a), a.stock_minimo_m, a.localizacao, a.fornecedor, a.ativa ? "Sim" : "Não", a.notas, a.obs_cliente]
    .map(q).join(";")));
  descarregar(`amostras_stock_${carimbo()}.csv`, "﻿" + linhas.join("\r\n"), "text/csv;charset=utf-8");
};

$("#ficheiroRestaurar").addEventListener("change", async (ev) => {
  const f = ev.target.files[0]; ev.target.value = "";
  if (!f) return;
  let d;
  try { d = JSON.parse(await f.text()); } catch { return toast("Ficheiro inválido."); }
  if (!Array.isArray(d.encomendas) || !Array.isArray(d.artigos) || !Array.isArray(d.guias)) return toast("Este ficheiro não é uma cópia desta app.");
  d.amostras = Array.isArray(d.amostras) ? d.amostras : [];                       // cópias antigas não têm amostras
  d.amostra_movimentos = Array.isArray(d.amostra_movimentos) ? d.amostra_movimentos : [];
  d.clientes = Array.isArray(d.clientes) ? d.clientes : [];
  d.cartazes_pedidos = Array.isArray(d.cartazes_pedidos) ? d.cartazes_pedidos : [];
  d.cartazes_itens = Array.isArray(d.cartazes_itens) ? d.cartazes_itens : [];
  d.comerciais = Array.isArray(d.comerciais) ? d.comerciais : [];
  d.orcamentos = Array.isArray(d.orcamentos) ? d.orcamentos : [];
  d.orcamentos_artigos = Array.isArray(d.orcamentos_artigos) ? d.orcamentos_artigos : [];
  d.orcamentos_cores = Array.isArray(d.orcamentos_cores) ? d.orcamentos_cores : [];
  const subst = $("#restSubstituir").checked;
  const resumo = `${d.encomendas.length} encomendas, ${d.artigos.length} artigos, ${d.guias.length} guias e ${d.amostras.length} amostras`;
  if (!confirm(`Repor ${resumo}?` + (subst ? "\n\nATENÇÃO: tudo o que existe agora será apagado primeiro." : "\n\nRegistos com o mesmo ID serão substituídos pelos da cópia."))) return;
  const limpa = (r) => { const { criado_por, ...resto } = r; return resto; };
  try {
    if (subst) { // apagar encomendas apaga também artigos e guias (cascade)
      const { error } = await db.from("encomendas").delete().neq("id", "00000000-0000-0000-0000-000000000000");
      if (error) throw new Error("apagar: " + error.message);
      const e2 = (await db.from("amostras").delete().neq("id", "00000000-0000-0000-0000-000000000000")).error; // cascade: movimentos
      if (e2) throw new Error("apagar amostras: " + e2.message);
      const e4 = (await db.from("clientes").delete().neq("id", "00000000-0000-0000-0000-000000000000")).error;
      if (e4) throw new Error("apagar clientes: " + e4.message);
      const e3 = (await db.from("cartazes_pedidos").delete().neq("id", "00000000-0000-0000-0000-000000000000")).error; // cascade: itens
      if (e3) throw new Error("apagar cartazes: " + e3.message);
      const e5 = (await db.from("comerciais").delete().neq("id", "00000000-0000-0000-0000-000000000000")).error;
      if (e5) throw new Error("apagar comerciais: " + e5.message);
      const e6 = (await db.from("orcamentos").delete().neq("id", "00000000-0000-0000-0000-000000000000")).error; // cascade: artigos e cores
      if (e6) throw new Error("apagar orçamentos: " + e6.message);
    }
    // a ordem importa: as amostras têm de existir antes dos artigos que as referem
    for (const [t, rows] of [["comerciais", d.comerciais], ["clientes", d.clientes], ["amostras", d.amostras], ["amostra_movimentos", d.amostra_movimentos],
        ["cartazes_pedidos", d.cartazes_pedidos], ["cartazes_itens", d.cartazes_itens],
        ["encomendas", d.encomendas], ["artigos", d.artigos], ["guias", d.guias],
        ["orcamentos", d.orcamentos], ["orcamentos_artigos", d.orcamentos_artigos], ["orcamentos_cores", d.orcamentos_cores]]) {
      for (let i = 0; i < rows.length; i += 200) {
        const { error } = await db.from(t).upsert(rows.slice(i, i + 200).map(limpa), { onConflict: "id" });
        if (error) throw new Error(t + ": " + error.message);
      }
    }
    toast("Cópia reposta: " + resumo);
    $("#modalBackup").close();
    carregar();
  } catch (e) { toast("Erro ao repor: " + e.message); }
});

/* ====================================================================
   ORÇAMENTOS
   Fase 1: o comercial lança cliente, artigos e cores pedidas.
   Fase 2: o orçamentista define preço mínimo e máximo por artigo/cor;
           o comercial ajusta o preço final com o botão de deslocação (nunca abaixo do mínimo).
   Fase 3: aprovação dos dois, seleção do que enviar, PDF e email.
   ==================================================================== */
const TIPOS_COR = [["cru", "Cru"], ["meio_branco", "1/2 Branco"], ["branco_optico", "Branco Óptico"], ["claras", "Cores Claras"], ["medias", "Cores Médias"], ["escuras", "Cores Escuras"]];
const FIXAS = TIPOS_COR.map((t) => t[0]);
const NOME_TIPO = { ...Object.fromEntries(TIPOS_COR), branco: "Branco" }; // "Branco" só existe em orçamentos antigos
const ESTADOS_ORC = { rascunho: "Rascunho", submetido: "Em preços / aprovação", aprovado: "Aprovado", enviado: "Enviado" };
const ORC_SELECT = "*, orcamentos_artigos(*, orcamentos_cores(*))";
const ORC_COPIAS_KEY = "malhas_orc_copias_v1";
const ORC_COPIAS_BASE = "geral@inovamalhas.pt, joao.castro@inovamalhas.pt";
const PASSO_PRECO = 0.05;

let orcamentos = [];
let ED = null;          // orçamento em edição (cópia de trabalho)
let orcSujo = false;    // há alterações por guardar
let orcAmoSel = new Set();
let orcAvisoTabela = false;

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 3 | 8)).toString(16); }));
const nz = (v) => (v === "" || v === null || v === undefined || isNaN(Number(v)) ? null : Number(v));
const r2 = (v) => Math.round(Number(v) * 100) / 100;
const eurTxt = (v, un) => (v === null || v === undefined ? "—" : Number(v).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €/" + (un || "m"));
const porPos = (a, b) => (a.posicao || 0) - (b.posicao || 0) || String(a.criado_em || "").localeCompare(String(b.criado_em || ""));
const numOrc = (o) => `ORC-${new Date(o.criado_em || Date.now()).getFullYear()}/${o.seq ? String(o.seq).padStart(3, "0") : "novo"}`;
const nomeCor = (c) => (c.tipo === "especifica" ? "Cor especial" + (c.cor_nome ? ": " + c.cor_nome : "") : NOME_TIPO[c.tipo] || c.tipo)
  + (c.estampado ? " · Estampado" + (c.estampado_ref ? " " + c.estampado_ref : "") : "");
const corVazia = (tipo) => ({ id: uid(), tipo, cor_nome: "", estampado: false, estampado_ref: "", estampado_link: "", _links: [""], _lock: [false], acab_interno: "", obs_interna: "", obs_cliente: "", preco_min: null, preco_max: null, preco_final: null, incluir: false, gerencia_aprovado_por: null, gerencia_aprovado_em: null });
let orcSnap = ""; // o que, se mudar, anula as aprovações (não inclui a seleção do que se envia nem as obs. internas)
const snapOrc = (e) => JSON.stringify([e.cliente_id, e.cliente, e.contacto, e.telefone, e.email, e.morada, e.comercial_id, e.info_cliente,
  e.artigos.map((a) => [a.referencia, a.descricao, a.tipo_malha, a.composicao, a.gramagem, a.largura_cm, a.acabamento, a.obs, a.preco_unidade,
    a.cores.map((c) => [c.tipo, c.cor_nome, c.obs_cliente, !!c.estampado, c.estampado ? c.estampado_ref : "", c.estampado ? c.estampado_link : "", c.preco_min, c.preco_max, c.preco_final, c.gerencia_aprovado_em])])].map(function f(v) { return Array.isArray(v) ? v.map(f) : String(v ?? ""); }));
const aprovadoOrc = (o) => !!o.aprov_comercial_em && incluidasOrc(o).length > 0;
const linhasOrc = (o) => o.artigos.flatMap((a, i) => a.cores.map((c, j) => ({ a, c, i, j })));
const regC = (c) => !!c.gerencia_aprovado_em; // linha registada pela gerência
const incluidasOrc = (o) => linhasOrc(o).filter(({ c }) => c.incluir && c.preco_final !== null && c.preco_final !== undefined && regC(c));

function normOrc(o) { // aninhado do Supabase -> {…, artigos:[{…, cores:[…]}]}
  const artigos = (o.orcamentos_artigos || []).slice().sort(porPos).map((a) => {
    const { orcamentos_cores, ...resto } = a;
    return { ...resto, cores: (orcamentos_cores || []).slice().sort(porPos).map((c) => ({ ...c })) };
  });
  const { orcamentos_artigos, ...resto } = o;
  return { ...resto, artigos };
}
async function carregarOrcamentos() {
  const { data, error } = await db.from("orcamentos").select(ORC_SELECT).order("criado_em", { ascending: false });
  if (error) {
    orcamentos = [];
    if (!orcAvisoTabela) { orcAvisoTabela = true; toast("Orçamentos: " + error.message + " (já correu o migracao_v12.sql no Supabase?)"); }
    return;
  }
  orcamentos = data.map(normOrc);
}

/* ---------- lista ---------- */
const CAB_ORC = `<div class="lin-cab lin-orc"><span>N.º</span><span>Cliente</span><span>Comercial</span><span>Estado</span><span>Artigos / cores</span><span>Data</span><span>Email</span><span></span></div>`;
function cartaoOrc(o) {
  const L = linhasOrc(o);
  return `<div class="lin lin-orc est-${o.estado}" data-orc="${o.id}">
    <span class="c-num"><b class="orc-num">${esc(numOrc(o))}</b></span>
    <span class="c-cli"><b>${esc(o.cliente)}</b>${o.cliente_id ? "" : ' <span class="badge prov">Provisório</span>'}</span><span data-l="💼">${esc(o.comercial || "—")}</span>
    <span><span class="situ orc-${o.estado}">${esc(ESTADOS_ORC[o.estado])}</span></span>
    <span data-l="Artigos">${o.artigos.length} / ${L.length}</span><span data-l="Data">${new Date(o.criado_em).toLocaleDateString("pt-PT")}</span>
    <span>${o.email_enviado_em ? `<span class="env-ok">✉ ${new Date(o.email_enviado_em).toLocaleDateString("pt-PT")}</span>` : "—"}</span>
    <span><button type="button" class="btn-lixo" data-del-orc="${o.id}" title="Eliminar orçamento" aria-label="Eliminar orçamento de ${esc(o.cliente)}">🗑</button></span></div>`;
}
function desenharOrcamentos() {
  { const por = orcamentos.filter((o) => o.estado !== "enviado").length; $("#nOrc").textContent = por ? `(${por})` : ""; } // só os por resolver
  opcoesFiltroCom($("#filtroComOrc"), new Set(orcamentos.map((o) => o.comercial_id).filter(Boolean)));
  const q = $("#pesqOrc").value.trim().toLowerCase(), est = $("#filtroOrc").value, fCom = $("#filtroComOrc").value;
  const lista = orcamentos.filter((o) => {
    if (est && o.estado !== est) return false;
    if (!passaCom(fCom, o.comercial_id)) return false;
    if (!q) return true;
    return [o.cliente, numOrc(o), o.comercial, ...o.artigos.flatMap((a) => [a.referencia, a.descricao])].some((v) => String(v || "").toLowerCase().includes(q));
  });
  $("#listaOrc").innerHTML = lista.length ? CAB_ORC + lista.map(cartaoOrc).join("")
    : `<div class="vazio">${orcamentos.length ? "Nenhum orçamento com estes filtros." : "Ainda não há orçamentos. Toque em “+ Novo orçamento”."}</div>`;
}
$("#pesqOrc").addEventListener("input", desenharOrcamentos);
$("#filtroOrc").addEventListener("change", desenharOrcamentos);
$("#filtroComOrc").addEventListener("change", desenharOrcamentos);
$("#btnClientes3").onclick = () => $("#btnClientes2").click();
$("#btnComerciais3").onclick = () => $("#btnComerciais").click();
$("#listaOrc").addEventListener("click", (ev) => {
  const d = ev.target.closest("[data-del-orc]");
  if (d) { ev.stopPropagation(); return apagarOrc(orcamentos.find((x) => x.id === d.dataset.delOrc)); }
  const c = ev.target.closest("[data-orc]");
  if (c) abrirOrc(orcamentos.find((x) => x.id === c.dataset.orc));
});
async function apagarOrc(o) {
  if (!o || !confirm(`Eliminar o orçamento ${numOrc(o)} de ${o.cliente}?\n\nNão é possível desfazer.`)) return;
  const { error } = await db.from("orcamentos").delete().eq("id", o.id);
  if (error) return toast("Erro: " + error.message);
  toast("Orçamento eliminado");
  if ($("#modalOrc").open) $("#modalOrc").close();
  await carregar();
}

/* ---------- abrir / estado de trabalho ---------- */
const artigoVazio = (am) => ({ id: uid(), amostra_id: am ? am.id : null, referencia: am ? am.referencia : "", descricao: am ? am.descricao : "",
  tipo_malha: (am && am.ligamento) || "", composicao: (am && am.composicao) || "", gramagem: am && am.gramagem !== undefined ? am.gramagem : null,
  largura_cm: am && am.largura_cm !== undefined ? am.largura_cm : null, acabamento: (am && am.acabamento) || "",
  obs: (am && am.obs_cliente) || "", preco_unidade: "kg", cores: [] });
function prepararED(o) {
  ED = JSON.parse(JSON.stringify(o)); ED.artigos.forEach((x) => { x.preco_unidade = "kg"; x.cores.forEach((c) => { c.estampado = !!c.estampado; c.estampado_ref = c.estampado_ref || ""; c.estampado_link = c.estampado_link || ""; c._links = String(c.estampado_link).split(/\s*\n\s*/).filter(Boolean); if (!c._links.length) c._links = [""]; c._lock = c._links.map(Boolean); c.obs_interna = [c.acab_interno, c.obs_interna].filter(Boolean).join(" · "); c.acab_interno = ""; }); });
  orcSnap = snapOrc(ED);
  ED.origArt = new Set(ED.artigos.map((a) => a.id));
  ED.origCor = new Set(ED.artigos.flatMap((a) => a.cores.map((c) => c.id)));
}
async function abrirOrc(o) {
  if (o) { // vai buscar a versão mais recente (outra pessoa pode ter definido preços entretanto)
    const { data, error } = await db.from("orcamentos").select(ORC_SELECT).eq("id", o.id).single();
    if (!error && data) { o = normOrc(data); const i = orcamentos.findIndex((x) => x.id === o.id); if (i >= 0) orcamentos[i] = o; }
    prepararED(o);
  } else {
    prepararED({ id: uid(), novo: true, cliente_id: null, provisorio: false, cliente: "", morada: "", contacto: "", telefone: "", email: "", comercial_id: null, comercial: "",
      estado: "rascunho", obs_internas: "", info_cliente: "", artigos: [], criado_em: new Date().toISOString() });
    ED.novo = true;
  }
  const f = $("#formOrc"); f.reset(); $("#orcErro").textContent = ""; $("#orcInfo").textContent = "";
  ["cliente", "contacto", "telefone", "email", "morada", "obs_internas", "info_cliente"].forEach((k) => { f[k].value = ED[k] ?? ""; });
  opcoesComerciais($("#orcComercial"), ED.comercial_id);
  preencherSelectCliOrc();
  const c = ED.cliente_id ? clientes.find((x) => x.id === ED.cliente_id) : null;
  if (c) { $("#orcCliSel").value = c.id; modoClienteOrc("lista"); preencherPessoasOrc(c, ED.contacto, false); }
  else if (ED.cliente) { $("#orcCliSel").value = "__novo"; modoClienteOrc("provisorio"); }
  else modoClienteOrc("");
  $("#orcCopias").value = (() => { try { const v = localStorage.getItem(ORC_COPIAS_KEY); if (v !== null) return v; } catch { /* ignora */ } return ORC_COPIAS_BASE; })();
  orcSujo = false;
  desenharOrcTudo();
  if (!$("#modalOrc").open) $("#modalOrc").showModal();
}
function desenharOrcTudo() {
  $("#orcTitulo").textContent = ED.novo ? "Novo orçamento" : `Orçamento ${numOrc(ED)}`;
  desenharOrcEstado(); desenharOrcArtigos(); desenharOrcEnvio(); mostrarDestinosOrc();
}
function desenharOrcEstado() {
  const msgs = {
    rascunho: "Rascunho – o comercial preenche o pedido. Quando terminar, toque em “▶ Submeter para preços”.",
    submetido: "Submetido – a gerência define o mínimo e o máximo de cada cor e regista a linha (✔ Registar); o comercial ajusta o preço e, no fim, aprova.",
    aprovado: "Aprovado pelo comercial, com as linhas registadas pela gerência – pronto a enviar (quadro 2).",
    enviado: "Enviado" + (ED.email_enviado_em ? " em " + new Date(ED.email_enviado_em).toLocaleString("pt-PT") : "") + ". Qualquer alteração anula as aprovações.",
  };
  const e = $("#orcEstadoBox"); e.className = "orc-estado est-" + ED.estado; e.innerHTML = `<span class="badge orc-${ED.estado}">${ESTADOS_ORC[ED.estado]}</span> ${esc(msgs[ED.estado])}`;
}

/* ---------- cliente: da lista, ou novo (provisório até confirmar) ---------- */
const CAMPOS_ORC_CLI = ["cliente", "contacto", "telefone", "email", "morada"];
function preencherSelectCliOrc() {
  const sel = $("#orcCliSel");
  sel.innerHTML = `<option value="">— escolher cliente da lista —</option><option value="__novo">➕ Novo cliente (dados novos)</option>` +
    clientes.filter((c) => c.ativo || c.id === ED.cliente_id).sort((a, b) => a.nome.localeCompare(b.nome, "pt")).map((c) => `<option value="${c.id}">${esc(c.nome)}</option>`).join("");
}
function modoClienteOrc(modo) {
  const ed = modo === "provisorio", f = $("#formOrc");
  CAMPOS_ORC_CLI.forEach((k) => { f[k].readOnly = !ed; });
  $("#orcProvBox").classList.toggle("hidden", !ed);
  $("#orcProv").classList.toggle("hidden", !ed);
  if (modo !== "lista") $("#orcPessoaBox").classList.add("hidden");
}
function preencherPessoasOrc(c, atual, aplicar) {
  const ps = pessoasDe(c), sel = $("#orcPessoaSel");
  $("#orcPessoaBox").classList.toggle("hidden", !ps.length);
  sel.innerHTML = ps.map((p, i) => `<option value="${i}">${esc(p.nome)}${p.funcao ? " – " + esc(p.funcao) : ""}</option>`).join("") + `<option value="-1">— Sem pessoa específica —</option>`;
  const k = ps.findIndex((p) => p.nome === atual);
  sel.value = String(k >= 0 ? k : (aplicar ? 0 : -1));
  if (aplicar) aplicarPessoaOrc(c);
}
function aplicarPessoaOrc(c) {
  const f = $("#formOrc"), p = pessoasDe(c)[+$("#orcPessoaSel").value];
  f.contacto.value = p ? p.nome : ""; f.telefone.value = (p && p.contacto) || c.contacto || ""; f.email.value = (p && p.email) || c.email || "";
  mostrarDestinosOrc();
}
$("#orcPessoaSel").addEventListener("change", () => { const c = clientes.find((x) => x.id === ED.cliente_id); if (c) aplicarPessoaOrc(c); });
$("#orcCliSel").addEventListener("change", () => {
  const v = $("#orcCliSel").value, f = $("#formOrc");
  if (v === "__novo") { ED.cliente_id = null; ED.provisorio = true; CAMPOS_ORC_CLI.forEach((k) => f[k].value = ""); modoClienteOrc("provisorio"); f.cliente.focus(); }
  else if (v) {
    const c = clientes.find((x) => x.id === v); if (!c) return;
    ED.cliente_id = c.id; ED.provisorio = false; f.cliente.value = c.nome; f.morada.value = c.morada || "";
    modoClienteOrc("lista"); preencherPessoasOrc(c, "", true);
    if (c.comercial_id) opcoesComerciais($("#orcComercial"), c.comercial_id);
  } else { ED.cliente_id = null; ED.provisorio = false; CAMPOS_ORC_CLI.forEach((k) => f[k].value = ""); modoClienteOrc(""); }
});
$("#btnOrcConfirmaCli").onclick = async () => { // o cliente novo só entra na lista de clientes se confirmar
  const f = $("#formOrc"), nome = f.cliente.value.trim(), erro = (m) => { $("#orcErro").textContent = m; };
  if (!nome) return erro("Indique o nome do cliente.");
  if (f.email.value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.value.trim())) return erro("O email do cliente não é válido.");
  if (clientes.some((c) => c.nome.trim().toLowerCase() === nome.toLowerCase())) return erro("Já existe um cliente com este nome na lista – escolha-o na lista.");
  $("#orcErro").textContent = "";
  const pessoa = f.contacto.value.trim();
  const d = { nome, morada: f.morada.value.trim() || null, pessoa_contacto: pessoa || null,
    contactos: pessoa ? [{ nome: pessoa, funcao: "", contacto: f.telefone.value.trim(), email: f.email.value.trim() }] : [],
    contacto: f.telefone.value.trim() || null, email: f.email.value.trim() || null, comercial_id: $("#orcComercial").value || null };
  const { data, error } = await db.from("clientes").insert(d).select().single();
  if (error) return erro(error.message);
  await carregarClientes();
  ED.cliente_id = data.id; ED.provisorio = false; preencherSelectCliOrc(); $("#orcCliSel").value = data.id; modoClienteOrc("lista");
  { const c = clientes.find((x) => x.id === data.id); if (c) preencherPessoasOrc(c, pessoa, false); }
  orcSujo = true; toast("Cliente guardado na lista");
};

/* ---------- fase 1: artigos e cores pedidas ---------- */
const ordenarCores = (a) => { a.cores.sort((x, y) => (x.tipo === "especifica" ? 99 : FIXAS.indexOf(x.tipo)) - (y.tipo === "especifica" ? 99 : FIXAS.indexOf(y.tipo))); };
const temPrecos = (c) => c.preco_min !== null && c.preco_min !== undefined || c.preco_max !== null && c.preco_max !== undefined || c.preco_final !== null && c.preco_final !== undefined;
const kgParaM = (a, kg) => { // €/kg → €/m: preço/kg × (gramagem g/m² × largura m ÷ 1000)
  const g = nz(a.gramagem), l = nz(a.largura_cm);
  return kg === null || kg === undefined || !g || !l ? null : kg * g * (l / 100) / 1000;
};
const mTxt = (a, kg) => { const m = kgParaM(a, kg); return m === null ? "—" : m.toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €/m"; };
const topoSlider = (c) => Math.max(Math.ceil((c.preco_max ?? c.preco_min ?? 0) * 1.2 * 20) / 20, c.preco_final ?? 0, r2((c.preco_min ?? 0) + 0.5)); // limite da barra: máx.+20 % (o campo ao lado permite ir além)
// margem de lucro: mínimo = 10 %, máximo = 20 %; entre os dois (e acima do máximo) varia proporcionalmente
const MARG_MIN = 10, MARG_MAX = 20;
function margemOrc(c, v) {
  const mn = c.preco_min, mx = c.preco_max; if (mn === null || mn === undefined || mx === null || mx === undefined || v === null || v === undefined) return null;
  return mx > mn ? MARG_MIN + (MARG_MAX - MARG_MIN) * (v - mn) / (mx - mn) : MARG_MIN;
}
const margemPos = (c, v) => { const mn = c.preco_min, tp = topoSlider(c), p = tp > mn ? Math.min(1, Math.max(0, (v - mn) / (tp - mn))) : 0; return `calc(${(p * 100).toFixed(2)}% + ${((0.5 - p) * 16).toFixed(2)}px)`; };
const margemTxt = (c, v) => { const m = margemOrc(c, v); return m === null ? "—" : "Margem " + m.toFixed(1).replace(".", ",") + " %"; };
function ajusteHtml(a, c) {
  if (!regC(c)) return `<div class="orc-ajuste off"><span class="muted">O comercial define o preço depois de a gerência registar o mínimo e o máximo.</span></div>`;
  const min = c.preco_min, topo = topoSlider(c), v = c.preco_final ?? c.preco_max ?? min;
  const acima = c.preco_max !== null && c.preco_max !== undefined && v > c.preco_max + 1e-9;
  return `<div class="orc-ajuste ${acima ? "acima" : "ok"}">
    <span class="orc-rot">Comercial</span>
    <button type="button" class="btn small" data-passo="-1" aria-label="Diminuir preço">−</button>
    <div class="orc-sl"><span class="orc-bolha" style="left:${margemPos(c, v)}">${margemTxt(c, v).replace("Margem ", "")}</span><input type="range" min="${min}" max="${topo}" step="${PASSO_PRECO}" value="${v}" data-slider aria-label="Preço do comercial (barra)"></div>
    <button type="button" class="btn small" data-passo="1" aria-label="Aumentar preço">+</button>
    <label class="orc-num">Preço (€/kg) <input type="number" step="0.01" min="${min}" value="${v}" data-pf inputmode="decimal" aria-label="Preço do comercial (€/kg)"></label>
    <label class="orc-num ro">≈ €/m <input readonly tabindex="-1" data-m="preco_final" value="${esc(mTxt(a, v))}"></label>
    <b class="orc-val">${eurTxt(v, "kg")}</b><b class="orc-marg" title="Margem de lucro: mínimo = ${MARG_MIN} %, máximo = ${MARG_MAX} %">${margemTxt(c, v)}</b></div>`;
}
function atualizarM(row, a, c) { row.querySelectorAll("[data-m]").forEach((i) => { i.value = mTxt(a, c[i.dataset.m]); }); }
function atualizarAjuste(row, a, c, origem) { // atualiza no local (sem recriar o slider durante o arrasto/escrita)
  const aj = row.querySelector(".orc-ajuste"); if (!aj || aj.classList.contains("off")) { atualizarM(row, a, c); return; }
  const v = c.preco_final, acima = c.preco_max !== null && c.preco_max !== undefined && v > c.preco_max + 1e-9;
  aj.classList.remove("ok", "acima"); aj.classList.add(acima ? "acima" : "ok");
  const sl = aj.querySelector("[data-slider]"), nf = aj.querySelector("[data-pf]");
  sl.min = c.preco_min; sl.max = topoSlider(c); if (origem !== "slider") sl.value = v; if (origem !== "campo") nf.value = v;
  aj.querySelector(".orc-val").textContent = eurTxt(v, "kg"); aj.querySelector(".orc-marg").textContent = margemTxt(c, v); { const b = aj.querySelector(".orc-bolha"); b.textContent = margemTxt(c, v).replace("Margem ", ""); b.style.left = margemPos(c, v); }
  atualizarM(row, a, c);
}
const linhaCorHtml = (a, c, num) => { const reg = regC(c); return `<div class="orc-cor-l ${reg ? "reg" : ""}" data-c="${c.id}">
  <div class="orc-cor-t"><b class="orc-cor-num">${num}</b> ${c.tipo === "especifica" ? `<b class="orc-cor-n">Cor especial:</b> <input data-esp="${c.id}" value="${esc(c.cor_nome || "")}" placeholder="Nome da cor especial (ex.: Azul Marinho 19-4024)" aria-label="Nome da cor especial">` : `<b class="orc-cor-n">${esc(NOME_TIPO[c.tipo])}</b>`}
    <label class="chk"><input type="checkbox" data-ce="estampado" ${c.estampado ? "checked" : ""}> Estampado</label>
    <button type="button" class="btn small" data-dup-cor="${c.id}" title="Acrescentar outra linha desta cor (ex.: com ou sem estampado)">⧉ + mesma cor</button>
    <button type="button" class="btn-lixo" data-rm-cor="${c.id}" title="Remover esta linha" aria-label="Remover linha">🗑</button></div>
  ${c.estampado ? `<div class="orc-est"><label class="orc-ref">Referência do estampado <input data-ce="estampado_ref" value="${esc(c.estampado_ref)}" placeholder="ex.: EST-123"></label>
    <div class="orc-links"><b>Imagens do estampado (links do OneDrive)</b>
      ${(c._links || [""]).map((l, k) => (c._lock || [])[k] ? `<div class="orc-lk bloq"><input value="${esc(l)}" readonly aria-label="Link ${k + 1} (bloqueado)">
        <button type="button" class="btn small" data-lk-ver="${k}" title="Abrir a imagem noutro separador">👁 Ver</button>
        <button type="button" class="btn small" data-lk-edit="${k}">✎ Editar</button></div>` : `<div class="orc-lk"><input data-lk="${k}" type="url" value="${esc(l)}" placeholder="https://…" aria-label="Link ${k + 1}">
        <button type="button" class="btn small" data-lk-ver="${k}" title="Abrir a imagem noutro separador">👁 Ver</button>
        <button type="button" class="btn-lixo" data-lk-rm="${k}" title="Remover este link" aria-label="Remover link">🗑</button></div>`).join("")}
      <div class="orc-lk-b"><button type="button" class="btn small" data-lk-add>＋ Outro link</button><button type="button" class="btn small primary" data-lk-save>💾 Guardar</button></div></div></div>` : ""}
  <div class="orc-cli"><label><span class="orc-pub" title="Sai no orçamento / PDF para o cliente">📄 Observações <small class="muted">(saem no orçamento para o cliente)</small></span>
    <textarea data-ce="obs_cliente" rows="2" placeholder="ex.: Mínimo 300 m por cor · Prazo de entrega 3 semanas">${esc(c.obs_cliente || "")}</textarea></label></div>
  <div class="orc-int"><label><span class="orc-lock" title="Só aparece no orçamento interno (email para nós), nunca no do cliente">🔒 Observações / Acabamento <small class="muted">(só internas)</small></span>
    <textarea data-ce="obs_interna" rows="2" placeholder="só para nós">${esc(c.obs_interna || "")}</textarea></label></div>
  <div class="orc-pb">
    <div class="orc-pb-g">
      <span class="orc-rot">Gerência (€/kg)</span>
      <label class="orc-num">Mínimo <input type="number" step="0.01" min="0" data-p="preco_min" value="${c.preco_min ?? ""}" inputmode="decimal" ${reg ? "disabled" : ""}></label>
      <label class="orc-num ro">≈ €/m <input readonly tabindex="-1" data-m="preco_min" value="${esc(mTxt(a, c.preco_min))}"></label>
      <label class="orc-num">Máximo <input type="number" step="0.01" min="0" data-p="preco_max" value="${c.preco_max ?? ""}" inputmode="decimal" ${reg ? "disabled" : ""}></label>
      <label class="orc-num ro">≈ €/m <input readonly tabindex="-1" data-m="preco_max" value="${esc(mTxt(a, c.preco_max))}"></label>
      ${reg ? `<button type="button" class="btn small" data-edit-reg="${c.id}">✎ Editar</button><small class="orc-reg-ok">✔ Registado${c.gerencia_aprovado_por ? " por " + esc(c.gerencia_aprovado_por) : ""}</small>`
        : `<button type="button" class="btn small primary" data-reg="${c.id}">✔ Registar</button>`}
    </div>
    ${ajusteHtml(a, c)}
  </div>
</div>`; };
function desenharOrcArtigos() {
  $("#orcArtigos").innerHTML = ED.artigos.length ? ED.artigos.map((a, i) => {
    const tem = (t) => a.cores.some((c) => c.tipo === t), esp = a.cores.filter((c) => c.tipo === "especifica");
    return `<div class="orc-art" data-i="${i}">
      <div class="orc-art-h"><span><b>${i + 1}.</b> <span class="orc-art-t">${esc(a.descricao || "Novo artigo")}</span>${a.amostra_id ? ' <small class="muted">(da amostra)</small>' : ""}</span>
        <button type="button" class="btn-lixo" data-rm-art="${i}" title="Remover artigo" aria-label="Remover artigo ${i + 1}">🗑</button></div>
      <div class="grid">
        <label>Referência <input data-k="referencia" value="${esc(a.referencia)}"></label>
        <label>Artigo / descrição * <input data-k="descricao" value="${esc(a.descricao)}"></label>
        <label>Tipo de malha <input data-k="tipo_malha" value="${esc(a.tipo_malha)}" placeholder="jersey, interlock, felpa…"></label>
        <label>Composição <input data-k="composicao" value="${esc(a.composicao)}"></label>
        <label>Gramagem (g/m²) <input data-k="gramagem" type="number" step="any" min="0" value="${a.gramagem ?? ""}"></label>
        <label>Largura (cm) <input data-k="largura_cm" type="number" step="any" min="0" value="${a.largura_cm ?? ""}"></label>
      </div>
      <label>Observações <small class="muted">(aparecem no orçamento)</small> <textarea data-k="obs" rows="2">${esc(a.obs)}</textarea></label>
      <div class="orc-cores"><b>Cores pedidas e preços</b>
        <div class="orc-chks">${TIPOS_COR.map(([t, n]) => `<label class="chk orc-chk ${tem(t) ? "on" : ""}"><input type="checkbox" data-cor="${t}" ${tem(t) ? "checked" : ""}> ${esc(n)}</label>`).join("")}
          <label class="chk orc-chk ${esp.length ? "on" : ""}"><input type="checkbox" data-cor="especifica" ${esp.length ? "checked" : ""}> Cores Especiais</label></div>
        ${a.cores.length ? `<div class="orc-cor-ls">${a.cores.map((c, j) => linhaCorHtml(a, c, `${i + 1}.${j + 1}`)).join("")}</div>` : ""}
        ${esp.length ? `<button type="button" class="btn small" data-add-esp="${i}">+ outra cor especial</button>` : ""}
      </div>
    </div>`;
  }).join("") : `<div class="vazio">Ainda não há artigos. Adicione a partir de uma amostra ou crie um novo.</div>`;
}
function refrescarOrc23() { desenharOrcEnvio(); }
$("#orcArtigos").addEventListener("input", (ev) => {
  const el = ev.target, card = el.closest(".orc-art"); if (!card) return;
  const a = ED.artigos[+card.dataset.i];
  if (el.dataset.k) {
    const k = el.dataset.k;
    a[k] = el.type === "checkbox" ? el.checked : el.type === "number" ? nz(el.value) : el.value;
    if (k === "descricao") card.querySelector(".orc-art-t").textContent = el.value || "Novo artigo";
    if (k === "gramagem" || k === "largura_cm") card.querySelectorAll(".orc-cor-l").forEach((row) => { const c = a.cores.find((x) => x.id === row.dataset.c); if (c) atualizarM(row, a, c); });
  } else if (el.dataset.p || el.matches("[data-slider], [data-pf]")) {
    const row = el.closest(".orc-cor-l"), c = a.cores.find((x) => x.id === row.dataset.c); if (!c) return;
    if (el.dataset.p) { c[el.dataset.p] = nz(el.value); atualizarM(row, a, c); }
    else if (el.matches("[data-slider]")) { c.preco_final = r2(Math.max(parseFloat(el.value), c.preco_min)); atualizarAjuste(row, a, c, "slider"); setTimeout(desenharOrcEnvio, 0); }
    else { const v = nz(el.value); if (v !== null && v >= c.preco_min) { c.preco_final = r2(v); atualizarAjuste(row, a, c, "campo"); setTimeout(desenharOrcEnvio, 0); } } // acima da barra: a barra acompanha o valor
  } else if (el.dataset.lk !== undefined) {
    const c = a.cores.find((x) => x.id === el.closest(".orc-cor-l").dataset.c); if (!c) return;
    c._links[+el.dataset.lk] = el.value.trim(); c.estampado_link = c._links.filter(Boolean).join("\n");
  } else if (el.dataset.ce) { const c = a.cores.find((x) => x.id === el.closest(".orc-cor-l").dataset.c); if (c) c[el.dataset.ce] = el.type === "checkbox" ? el.checked : el.value;
  } else if (el.dataset.esp) { const c = a.cores.find((x) => x.id === el.dataset.esp); if (c) c.cor_nome = el.value; }
});
$("#orcArtigos").addEventListener("change", (ev) => {
  const el = ev.target, card = el.closest(".orc-art"); if (!card) return;
  const a = ED.artigos[+card.dataset.i];
  if (el.matches("[data-pf]")) { // sair do campo: nunca abaixo do mínimo; vazio volta ao valor anterior
    const row = el.closest(".orc-cor-l"), c = a.cores.find((x) => x.id === row.dataset.c); if (!c) return;
    const v = nz(el.value); c.preco_final = r2(Math.max(v === null ? (c.preco_final ?? c.preco_max ?? c.preco_min) : v, c.preco_min));
    atualizarAjuste(row, a, c, ""); desenharOrcEnvio(); return;
  }
  if (el.dataset.p) return;
  if (el.dataset.k === "descricao" || el.dataset.k === "referencia"
      || el.dataset.k === "composicao" || el.dataset.k === "gramagem" || el.dataset.k === "largura_cm") refrescarOrc23();
  if (el.dataset.esp) refrescarOrc23();
  if (el.dataset.ce === "estampado") { desenharOrcArtigos(); refrescarOrc23(); return; }
  if (el.dataset.ce) { refrescarOrc23(); return; }
  const t = el.dataset.cor; if (!t) return;
  const novaCor = corVazia;
  if (t === "especifica") {
    const ex = a.cores.filter((c) => c.tipo === "especifica");
    if (el.checked) a.cores.push(novaCor("especifica"));
    else { if (ex.some(temPrecos) && !confirm("Estas cores já têm preços. Remover mesmo?")) { el.checked = true; return; } a.cores = a.cores.filter((c) => c.tipo !== "especifica"); }
  } else if (el.checked) a.cores.push(novaCor(t));
  else { const c = a.cores.find((x) => x.tipo === t); if (c && temPrecos(c) && !confirm("Esta cor já tem preços. Remover mesmo?")) { el.checked = true; return; } a.cores = a.cores.filter((x) => x.tipo !== t); }
  ordenarCores(a); desenharOrcArtigos(); refrescarOrc23();
  if (t === "especifica" && el.checked) { const ins = $("#orcArtigos").querySelectorAll(`.orc-art[data-i="${card.dataset.i}"] [data-esp]`); if (ins.length) ins[ins.length - 1].focus(); }
});
$("#orcArtigos").addEventListener("click", async (ev) => {
  const rm = ev.target.closest("[data-rm-art]");
  if (rm) {
    const a = ED.artigos[+rm.dataset.rmArt];
    if (a.cores.some(temPrecos) && !confirm("Este artigo já tem preços. Remover mesmo?")) return;
    if (!a.cores.some(temPrecos) && (a.descricao || a.cores.length) && !confirm(`Remover o artigo ${a.descricao || ""}?`)) return;
    ED.artigos.splice(+rm.dataset.rmArt, 1); desenharOrcArtigos(); refrescarOrc23(); orcSujo = true; return;
  }
  const add = ev.target.closest("[data-add-esp]");
  if (add) {
    const a = ED.artigos[+add.dataset.addEsp]; a.cores.push(corVazia("especifica"));
    ordenarCores(a); desenharOrcArtigos(); refrescarOrc23(); orcSujo = true;
    const ins = $("#orcArtigos").querySelectorAll(`.orc-art[data-i="${add.dataset.addEsp}"] [data-esp]`); if (ins.length) ins[ins.length - 1].focus(); return;
  }
  const rs = ev.target.closest("[data-rm-cor]");
  if (rs) {
    const card = rs.closest(".orc-art"), a = ED.artigos[+card.dataset.i], c = a.cores.find((x) => x.id === rs.dataset.rmCor);
    if (c && temPrecos(c) && !confirm("Esta linha já tem preços. Remover mesmo?")) return;
    a.cores = a.cores.filter((x) => x.id !== rs.dataset.rmCor); desenharOrcArtigos(); refrescarOrc23(); orcSujo = true; return;
  }
  const lkb = ev.target.closest("[data-lk-ver],[data-lk-rm],[data-lk-add],[data-lk-save],[data-lk-edit]");
  if (lkb) {
    const row = lkb.closest(".orc-cor-l"), a = ED.artigos[+lkb.closest(".orc-art").dataset.i], c = a.cores.find((x) => x.id === row.dataset.c); if (!c) return;
    const sinc = () => { c.estampado_link = c._links.filter(Boolean).join("\n"); orcSujo = true; };
    if (lkb.dataset.lkVer !== undefined) {
      const u = (c._links[+lkb.dataset.lkVer] || "").trim();
      if (!/^https?:\/\/\S+$/i.test(u)) return toast("Escreva primeiro um link válido (começa por https://)");
      window.open(u, "_blank", "noopener,noreferrer"); return;
    }
    if (lkb.dataset.lkEdit !== undefined) { c._lock[+lkb.dataset.lkEdit] = false; desenharOrcArtigos(); const i = $("#orcArtigos").querySelector(`[data-c="${c.id}"] [data-lk="${lkb.dataset.lkEdit}"]`); if (i) i.focus(); return; }
    if (lkb.dataset.lkRm !== undefined) { c._links.splice(+lkb.dataset.lkRm, 1); c._lock.splice(+lkb.dataset.lkRm, 1); if (!c._links.length) { c._links = [""]; c._lock = [false]; } sinc(); desenharOrcArtigos(); return; }
    if (lkb.dataset.lkAdd !== undefined) { c._links.push(""); c._lock.push(false); desenharOrcArtigos(); const ins = $("#orcArtigos").querySelectorAll(`[data-c="${c.id}"] [data-lk]`); if (ins.length) ins[ins.length - 1].focus(); return; }
    sinc(); await guardarOrc(); return;
  }
  const ps = ev.target.closest("[data-passo]");
  if (ps) {
    const row = ps.closest(".orc-cor-l"), a = ED.artigos[+ps.closest(".orc-art").dataset.i], c = a.cores.find((x) => x.id === row.dataset.c); if (!c || !regC(c)) return;
    c.preco_final = r2(Math.max((c.preco_final ?? c.preco_max ?? c.preco_min) + (+ps.dataset.passo) * PASSO_PRECO, c.preco_min)); orcSujo = true;
    atualizarAjuste(row, a, c, ""); desenharOrcEnvio(); return;
  }
  const rg = ev.target.closest("[data-reg]");
  if (rg) { registarCor(rg.dataset.reg, true); return; }
  const ed = ev.target.closest("[data-edit-reg]");
  if (ed) { registarCor(ed.dataset.editReg, false); return; }
  const dp = ev.target.closest("[data-dup-cor]");
  if (dp) { // outra linha da mesma cor (ex.: uma com estampado e outra sem), logo a seguir à original
    const card = dp.closest(".orc-art"), a = ED.artigos[+card.dataset.i], k = a.cores.findIndex((x) => x.id === dp.dataset.dupCor); if (k < 0) return;
    const o = a.cores[k], n = corVazia(o.tipo); n.cor_nome = o.cor_nome; n.estampado = !o.estampado;
    a.cores.splice(k + 1, 0, n); ordenarCores(a); desenharOrcArtigos(); refrescarOrc23(); orcSujo = true;
    const ins = $("#orcArtigos").querySelector(`[data-c="${n.id}"] input:not([type=checkbox])`); if (ins) ins.focus();
  }
});
$("#btnOrcAddNovo").onclick = () => { ED.artigos.push(artigoVazio(null)); orcSujo = true; desenharOrcArtigos(); refrescarOrc23();
  const ult = $("#orcArtigos").querySelector(".orc-art:last-child [data-k=descricao]"); if (ult) ult.focus(); };
// novo artigo por cópia (só o cabeçalho; as cores ficam vazias)
$("#btnOrcAddCopia").onclick = () => {
  if (!ED.artigos.length) { $("#orcErro").textContent = "Ainda não há artigos para copiar."; return; }
  $("#orcCopiaLista").innerHTML = ED.artigos.map((x, i) => `<div class="sel-item" data-copia="${i}"><span><b>${i + 1}.</b> ${esc(x.descricao || "Novo artigo")} <small class="muted">${[x.referencia, x.tipo_malha, x.composicao, x.gramagem ? x.gramagem + " g/m²" : "", x.largura_cm ? x.largura_cm + " cm" : ""].filter(Boolean).map(esc).join(" · ")}</small></span><span>⧉</span></div>`).join("");
  $("#modalOrcCopia").showModal();
};
$("#btnFecharOrcCopia").onclick = () => $("#modalOrcCopia").close();
$("#orcCopiaLista").addEventListener("click", (ev) => {
  const it = ev.target.closest("[data-copia]"); if (!it) return; const o = ED.artigos[+it.dataset.copia]; if (!o) return;
  const n = artigoVazio(null);
  ["referencia", "descricao", "tipo_malha", "composicao", "gramagem", "largura_cm", "obs"].forEach((k) => { n[k] = o[k] === undefined ? n[k] : o[k]; });
  ED.artigos.push(n); $("#modalOrcCopia").close(); orcSujo = true; $("#orcErro").textContent = ""; desenharOrcArtigos(); refrescarOrc23();
  const g = $("#orcArtigos").querySelector(".orc-art:last-child [data-k=gramagem]"); if (g) { g.scrollIntoView({ block: "center" }); g.focus(); g.select && g.select(); }
});
// escolher artigos a partir das amostras
function desenharOrcAmoLista() {
  const q = $("#orcAmoPesq").value.trim().toLowerCase();
  const l = amostras.filter((a) => a.ativa && (!q || [a.referencia, a.descricao, a.composicao].some((v) => String(v || "").toLowerCase().includes(q)))).sort(porRef);
  $("#orcAmoLista").innerHTML = l.length ? l.map((a) => `<div class="sel-item ${orcAmoSel.has(a.id) ? "marcada" : ""}" data-oamo="${a.id}">
      <span><b>${esc(a.referencia)}</b> <small class="muted">${esc(a.descricao)}${a.composicao ? " · " + esc(a.composicao) : ""}</small></span><span>${orcAmoSel.has(a.id) ? "✔" : "＋"}</span></div>`).join("")
    : `<div class="vazio">Sem amostras.</div>`;
  $("#btnOrcAmoOk").textContent = `Adicionar (${orcAmoSel.size})`; $("#btnOrcAmoOk").disabled = !orcAmoSel.size;
}
$("#btnOrcAddAmostra").onclick = () => { orcAmoSel = new Set(); $("#orcAmoPesq").value = ""; desenharOrcAmoLista(); $("#modalOrcAmo").showModal(); };
$("#orcAmoPesq").addEventListener("input", desenharOrcAmoLista);
$("#orcAmoLista").addEventListener("click", (ev) => { const i = ev.target.closest("[data-oamo]"); if (!i) return; const id = i.dataset.oamo; orcAmoSel.has(id) ? orcAmoSel.delete(id) : orcAmoSel.add(id); desenharOrcAmoLista(); });
$("#btnFecharOrcAmo").onclick = () => $("#modalOrcAmo").close();
$("#btnOrcAmoOk").onclick = () => {
  amostras.filter((a) => orcAmoSel.has(a.id)).sort(porRef).forEach((a) => ED.artigos.push(artigoVazio(a)));
  $("#modalOrcAmo").close(); orcSujo = true; desenharOrcArtigos(); refrescarOrc23();
};

/* ---------- preços por linha de cor: gerência regista (mín./máx. em €/kg), comercial ajusta ---------- */
function achaCor(id) { for (const a of ED.artigos) { const c = a.cores.find((x) => x.id === id); if (c) return { a, c }; } return null; }
async function registarCor(id, registar) {
  const x = achaCor(id); if (!x) return; const c = x.c, erro = (m) => { $("#orcErro").textContent = m; };
  if (registar) {
    if (c.preco_min === null || c.preco_min === undefined || c.preco_max === null || c.preco_max === undefined) return erro("Indique o mínimo e o máximo (€/kg) antes de registar.");
    if (c.preco_max < c.preco_min) return erro("O máximo não pode ser inferior ao mínimo.");
    c.gerencia_aprovado_por = userEmail || null; c.gerencia_aprovado_em = new Date().toISOString();
    if (c.preco_final === null || c.preco_final === undefined || c.preco_final < c.preco_min) c.preco_final = c.preco_max; // por defeito, o máximo
    c.incluir = true;
  } else { c.gerencia_aprovado_por = null; c.gerencia_aprovado_em = null; c.incluir = false; }
  orcSujo = true; $("#orcErro").textContent = "";
  if (!(await guardarOrc({ silencioso: true }))) return;
  toast(registar ? "Linha registada pela gerência" : "Linha desbloqueada: edite os valores e volte a registar");
}

/* ---------- fase 3: seleção do que enviar, aprovações ---------- */
// só reescreve o HTML se mudou: substituir um botão no momento do toque (ex.: o "change" de um campo ao sair dele) faria perder o toque
const setHtmlSe = (el, h) => { if (el._h === h) return; el._h = h; el.innerHTML = h; };
function desenharOrcEnvio() {
  const L = linhasOrc(ED), submetido = ED.estado !== "rascunho", pronta = (c) => regC(c) && c.preco_final !== null && c.preco_final !== undefined;
  const lista = ED.artigos.map((a, i) => a.cores.length ? `<div class="orc-e-art"><b>${i + 1}. ${esc(a.descricao || "Artigo")}</b>
      <button type="button" class="btn ghost small" data-sel-art="${i}">selecionar todas as linhas registadas</button>
      ${a.cores.map((c, j) => `<label class="chk orc-e-lin ${pronta(c) ? "" : "sem"}"><input type="checkbox" data-inc="${c.id}" ${c.incluir && pronta(c) ? "checked" : ""} ${pronta(c) ? "" : "disabled"}>
        <span><b>${i + 1}.${j + 1}</b> ${esc(nomeCor(c))} — ${pronta(c) ? `<b>${eurTxt(c.preco_final, "kg")}</b>` : "<i>por registar pela gerência</i>"}</span></label>`).join("")}</div>` : "").join("");
  const n = incluidasOrc(ED).length, nReg = L.filter(({ c }) => regC(c)).length;
  const em = ED.aprov_comercial_em, por = ED.aprov_comercial_por, podeAprovar = submetido && (em || n > 0);
  setHtmlSe($("#orcEnvio"), (L.length ? `<p class="muted">Selecione o que vai no orçamento (só linhas registadas pela gerência). Pode enviar sem ter os preços de todos os artigos.</p>${lista}
      <p class="orc-sel-n"><b>${n}</b> de ${L.length} linha${L.length === 1 ? "" : "s"} selecionada${n === 1 ? "" : "s"} para enviar.</p>` : `<div class="vazio">Sem linhas.</div>`));
  setHtmlSe($("#orcAprov"), `<h3 class="orc-sub">Aprovação do comercial</h3><p class="muted">${nReg} de ${L.length} linha${L.length === 1 ? "" : "s"} registada${nReg === 1 ? "" : "s"} pela gerência.</p>
    <div class="orc-aprov"><div class="orc-ap ${em ? "ok" : ""}"><span>${em ? `✔ <b>Comercial</b>: ${esc(por || "")} · ${new Date(em).toLocaleString("pt-PT")}` : "<b>Comercial</b>: por aprovar"}</span>
      <button type="button" class="btn small ${em ? "" : "primary"}" data-aprovar="comercial" ${podeAprovar ? "" : "disabled"}>${em ? "Retirar aprovação" : "✔ Aprovar preços"}</button></div></div>` +
    (!submetido ? `<p class="muted">Submeta o pedido para preços para a gerência poder registar e o comercial aprovar.</p>` : !em && !n ? `<p class="muted">Aguarda que a gerência registe pelo menos uma linha.</p>` : ""));
}
$("#orcEnvio").addEventListener("change", (ev) => {
  const el = ev.target; if (!el.dataset.inc) return;
  const x = achaCor(el.dataset.inc); if (!x) return;
  x.c.incluir = el.checked; orcSujo = true; desenharOrcEnvio();
});
$("#orcEnvio").addEventListener("click", (ev) => {
  const s = ev.target.closest("[data-sel-art]");
  if (s) { ED.artigos[+s.dataset.selArt].cores.forEach((c) => { if (regC(c) && c.preco_final !== null && c.preco_final !== undefined) c.incluir = true; }); orcSujo = true; desenharOrcEnvio(); return; }
});
$("#orcAprov").addEventListener("click", (ev) => { const ap = ev.target.closest("[data-aprovar]"); if (ap) aprovarOrc(); });
function destinosOrc() {
  const cliente = $("#formOrc").email.value.trim().toLowerCase();
  const lista = $("#orcCopias").value.split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
  const invalidos = lista.filter((e) => !EMAIL_RE.test(e));
  const eu = (userEmail || "").toLowerCase();
  const copias = [...new Set(lista.filter((e) => EMAIL_RE.test(e) && e !== eu))];
  return { cliente, copias, invalidos, eu: userEmail, comCliente: EMAIL_RE.test(cliente) };
}
function mostrarDestinosOrc() {
  const d = destinosOrc();
  $("#orcDestinos").innerHTML = `Cliente: ${d.comCliente ? `<b>${esc(d.cliente)}</b> — abre-se uma mensagem do Outlook com o PDF para enviar você (nada é enviado ao cliente automaticamente).` : `<span class="erro">falta o email do cliente (quadro 1).</span>`}` +
    `<br>Cópia interna (PDF e observações internas): <b>${esc([d.eu, ...d.copias].filter(Boolean).join(", ") || "—")}</b>`;
}
["input", "change"].forEach((ev) => { $("#orcCopias").addEventListener(ev, mostrarDestinosOrc); $("#formOrc").email.addEventListener(ev, mostrarDestinosOrc); });

/* ---------- guardar ---------- */
$("#formOrc").addEventListener("input", (ev) => { if (!ev.target.closest("#orcDestBox")) orcSujo = true; });
$("#formOrc").addEventListener("change", (ev) => { if (!ev.target.closest("#orcDestBox")) orcSujo = true; });
$("#orcComercial").addEventListener("change", () => { /* o comercial escolhido fica no orçamento */ });
function lerFormOrc() {
  const f = $("#formOrc");
  ED.cliente = f.cliente.value.trim(); ED.contacto = f.contacto.value.trim(); ED.telefone = f.telefone.value.trim();
  ED.email = f.email.value.trim(); ED.morada = f.morada.value.trim(); ED.obs_internas = f.obs_internas.value.trim(); ED.info_cliente = f.info_cliente.value.trim();
  ED.comercial_id = $("#orcComercial").value || null; ED.comercial = comNome(ED.comercial_id) || "";
}
function validarOrc(submeter) {
  if (!ED.cliente) return "Escolha um cliente da lista ou registe um novo.";
  if (ED.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ED.email)) return "O email do cliente não é válido.";
  if (submeter && !ED.artigos.length) return "Adicione pelo menos um artigo.";
  for (const [i, a] of ED.artigos.entries()) {
    if (!String(a.descricao || "").trim()) return `O artigo ${i + 1} precisa de nome (artigo / descrição).`;
    if (submeter && !a.cores.length) return `O artigo ${i + 1} (${a.descricao}) não tem cores pedidas.`;
    for (const [j, c] of a.cores.entries()) {
      if (c.estampado && String(c.estampado_link || "").split("\n").some((u) => u && !/^https?:\/\/\S+$/i.test(u.trim()))) return `${i + 1}.${j + 1} ${nomeCor(c)}: os links das imagens devem começar por https://`;
      if (c.preco_min !== null && c.preco_max !== null && c.preco_min !== undefined && c.preco_max !== undefined && c.preco_max < c.preco_min) return `${i + 1}.${j + 1} ${nomeCor(c)}: o máximo não pode ser inferior ao mínimo.`;
      if (c.preco_min !== null && c.preco_min !== undefined && c.preco_final !== null && c.preco_final !== undefined && c.preco_final < c.preco_min) return `${i + 1}.${j + 1} ${nomeCor(c)}: o preço final não pode ser inferior ao mínimo.`;
    }
  }
  return "";
}
async function guardarOrc({ submeter = false, silencioso = false } = {}) {
  lerFormOrc();
  const erro = (m) => { $("#orcErro").textContent = m; return null; };
  const msg = validarOrc(submeter); if (msg) return erro(msg);
  $("#orcErro").textContent = "";
  if (!orcSujo && !ED.novo && !submeter) return true;
  const agora = new Date().toISOString();
  const haAprov = !!(ED.aprov_comercial_em || ED.aprov_orcamentista_em), anula = haAprov && snapOrc(ED) !== orcSnap; // só preços/artigos/cliente anulam (selecionar o que se envia, não)
  let estado = ED.estado; if (submeter && estado === "rascunho") estado = "submetido";
  const mudou = snapOrc(ED) !== orcSnap;
  if (mudou && (estado === "aprovado" || estado === "enviado")) estado = "submetido"; // alterações de conteúdo: novas aprovações
  const row = { id: ED.id, cliente_id: ED.cliente_id || null, provisorio: !ED.cliente_id, cliente: ED.cliente, morada: ED.morada || null, contacto: ED.contacto || null,
    telefone: ED.telefone || null, email: ED.email || null, comercial_id: ED.comercial_id, comercial: ED.comercial || null, obs_internas: ED.obs_internas || null, info_cliente: ED.info_cliente || null, estado, atualizado_em: agora };
  if (anula) Object.assign(row, { aprov_comercial_por: null, aprov_comercial_em: null, aprov_orcamentista_por: null, aprov_orcamentista_em: null });
  const rowsA = ED.artigos.map((a, i) => ({ id: a.id, orcamento_id: ED.id, posicao: i, amostra_id: a.amostra_id || null, referencia: String(a.referencia || "").trim() || null, descricao: String(a.descricao).trim(),
    tipo_malha: String(a.tipo_malha || "").trim() || null, composicao: String(a.composicao || "").trim() || null, gramagem: nz(a.gramagem), largura_cm: nz(a.largura_cm),
    acabamento: String(a.acabamento || "").trim() || null,     obs: String(a.obs || "").trim() || null, preco_unidade: "kg" }));
  const rowsC = ED.artigos.flatMap((a) => a.cores.map((c, j) => ({ id: c.id, artigo_id: a.id, posicao: j, tipo: c.tipo, cor_nome: c.tipo === "especifica" ? (String(c.cor_nome || "").trim() || null) : null,
    preco_min: nz(c.preco_min), preco_max: nz(c.preco_max), preco_final: nz(c.preco_final), incluir: !!c.incluir && regC(c),
    acab_interno: null, obs_interna: String(c.obs_interna || "").trim() || null, obs_cliente: String(c.obs_cliente || "").trim() || null, gerencia_aprovado_por: c.gerencia_aprovado_por || null, gerencia_aprovado_em: c.gerencia_aprovado_em || null,
    estampado: !!c.estampado, estampado_ref: c.estampado ? (String(c.estampado_ref || "").trim() || null) : null, estampado_link: c.estampado ? (String(c.estampado_link || "").trim() || null) : null })));
  const atualIdsA = new Set(rowsA.map((r) => r.id)), atualIdsC = new Set(rowsC.map((r) => r.id));
  const remA = [...ED.origArt].filter((id) => !atualIdsA.has(id)), remC = [...ED.origCor].filter((id) => !atualIdsC.has(id));
  const passos = [
    () => db.from("orcamentos").upsert(row, { onConflict: "id" }),
    () => (rowsA.length ? db.from("orcamentos_artigos").upsert(rowsA, { onConflict: "id" }) : { error: null }),
    () => (rowsC.length ? db.from("orcamentos_cores").upsert(rowsC, { onConflict: "id" }) : { error: null }),
    () => (remA.length ? db.from("orcamentos_artigos").delete().in("id", remA) : { error: null }),
    () => (remC.length ? db.from("orcamentos_cores").delete().in("id", remC) : { error: null }),
  ];
  for (const p of passos) { const { error } = await p(); if (error) return erro("Erro a guardar: " + error.message); }
  await carregarOrcamentos(); desenharOrcamentos();
  const fresco = orcamentos.find((x) => x.id === ED.id);
  if (fresco) { prepararED(fresco); orcSujo = false; desenharOrcTudo(); }
  if (anula && !silencioso) toast("Guardado. As aprovações anteriores foram anuladas por causa das alterações.");
  else if (!silencioso) toast("Orçamento guardado");
  return true;
}
$("#formOrc").addEventListener("submit", async (ev) => { ev.preventDefault(); await guardarOrc(); });
$("#btnOrcSubmeter").onclick = async () => {
  const btn = $("#btnOrcSubmeter"), erro = (m) => { $("#orcErro").textContent = m; };
  const d = destinosOrc();
  if (d.invalidos.length) return erro("Email inválido nas cópias: " + d.invalidos.join(", "));
  if (ED.estado !== "rascunho" && !confirm("O orçamento já foi submetido. Guardar e enviar de novo o aviso por email?")) return;
  btn.disabled = true; const txt = btn.textContent; btn.textContent = "A submeter…";
  try {
    const ok = await guardarOrc({ submeter: true }); if (!ok) return;
    const o = ED; let aviso = "";
    try { // aviso por email à equipa, com o PDF provisório ("Aguarda indicação de preços")
      const assunto = `Pedido de orçamento ${numOrc(o)} – ${o.cliente}`;
      const mensagem = `Foi criado um pedido de orçamento.\n\nCliente: ${o.cliente}${o.comercial ? "\nComercial: " + o.comercial : ""}\nArtigos: ${o.artigos.length}\n\nEm anexo segue o PDF provisório, que aguarda indicação de preços (gerência).`;
      const { data, error } = await db.functions.invoke("enviar-email-orcamento", {
        body: { tipo: "pedido", orcamento_id: o.id, copias: d.copias, enviar_cliente: false, obs_internas: o.obs_internas || "", comercial: o.comercial || "", assunto, mensagem,
          pdf_nome: nomePdfOrc(o).replace("Orcamento-", "Pedido-orcamento-"), pdf_base64: pdfBase64(pdfOrcamento(o, true)) },
      });
      if (error || !data || !data.ok) aviso = (error ? await erroFuncao(error) : (data && data.erro) || "falha no envio");
      else try { localStorage.setItem(ORC_COPIAS_KEY, $("#orcCopias").value.trim()); } catch { /* ignora */ }
    } catch (e) { aviso = String(e.message || e); }
    toast(aviso ? "Submetido, mas o email não foi enviado: " + aviso : "Submetido: email enviado à equipa; a gerência pode definir os preços"); $("#modalOrc").close();
  } finally { btn.disabled = false; btn.textContent = txt; }
};
async function aprovarOrc() { // aprovação do comercial (a da gerência é feita linha a linha, em "Registar")
  const erro = (m) => { $("#orcErro").textContent = m; };
  const ja = !!ED.aprov_comercial_em;
  if (!ja) {
    lerFormOrc(); const m = validarOrc(true); if (m) return erro(m);
    if (!incluidasOrc(ED).length) return erro("É preciso pelo menos uma linha registada pela gerência e selecionada (quadro 2) antes de aprovar.");
  }
  if (!(await guardarOrc({ silencioso: true }))) return;
  const campos = ja ? { aprov_comercial_por: null, aprov_comercial_em: null } : { aprov_comercial_por: userEmail, aprov_comercial_em: new Date().toISOString() };
  const estado = ja ? ((ED.estado === "aprovado" || ED.estado === "enviado") ? "submetido" : ED.estado) : "aprovado";
  const { error } = await db.from("orcamentos").update({ ...campos, estado, atualizado_em: new Date().toISOString() }).eq("id", ED.id);
  if (error) return erro("Erro: " + error.message);
  await carregarOrcamentos(); desenharOrcamentos();
  const fresco = orcamentos.find((x) => x.id === ED.id); if (fresco) { prepararED(fresco); orcSujo = false; desenharOrcTudo(); }
  toast(ja ? "Aprovação retirada" : "Aprovado pelo comercial – já pode enviar");
}

/* ---------- PDF ---------- */
const nomePdfOrc = (o) => "Orcamento-" + numOrc(o).replace("/", "-") + "-" + o.cliente.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") + "-" +
  new Date().toISOString().slice(0, 10) + ".pdf";
function pdfOrcamento(o, prov = false, soIds = null) { // prov: PDF sem preços (todas as cores, ou só as de soIds)
  const pdf = novoPdf(), { W, H } = pdf, M = 36, CW = W - 2 * M;
  const BLUE = [16, 62, 98], NAVY = [31, 42, 68], CLARO = [233, 234, 237], ZEBRA = [244, 246, 249], BR = [255, 255, 255], CINZA = [107, 114, 128], LINHA = [209, 213, 219];
  const cli = dadosCliente(o);
  if (window.LOGO_PDF) pdf.imagem(atob(window.LOGO_PDF.b64), window.LOGO_PDF.w, window.LOGO_PDF.h);
  const lim = H - 56; let y = 0, topo = 0;
  const novaPagina = () => {
    pdf.pagina(); pdf.rect(0, 0, W, 30, BLUE);
    pdf.texto(M, 20, EMPRESA.nome, { sz: 11, neg: true, serif: true, c: BR }); pdf.texto(W - M, 20, "Orçamento " + numOrc(o), { sz: 9, c: CLARO, dir: true }); y = topo = 56;
  };
  pdf.pagina();
  const lh = CW * window.LOGO_PDF.h / window.LOGO_PDF.w, HB = M + lh;
  pdf.desenharImagem(M, M, CW, lh); pdf.rect(M, HB, CW, 3, BLUE);
  y = HB + 40; topo = HB;
  pdf.texto(M, y, prov ? "Pedido de orçamento" : "Orçamento", { sz: 21, neg: true, serif: true, c: BLUE });
  pdf.texto(W - M, y, numOrc(o) + "  ·  " + new Date().toLocaleDateString("pt-PT"), { sz: 10.5, c: CINZA, dir: true });
  pdf.rect(M, y + 9, 44, 3, BLUE); y += 30;
  // cliente
  const campos = [["Pessoa de contacto", cli.pessoa], ["Contacto", cli.tel], ["Email", cli.email]].filter((c) => c[1]);
  const mor = cli.morada ? pdf.quebrar(cli.morada, CW - 40 - 56, 10, false) : [];
  const nLin = Math.ceil(campos.length / 2), hCli = 40 + (mor.length ? mor.length * 13 + 2 : 0) + nLin * 15 + 10;
  pdf.rect(M, y, CW, hCli, CLARO); pdf.rect(M, y, 5, hCli, BLUE);
  pdf.texto(M + 18, y + 27, cli.nome, { sz: 14.5, neg: true, serif: true, c: NAVY });
  let yy = y + 47;
  if (mor.length) { pdf.texto(M + 18, yy, "Morada:", { sz: 9.5, neg: true, c: BLUE }); mor.forEach((t, k) => pdf.texto(M + 18 + 56, yy + k * 13, t, { sz: 10, c: NAVY })); yy += mor.length * 13 + 2; }
  campos.forEach((c, i) => {
    const x = M + 18 + (i % 2) * (CW / 2 - 4), ly = yy + Math.floor(i / 2) * 15;
    pdf.texto(x, ly, c[0] + ":", { sz: 9.5, neg: true, c: BLUE });
    pdf.texto(x + pdf.larg(c[0] + ":", 9.5, true) + 5, ly, String(c[1]), { sz: 10, c: NAVY });
  });
  y += hCli + 22;
  // um quadro por artigo: 1. artigo  →  1.1 cor + preço, 1.2 cor + preço…
  const arts = o.artigos.map((a) => ({ a, cs: a.cores.filter((c) => prov ? (!soIds || soIds.has(c.id)) : (c.incluir && regC(c) && c.preco_final !== null && c.preco_final !== undefined)) })).filter((x) => x.cs.length);
  const LBL = 74, PADI = 10, colW = (CW - 2 * PADI) / 2;
  arts.forEach(({ a, cs }, i) => {
    const pares = [["Tipo de malha", a.tipo_malha], ["Composição", a.composicao], ["Gramagem", a.gramagem !== null && a.gramagem !== undefined ? numPT(a.gramagem) + " g/m²" : ""],
      ["Largura", a.largura_cm !== null && a.largura_cm !== undefined ? numPT(a.largura_cm) + " cm" : ""]].filter((p) => p[1]);
    const linhasPar = []; for (let k = 0; k < pares.length; k += 2) {
      const dupla = pares.slice(k, k + 2).map(([r, v]) => ({ r, ls: pdf.quebrar(v, colW - LBL - 6, 9.5, false) }));
      linhasPar.push({ dupla, h: Math.max(...dupla.map((d) => d.ls.length)) * 12 + 3 });
    }
    const largas = [["Observações", a.obs]].filter((p) => p[1]).map(([r, v]) => { const ls = pdf.quebrar(v, CW - 2 * PADI - LBL - 6, 9.5, false); return { r, ls, h: ls.length * 12 + 3 }; });
    const hCar = (linhasPar.length || largas.length) ? 10 + linhasPar.reduce((s, l) => s + l.h, 0) + largas.reduce((s, l) => s + l.h, 0) + 6 : 0;
    const oc = (c) => String(c.obs_cliente || "").trim() ? pdf.quebrar(String(c.obs_cliente).trim().replace(/\s*\n\s*/g, " · "), CW - 2 * PADI - 34, 9, false) : [], hLin = (c) => 24 + (oc(c).length ? oc(c).length * 11.5 + 5 : 0);
    const hTotal = 26 + hCar + cs.reduce((s, c) => s + hLin(c), 0);
    if (y + hTotal > lim && y > topo + 5) novaPagina();
    const y0 = y;
    pdf.rect(M, y, CW, 26, BLUE);
    pdf.texto(M + PADI, y + 17.5, `${i + 1}.  ${a.descricao}`, { sz: 11.5, neg: true, serif: true, c: BR });
    if (a.referencia) pdf.texto(W - M - PADI, y + 17, "Ref. " + a.referencia, { sz: 9, c: CLARO, dir: true });
    y += 26;
    if (hCar) {
      pdf.rect(M, y, CW, hCar, ZEBRA); let ly = y + 10;
      linhasPar.forEach((l) => { l.dupla.forEach((d, k) => { const x = M + PADI + k * colW;
        pdf.texto(x, ly + 8, d.r + ":", { sz: 8.5, neg: true, c: BLUE }); d.ls.forEach((t, n) => pdf.texto(x + LBL, ly + 8 + n * 12, t, { sz: 9.5, c: NAVY })); }); ly += l.h; });
      largas.forEach((l) => { pdf.texto(M + PADI, ly + 8, l.r + ":", { sz: 8.5, neg: true, c: BLUE }); l.ls.forEach((t, n) => pdf.texto(M + PADI + LBL, ly + 8 + n * 12, t, { sz: 9.5, c: NAVY })); ly += l.h; });
      y += hCar;
    }
    cs.forEach((c, j) => {
      const ob = oc(c), hl = hLin(c);
      if (j % 2 === 1) pdf.rect(M, y, CW, hl, ZEBRA);
      pdf.linha(M, y, M + CW, y, LINHA, 0.5);
      pdf.texto(M + PADI, y + 16, `${i + 1}.${j + 1}`, { sz: 10, neg: true, c: BLUE });
      pdf.texto(M + PADI + 34, y + 16, nomeCor(c), { sz: 10.5, c: NAVY });
      if (prov) pdf.texto(W - M - PADI, y + 16, "Aguarda indicação de preços", { sz: 9.5, c: CINZA, dir: true }); else { const m = kgParaM(a, c.preco_final); pdf.texto(W - M - PADI, y + 16, eurTxt(c.preco_final, "kg") + (m === null ? "" : "  ·  " + mTxt(a, c.preco_final)), { sz: 10.5, neg: true, c: BLUE, dir: true }); }
      ob.forEach((t, n) => pdf.texto(M + PADI + 34, y + 29 + n * 11.5, t, { sz: 9, c: CINZA }));
      y += hl;
    });
    pdf.caixa(M, y0, CW, y - y0, BLUE, 0.9);
    y += 16;
  });
  // informações gerais para o cliente (não específicas de um artigo)
  const FIXAS_ORC = ["Preços a confirmar aquando da encomenda", "Preços para quantidades acima de 300 metros", "Preço de amostras corresponde ao dobro do preço de tabela."], fixasMin = FIXAS_ORC.map((t) => t.toLowerCase().replace(/\.$/, ""));
  const infoC = [...FIXAS_ORC, ...String(o.info_cliente || "").split("\n").map((t) => t.trim()).filter((t) => t && !fixasMin.includes(t.toLowerCase().replace(/\.$/, "")))].join("\n"); // notas por defeito sempre; o que o comercial escrever vem a seguir
  { // a validade aparece sempre; o que o comercial escrever vem noutras linhas
    const ls = infoC.split("\n").flatMap((t) => pdf.quebrar(t || " ", CW - 2 * 14 - 5, 10, false)), h = 34 + ls.length * 13 + 8;
    if (y + h > lim && y > topo + 5) novaPagina();
    pdf.rect(M, y, CW, h, CLARO); pdf.rect(M, y, 5, h, BLUE);
    pdf.texto(M + 18, y + 22, "Informações gerais", { sz: 11.5, neg: true, serif: true, c: BLUE });
    ls.forEach((t, k) => pdf.texto(M + 18, y + 40 + k * 13, t, { sz: 10, c: NAVY }));
    y += h + 12;
  }
  // rodapé em todas as páginas
  const total = pdf.n(), pt = (t, x, dirx) => {
    const px = dirx ? x - pdf.larg(t, 8) : x;
    return `BT /F1 8 Tf 0.420 0.447 0.502 rg ${px.toFixed(2)} 26 Td (${t.replace(/[^\x20-\x7e\xa0-\xff]/g, "?").replace(/[\\()]/g, "\\$&")}) Tj ET`;
  };
  for (let i = 0; i < total; i++) {
    const op = pdf.ops_(i);
    op.push(`0.063 0.243 0.384 RG 0.8 w ${M} 40 m ${W - M} 40 l S`);
    op.push(pt(`${EMPRESA.nome} · ${EMPRESA.morada} · ${EMPRESA.email}`, M, false));
    op.push(pt(`Página ${i + 1}/${total}`, W - M, true));
  }
  return pdf.ficheiro();
}
async function prepararSaidaOrc(exigirLinhas = true) { // guarda e (para o envio) confirma que há o que enviar
  if (!(await guardarOrc({ silencioso: true }))) return null;
  if (exigirLinhas && !incluidasOrc(ED).length) { $("#orcErro").textContent = "Selecione (quadro 2) pelo menos uma linha registada pela gerência para o orçamento."; return null; }
  return ED;
}
function baixarPdfOrc(o, soIds) { // soIds: PDF sem preços só com estas linhas (null = todas)
  const final = aprovadoOrc(o), nome = final ? nomePdfOrc(o) : nomePdfOrc(o).replace(/\.pdf$/i, "-sem-precos.pdf");
  const url = URL.createObjectURL(pdfBlob(pdfOrcamento(o, !final, soIds)));
  const a = document.createElement("a"); a.href = url; a.download = nome; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  $("#orcInfo").textContent = "PDF descarregado: " + nome + (final ? "" : " (sem preços: ainda não estão aprovados; o envio ao cliente só fica disponível depois da aprovação)");
}
$("#btnOrcPdf").onclick = async () => {
  // o PDF pode sempre ser gerado (ex.: para anexar a um pedido de amostras em papel); só o envio ao cliente exige preços aprovados
  const o = await prepararSaidaOrc(false); if (!o) return;
  if (aprovadoOrc(o)) return baixarPdfOrc(o, null);
  const L = linhasOrc(o);
  $("#orcPdfLista").innerHTML = o.artigos.map((a, i) => a.cores.length ? `<div class="orc-e-art"><b>${i + 1}. ${esc(a.descricao || "Artigo")}</b>
    ${a.cores.map((c, j) => `<label class="chk orc-e-lin"><input type="checkbox" data-pdfc="${c.id}" checked><span><b>${i + 1}.${j + 1}</b> ${esc(nomeCor(c))}</span></label>`).join("")}</div>` : "").join("") || `<div class="vazio">Sem linhas.</div>`;
  $("#orcPdfInfo").textContent = ""; $("#btnOrcPdfOk").disabled = !L.length; $("#modalOrcPdf").showModal();
};
$("#orcPdfTodas").onclick = () => $("#orcPdfLista").querySelectorAll("[data-pdfc]").forEach((x) => { x.checked = true; });
$("#orcPdfNenhuma").onclick = () => $("#orcPdfLista").querySelectorAll("[data-pdfc]").forEach((x) => { x.checked = false; });
$("#btnFecharOrcPdf").onclick = () => $("#modalOrcPdf").close();
$("#btnOrcPdfOk").onclick = () => {
  const ids = new Set([...$("#orcPdfLista").querySelectorAll("[data-pdfc]:checked")].map((x) => x.dataset.pdfc));
  if (!ids.size) { $("#orcPdfInfo").textContent = "Selecione pelo menos uma linha."; return; }
  baixarPdfOrc(ED, ids.size === linhasOrc(ED).length ? null : ids); $("#modalOrcPdf").close();
};
function descarregarFicheiro(blob, nome) {
  const url = URL.createObjectURL(blob), l = document.createElement("a"); l.href = url; l.download = nome; document.body.appendChild(l); l.click(); l.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
$("#btnOrcEmail").onclick = async () => {
  const btn = $("#btnOrcEmail"), erro = (m) => { $("#orcErro").textContent = m; };
  const d = destinosOrc();
  if (d.invalidos.length) return erro("Email inválido nas cópias: " + d.invalidos.join(", "));
  if (!d.comCliente) return erro("Falta o email do cliente (ou não é válido). Preencha-o no quadro 1.");
  btn.disabled = true; btn.textContent = "A guardar…";
  try {
    const o = await prepararSaidaOrc(); if (!o) return;
    if (!aprovadoOrc(o)) return erro("Falta a aprovação do comercial (no fim do quadro 1). Todas as linhas a enviar têm de estar registadas pela gerência.");
    btn.textContent = "A gerar…";
    const assunto = `Orçamento ${numOrc(o)} – ${o.cliente}`;
    const mensagem = "Exmos. Senhores,\n\nSegue em anexo o orçamento solicitado.\n\nFicamos ao dispor para qualquer esclarecimento.\n\nCom os melhores cumprimentos,\nDepartamento Comercial";
    const pdfNome = nomePdfOrc(o), pdfB64 = pdfBase64(pdfOrcamento(o));
    // 1) mensagem nova para o cliente, com o PDF anexado: o menu "Partilhar" do sistema entrega o PDF ao Outlook; se não existir, descarrega o PDF e abre a mensagem sem anexo
    const bytes = Uint8Array.from(atob(pdfB64), (ch) => ch.charCodeAt(0)), pdfFile = new File([bytes], pdfNome, { type: "application/pdf" });
    let via = "";
    if (navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
      try { await navigator.share({ files: [pdfFile], title: assunto, text: mensagem }); via = "partilha"; } catch (e) { if (e && e.name === "AbortError") via = "cancelado"; }
    }
    if (!via) {
      descarregarFicheiro(pdfFile, pdfNome);
      const l = document.createElement("a"); l.href = `mailto:${encodeURIComponent(d.cliente)}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(mensagem)}`;
      document.body.appendChild(l); l.click(); l.remove(); via = "mailto";
    }
    // 2) cópia interna para a equipa (a app nunca envia ao cliente)
    btn.textContent = "A enviar cópia interna…";
    const linhas_internas = incluidasOrc(o).map(({ a, c, i, j }) => ({ ref: `${i + 1}.${j + 1} ${nomeCor(c)}${a.descricao ? " (" + a.descricao + ")" : ""}`, acabamento: "", obs: c.obs_interna || "" }));
    const { data, error } = await db.functions.invoke("enviar-email-orcamento", {
      body: { orcamento_id: o.id, copias: d.copias, enviar_cliente: false, obs_internas: o.obs_internas || "", comercial: o.comercial || "", assunto, mensagem, linhas_internas, pdf_nome: pdfNome, pdf_base64: pdfB64 },
    });
    if (error || !data || !data.ok) { erro("A mensagem para o cliente foi preparada, mas a cópia interna falhou: " + (error ? await erroFuncao(error) : (data && data.erro) || "falha no envio") + " (o PDF está em “⬇ PDF”)."); return; }
    try { localStorage.setItem(ORC_COPIAS_KEY, $("#orcCopias").value.trim()); } catch { /* ignora */ }
    toast(via === "mailto" ? "Cópia interna enviada. Mensagem aberta no email: anexe o PDF que foi descarregado." : via === "cancelado" ? "Cópia interna enviada. A partilha do PDF foi cancelada (use “⬇ PDF” se precisar)." : "Cópia interna enviada. Escolha o Outlook na janela de partilha para enviar ao cliente.");
    orcSujo = false; $("#modalOrc").close(); await carregar();
  } finally { btn.disabled = false; btn.textContent = "✉ Enviar p/ Cliente"; }
};
$("#btnApagarOrc").onclick = () => { const o = orcamentos.find((x) => x.id === ED.id); if (o) apagarOrc(o); else $("#modalOrc").close(); };
function fecharOrc() { if (orcSujo && !confirm("Há alterações por guardar. Sair sem guardar?")) return; orcSujo = false; $("#modalOrc").close(); }
$("#btnFecharOrc").onclick = fecharOrc;
$("#modalOrc").addEventListener("cancel", (ev) => { if (orcSujo && !confirm("Há alterações por guardar. Sair sem guardar?")) ev.preventDefault(); else orcSujo = false; });

/* ---------- importar amostras de um ficheiro CSV (Excel → "Guardar como CSV") ---------- */
const IMP_CAB = ["Referência", "Descrição", "Composição", "Gramagem (g/m²)", "Largura (cm)", "Ligamento", "Acabamento", "Cor", "Preço de tabela", "Preço mínimo",
  "Unidade", "Stock (m)", "Stock mínimo (m)", "Localização", "Fornecedor", "Ativa", "Observações internas", "Observações para o cliente"];
const IMP_REGRAS = [ // [campo, rótulo, regex do cabeçalho normalizado] – a ordem importa
  ["referencia", "Referência", /^(ref|referencia)\b/], ["descricao", "Descrição", /^(descricao|artigo|nome)\b/], ["composicao", "Composição", /^composicao/],
  ["gramagem", "Gramagem", /^gramagem/], ["largura_cm", "Largura", /^largura/], ["ligamento", "Ligamento", /^(ligamento|tipo de malha)/], ["acabamento", "Acabamento", /^acabamento/],
  ["stock_minimo_m", "Stock mínimo", /^stock minimo/], ["stock", "Stock", /^stock( atual)?( m)?$/],
  ["cores", "Cor", /^cor(es)?\b/], ["preco_minimo", "Preço mínimo", /^preco minimo/], ["preco", "Preço de tabela", /^preco( de tabela| tabela| unit\w*)?$/],
  ["preco_unidade", "Unidade", /^unidade/], ["localizacao", "Localização", /^localizacao/], ["fornecedor", "Fornecedor", /^fornecedor/],
  ["ativa", "Ativa", /^ativ[ao]/], ["obs_cliente", "Obs. para o cliente", /^(observacoes (para o )?cliente|obs cliente|obs para o cliente)/],
  ["notas", "Obs. internas", /^(observacoes internas|obs internas|notas)/],
];
const IMP_TEXTO = ["descricao", "composicao", "ligamento", "acabamento", "cores", "localizacao", "fornecedor", "notas", "obs_cliente"];
const IMP_NUM = ["gramagem", "largura_cm", "preco", "preco_minimo", "stock_minimo_m"];
const impNorm = (s) => String(s ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function lerCsv(txt) { // devolve linhas de células; aceita ; , ou tabulação, aspas e quebras de linha dentro de aspas
  const prim = txt.split(/\r?\n/)[0] || ""; const cont = (c) => (prim.match(new RegExp(c === "\t" ? "\t" : "\\" + c, "g")) || []).length;
  const sep = [";", ",", "\t"].sort((x, y) => cont(y) - cont(x))[0];
  const linhas = []; let l = [], c = "", asp = false;
  for (let i = 0; i < txt.length; i++) {
    const ch = txt[i];
    if (asp) { if (ch === '"') { if (txt[i + 1] === '"') { c += '"'; i++; } else asp = false; } else c += ch; }
    else if (ch === '"') asp = true;
    else if (ch === sep) { l.push(c); c = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && txt[i + 1] === "\n") i++; l.push(c); c = ""; linhas.push(l); l = []; }
    else c += ch;
  }
  if (c !== "" || l.length) { l.push(c); linhas.push(l); }
  return linhas.filter((x) => x.some((v) => String(v).trim() !== ""));
}
function lerNumImp(s) { // "7,5" "7.5" "1.234,56" "€ 7,50" → número; "" → undefined; inválido → NaN
  const t0 = String(s ?? "").trim(); if (t0 === "") return undefined;
  let t = t0.replace(/[^\d,.\-]/g, ""); if (!/\d/.test(t)) return NaN;
  if (t.includes(",") && t.includes(".")) t = t.lastIndexOf(",") > t.lastIndexOf(".") ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  else if (t.includes(",")) t = t.replace(",", ".");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t); return Number.isFinite(n) ? n : NaN;
}
let impPlano = null;
function planearImport(linhas) {
  const cab = linhas[0].map(impNorm), col = {}, ignoradas = [];
  cab.forEach((h, i) => { const r = IMP_REGRAS.find((x) => x[2].test(h) && col[x[0]] === undefined); if (r) col[r[0]] = i; else if (h) ignoradas.push(linhas[0][i].trim()); });
  if (col.referencia === undefined) return { erroGeral: "Não encontrei a coluna “Referência” na primeira linha do ficheiro." };
  const porRefMapa = new Map(amostras.map((a) => [String(a.referencia).trim().toLowerCase(), a]));
  const vistas = new Set(), res = { novas: [], atualiza: [], iguais: 0, erros: [], alertas: [], ignoradas, colunas: Object.keys(col), total: 0 };
  linhas.slice(1).forEach((cel, k) => {
    const n = k + 2, v = (c) => (col[c] === undefined ? "" : String(cel[col[c]] ?? "").trim());
    const ref = v("referencia"); res.total++;
    const erro = (m) => res.erros.push({ n, ref, m });
    if (!ref) return erro("referência em branco");
    const chave = ref.toLowerCase(); if (vistas.has(chave)) return erro("referência repetida no ficheiro (ignorada)"); vistas.add(chave);
    const ex = porRefMapa.get(chave), dados = {}, msgs = [];
    IMP_TEXTO.forEach((c) => { if (v(c) !== "") dados[c] = v(c); });
    IMP_NUM.forEach((c) => { const x = lerNumImp(v(c)); if (x === undefined) return; if (Number.isNaN(x) || x < 0) msgs.push(`${c === "preco" ? "preço" : c === "preco_minimo" ? "preço mínimo" : c.replace("_", " ")} inválido (“${v(c)}”)`); else dados[c] = x; });
    if (v("preco_unidade") !== "") { const u = impNorm(v("preco_unidade")); if (/\bkg\b|quilo/.test(u)) dados.preco_unidade = "kg"; else if (/\bm\b|metro/.test(u)) dados.preco_unidade = "m"; else msgs.push(`unidade inválida (“${v("preco_unidade")}”; use €/m ou €/kg)`); }
    if (v("ativa") !== "") { const u = impNorm(v("ativa")); if (/^(sim|s|1|true|ativa|ativo|yes)$/.test(u)) dados.ativa = true; else if (/^(nao|n|0|false|inativa|inativo|no)$/.test(u)) dados.ativa = false; else msgs.push(`“Ativa” deve ser Sim ou Não (“${v("ativa")}”)`); }
    let stock; if (col.stock !== undefined) { stock = lerNumImp(v("stock")); if (Number.isNaN(stock) || (stock !== undefined && stock < 0)) { msgs.push(`stock inválido (“${v("stock")}”)`); stock = undefined; } }
    if (msgs.length) return erro(msgs.join("; "));
    { // preços sempre por kg: se o ficheiro vier em €/m, converte com a gramagem e a largura
      if (dados.preco_unidade === "m" && (dados.preco !== undefined || dados.preco_minimo !== undefined)) {
        const g = dados.gramagem ?? (ex && ex.gramagem), l = dados.largura_cm ?? (ex && ex.largura_cm), f = g && l ? g * (l / 100) / 1000 : 0;
        if (!f) return erro("preço em €/m: faltam a gramagem e a largura para converter em €/kg");
        ["preco", "preco_minimo"].forEach((c) => { if (dados[c] !== undefined) dados[c] = r2(dados[c] / f); });
      }
      dados.preco_unidade = "kg";
    }
    if (!ex) {
      if (!dados.descricao) return erro("amostra nova sem descrição");
      res.novas.push({ n, ref, dados: { referencia: ref, preco_unidade: "kg", ativa: true, ...dados }, stock: stock && stock > 0 ? stock : 0 });
    } else {
      const difs = [];
      Object.entries(dados).forEach(([c, novo]) => {
        const ant = ex[c]; const igual = IMP_NUM.includes(c) ? (ant !== null && ant !== undefined && Number(ant) === novo) : typeof novo === "boolean" ? !!ant === novo : String(ant ?? "").trim() === String(novo);
        if (!igual) difs.push([c, ant, novo]);
      });
      if (difs.length) res.atualiza.push({ n, ref, id: ex.id, difs, dados: Object.fromEntries(difs.map(([c, , nv]) => [c, nv])) }); else res.iguais++;
      if (stock !== undefined && Math.abs(stock - stockDe(ex)) > 0.0005) res.alertas.push({ n, ref, excel: stock, app: stockDe(ex), descricao: ex.descricao });
    }
  });
  return res;
}
const IMP_ROT = Object.fromEntries(IMP_REGRAS.map((r) => [r[0], r[1]]));
const impVal = (c, x) => (x === null || x === undefined || x === "" ? "—" : typeof x === "boolean" ? (x ? "Sim" : "Não") : typeof x === "number" || IMP_NUM.includes(c) ? numPT(Number(x)) : String(x).length > 40 ? String(x).slice(0, 40) + "…" : String(x));
function htmlAlertas(al) {
  return al.length ? `<div class="imp-bloco aviso"><b>⚠ Stock diferente entre o ficheiro e a app (${al.length}) – não foi alterado</b>
    <table class="imp-tab"><tr><th>Referência</th><th>Excel</th><th>App</th></tr>${al.map((a) => `<tr><td>${esc(a.ref)}${a.descricao ? ` <small class="muted">${esc(a.descricao)}</small>` : ""}</td><td>${numPT(a.excel)} m</td><td>${numPT(a.app)} m</td></tr>`).join("")}</table>
    <button type="button" class="btn small" id="btnImpAlertas">⬇ Descarregar alertas (.csv)</button>
    <p class="muted">Se o valor da app estiver errado, corrija-o na ficha da amostra (entrada/saída de stock).</p></div>` : "";
}
function desenharImpPlano(p) {
  const el = $("#impResultado");
  if (p.erroGeral) { el.innerHTML = `<p class="erro">${esc(p.erroGeral)}</p>`; $("#btnImpConfirmar").disabled = true; return; }
  const nm = p.novas.length, na = p.atualiza.length, comStock = p.novas.filter((x) => x.stock > 0).length;
  el.innerHTML = `<div class="imp-resumo"><span class="imp-chip nova"><b>${nm}</b> nova${nm === 1 ? "" : "s"}</span><span class="imp-chip atual"><b>${na}</b> a atualizar</span>
      <span class="imp-chip"><b>${p.iguais}</b> sem alterações</span><span class="imp-chip ${p.alertas.length ? "aviso" : ""}"><b>${p.alertas.length}</b> alerta${p.alertas.length === 1 ? "" : "s"} de stock</span>
      <span class="imp-chip ${p.erros.length ? "erro" : ""}"><b>${p.erros.length}</b> erro${p.erros.length === 1 ? "" : "s"}</span></div>
    ${p.ignoradas.length ? `<p class="muted">Colunas ignoradas: ${esc(p.ignoradas.join(", "))}</p>` : ""}
    ${p.erros.length ? `<div class="imp-bloco erro"><b>Linhas com erro (${p.erros.length}) – não serão importadas</b><ul>${p.erros.slice(0, 50).map((e) => `<li>linha ${e.n}${e.ref ? " (" + esc(e.ref) + ")" : ""}: ${esc(e.m)}</li>`).join("")}${p.erros.length > 50 ? `<li>… e mais ${p.erros.length - 50}</li>` : ""}</ul></div>` : ""}
    ${nm ? `<div class="imp-bloco"><b>Novas amostras (${nm})</b>${comStock ? ` <small class="muted">– ${comStock} com movimento de stock inicial</small>` : ""}<ul>${p.novas.slice(0, 100).map((x) => `<li><b>${esc(x.ref)}</b> ${esc(x.dados.descricao)}${x.stock > 0 ? ` · stock inicial ${numPT(x.stock)} m` : ""}</li>`).join("")}${nm > 100 ? `<li>… e mais ${nm - 100}</li>` : ""}</ul></div>` : ""}
    ${na ? `<div class="imp-bloco"><b>A atualizar (${na})</b> <small class="muted">– só os campos preenchidos no ficheiro e diferentes dos atuais</small><ul>${p.atualiza.slice(0, 100).map((x) => `<li><b>${esc(x.ref)}</b>: ${x.difs.map(([c, a, n]) => `${esc(IMP_ROT[c] || c)} ${esc(impVal(c, a))} → <b>${esc(impVal(c, n))}</b>`).join("; ")}</li>`).join("")}${na > 100 ? `<li>… e mais ${na - 100}</li>` : ""}</ul></div>` : ""}
    ${htmlAlertas(p.alertas)}
    ${!nm && !na && !p.alertas.length && !p.erros.length ? `<p class="muted">Nada a importar: as amostras do ficheiro já estão iguais às da app.</p>` : ""}`;
  $("#btnImpConfirmar").disabled = !(nm || na); $("#btnImpConfirmar").textContent = nm || na ? `Importar (${nm} novas, ${na} a atualizar)` : "Importar";
}
$("#impResultado").addEventListener("click", (ev) => {
  if (!ev.target.closest("#btnImpAlertas") || !impPlano) return;
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const l = [["Referência", "Descrição", "Stock no Excel (m)", "Stock na app (m)"].map(q).join(";"), ...impPlano.alertas.map((a) => [a.ref, a.descricao, a.excel, a.app].map(q).join(";"))];
  descarregar(`alertas_stock_${carimbo()}.csv`, "﻿" + l.join("\r\n"), "text/csv;charset=utf-8");
});
$("#btnImportarAmo").onclick = () => {
  impPlano = null; $("#impFicheiro").value = ""; $("#impResultado").innerHTML = ""; $("#btnImpConfirmar").disabled = true; $("#btnImpConfirmar").textContent = "Importar"; $("#btnImpConfirmar").classList.remove("hidden");
  $("#impPasso1").classList.remove("hidden"); $("#modalImp").showModal();
};
$("#btnFecharImp").onclick = () => $("#modalImp").close();
$("#btnImpModelo").onclick = () => {
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const ex = ["AM-001", "Jersey penteado", "100% CO", 160, 180, "Jersey", "Amaciado", "Cru", "7,5", "6,4", "€/m", 120, 20, "A1", "Fornecedor X", "Sim", "", ""];
  descarregar("modelo_importar_amostras.csv", "﻿" + [IMP_CAB.map(q).join(";"), ex.map(q).join(";")].join("\r\n"), "text/csv;charset=utf-8");
};
$("#impFicheiro").addEventListener("change", async (ev) => {
  const f = ev.target.files[0]; if (!f) return;
  $("#btnImpConfirmar").disabled = true; impPlano = null;
  if (f.size > 8_000_000) { $("#impResultado").innerHTML = `<p class="erro">Ficheiro demasiado grande.</p>`; return; }
  if (/\.xlsx?$/i.test(f.name)) { $("#impResultado").innerHTML = `<p class="erro">Este é um ficheiro do Excel. No Excel use <b>Ficheiro → Guardar como → CSV UTF-8 (delimitado por vírgulas)</b> e escolha esse ficheiro.</p>`; return; }
  const buf = await f.arrayBuffer(); let txt;
  try { txt = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { txt = new TextDecoder("windows-1252").decode(buf); } // CSV antigo do Excel (acentos)
  txt = txt.replace(/^﻿/, "");
  const linhas = lerCsv(txt);
  if (linhas.length < 2) { $("#impResultado").innerHTML = `<p class="erro">O ficheiro não tem dados (precisa da linha de cabeçalhos e pelo menos uma amostra).</p>`; return; }
  if (linhas.length > 5001) { $("#impResultado").innerHTML = `<p class="erro">Máximo de 5000 amostras por importação.</p>`; return; }
  impPlano = planearImport(linhas); desenharImpPlano(impPlano);
});
$("#btnImpConfirmar").onclick = async () => {
  const p = impPlano; if (!p || p.erroGeral) return;
  const btn = $("#btnImpConfirmar"); btn.disabled = true; btn.textContent = "A importar…";
  const falhas = []; let nNovas = 0, nAtual = 0, nMov = 0;
  try {
    const hoje = new Date().toISOString().slice(0, 10), ids = new Map();
    for (let i = 0; i < p.novas.length; i += 100) {
      const bloco = p.novas.slice(i, i + 100);
      const { data, error } = await db.from("amostras").insert(bloco.map((x) => x.dados)).select("id,referencia");
      if (error) { falhas.push(`Novas amostras (${bloco[0].ref}…): ${error.message}`); break; }
      (data || []).forEach((r) => ids.set(String(r.referencia).toLowerCase(), r.id)); nNovas += (data || []).length;
    }
    const mov = p.novas.filter((x) => x.stock > 0 && ids.has(x.ref.toLowerCase())).map((x) => ({ amostra_id: ids.get(x.ref.toLowerCase()), data: hoje, metros: x.stock, motivo: "Stock inicial (importação)" }));
    for (let i = 0; i < mov.length; i += 200) {
      const { error } = await db.from("amostra_movimentos").insert(mov.slice(i, i + 200));
      if (error) { falhas.push("Stock inicial: " + error.message); break; } nMov += Math.min(200, mov.length - i);
    }
    for (const u of p.atualiza) {
      const { error } = await db.from("amostras").update({ ...u.dados, atualizado_em: new Date().toISOString() }).eq("id", u.id);
      if (error) falhas.push(`${u.ref}: ${error.message}`); else nAtual++;
    }
  } catch (e) { falhas.push(String(e.message || e)); }
  await carregar();
  $("#impResultado").innerHTML = `<div class="imp-bloco ${falhas.length ? "erro" : "ok"}"><b>${falhas.length ? "Importação concluída com problemas" : "✔ Importação concluída"}</b>
      <p>${nNovas} amostra${nNovas === 1 ? "" : "s"} criada${nNovas === 1 ? "" : "s"}${nMov ? ` (${nMov} com stock inicial)` : ""} · ${nAtual} atualizada${nAtual === 1 ? "" : "s"}${p.erros.length ? ` · ${p.erros.length} linha${p.erros.length === 1 ? "" : "s"} com erro ignorada${p.erros.length === 1 ? "" : "s"}` : ""}</p>
      ${falhas.length ? `<ul>${falhas.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>` : ""}</div>` + htmlAlertas(p.alertas);
  btn.classList.add("hidden");
  toast(falhas.length ? "Importação com problemas" : `Importado: ${nNovas} novas, ${nAtual} atualizadas`);
};

/* ---------- botão "Fechar" também no fim de cada janela (além do ✕ do topo) ---------- */
document.querySelectorAll("dialog").forEach((dlg) => {
  const topo = dlg.querySelector(".modal-head .btn[id^='btnFechar']"); if (!topo) return;
  const feet = dlg.querySelectorAll(".modal-foot"); let foot = feet.length ? feet[feet.length - 1] : null;
  if (!foot) { foot = document.createElement("div"); foot.className = "modal-foot"; (dlg.querySelector("form") || dlg).appendChild(foot); }
  const b = document.createElement("button"); b.type = "button"; b.className = "btn btn-fechar-fim"; b.textContent = "✕ Fechar";
  b.onclick = () => topo.click(); // reaproveita a lógica de cada janela (ex.: avisar de alterações por guardar)
  foot.appendChild(b);
});

/* ---------- PWA ---------- */
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

arrancar();


/* ---------- Análise dos cartazes: dinâmica por código, cliente, estrutura e composição (com listas ao clicar) ---------- */
const anaNorm = (s) => String(s || "").replace(/\s+/g, " ").trim().toUpperCase();
const ana = { tab: "resumo", f: {}, abertos: new Set(), ord: {} };
const ANA_ROT = { codigo: "Código", estrutura: "Estrutura", composicao: "Composição", cliente: "Cliente" };
const anaDia = (s) => (s ? new Date(s).toLocaleDateString("pt-PT") : "—");
const anaHa = (s) => (s ? Math.max(0, Math.floor((Date.now() - new Date(s).getTime()) / 864e5)) : null);
function anaLinhas() { // um registo por artigo de cada pedido, já com os filtros gerais (período, comercial, estado, pesquisa)
  const dias = +$("#anaPer").value, com = $("#anaCom").value, est = $("#anaEst").value, q = $("#anaPesq").value.trim().toLowerCase(), lim = dias ? Date.now() - dias * 864e5 : 0;
  const porId = new Map(amostras.map((x) => [x.id, x])), porRef = new Map(amostras.map((x) => [anaNorm(x.referencia), x])), r = [];
  pedidos.forEach((p) => {
    if ((lim && new Date(p.criado_em).getTime() < lim) || !passaCom(com, p.comercial_id) || (est === "env" && p.estado !== "enviado") || (est === "conf" && p.estado === "rascunho")) return;
    const cn = (p.comercial_id && comNome(p.comercial_id)) || p.comercial || "—";
    (p.cartazes_itens || []).forEach((i) => {
      const am = porId.get(i.amostra_id) || porRef.get(anaNorm(i.referencia));
      const l = { p, ref: i.referencia, refK: anaNorm(i.referencia), desc: i.descricao || (am && am.descricao) || "", estrut: anaNorm(am && am.ligamento) || "SEM ESTRUTURA", comp: anaNorm(i.composicao || (am && am.composicao)) || "SEM COMPOSIÇÃO", cli: p.cliente, cliK: anaNorm(p.cliente), com: cn, n: Number(i.cartazes) || 1, met: Number(i.metros) || 0, data: p.criado_em };
      if (!q || [l.ref, l.desc, l.estrut, l.comp, l.cli, l.com].join(" ").toLowerCase().includes(q)) r.push(l);
    });
  });
  return r;
}
function anaAgrega(linhas, chave, rot) {
  const m = new Map();
  linhas.forEach((l) => {
    const k = chave(l); let o = m.get(k); if (!o) { o = { k, rot: rot(l), desc: l.desc, estrut: l.estrut, comp: l.comp, com: l.com, cartazes: 0, metros: 0, ped: new Set(), clis: new Map(), cods: new Map(), datas: new Map(), ultimo: "" }; m.set(k, o); }
    o.cartazes += l.n; o.metros += l.met; o.ped.add(l.p.id); o.datas.set(l.p.id, l.data); if (l.data > o.ultimo) o.ultimo = l.data;
    const sub = (mm, kk, rr, extra) => { let s = mm.get(kk); if (!s) { s = { k: kk, rot: rr, cartazes: 0, ped: new Set(), ultimo: "", ...extra }; mm.set(kk, s); } s.cartazes += l.n; s.ped.add(l.p.id); if (l.data > s.ultimo) s.ultimo = l.data; };
    sub(o.clis, l.cliK, l.cli, { com: l.com }); sub(o.cods, l.refK, l.ref, { desc: l.desc, estrut: l.estrut, comp: l.comp });
  });
  return m;
}
function anaDados() {
  const base = anaLinhas(), f = ana.f;
  const linhas = base.filter((l) => (!f.codigo || l.refK === f.codigo) && (!f.estrutura || l.estrut === f.estrutura) && (!f.composicao || l.comp === f.composicao) && (!f.cliente || l.cliK === f.cliente));
  const mes = new Map(); linhas.forEach((l) => { const m = (l.data || "").slice(0, 7); if (m) mes.set(m, (mes.get(m) || 0) + l.n); });
  const ped = new Map(); linhas.forEach((l) => { let o = ped.get(l.p.id); if (!o) { o = { p: l.p, n: 0, refs: [], com: l.com }; ped.set(l.p.id, o); } o.n += l.n; if (!o.refs.includes(l.ref)) o.refs.push(l.ref); });
  return { base, linhas, art: anaAgrega(linhas, (l) => l.refK, (l) => l.ref), estr: anaAgrega(linhas, (l) => l.estrut, (l) => l.estrut), comp: anaAgrega(linhas, (l) => l.comp, (l) => l.comp),
    cli: anaAgrega(linhas, (l) => l.cliK, (l) => l.cli), artBase: anaAgrega(base, (l) => l.refK, (l) => l.ref), mes, ped, nCart: linhas.reduce((s, l) => s + l.n, 0) };
}
const anaMet = () => $("#anaMet").value;
const anaVal = (o) => (anaMet() === "pedidos" ? o.ped.size : o.cartazes);
function anaOrdena(lista, tab, cols) { const o = ana.ord[tab], c = o && cols[o.k]; return [...lista].sort(c ? (x, y) => { const a = c(x), b = c(y); return (typeof a === "string" ? a.localeCompare(b, "pt") : a - b) * o.d; } : (x, y) => anaVal(y) - anaVal(x) || y.cartazes - x.cartazes); }
const anaTh = (tab, k, t) => { const o = ana.ord[tab]; return `<th class="ana-s" data-sort="${tab}|${k}">${t}${o && o.k === k ? (o.d > 0 ? " ▲" : " ▼") : ""}</th>`; };
function anaBarras(m, titulo, filtro, topo = 8) {
  const l = [...m.values()].sort((x, y) => anaVal(y) - anaVal(x) || y.cartazes - x.cartazes).slice(0, topo), mx = Math.max(1, ...l.map(anaVal)), tot = [...m.values()].reduce((s, o) => s + anaVal(o), 0) || 1;
  return `<section class="ana-card"><h3>${titulo} <small class="muted">(clique para ver o detalhe)</small></h3>${l.length ? l.map((o, k) => `<div class="ana-b" data-f="${filtro}" data-v="${esc(o.k)}" title="${esc(o.rot)}"><span class="ana-n">${k + 1}</span><span class="ana-r">${esc(o.rot)}</span><span class="ana-t"><i style="width:${(100 * anaVal(o) / mx).toFixed(1)}%"></i></span><b>${anaVal(o)}</b><small>${(100 * anaVal(o) / tot).toFixed(0)} %</small></div>`).join("") : `<p class="muted">Sem dados.</p>`}</section>`;
}
const anaBtn = (f, v, t) => `<a href="#" class="ana-lk" data-f="${f}" data-v="${esc(v)}">${esc(t)}</a>`;
function anaSubClientes(o) {
  return `<table class="ana-tab ana-in"><thead><tr><th>Cliente</th><th>Comercial</th><th>Pedidos</th><th>Cartazes</th><th>Último</th></tr></thead><tbody>${[...o.clis.values()].sort((a, b) => b.cartazes - a.cartazes).map((c) => `<tr><td>${anaBtn("cliente", c.k, c.rot)}</td><td>${esc(c.com)}</td><td>${c.ped.size}</td><td><b>${c.cartazes}</b></td><td>${anaDia(c.ultimo)}</td></tr>`).join("")}</tbody></table>`;
}
function anaSubCliente(o, d) {
  const cods = [...o.cods.values()].sort((a, b) => b.cartazes - a.cartazes), meus = new Set(o.cods.keys());
  const sug = [...d.artBase.values()].filter((a) => !meus.has(a.k) && !(a.clis.size === 1 && a.clis.has(o.k))).sort((a, b) => b.clis.size - a.clis.size || b.cartazes - a.cartazes).slice(0, 6);
  return `<table class="ana-tab ana-in"><thead><tr><th>Código</th><th>Artigo</th><th>Estrutura</th><th>Composição</th><th>Pedidos</th><th>Cartazes</th><th>Último</th></tr></thead><tbody>${cods.map((c) => `<tr><td>${anaBtn("codigo", c.k, c.rot)}</td><td>${esc(c.desc || "—")}</td><td>${esc(c.estrut)}</td><td>${esc(c.comp)}</td><td>${c.ped.size}</td><td><b>${c.cartazes}</b></td><td>${anaDia(c.ultimo)}</td></tr>`).join("")}</tbody></table>
    ${sug.length ? `<div class="ana-sug"><b>💡 Ainda não pediu, mas é pedido por outros clientes:</b> ${sug.map((a) => `<span>${anaBtn("codigo", a.k, a.rot)} <small>(${a.clis.size} cliente${a.clis.size > 1 ? "s" : ""})</small></span>`).join("")}</div>` : ""}`;
}
function anaTabCodigos(d) {
  const C = { rot: (o) => o.rot, desc: (o) => o.desc, estrut: (o) => o.estrut, comp: (o) => o.comp, ped: (o) => o.ped.size, car: (o) => o.cartazes, cli: (o) => o.clis.size, ult: (o) => o.ultimo };
  const l = anaOrdena(d.art.values(), "cod", C);
  return `<div class="ana-tabw"><table class="ana-tab"><thead><tr><th>#</th>${anaTh("cod", "rot", "Código")}${anaTh("cod", "desc", "Artigo")}${anaTh("cod", "estrut", "Estrutura")}${anaTh("cod", "comp", "Composição")}${anaTh("cod", "ped", "Pedidos")}${anaTh("cod", "car", "Cartazes")}${anaTh("cod", "cli", "Clientes")}<th>Quem pediu</th>${anaTh("cod", "ult", "Último")}</tr></thead><tbody>
    ${l.map((o, k) => { const key = "c:" + o.k, ab = ana.abertos.has(key), cl = [...o.clis.values()].sort((a, b) => b.cartazes - a.cartazes);
      return `<tr class="ana-lin" data-x="${esc(key)}"><td>${ab ? "▾" : "▸"} ${k + 1}</td><td><b>${esc(o.rot)}</b></td><td>${esc(o.desc || "—")}</td><td>${esc(o.estrut)}</td><td>${esc(o.comp)}</td><td>${o.ped.size}</td><td><b>${o.cartazes}</b></td><td>${o.clis.size}</td><td class="ana-quem">${esc(cl.slice(0, 3).map((c) => c.rot).join(", "))}${cl.length > 3 ? " +" + (cl.length - 3) : ""}</td><td>${anaDia(o.ultimo)}</td></tr>${ab ? `<tr class="ana-sub"><td colspan="10">${anaSubClientes(o)}</td></tr>` : ""}`; }).join("") || `<tr><td colspan="10" class="muted">Nenhum resultado.</td></tr>`}</tbody></table></div><p class="muted ana-dica">Clique numa linha para ver os clientes que pediram esse código.</p>`;
}
function anaTabClientes(d) {
  const media = (o) => { const t = [...o.datas.values()].map((x) => new Date(x).getTime()).sort(); return t.length > 1 ? Math.round((t[t.length - 1] - t[0]) / 864e5 / (t.length - 1)) : null; };
  const C = { rot: (o) => o.rot, com: (o) => o.com, ped: (o) => o.ped.size, car: (o) => o.cartazes, cod: (o) => o.cods.size, ult: (o) => o.ultimo, med: (o) => media(o) ?? 99999 };
  const l = anaOrdena(d.cli.values(), "cli", C);
  return `<div class="ana-tabw"><table class="ana-tab"><thead><tr><th>#</th>${anaTh("cli", "rot", "Cliente")}${anaTh("cli", "com", "Comercial")}${anaTh("cli", "ped", "Pedidos")}${anaTh("cli", "car", "Cartazes")}${anaTh("cli", "cod", "Códigos diferentes")}${anaTh("cli", "ult", "Último pedido")}<th>Há</th>${anaTh("cli", "med", "Cadência")}</tr></thead><tbody>
    ${l.map((o, k) => { const key = "k:" + o.k, ab = ana.abertos.has(key), h = anaHa(o.ultimo), m = media(o), cor = h <= 30 ? "ok" : h <= 90 ? "med" : "mau";
      return `<tr class="ana-lin" data-x="${esc(key)}"><td>${ab ? "▾" : "▸"} ${k + 1}</td><td><b>${esc(o.rot)}</b></td><td>${esc(o.com)}</td><td>${o.ped.size}</td><td><b>${o.cartazes}</b></td><td>${o.cods.size}</td><td>${anaDia(o.ultimo)}</td><td><span class="ana-pill ${cor}">${h} d</span></td><td>${m === null ? "—" : "a cada ~" + m + " d"}</td></tr>${ab ? `<tr class="ana-sub"><td colspan="9">${anaSubCliente(o, d)}</td></tr>` : ""}`; }).join("") || `<tr><td colspan="9" class="muted">Nenhum resultado.</td></tr>`}</tbody></table></div><p class="muted ana-dica">Clique num cliente para ver os códigos que pediu e sugestões de códigos que ainda não pediu. Verde: pedido nos últimos 30 dias · amarelo: até 90 dias · vermelho: há mais de 90 dias.</p>`;
}
function anaTabPedidos(d) {
  const l = [...d.ped.values()].sort((a, b) => (b.p.criado_em > a.p.criado_em ? 1 : -1)).slice(0, 300);
  return `<div class="ana-tabw"><table class="ana-tab"><thead><tr><th>Data</th><th>Cliente</th><th>Comercial</th><th>Estado</th><th>Cartazes</th><th>Códigos</th></tr></thead><tbody>${l.map((o) => `<tr class="ana-lin" data-ped="${o.p.id}"><td>${anaDia(o.p.criado_em)}</td><td><b>${esc(o.p.cliente)}</b></td><td>${esc(o.com)}</td><td>${esc(ESTADOS_CAR[o.p.estado] || o.p.estado)}</td><td><b>${o.n}</b></td><td>${esc(o.refs.join(", "))}</td></tr>`).join("") || `<tr><td colspan="6" class="muted">Nenhum resultado.</td></tr>`}</tbody></table></div><p class="muted ana-dica">Clique num pedido para o abrir.</p>`;
}
function anaTabResumo(d) {
  const meses = [...d.mes.entries()].sort().slice(-12), mxM = Math.max(1, ...meses.map((x) => x[1]));
  const arref = [...d.cli.values()].filter((o) => anaHa(o.ultimo) > 60).sort((a, b) => b.cartazes - a.cartazes).slice(0, 8);
  return `<div class="ana-grid">${anaBarras(d.art, "Códigos mais pedidos", "codigo")}${anaBarras(d.cli, "Clientes que mais pedem", "cliente")}${anaBarras(d.estr, "Estruturas mais pedidas", "estrutura")}${anaBarras(d.comp, "Composições mais pedidas", "composicao")}
    <section class="ana-card"><h3>Cartazes por mês</h3><div class="ana-meses">${meses.map(([m, n]) => `<div title="${m}: ${n}"><b>${n}</b><i style="height:${(100 * n / mxM).toFixed(0)}%"></i><small>${m.slice(5)}/${m.slice(2, 4)}</small></div>`).join("") || '<p class="muted">Sem dados.</p>'}</div></section>
    <section class="ana-card"><h3>⏰ Clientes sem pedir há mais de 60 dias <small class="muted">(oportunidade de contacto)</small></h3>${arref.length ? arref.map((o) => `<div class="ana-ar" data-f="cliente" data-v="${esc(o.k)}"><span>${esc(o.rot)} <small class="muted">· ${esc(o.com)}</small></span><span class="ana-pill ${anaHa(o.ultimo) > 90 ? "mau" : "med"}">há ${anaHa(o.ultimo)} d</span><b>${o.cartazes}</b></div>`).join("") : '<p class="muted">Todos os clientes pediram recentemente.</p>'}</section></div>`;
}
function desenharAnaCar() {
  const d = anaDados(), fs = Object.entries(ana.f).filter(([, v]) => v);
  const nome = (f, v) => { const m = { codigo: d.artBase, estrutura: null, composicao: null, cliente: null }; if (f === "codigo") { const o = d.artBase.get(v); return o ? o.rot : v; } if (f === "cliente") { const l = d.base.find((x) => x.cliK === v); return l ? l.cli : v; } return v; };
  const TABS = [["resumo", "📈 Resumo"], ["codigos", "🏷 Códigos"], ["clientes", "👥 Clientes"], ["pedidos", "📋 Pedidos"]];
  const kp = (n, t, f) => `<div><b>${n}</b><span>${t}</span></div>`;
  $("#anaCorpo").innerHTML = `${fs.length ? `<div class="ana-chips"><span class="muted">Filtrado por:</span>${fs.map(([f, v]) => `<span class="ana-chip">${ANA_ROT[f]}: <b>${esc(nome(f, v))}</b> <button type="button" data-rm="${f}" aria-label="Remover filtro">✕</button></span>`).join("")}<button type="button" class="btn small" data-limpar="1">Limpar filtros</button></div>` : ""}
    <div class="ana-kpis">${kp(d.ped.size, "pedidos")}${kp(d.nCart, "cartazes")}${kp(d.art.size, "códigos")}${kp(d.cli.size, "clientes")}${kp(d.estr.size, "estruturas")}${kp(d.comp.size, "composições")}</div>
    <div class="ana-tabs">${TABS.map(([k, t]) => `<button type="button" class="${ana.tab === k ? "on" : ""}" data-tab="${k}">${t}</button>`).join("")}</div>
    ${!d.linhas.length ? `<div class="vazio">Sem pedidos de cartazes neste período / filtro.</div>` : ana.tab === "codigos" ? anaTabCodigos(d) : ana.tab === "clientes" ? anaTabClientes(d) : ana.tab === "pedidos" ? anaTabPedidos(d) : anaTabResumo(d)}`;
}
$("#btnAnaCar").onclick = () => { opcoesFiltroCom($("#anaCom"), new Set(pedidos.map((p) => p.comercial_id).filter(Boolean))); desenharAnaCar(); $("#modalAnaCar").showModal(); };
$("#btnFecharAnaCar").onclick = () => $("#modalAnaCar").close();
["anaPer", "anaCom", "anaEst", "anaMet"].forEach((i) => { $("#" + i).onchange = desenharAnaCar; });
$("#anaPesq").oninput = desenharAnaCar;
$("#anaCorpo").addEventListener("click", (ev) => {
  const t = ev.target; let el;
  if ((el = t.closest("[data-rm]"))) { delete ana.f[el.dataset.rm]; }
  else if (t.closest("[data-limpar]")) { ana.f = {}; }
  else if ((el = t.closest("[data-tab]"))) { ana.tab = el.dataset.tab; }
  else if ((el = t.closest("[data-sort]"))) { const [tb, k] = el.dataset.sort.split("|"), o = ana.ord[tb]; ana.ord[tb] = o && o.k === k ? { k, d: -o.d } : { k, d: ["rot", "desc", "estrut", "comp", "com"].includes(k) ? 1 : -1 }; }
  else if ((el = t.closest("[data-f]"))) { ev.preventDefault(); const f = el.dataset.f, v = el.dataset.v; ana.f[f] = ana.f[f] === v ? "" : v; if (ana.f[f]) ana.tab = f === "codigo" ? "clientes" : "codigos"; }
  else if ((el = t.closest("[data-ped]"))) { const p = pedidos.find((x) => x.id === el.dataset.ped); if (p) { $("#modalAnaCar").close(); abrirCar(p); } return; }
  else if ((el = t.closest("[data-x]"))) { const k = el.dataset.x; ana.abertos.has(k) ? ana.abertos.delete(k) : ana.abertos.add(k); }
  else return;
  desenharAnaCar();
});

/* ---------- Exportar a análise para Excel (.xlsx gerado no próprio browser, sem bibliotecas externas) ---------- */
const crcTab = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (u) => { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = crcTab[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function zipSimples(ficheiros) { // ficheiros: [{nome, txt}] — zip sem compressão
  const te = new TextEncoder(), partes = [], central = []; let off = 0;
  const u16 = (v) => [v & 255, (v >> 8) & 255], u32 = (v) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
  ficheiros.forEach((f) => {
    const nome = te.encode(f.nome), dados = te.encode(f.txt), crc = crc32(dados);
    const cab = new Uint8Array([0x50, 0x4b, 3, 4, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(dados.length), ...u32(dados.length), ...u16(nome.length), ...u16(0)]);
    partes.push(cab, nome, dados);
    central.push(new Uint8Array([0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(dados.length), ...u32(dados.length), ...u16(nome.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), nome);
    off += cab.length + nome.length + dados.length;
  });
  const tamC = central.reduce((s, x) => s + x.length, 0);
  return new Blob([...partes, ...central, new Uint8Array([0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...u16(ficheiros.length), ...u16(ficheiros.length), ...u32(tamC), ...u32(off), 0, 0])], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
const xmlEsc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "");
const colXl = (i) => { let s = ""; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
function folhaXml(linhas, larg) { // linhas: array de arrays; a 1.ª é o cabeçalho (estilo 1); números ficam numéricos
  const rows = linhas.map((r, i) => `<row r="${i + 1}">` + r.map((v, j) => { const ref = colXl(j) + (i + 1), st = i === 0 ? ' s="1"' : "";
    return typeof v === "number" ? `<c r="${ref}"${st}><v>${v}</v></c>` : `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v ?? "")}</t></is></c>`; }).join("") + "</row>").join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${larg.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${rows}</sheetData></worksheet>`;
}
function xlsxBlob(folhas) { // folhas: [{nome, linhas, larg}]
  const ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"', R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  return zipSimples([
    { nome: "[Content_Types].xml", txt: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${folhas.map((f, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>` },
    { nome: "_rels/.rels", txt: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { nome: "xl/workbook.xml", txt: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook ${ns} xmlns:r="${R}"><sheets>${folhas.map((f, i) => `<sheet name="${xmlEsc(f.nome)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>` },
    { nome: "xl/_rels/workbook.xml.rels", txt: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${folhas.map((f, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${folhas.length + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>` },
    { nome: "xl/styles.xml", txt: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet ${ns}><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF103E62"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs></styleSheet>` },
    ...folhas.map((f, i) => ({ nome: `xl/worksheets/sheet${i + 1}.xml`, txt: folhaXml(f.linhas, f.larg) }))]);
}
$("#btnAnaXlsx").onclick = () => {
  const d = anaDados(), v = anaVal, ord = (m) => [...m.values()].sort((x, y) => v(y) - v(x) || y.cartazes - x.cartazes), sel = (id) => $("#" + id).selectedOptions[0].textContent;
  const grupo = (m, tit) => { const tot = [...m.values()].reduce((s, o) => s + v(o), 0) || 1; return [["#", tit, "Pedidos", "Cartazes", "Clientes", "% (" + sel("anaMet") + ")"], ...ord(m).map((o, k) => [k + 1, o.rot, o.ped.size, o.cartazes, o.clis.size, Math.round(1000 * v(o) / tot) / 10])]; };
  const filtros = Object.entries(ana.f).filter(([, x]) => x).map(([f, x]) => ANA_ROT[f] + ": " + x).join(" · ") || "—";
  const folhas = [
    { nome: "Resumo", larg: [28, 40], linhas: [["Indicador", "Valor"], ["Período", sel("anaPer")], ["Comercial", sel("anaCom")], ["Pedidos incluídos", sel("anaEst")], ["Pesquisa", $("#anaPesq").value || "—"], ["Filtros ativos", filtros], ["Ordenado por", sel("anaMet")], ["Gerado em", new Date().toLocaleString("pt-PT")], ["Pedidos", d.ped.size], ["Cartazes", d.nCart], ["Códigos", d.art.size], ["Clientes", d.cli.size], ["Estruturas", d.estr.size], ["Composições", d.comp.size]] },
    { nome: "Códigos", larg: [6, 18, 34, 20, 30, 10, 10, 10, 50, 14], linhas: [["#", "Código", "Artigo", "Estrutura", "Composição", "Pedidos", "Cartazes", "Clientes", "Quem pediu", "Último pedido"], ...ord(d.art).map((o, k) => [k + 1, o.rot, o.desc, o.estrut, o.comp, o.ped.size, o.cartazes, o.clis.size, [...o.clis.values()].sort((a, b) => b.cartazes - a.cartazes).map((c) => c.rot + " (" + c.cartazes + ")").join(", "), anaDia(o.ultimo)])] },
    { nome: "Clientes", larg: [6, 34, 22, 10, 10, 18, 14, 10], linhas: [["#", "Cliente", "Comercial", "Pedidos", "Cartazes", "Códigos diferentes", "Último pedido", "Há (dias)"], ...ord(d.cli).map((o, k) => [k + 1, o.rot, o.com, o.ped.size, o.cartazes, o.cods.size, anaDia(o.ultimo), anaHa(o.ultimo)])] },
    { nome: "Código x Cliente", larg: [18, 32, 20, 28, 34, 22, 10, 10, 14], linhas: [["Código", "Artigo", "Estrutura", "Composição", "Cliente", "Comercial", "Pedidos", "Cartazes", "Último pedido"], ...ord(d.art).flatMap((o) => [...o.clis.values()].sort((a, b) => b.cartazes - a.cartazes).map((c) => [o.rot, o.desc, o.estrut, o.comp, c.rot, c.com, c.ped.size, c.cartazes, anaDia(c.ultimo)]))] },
    { nome: "Pedidos", larg: [12, 34, 22, 12, 10, 50], linhas: [["Data", "Cliente", "Comercial", "Estado", "Cartazes", "Códigos"], ...[...d.ped.values()].sort((a, b) => (b.p.criado_em > a.p.criado_em ? 1 : -1)).map((o) => [anaDia(o.p.criado_em), o.p.cliente, o.com, ESTADOS_CAR[o.p.estado] || o.p.estado, o.n, o.refs.join(", ")])] },
    { nome: "Estruturas", larg: [6, 28, 10, 10, 10, 16], linhas: grupo(d.estr, "Estrutura") },
    { nome: "Composições", larg: [6, 36, 10, 10, 10, 16], linhas: grupo(d.comp, "Composição") },
    { nome: "Por mês", larg: [12, 12], linhas: [["Mês", "Cartazes"], ...[...d.mes.entries()].sort().map(([m, n]) => [m, n])] }];
  const url = URL.createObjectURL(xlsxBlob(folhas)), a = document.createElement("a");
  a.href = url; a.download = "analise-cartazes-" + new Date().toISOString().slice(0, 10) + ".xlsx"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
};
