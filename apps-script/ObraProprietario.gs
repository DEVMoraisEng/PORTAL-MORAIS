/* NO PORTAL-LEITURA ESTE CÓDIGO ESTÁ COLADO NO FIM DO Melhorias.gs (+ a linha do opRotear_ no melhoriasRotear_). Versão 291, 03/12/2026. */
/*************************************************************************
 * ObraProprietario.gs · PORTAL-MORAIS — 03/12/2026 (PDF CORREÇÕES PORTAL)
 * -----------------------------------------------------------------------
 * Vai SÓ no PORTAL-LEITURA (é leitura). Ação nova:
 *   obraProprietario  { obraId }  → proprietário e proprietário real da obra
 *                     com os documentos do CADASTRO DE PROPRIETÁRIOS (CPF/CNPJ,
 *                     RG, nascimento, endereço, representante) e a conta
 *                     bancária (a CONTA da obra + banco/agência/conta/PIX do
 *                     cadastro).
 * Usado por: Obras › janela da obra (aba Dados e Resumo) e Mapa de Obras
 * (card "Proprietário" logo abaixo do STATUS DA OBRA).
 * Dado sensível: NUNCA vai para o dist/ público — só sai daqui, com login, e
 * só para quem tem acesso a OBRAS ou DOCUMENTOS (ou ADM/MASTER). Fica no log.
 * Ligado pela linha do opRotear_ no melhoriasRotear_ (Melhorias.gs).
 *************************************************************************/
var OP_CADASTRO_DB = "3e2c5ab532d38055a241db35f74e7bbc";   // CADASTRO DE PROPRIETÁRIOS
var OP_CAMPOS = [
  ["CPF/CNPJ", "CPF/CNPJ"], ["RG", "RG"], ["DATA DE NASCIMENTO", "Nascimento"], ["ESTADO CIVIL", "Estado civil"],
  ["NACIONALIDADE", "Nacionalidade"], ["PROFISSÃO", "Profissão"], ["ENDEREÇO / SEDE", "Endereço / sede"], ["E-MAIL", "E-mail"],
  ["REPRESENTANTE NOME", "Representante"], ["REPRESENTANTE CPF", "CPF do representante"],
  ["REPRESENTANTE RG", "RG do representante"], ["REPRESENTANTE ESTADO CIVIL", "Estado civil do representante"],
  ["REPRESENTANTE NACIONALIDADE", "Nacionalidade do representante"], ["REPRESENTANTE E-MAIL", "E-mail do representante"]
];
var OP_CONTA = [["BANCO", "Banco"], ["AGÊNCIA", "Agência"], ["CONTA", "Conta"], ["OPERAÇÃO", "Operação"], ["PIX", "PIX"]];

function opRotear_(action, sess, p) {
  if (action !== "obraProprietario") return null;
  if (!(temAcesso_(sess, "OBRAS") || temAcesso_(sess, "DOCUMENTOS") || ehAdm_(sess) || (typeof ehMaster_ === "function" && ehMaster_(sess))))
    return { ok: false, erro: "SEM_PERMISSAO" };
  return obraProprietario_(sess, p);
}

function opNome_(s) {
  return normDist_(s).replace(/[.,]/g, " ").split(" ").filter(function (w) {
    return w && ["LTDA", "ME", "EPP", "EIRELI", "SA", "S/A"].indexOf(w) < 0;
  }).join(" ");
}
function opValor_(pp) {
  if (!pp) return "";
  var t = pp.type, v = pp[t];
  if (t === "title" || t === "rich_text") return (v || []).map(function (x) { return x.plain_text || ""; }).join("").trim();
  if (t === "email" || t === "phone_number" || t === "url") return String(v || "");
  if (t === "number") return v == null ? "" : String(v);
  if (t === "select" || t === "status") return (v && v.name) || "";
  if (t === "date") return (v && v.start) || "";
  if (t === "formula") return v ? String(v[v.type] == null ? "" : v[v.type]) : "";
  return melTexto_(pp) || "";
}
function opCadastroDe_(pg) {
  var pr = pg.properties || {}, docs = [], conta = [];
  OP_CAMPOS.forEach(function (c) { var v = opValor_(melPega_(pr, c[0])); if (v) docs.push({ rotulo: c[1], valor: v }); });
  OP_CONTA.forEach(function (c) { var v = opValor_(melPega_(pr, c[0])); if (v) conta.push({ rotulo: c[1], valor: v }); });
  return { id: pg.id, nome: tituloDe_(pr), documentos: docs, conta: conta };
}

function obraProprietario_(sess, p) {
  var id = p.obraId || p.pageId;
  if (!id) return { ok: false, erro: "FALTA_PARAM" };
  var pg = notion_("GET", "/pages/" + id, null);
  var pr = pg.properties || {};
  var nomeDono = opValor_(melPega_(pr, "Proprietário")), nomeReal = opValor_(melPega_(pr, "Proprietário Real"));
  var rel = melPega_(pr, "PROPRIETÁRIO (CADASTRO)");
  var relId = rel && rel.type === "relation" && (rel.relation || [])[0] ? rel.relation[0].id : "";
  var cadastro = queryAll_(OP_CADASTRO_DB, {});
  var porNome = function (nome) {
    if (!nome) return null;
    var alvo = opNome_(nome), achado = null;
    cadastro.forEach(function (c) { if (!achado && opNome_(tituloDe_(c.properties || {})) === alvo) achado = c; });
    return achado;
  };
  var acharId = function (pid) {
    var a = null; cadastro.forEach(function (c) { if (!a && String(c.id).replace(/-/g, "") === String(pid).replace(/-/g, "")) a = c; });
    return a;
  };
  var c1 = (relId && acharId(relId)) || porNome(nomeDono);
  var c2 = porNome(nomeReal);
  var donos = [{ papel: "Proprietário", nome: nomeDono || (c1 ? tituloDe_(c1.properties) : ""), cadastro: c1 ? opCadastroDe_(c1) : null }];
  if (nomeReal) donos.push({ papel: "Proprietário real", nome: nomeReal, cadastro: c2 ? opCadastroDe_(c2) : null,
                             mesmo: !!(c1 && c2 && c1.id === c2.id) });
  console.log("OBRA PROPRIETÁRIO: " + sess.u + " viu os documentos do proprietário da obra " + id);
  return { ok: true, obraId: pg.id, contaObra: opValor_(melPega_(pr, "CONTA")) || "", donos: donos };
}
