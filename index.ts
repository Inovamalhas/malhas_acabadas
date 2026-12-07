// Função do Supabase: envia o pedido de cartazes (PDF em anexo).
// - Só aceita pedidos de utilizadores com sessão válida (login na app).
// - O cliente (lido da base de dados) recebe um email só para ele, sem observações internas.
//   O utilizador que envia + cópias extra (validadas, máx. 6) recebem um segundo email, igual + observações internas.
// - Envia através do Resend (https://resend.com). Segredos configurados no Supabase:
//     RESEND_API_KEY  (obrigatório)  chave API do Resend
//     EMAIL_FROM      (obrigatório)  ex.: Inova Malhas <comercial@inovamalhas.pt>  (domínio verificado no Resend)
//     EMAIL_BCC       (opcional)     cópia oculta adicional
// As respostas do cliente vão para o email do utilizador que enviou (reply_to).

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

export async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ erro: "Método não permitido." }, 405);
  try {
    const base = Deno.env.get("SUPABASE_URL")!;
    const auth = req.headers.get("Authorization") ?? "";
    const apikey = req.headers.get("apikey") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "";

    // 1) quem chama tem de ter uma sessão válida
    const u = await fetch(`${base}/auth/v1/user`, { headers: { Authorization: auth, apikey } });
    if (!u.ok) return json({ erro: "Sessão inválida. Volte a entrar na app." }, 401);
    const user = await u.json();

    const { pedido_id, assunto, mensagem, copias, pdf_base64, pdf_nome, obs_internas, comercial } = await req.json();
    if (!UUID.test(String(pedido_id))) return json({ erro: "Pedido inválido." }, 400);
    if (!assunto || !mensagem || String(mensagem).length > 8000 || String(assunto).length > 200) {
      return json({ erro: "Assunto ou mensagem em falta (ou demasiado longos)." }, 400);
    }

    const b64 = String(pdf_base64 ?? "");
    if (!b64 || b64.length > 7_000_000 || !/^[A-Za-z0-9+/=]+$/.test(b64)) return json({ erro: "PDF em falta ou inválido." }, 400);
    const nomePdf = String(pdf_nome ?? "pedido-cartazes.pdf").replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 80) || "pedido-cartazes.pdf";
    const obsInt = String(obs_internas ?? "").trim();
    const com = String(comercial ?? "").trim().slice(0, 120);
    if (obsInt.length > 4000) return json({ erro: "Observações internas demasiado longas." }, 400);
    const extra = Array.isArray(copias) ? copias.map((e) => String(e).trim()).filter(Boolean) : [];
    if (extra.length > 6 || extra.some((e) => !EMAIL.test(e))) return json({ erro: "Emails de cópia inválidos (máximo 6)." }, 400);

    // 2) ler o pedido com o token do utilizador (aplica-se a segurança RLS)
    const rest = (path: string, init: RequestInit = {}) =>
      fetch(`${base}/rest/v1/${path}`, {
        ...init,
        headers: { Authorization: auth, apikey, "Content-Type": "application/json", ...(init.headers ?? {}) },
      });
    const r = await rest(`cartazes_pedidos?id=eq.${pedido_id}&select=id,email,cliente`);
    const linhas = r.ok ? await r.json() : [];
    if (!linhas.length) return json({ erro: "Pedido não encontrado." }, 404);
    const destino = String(linhas[0].email ?? "").trim();
    if (!EMAIL.test(destino)) return json({ erro: "O email do cliente não é válido." }, 400);

    // 3) enviar
    const key = Deno.env.get("RESEND_API_KEY");
    const from = Deno.env.get("EMAIL_FROM");
    if (!key || !from) return json({ erro: "Envio de email não configurado (faltam RESEND_API_KEY / EMAIL_FROM no Supabase)." }, 500);
    const bcc = Deno.env.get("EMAIL_BCC");
    const minusc = (s: string) => s.toLowerCase();
    const equipa = [...new Set([user?.email, ...extra].filter((e): e is string => !!e && EMAIL.test(e)).map(minusc))]
      .filter((e) => e !== minusc(destino));
    const enviar = (corpo: Record<string, unknown>) =>
      fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify(corpo),
      });
    const anexos = [{ filename: nomePdf, content: b64 }];
    // 3a) email ao cliente: SÓ o cliente, texto exato, sem observações internas
    const paraCliente: Record<string, unknown> = {
      from, to: [destino], subject: String(assunto), text: String(mensagem), html: paraHtml(String(mensagem)), attachments: anexos,
    };
    if (user?.email) paraCliente.reply_to = user.email;
    if (bcc) paraCliente.bcc = [bcc];
    const res = await enviar(paraCliente);
    if (!res.ok) {
      const detalhe = await res.text();
      await rest(`cartazes_pedidos?id=eq.${pedido_id}`, { method: "PATCH", body: JSON.stringify({ email_erro: detalhe.slice(0, 500) }) });
      return json({ erro: "O serviço de email recusou o envio: " + detalhe.slice(0, 300) }, 502);
    }
    // 3b) email interno (utilizador + cópias): o mesmo texto e PDF + observações internas
    let aviso: string | null = null;
    if (equipa.length) {
      const nomeU = String(user?.user_metadata?.nome ?? user?.user_metadata?.full_name ?? user?.user_metadata?.name ?? "").trim();
      const quem = nomeU ? `${nomeU} (${user?.email ?? ""})` : String(user?.email ?? "utilizador desconhecido");
      const textoInt = String(mensagem) + ((obsInt || com) ? `\n\n----------------------------------------\nOBSERVAÇÕES INTERNAS (não enviadas ao cliente)\n${com ? `Comercial: ${com}\n` : ""}Pedido feito por: ${quem}${obsInt ? `\n${obsInt}` : ""}` : "");
      // largura máx. 600 px (cabe numa folha A4 ao imprimir); tabela com borda tracejada azul da empresa
      const caixaInt = (obsInt || com)
        ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;margin-top:8px"><tr><td style="box-sizing:border-box;border:2px dashed #103E62;background:#f4f7fa;padding:10px 12px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.45;color:#111827;word-break:break-word;overflow-wrap:anywhere"><b style="color:#103E62">OBSERVAÇÕES INTERNAS</b> <i>(não enviadas ao cliente)</i><br>${com ? `<b>Comercial:</b> ${esc(com)}<br>` : ""}<b>Pedido feito por:</b> ${esc(quem)}${obsInt ? `<br><br>${esc(obsInt).replace(/\n/g, "<br>")}` : ""}</td></tr></table>` : "";
      const htmlInt = `<div style="max-width:600px">${paraHtml(String(mensagem))}</div>` + caixaInt;
      const paraEquipa: Record<string, unknown> = {
        from, to: equipa, subject: `[Cópia interna] ${String(assunto)}`, text: textoInt, html: htmlInt, attachments: anexos,
      };
      if (user?.email) paraEquipa.reply_to = user.email;
      const r2 = await enviar(paraEquipa);
      if (!r2.ok) aviso = "o email ao cliente foi enviado, mas a cópia interna falhou: " + (await r2.text()).slice(0, 200);
    }

    // 4) registar o envio
    await rest(`cartazes_pedidos?id=eq.${pedido_id}`, {
      method: "PATCH",
      body: JSON.stringify({ email_enviado_em: new Date().toISOString(), email_erro: null, assunto: String(assunto), mensagem: String(mensagem) }),
    });
    // um rascunho passa a "confirmado" ao ser enviado ao cliente (não mexe em pedidos já confirmados/enviados)
    await rest(`cartazes_pedidos?id=eq.${pedido_id}&estado=eq.rascunho`, { method: "PATCH", body: JSON.stringify({ estado: "a_preparar" }) });
    return json({ ok: true, para: destino, copia: equipa, aviso });
  } catch (e) {
    return json({ erro: "Erro inesperado: " + (e instanceof Error ? e.message : String(e)) }, 500);
  }
}

Deno.serve(handler);
