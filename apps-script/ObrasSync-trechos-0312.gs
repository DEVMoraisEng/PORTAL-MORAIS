/* 03/12/2026 — trechos acrescentados ao ObrasSync.gs do PORTAL-LEITURA (o arquivo inteiro só existe lá).
 * obrasGarantir() passou a chamar obrLimparDuplicadas_(false) depois do obrGarantirAtividades_(false). */

/* =====================================================================
 * 03/12/2026 — ATIVIDADES DUPLICADAS (PDF CORREÇÕES PORTAL, Obras item 3)
 * Dono: "verifica as duplicadas e excluir deixando apenas uma de cada por
 * obra; se existir duplicadas manter sempre a não finalizada caso exista".
 *
 * Por obra + Tipo (ATIVIDADES DE PROJETOS) fica UMA atividade:
 *   1) se houver alguma NÃO finalizada, fica a não finalizada (entre várias,
 *      a que tem mais itens marcados no checklist; empate = a mais antiga);
 *   2) se todas estão finalizadas, fica a que tem mais itens marcados
 *      (ex.: o Formulário de Obra que foi respondido); empate = a mais antiga.
 * As outras vão para a LIXEIRA do Notion (archived: recuperáveis por 30 dias).
 * Grupo com página criada há menos de 15 min é pulado (pode estar nascendo).
 *
 * De onde vinham (levantamento de 03/12): (a) a integração do portal criando
 * Formulário/Compatibilização em dobro ao Liberar — corrigido em 02/12 (trava
 * + reserva no obrCriarAtividade_); (b) as automações do próprio banco
 * ("Quando Tipo = X e Status = Complete, criar página") disparam de novo toda
 * vez que uma atividade já finalizada volta a ser marcada como finalizada.
 * Enquanto (b) existir, a rodada de hora em hora (obrasGarantir) limpa.
 *
 * Rodar à mão: obrasLimparDuplicadasSimular (só lista) / obrasLimparDuplicadas.
 * ===================================================================== */
function obrasLimparDuplicadasSimular() { return obrLimparDuplicadas_(true); }
function obrasLimparDuplicadas()        { return obrLimparDuplicadas_(false); }

function obrAtvStatus_(a) { return normDist_(sel_(getTol_(a.properties || {}, "Status")) || ""); }
function obrAtvFinalizada_(a) {
  var st = obrAtvStatus_(a);
  return st === "FINALIZADO" || st === "FINALIZADA" || st === "CONCLUIDO" || st === "CONCLUIDA";
}
/* itens marcados do checklist da página (até 2 níveis) */
function obrAtvMarcados_(pageId) {
  var n = 0;
  function visita(id, nivel) {
    var cur = null, voltas = 0;
    do {
      var r = obrNotionPaciente_("GET", "/blocks/" + id + "/children?page_size=100" + (cur ? "&start_cursor=" + cur : ""), null) || {};
      (r.results || []).forEach(function (b) {
        if (b.type === "to_do" && b.to_do && b.to_do.checked) n++;
        if (b.has_children && nivel < 2 && b.type !== "child_page" && b.type !== "child_database") visita(b.id, nivel + 1);
      });
      cur = r.has_more ? r.next_cursor : null;
    } while (cur && ++voltas < 10);
  }
  try { visita(pageId, 1); } catch (e) { return -1; }
  return n;
}

function obrLimparDuplicadas_(simulado) {
  var inicio = Date.now(), ORC_MS = 3 * 60000;
  var lk = LockService.getScriptLock();
  if (!lk.tryLock(60000)) { Logger.log("LIMPAR DUPLICADAS: outra rodada com a trava — fica para a próxima"); return { ok: false, motivo: "trava" }; }
  var log = [], apagadas = 0, grupos = {}, pulados = 0;
  try {
    queryAll_(ATIV_DB, {}).forEach(function (a) {
      if (a.archived || a.in_trash) return;
      var rel = ((a.properties || {})[ATIV_REL] || {}).relation || [];
      var tipo = normDist_(sel_(getTol_(a.properties || {}, "Tipo")) || "");
      if (!rel.length || !tipo) return;
      var k = semHifen_(rel[0].id) + "|" + tipo;
      (grupos[k] = grupos[k] || []).push(a);
    });
    var chaves = Object.keys(grupos).filter(function (k) { return grupos[k].length > 1; });
    chaves.forEach(function (k) {
      var lista = grupos[k];
      if (Date.now() - inicio > ORC_MS) { pulados++; return; }
      if (lista.some(function (a) { return Date.now() - new Date(a.created_time).getTime() < 15 * 60000; })) { pulados++; return; }
      var abertas = lista.filter(function (a) { return !obrAtvFinalizada_(a); });
      var cand = abertas.length ? abertas : lista;
      cand.forEach(function (a) { a._marc = cand.length > 1 ? obrAtvMarcados_(a.id) : 0; });
      cand.sort(function (x, y) {
        return (y._marc - x._marc) || (new Date(x.created_time).getTime() - new Date(y.created_time).getTime());
      });
      var fica = cand[0];
      var titulo = tituloDe_(fica.properties) + " · " + (sel_(getTol_(fica.properties, "Tipo")) || "");
      lista.forEach(function (a) {
        if (a.id === fica.id) return;
        log.push((simulado ? "apagaria " : "apagou ") + titulo + " [" + (sel_(getTol_(a.properties, "Status")) || "sem status") +
                 ", criada " + String(a.created_time).slice(0, 10) + "] — fica a " +
                 (obrAtvFinalizada_(fica) ? "finalizada" : "não finalizada") + " de " + String(fica.created_time).slice(0, 10) +
                 " (obra " + k.split("|")[0].slice(0, 8) + ")");
        if (!simulado) { obrNotionPaciente_("PATCH", "/pages/" + a.id, { archived: true }); apagadas++; Utilities.sleep(350); }
      });
    });
  } finally { lk.releaseLock(); }
  Logger.log((simulado ? "SIMULAÇÃO — " : "") + "LIMPAR DUPLICADAS: " + log.length + " atividade(s)" +
             (pulados ? " · " + pulados + " grupo(s) para a próxima rodada" : "") + "\n" + (log.join("\n") || "(nenhuma duplicada)"));
  if (apagadas) { try { avisarGitHub_("obras-atividades"); } catch (e) {} }
  return { ok: true, apagadas: apagadas, simulado: !!simulado, log: log, pulados: pulados };
}

/* 03/12: espera no 429 do Notion */
function obrNotionPaciente_(metodo, caminho, corpo) {
  for (var t = 0; ; t++) {
    try { return notion_(metodo, caminho, corpo); }
    catch (e) { if (t >= 5 || String(e).indexOf("429") < 0) throw e; Utilities.sleep(2000 * (t + 1)); }
  }
}


/* =====================================================================
 * 03/12/2026 — TERRENO DE CORTE OU ATERRO (PDF CORREÇÕES PORTAL, Obras item 4)
 * Dono: "na atividade de briefing colocar mais uma confirmação 'TERRENO DE
 * CORTE OU ATERRO' com as opções 'CORTE – ATERRO'. Criar esse mesmo item no
 * formulário de obras tendo o campo de anexo e comentário."
 *   BRIEFING           — depois da pergunta "7. Qual o tipo de cerca?":
 *                        "🧱 8. Terreno de corte ou aterro?" + Corte / Aterro
 *   FORMULÁRIO DE OBRA — depois da pergunta 5 (nivelamento):
 *                        "🏗️ 5.1 Terreno de corte ou aterro?" + Corte / Aterro +
 *                        "Resposta:" (no portal vira a caixa de comentário com
 *                        o botão de anexo, como as outras respostas)
 * Vale para o MODELO de cada um (atividades novas) e para as atividades que
 * ainda NÃO estão finalizadas. Página que já tem a pergunta é pulada.
 * Rodar: obrasCorteAterroSimular (só lista) / obrasCorteAterro.
 * ===================================================================== */
function obrasCorteAterroSimular() { return obrCorteAterro_(true); }
function obrasCorteAterro()        { return obrCorteAterro_(false); }

function obrRt_(t) { return [{ type: "text", text: { content: t } }]; }
function obrTxtBloco_(b) {
  var d = (b && b[b.type]) || {};
  return (d.rich_text || []).map(function (x) { return x.plain_text || ""; }).join("");
}
function obrFilhos_(id) {
  var out = [], cur = null, voltas = 0;
  do {
    var r = obrNotionPaciente_("GET", "/blocks/" + id + "/children?page_size=100" + (cur ? "&start_cursor=" + cur : ""), null) || {};
    out = out.concat(r.results || []);
    cur = r.has_more ? r.next_cursor : null;
  } while (cur && ++voltas < 10);
  return out;
}
/* Onde entra o bloco novo: id do bloco depois do qual inserir, ou null. */
function obrPontoCorteAterro_(blocos, qual) {
  var ehTit = function (b) { return /^heading_/.test(b.type); };
  for (var i = 0; i < blocos.length; i++) {
    var t = normDist_(obrTxtBloco_(blocos[i]));
    if (!ehTit(blocos[i])) continue;
    if (qual === "BRIEFING" && /TIPO DE CERCA/.test(t)) {
      var j = i + 1; while (j < blocos.length && blocos[j].type === "to_do") j++;
      return blocos[j - 1].id;
    }
    if (qual === "FORMULARIO" && /NIVELAMENTO INICIAL/.test(t)) {
      var k = i + 1; while (k < blocos.length && blocos[k].type !== "divider" && !ehTit(blocos[k])) k++;
      return (k < blocos.length && blocos[k].type === "divider") ? blocos[k].id : blocos[k - 1].id;
    }
  }
  return null;
}
function obrBlocosCorteAterro_(qual) {
  var todo = function (t) { return { object: "block", type: "to_do", to_do: { rich_text: obrRt_(t), checked: false } }; };
  if (qual === "BRIEFING") {
    return [{ object: "block", type: "heading_2", heading_2: { rich_text: obrRt_("🧱 8. Terreno de corte ou aterro?") } },
            todo("Corte"), todo("Aterro")];
  }
  return [{ object: "block", type: "heading_2", heading_2: { rich_text: obrRt_("🏗️ 5.1 Terreno de corte ou aterro?") } },
          { object: "block", type: "paragraph", paragraph: { rich_text: obrRt_("Marque a opção. Use a resposta abaixo para comentar e anexar fotos do terreno.") } },
          todo("Corte"), todo("Aterro"),
          { object: "block", type: "heading_2", heading_2: { rich_text: obrRt_("Resposta:") } },
          { object: "block", type: "paragraph", paragraph: { rich_text: [] } },
          { object: "block", type: "divider", divider: {} }];
}
/* modelos (templates) da base ATIVIDADES DE PROJETOS — a consulta da base não devolve modelo */
var OBR_CORTE_ATERRO_MODELOS = [
  { id: "314c5ab532d380c0acf0c47e8390446c", nome: "MODELO do BRIEFING", qual: "BRIEFING" },
  { id: "306c5ab532d3809fb284ff8e1b46f9e7", nome: "MODELO do FORMULÁRIO DE OBRA", qual: "FORMULARIO" }
];
function obrCorteAterro_(simulado) {
  var log = [], feitas = 0;
  var alvos = [];   // {id, nome, qual}
  queryAll_(ATIV_DB, {}).forEach(function (a) {
    var tipo = normDist_(sel_(getTol_(a.properties || {}, "Tipo")) || "");
    var qual = /^1\.2 /.test(tipo) || /BRIEFING/.test(tipo) ? "BRIEFING" : (/^1\.3 /.test(tipo) || /FORMULARIO DE OBRA/.test(tipo)) ? "FORMULARIO" : "";
    if (!qual || obrAtvFinalizada_(a)) return;
    alvos.push({ id: a.id, nome: tituloDe_(a.properties) + " (" + qual.toLowerCase() + ")", qual: qual });
  });
  (OBR_CORTE_ATERRO_MODELOS || []).forEach(function (m) { alvos.unshift(m); });
  alvos.forEach(function (al) {
    try {
      var blocos = obrFilhos_(al.id);
      if (blocos.some(function (b) { return /TERRENO DE CORTE OU ATERRO/.test(normDist_(obrTxtBloco_(b))); })) return;
      var depois = obrPontoCorteAterro_(blocos, al.qual);
      if (!depois) { log.push("não achei onde inserir em " + al.nome); return; }
      log.push((simulado ? "incluiria em " : "incluiu em ") + al.nome);
      if (!simulado) {
        obrNotionPaciente_("PATCH", "/blocks/" + al.id + "/children", { children: obrBlocosCorteAterro_(al.qual), after: depois });
        feitas++; Utilities.sleep(350);
      }
    } catch (e) { log.push("ERRO em " + al.nome + ": " + String(e).slice(0, 120)); }
  });
  Logger.log((simulado ? "SIMULAÇÃO — " : "") + "CORTE OU ATERRO: " + log.length + "\n" + log.join("\n"));
  return { ok: true, feitas: feitas, log: log };
}
