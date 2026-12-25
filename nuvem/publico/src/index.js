// Endereço público (mapas.<DOMINIO>): sem Access. Só a lista fechada do montar_site.py.
// Reserva dos Ipês (11/12/2026): /api/publico/reserva/* vai ao Worker portal-api pela ligação de serviço API
// (não passa pela porta do Access, que cobre só portal.<DOMINIO>). A CHAVE fica no banco, por ação
// (portal_api.reserva_chave, migration 0013 do PORTAL-API, ligada pelo comando único de virada): com a chave em
// 'antigo' o portal-api responde USAR_ANTIGO e a tela continua no Apps Script. Sem a ligação de serviço = 404.
// /api/servico/reserva/* (fila do worker do SIOP e do nuvemVigia do SR) também atravessa: quem chama é máquina, sem
// login do Access; a rota exige o segredo x-reserva-segredo (RESERVA_SERVICO_SEGREDO) no próprio portal-api.
// /api/publico/agenda/* (agenda do dia do responsável do pós obra, servicos.html, sem login, pela chave do link;
// PORTAL-API #10): a chave agendaDia do banco decide; em 'antigo' o portal-api responde usarAntigo.
// /api/publico/venda/* (15/12/2026, esteira da venda): o corretor preenche a parte dele em venda-corretor.html pelo link
// assinado da venda; a HyperFlow lê o texto do aviso (uma vez). A chave vendaEsteira do banco decide.
// /api/publico/clicksign/webhook (15/12/2026): aviso da Clicksign quando alguém assina; o portal-api confere o HMAC
// (segredo do webhook) e relê a situação na própria Clicksign.
// /api/publico/hf/* (24/12/2026): sinais do HyperFlow para o alerta do portal; a rota exige a chave x-hf-chave no portal-api.
// /api/publico/mcp (25/12/2026): servidor MCP do portal (assistente com a chave pessoal de cada um, só leitura); a chave
// portalMcp do banco decide e a rota exige a chave pessoal no portal-api.
const PREFIXOS_API = ["/api/publico/reserva/", "/api/servico/reserva/", "/api/publico/agenda/", "/api/publico/clicksign/",
  "/api/publico/venda/", "/api/publico/hf/", "/api/publico/mcp"];

export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    if (PREFIXOS_API.some((p) => u.pathname.startsWith(p))) {
      if (!env.API) return naoEncontrado();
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
