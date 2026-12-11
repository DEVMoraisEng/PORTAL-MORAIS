// Endereço público (mapas.<DOMINIO>): sem Access. Só a lista fechada do montar_site.py.
// Reserva dos Ipês (11/12/2026): /api/publico/reserva/* vai ao Worker portal-api pela ligação de serviço API
// (não passa pela porta do Access, que cobre só portal.<DOMINIO>). CHAVE: a variável RESERVA_API tem de ser
// exatamente "sim"; qualquer outro valor (ou faltando a ligação) = 404, e as telas continuam no Apps Script.
// Ligar = trocar RESERVA_API para "sim" no wrangler.jsonc e publicar; voltar = "nao" e publicar.
const PREFIXO_API = "/api/publico/reserva/";

export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    if (u.pathname.startsWith(PREFIXO_API)) {
      if (env.RESERVA_API !== "sim" || !env.API) return naoEncontrado();
      return env.API.fetch(new Request(u.toString(), req));
    }
    // raiz do endereço público: o mapa de vendas (o resto da lista fechada é link direto)
    if (u.pathname === "/") { u.pathname = "/SITE-DE-VENDAS/"; return Response.redirect(u.toString(), 302); }
    if (u.pathname.endsWith("/")) {
      u.pathname += "index.html";
      const r = await env.ASSETS.fetch(new Request(u, req));
      if (r.status !== 404) return r;
    } else if (!u.pathname.split("/").pop().includes(".")) {
      u.pathname += "/";
      return Response.redirect(u.toString(), 302);
    }
    return naoEncontrado();
  },
};

function naoEncontrado() {
  return new Response("Página não encontrada", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
}
