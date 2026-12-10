// Função do Supabase: envia o ORÇAMENTO (PDF em anexo).
// - Só aceita pedidos de utilizadores com sessão válida (login na app).
// - Só envia se o orçamento estiver aprovado pelo comercial e todas as linhas a enviar estiverem registadas pela gerência (verificado na base de dados).
// - O utilizador que envia + cópias (ex.: geral@inovamalhas.pt, joao.castro@inovamalhas.pt; máx. 8) recebem um email
//   "[Cópia interna]" com o PDF e as observações internas.
// - O cliente só recebe o email (sem observações internas) se "enviar_cliente" for verdadeiro.
// Segredos no Supabase (os mesmos da função de cartazes): RESEND_API_KEY, EMAIL_FROM, EMAIL_BCC (opcional)

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-retry-count, traceparent, tracestate, baggage",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (obj: unknown, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { ...cors, "Content-Type": "application/json" } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$/;
const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function paraHtml(texto: string) {
  const blocos = texto.trim().split(/\n{2,}/).map((b) => {
    const linhas = b.split("\n").map((l) => esc(l));
    return `<p style="margin:0 0 14px">${linhas.join("<br>")}</p>`;
  });
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#111827">${blocos.join("")}</div>`;
}
const fmtData = (iso?: string | null) => (iso ? new Date(iso).toLocaleString("pt-PT", { timeZone: "Europe/Lisbon" }) : "");

export async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ erro: "Método não permitido." }, 405);
  try {
    const base = Deno.env.get("SUPABASE_URL")!;
    const auth = req.headers.get("Authorization") ?? "";
    const apikey = req.headers.get("apikey") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "";

    const u = await fetch(`${base}/auth/v1/user`, { headers: { Authorization: auth, apikey } });
    if (!u.ok) return json({ erro: "Sessão inválida. Volte a entrar na app." }, 401);
    const user = await u.json();

    const { orcamento_id, assunto, mensagem, copias, enviar_cliente: enviar_cliente_in, pdf_base64, pdf_nome, obs_internas, comercial, tipo, linhas_internas } = await req.json();
    const pedido = tipo === "pedido"; // aviso de pedido criado (PDF provisório, sem preços): só equipa, sem exigir aprovações
    const enviar_cliente = !pedido && !!enviar_cliente_in;
    if (!UUID.test(String(orcamento_id))) return json({ erro: "Orçamento inválido." }, 400);
    if (!assunto || !mensagem || String(mensagem).length > 8000 || String(assunto).length > 200) {
      return json({ erro: "Assunto ou mensagem em falta (ou demasiado longos)." }, 400);
    }
    const b64 = String(pdf_base64 ?? "");
    if (!b64 || b64.length > 7_000_000 || !/^[A-Za-z0-9+/=]+$/.test(b64)) return json({ erro: "PDF em falta ou inválido." }, 400);
    const nomePdf = String(pdf_nome ?? "orcamento.pdf").replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 80) || "orcamento.pdf";
    const obsInt = String(obs_internas ?? "").trim();
    // acabamento / observações INTERNOS por linha de cor (só vão no email da equipa)
    const linhasIntern: string[] = (Array.isArray(linhas_internas) ? linhas_internas : []).slice(0, 80).map((l: any) =>
      [String(l?.ref ?? "").slice(0, 80), l?.acabamento ? `Acabamento: ${String(l.acabamento).slice(0, 300)}` : "", l?.obs ? `Obs.: ${String(l.obs).slice(0, 500)}` : ""].filter(Boolean).join(" · "))
      .filter((t: string) => t.includes("Acabamento:") || t.includes("Obs.:"));
    const com = String(comercial ?? "").trim().slice(0, 120);
    if (obsInt.length > 4000) return json({ erro: "Observações internas demasiado longas." }, 400);
    const extra = Array.isArray(copias) ? copias.map((e) => String(e).trim()).filter(Boolean) : [];
    if (extra.length > 8 || extra.some((e) => !EMAIL.test(e))) return json({ erro: "Emails de cópia inválidos (máximo 8)." }, 400);

    const rest = (path: string, init: RequestInit = {}) =>
      fetch(`${base}/rest/v1/${path}`, {
        ...init,
        headers: { Authorization: auth, apikey, "Content-Type": "application/json", ...(init.headers ?? {}) },
      });
    const r = await rest(`orcamentos?id=eq.${orcamento_id}&select=id,seq,email,cliente,aprov_comercial_por,aprov_comercial_em,aprov_orcamentista_por,aprov_orcamentista_em`);
    const linhas = r.ok ? await r.json() : [];
    if (!linhas.length) return json({ erro: "Orçamento não encontrado." }, 404);
    const o = linhas[0];
    // linhas a enviar (incluir = true) que a gerência ainda não registou
    const rc = await rest(`orcamentos_cores?select=id,incluir,gerencia_aprovado_em,orcamentos_artigos!inner(orcamento_id)&orcamentos_artigos.orcamento_id=eq.${orcamento_id}&incluir=eq.true`);
    const incl: Array<{ gerencia_aprovado_em: string | null }> = rc.ok ? await rc.json() : [];
    const porRegistar = incl.filter((x) => !x.gerencia_aprovado_em).length;
    if (!pedido) {
      if (!o.aprov_comercial_em) return json({ erro: "O orçamento ainda não está aprovado pelo comercial." }, 400);
      if (!incl.length) return json({ erro: "Não há linhas selecionadas para enviar." }, 400);
      if (porRegistar) return json({ erro: `Há ${porRegistar} linha(s) por registar pela gerência.` }, 400);
    }
    const destinoCliente = String(o.email ?? "").trim();
    if (enviar_cliente && !EMAIL.test(destinoCliente)) return json({ erro: "O email do cliente não é válido." }, 400);

    const key = Deno.env.get("RESEND_API_KEY");
    const from = Deno.env.get("EMAIL_FROM");
    if (!key || !from) return json({ erro: "Envio de email não configurado (faltam RESEND_API_KEY / EMAIL_FROM no Supabase)." }, 500);
    const bcc = Deno.env.get("EMAIL_BCC");
    const minusc = (s: string) => s.toLowerCase();
    const equipa = [...new Set([user?.email, ...extra].filter((e): e is string => !!e && EMAIL.test(e)).map(minusc))]
      .filter((e) => !enviar_cliente || e !== minusc(destinoCliente));
    if (!enviar_cliente && !equipa.length) return json({ erro: "Sem destinatários." }, 400);
    const enviar = (corpo: Record<string, unknown>) =>
      fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify(corpo),
      });
    const anexos = [{ filename: nomePdf, content: b64 }];

    // 1) email ao cliente (opcional): só o cliente, sem observações internas
    if (enviar_cliente) {
      const paraCliente: Record<string, unknown> = {
        from, to: [destinoCliente], subject: String(assunto), text: String(mensagem), html: paraHtml(String(mensagem)), attachments: anexos,
      };
      if (user?.email) paraCliente.reply_to = user.email;
      if (bcc) paraCliente.bcc = [bcc];
      const res = await enviar(paraCliente);
      if (!res.ok) {
        const detalhe = await res.text();
        await rest(`orcamentos?id=eq.${orcamento_id}`, { method: "PATCH", body: JSON.stringify({ email_erro: detalhe.slice(0, 500) }) });
        return json({ erro: "O serviço de email recusou o envio: " + detalhe.slice(0, 300) }, 502);
      }
    }

    // 2) email da equipa: o mesmo texto e PDF + comercial, aprovações e observações internas
    let aviso: string | null = null;
    if (equipa.length) {
      const nomeU = String(user?.user_metadata?.nome ?? user?.user_metadata?.full_name ?? user?.user_metadata?.name ?? "").trim();
      const quem = nomeU ? `${nomeU} (${user?.email ?? ""})` : String(user?.email ?? "utilizador desconhecido");
      const aprov = pedido ? ["Estado: aguarda indicação de preços (gerência)."] : [
        `Aprovado pelo comercial: ${o.aprov_comercial_por ?? ""} · ${fmtData(o.aprov_comercial_em)}`,
        `Preços registados pela gerência: ${incl.length} linha(s).`,
      ];
      const dest = enviar_cliente ? `Enviado também ao cliente (${destinoCliente}).` : "NÃO foi enviado ao cliente (apenas à equipa).";
      const linhasInt = [com ? `Comercial: ${com}` : "", `Enviado por: ${quem}`, ...aprov, dest].filter(Boolean);
      const textoInt = String(mensagem) + `\n\n----------------------------------------\nINFORMAÇÃO INTERNA (não enviada ao cliente)\n${linhasInt.join("\n")}${linhasIntern.length ? `\n\nLinhas (acabamento / observações internas):\n- ${linhasIntern.join("\n- ")}` : ""}${obsInt ? `\n\nObservações internas:\n${obsInt}` : ""}`;
      const htmlInt = `<div style="max-width:600px">${paraHtml(String(mensagem))}</div>` +
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;margin-top:8px"><tr><td style="box-sizing:border-box;border:2px dashed #103E62;background:#f4f7fa;padding:10px 12px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.45;color:#111827;word-break:break-word;overflow-wrap:anywhere"><b style="color:#103E62">INFORMAÇÃO INTERNA</b> <i>(não enviada ao cliente)</i><br>${linhasInt.map((l) => esc(l)).join("<br>")}${linhasIntern.length ? `<br><br><b>Linhas (acabamento / observações internas):</b><br>${linhasIntern.map((l) => "• " + esc(l)).join("<br>")}` : ""}${obsInt ? `<br><br><b>Observações internas:</b><br>${esc(obsInt).replace(/\n/g, "<br>")}` : ""}</td></tr></table>`;
      const paraEquipa: Record<string, unknown> = {
        from, to: equipa, subject: `${pedido ? "" : "[Cópia interna] "}${String(assunto)}`, text: textoInt, html: htmlInt, attachments: anexos,
      };
      if (user?.email) paraEquipa.reply_to = user.email;
      const r2 = await enviar(paraEquipa);
      if (!r2.ok) {
        const det = (await r2.text()).slice(0, 300);
        if (!enviar_cliente) {
          await rest(`orcamentos?id=eq.${orcamento_id}`, { method: "PATCH", body: JSON.stringify({ email_erro: det }) });
          return json({ erro: "O serviço de email recusou o envio: " + det }, 502);
        }
        aviso = "o email ao cliente foi enviado, mas a cópia interna falhou: " + det.slice(0, 200);
      }
    }

    // 3) registar o envio
    if (!pedido) await rest(`orcamentos?id=eq.${orcamento_id}`, {
      method: "PATCH",
      body: JSON.stringify({ estado: "enviado", email_enviado_em: new Date().toISOString(), email_erro: null }),
    });
    return json({ ok: true, cliente: enviar_cliente ? destinoCliente : null, equipa, aviso });
  } catch (e) {
    return json({ erro: "Erro inesperado: " + (e instanceof Error ? e.message : String(e)) }, 500);
  }
}

Deno.serve(handler);
