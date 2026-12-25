/* app.js · Morais Engenharia — camada comum (sessão + offline + sync) */

const API   = "https://script.google.com/macros/s/AKfycbwvMnVHZd7y5k-GP8_Dg9zkWyD2fqqH8UI4gaXsQ0iJnm9QNSsyyUhODFMyMW6BfAk/exec";

/* ===================== SEGUNDA IMPLANTAÇÃO: ESCRITA (set/26) ==============
 * MEDIDO EM 03/09/2026: dois PROJETOS diferentes do Apps Script, publicados
 * pela mesma conta, executam em paralelo. Um doGet segurando 20 s num projeto
 * não atrasou nada num doGet do outro.
 *
 * Era essa a causa do "quando tem ação simultânea a criação fica
 * comprometida": tudo passava por uma implantação só, e o Apps Script atende
 * uma execução por vez por implantação. Uma criação de 1,4 s ficava atrás de
 * uma leitura de 12 s que a própria tela tinha pedido sozinha.
 *
 * Agora existem duas URLs. A de baixo é do projeto PORTAL-ESCRITA, que roda o
 * MESMO Code.gs com PAPEL = "ESCRITA". Escrita e leitura deixam de disputar a
 * mesma fila, no servidor e aqui no navegador (ver as duas faixas mais
 * abaixo).
 *
 * ENQUANTO A SEGUNDA IMPLANTAÇÃO NÃO EXISTIR, deixe a constante vazia (""):
 * tudo volta a sair pela URL única, exatamente como antes desta mudança.
 * =================================================================== */
const API_ESCRITA = "https://script.google.com/macros/s/AKfycbyoEOQfmuuN_jG817TeDK_aVMv6BiD6WFv61ZkgulUQBgYfxxyYPttzv1AMH2PcmZ31Jw/exec";

/* Ações que devem sair pela implantação de ESCRITA. Precisa bater com
   ACOES_ESCRITA + ACOES_CRIACAO do Code.gs. Ação nova que grave entra aqui
   também — se esquecer, ela continua funcionando, só que pela fila errada. */
const ACOES_NA_ESCRITA = [
  "baixa", "updateVenda", "criarVenda", "excluirVenda", "distrato", "novaOpcao",
  /* out/26 — prévia e estado do distrato disparam/leem o robô do Mais Controle (GITHUB_TOKEN):
     só a ESCRITA precisa ter o código novo e o token */
  "distratoPrevia", "distratoEstado",
  "upload", "comentarioNovo", "gerarAtividadesGcap",
  "ligUpdate", "ligAnexar", "ligBaixa", "ligVendaUpdate", "ligExcluir", "ligCriar",
  "posObraServicoNovo", "posObraAtvUpdate", "posObraUpdate", "posObraAnexar",
  "posObraRetornoExcluir", "posObraAtvExcluir", "posObraNovo",
  "posObraEndereco",   /* 23/10/26: ADM troca endereço/casa (PosObraEndereco.gs, só na ESCRITA) */
  /* set/26 r2 — simsUnidadeUpdate NAO entra aqui, de proposito.
     Na rodada anterior ela foi movida para a faixa de ESCRITA e o "Salvar
     tudo" passou a devolver NAO_AUTORIZADO: a implantacao de LEITURA
     respondeu normalmente no diagnostico (HTTP 200 + JSON), a de ESCRITA
     recusou a sessao. Enquanto o SESSION_SECRET dos dois projetos nao for
     confirmado identico, a gravacao de unidade sai pela MESMA implantacao
     que ja funciona. Nao mover esta acao sem antes conferir o ping da
     implantacao de escrita. */
  /* opStatus e posObraValidarAdm NÃO gravam, mas acompanham uma criação e
     precisam da mesma faixa livre — perguntar "criou?" na fila das leituras
     seria esperar atrás da leitura que atrapalhou a criação. */
  "opStatus", "posObraValidarAdm",
  /* GESTÃO DE DOCUMENTOS (set/26). Mesma regra: ação que GRAVA sai pela
     implantação de ESCRITA, para não esperar atrás de uma leitura longa.
     Precisa bater com ACOES_DOCS_ESCRITA do documentos.gs. */
  "docUpdate", "docBaixa", "docAnexar", "docNovo", "docExcluir",
  /* OBRAS (23/09/26). As gravações da aba de obras estavam saindo pela
     LEITURA e ficavam atrás do checklist das atividades (a leitura mais pesada
     da tela) — era o "Não salvou: sem conexão" ao trocar o STATUS. Agora saem
     pela ESCRITA. Ficam na LEITURA, de propósito: "obraNova" e "obraLiberar",
     porque é lá que mora o ObrasSync.gs (atividades e Compatibilização).
     obraVivo e obraComentarios não gravam, mas são curtas e acompanham uma
     gravação: não podem esperar atrás do checklist. */
  "obraUpdate", "obraAtvUpdate", "obraAtvCheck", "obraAtvAcao", "obraLigacoes",
  /* 24/09/26: obraComentarios e obraComentarioNovo SAÍRAM daqui — os
     comentários ficam prontos no cache da LEITURA (aquecimento), e o
     comentário novo precisa apagar a cópia no MESMO projeto que a serve. */
  "obraConta", "obraVivo", "investidorUpdate",
  /* anexo das ligações: pedido curto (só assina o link); na fila das
     leituras ele esperava o ligSensiveis inteiro — era o PDF de 2 minutos */
  "ligArquivo"
  /* ===== POR QUE "agendaLink" E "docAgendaLink" SAÍRAM DAQUI (set/26) =====
     Os dois GRAVAM (a chave do link vai numa Propriedade do script), então
     por hábito estavam na faixa de ESCRITA. Só que a chave é gravada num
     projeto e LIDA no outro: as telas sem login (servicos.html do pós obra e
     demandas.html da gestão de documentos) chamam a URL padrão, que é a de
     LEITURA — e Propriedade do script é POR PROJETO.

     Resultado: o link era gerado na ESCRITA, a tela procurava a chave na
     LEITURA, não achava e respondia "Este link não vale mais". Era isso, e
     não link vencido nem falta de publicação.

     Gerar link é raro e rápido; ficar na fila das leituras não custa nada. */

  /* r33: "forcarAtualizacao" NÃO entra aqui, e não é esquecimento. O que ela
     limpa é o cache do CacheService, que é POR PROJETO do Apps Script — limpar
     na implantação de ESCRITA não mexeria em nada do que as telas leem, que
     sai da implantação de LEITURA. Ela precisa sair pela URL padrão. */
];
function ehAcaoDeEscrita(action){ return ACOES_NA_ESCRITA.indexOf(action) >= 0; }
function urlDe(action){
  return (API_ESCRITA && ehAcaoDeEscrita(action)) ? API_ESCRITA : API;
}
const LOGIN = "login.html";
const KEY   = "morais_sessao";
const FILA  = "morais_fila";
/* v2: o formato dos dados mudou (dist/*.json em vez do endpoint do Apps
   Script). Trocar o prefixo descarta o cache antigo em vez de pintar a tela
   com campos que não existem mais — era o "undefined trim." do dashboard. */
const CPRE  = "morais_cache_v2_";

/* ---------- sessão ---------- */
function sessao(){ try{ return JSON.parse(localStorage.getItem(KEY)||sessionStorage.getItem(KEY)||"null"); }catch(e){ return null; } }
/* 11/12/26 — no endereço novo, o login.html entra sozinho com o crachá da Cloudflare (/api/sessao).
   Só apagar a sessão daqui religava a pessoa no mesmo usuário: Sair precisa encerrar o crachá também. */
const SAIR_CLOUDFLARE = "/cdn-cgi/access/logout";
function sair(){ localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); location.href = (location.hostname === "portal.moraisengenhariaeconstrucao.com") ? SAIR_CLOUDFLARE : LOGIN; }
/* 01/10/26 — SESSÃO VENCIDA. O token vale 30 dias a partir do login, mas a leitura vem do dist/
   (sem passar pelo servidor): quem só olhava nunca percebia que tinha vencido, e a primeira gravação
   voltava "sessão expirada". Agora: (1) o servidor devolve um token novo (tokenNovo) faltando menos
   de 15 dias e esta tela troca sozinha; (2) token já vencido manda direto para o login, em vez de
   deixar a pessoa preencher e perder. */
function tokenExp(tok){
  try{
    const p=String(tok||"").split(".")[0]; if(!p) return 0;
    const b=p.replace(/-/g,"+").replace(/_/g,"/"); const pad=b+"===".slice((b.length+3)%4);
    const txt=decodeURIComponent(Array.prototype.map.call(atob(pad),c=>"%"+("00"+c.charCodeAt(0).toString(16)).slice(-2)).join(""));
    return Number(JSON.parse(txt).exp)||0;
  }catch(e){ return 0; }
}
function sessaoVencida(s){ const e=tokenExp(s&&s.token); return !!(e && Date.now()>e); }
function atualizarToken(novo){
  if(!novo) return;
  [localStorage, sessionStorage].forEach(st=>{
    try{ const raw=st.getItem(KEY); if(!raw) return; const o=JSON.parse(raw); if(o&&o.token){ o.token=novo; st.setItem(KEY, JSON.stringify(o)); } }catch(e){}
  });
}
function irParaLogin(){ localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); location.href=LOGIN; }
function exigirSessao(){ const s=sessao(); if(!s||!s.token||sessaoVencida(s)){ irParaLogin(); } return s; }
/* MASTER vê TODOS os sistemas do hub (Vendas etc.), como o ADM — é um perfil
   de diretor. O que ele não pode é MEXER: não edita endereço nem dá baixa em
   atividade (ver ehMaster no vendas.html). GERAL continua limitado ao que
   estiver na coluna ACESSOS do LOGINS.

   TESTES: perfil de conferência. Enxerga tudo, como o ADM, e a coluna ACESSOS
   pode ficar vazia — é justamente pra dar a volta na tela inteira. O que ele
   NÃO faz é gravar: os campos abrem normalmente (a ideia é ver o que apareceria
   como editável para cada perfil), mas o Apps Script recusa toda escrita com
   MODO_TESTE. A trava de verdade é lá no servidor; aqui é só o aviso. */
const TIPOS_VEEM_TUDO = ["ADM","MASTER","TESTES"];
function tipoDe(s){ return String((s&&s.tipo)||"").toUpperCase(); }
function podeAcessar(s, chave){
  if(!s) return false;
  /* 25/09/26: compara sem acento, caixa e espaço sobrando — uma opção
     "OBRAS " (com espaço) na coluna ACESSOS escondia o botão sem aviso */
  const nz=x=>String(x||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase().replace(/\s+/g," ").trim();
  return TIPOS_VEEM_TUDO.indexOf(tipoDe(s))>=0 || (s.acessos||[]).some(a=>nz(a)===nz(chave));
}
/* ---------- ACESSO NOVO QUE NÃO CHEGAVA NA TELA (set/26) ----------
 * A sessão gravada no navegador (tipo + ACESSOS) era escrita UMA VEZ, no
 * login, e nunca mais. O servidor até relia os acessos frescos do Notion a
 * cada chamada (acessosFrescos_ no Code.gs), mas essa lista atualizada era
 * jogada fora: quem desenha os botões do hub é o podeAcessar() aqui, que lê
 * a cópia CONGELADA do localStorage.
 *
 * Resultado: marcar "RAS OBRAS" (ou qualquer acesso novo) na coluna ACESSOS
 * do banco LOGINS não fazia efeito nenhum para quem já estava logado — e sem
 * erro nenhum na tela, o que fazia parecer erro no nome da opção. O botão só
 * aparecia depois de SAIR e ENTRAR de novo, ou quando o token expirava.
 *
 * Esta função grava por cima o que o servidor acabou de dizer na ação "me".
 * Mantém o token (o servidor não devolve um novo) e grava no MESMO lugar em
 * que a sessão já estava — localStorage se a pessoa marcou "manter conectado",
 * sessionStorage se não. `alvo` é o objeto que a tela guardou em memória
 * (o S das páginas): sem ele, a gravação só valeria no próximo F5.
 * Devolve true quando tipo ou acessos realmente mudaram — é o sinal para a
 * tela se repintar. */
function atualizarSessaoLocal(nova, alvo){
  if(!nova) return false;
  const atual = sessao();
  if(!atual || !atual.token) return false;
  const antes  = JSON.stringify([String(atual.tipo||""), (atual.acessos||[]).slice().sort()]);
  const depois = JSON.stringify([String(nova.tipo ||""), (nova.acessos ||[]).slice().sort()]);
  if(antes === depois) return false;
  const merge = Object.assign({}, atual, nova, { token: atual.token });
  const onde = localStorage.getItem(KEY) ? localStorage : sessionStorage;
  try{ onde.setItem(KEY, JSON.stringify(merge)); }catch(e){ /* cheio: segue com a cópia em memória */ }
  if(alvo) Object.assign(alvo, merge);
  return true;
}

/* Perfil que só olha. Usado pelas telas pra mostrar a tarja de aviso e para
   dar uma mensagem clara em vez de deixar o usuário achando que salvou. */
function ehSomenteLeitura(s){ return tipoDe(s)==="TESTES"; }

/* ---------- cache de dados (para leitura offline) ----------
 * FALHA QUE ESTAVA AQUI (set/26): o catch vazio engolia o estouro de cota do
 * localStorage. O celular enchia (o dist/pos_obra.json e as páginas de obra
 * são grandes), toda gravação passava a falhar em silêncio e NINGUÉM ficava
 * sabendo — até a hora em que a FILA DE ENVIOS também não coube mais e o
 * usuário viu "a fila de envios offline está cheia" no meio de criar um
 * serviço. Era esse o print do erro.
 *
 * Agora, ao estourar, o cache de LEITURA é podado (ele é descartável — dá
 * para rebaixar do servidor) e a gravação é tentada de novo. A fila de
 * escritas nunca é podada: ela é a única coisa aqui que não dá para
 * recuperar de lugar nenhum. */
function cacheSet(k,v){
  const texto = JSON.stringify({t:Date.now(), v:v});
  try{ localStorage.setItem(CPRE+k, texto); return true; }
  catch(e){
    podarCache(CPRE+k);
    try{ localStorage.setItem(CPRE+k, texto); return true; }
    catch(e2){ console.warn("cache: não coube nem depois da poda —", k); return false; }
  }
}
function cacheGet(k){ try{ return JSON.parse(localStorage.getItem(CPRE+k)); }catch(e){ return null; } }

/* Joga fora as cópias de leitura mais VELHAS até liberar espaço. Nunca
   encosta na FILA nem na sessão. "menos a chave que estou gravando agora",
   senão a poda apagaria justamente o que se quer guardar. */
function podarCache(exceto){
  const itens = [];
  for(let i=0;i<localStorage.length;i++){
    const k = localStorage.key(i);
    if(!k || k.indexOf(CPRE)!==0 || k===exceto) continue;
    let t = 0;
    try{ t = (JSON.parse(localStorage.getItem(k))||{}).t || 0; }catch(e){}
    itens.push({k:k, t:t});
  }
  itens.sort((a,b)=>a.t-b.t);                 // mais velho primeiro
  const quantos = Math.max(1, Math.ceil(itens.length/2));
  for(let i=0;i<quantos;i++){ try{ localStorage.removeItem(itens[i].k); }catch(e){} }
  console.warn("cache: podei "+quantos+" cópias antigas para abrir espaço.");
}

/* ---------- fila offline (escritas pendentes) ---------- */
function fila(){ try{ return JSON.parse(localStorage.getItem(FILA)||"[]"); }catch(e){ return []; } }
function filaSet(a){
  try{ localStorage.setItem(FILA, JSON.stringify(a)); return true; }
  catch(e){
    /* A fila é a última coisa que pode ficar sem espaço: perder um item aqui
       é perder uma gravação que a pessoa acha que fez. Antes de desistir,
       abre espaço jogando fora cópias de LEITURA, que são recuperáveis. */
    podarCache(null);
    try{ localStorage.setItem(FILA, JSON.stringify(a)); return true; }
    catch(e2){ return false; }
  }
}
function enfileirar(item){ const a=fila(); a.push(item); const ok=filaSet(a); atualizarBadge(); return ok; }

/* ---------- LEITURA ESTÁTICA (dist/*.json publicado pelo GitHub Actions) ----------
   É o caminho rápido: arquivo pronto, sem esperar o Apps Script paginar o Notion.
   Só as ESCRITAS continuam indo pro Apps Script. */
/* 04/12/2026 (nuvem) — LOGIN DO ACESSO VENCIDO (sessão de 7 dias do Cloudflare Access). Os dados e as páginas que
   chegam por redirecionamento de login NÃO são tratados como "sem internet": a pessoa é avisada, o que está guardado
   neste aparelho (fila de envio, rascunhos) não é tocado, e o botão leva ao login (volta para esta tela). */
function avisoLoginVencido(){
  try{
    if(document.getElementById("aviso-login-vencido")) return;
    const d=document.createElement("div");
    d.id="aviso-login-vencido"; d.setAttribute("role","alert");
    d.style.cssText="position:fixed;left:0;right:0;top:0;z-index:2147483000;background:#b3261e;color:#fff;padding:12px 16px;font:600 15px/1.4 system-ui,sans-serif;text-align:center";
    d.textContent="Seu acesso venceu. O que ainda não foi enviado continua guardado neste aparelho. ";
    const b=document.createElement("button");
    b.type="button"; b.textContent="Entrar de novo";
    b.style.cssText="margin-left:8px;min-height:44px;padding:0 16px;font:700 15px system-ui,sans-serif;border:0;border-radius:8px;background:#fff;color:#b3261e";
    b.onclick=function(){ location.reload(); };
    d.appendChild(b);
    (document.body||document.documentElement).appendChild(d);
  }catch(e){}
}
if("serviceWorker" in navigator){
  navigator.serviceWorker.addEventListener("message", function(ev){ if(ev.data && ev.data.loginVencido) avisoLoginVencido(); });
}
/* dist/*.json com login vencido: o Access responde redirecionamento; com redirect:"manual" isso vira "opaqueredirect"
   (e não um erro de rede igual ao de "sem internet"). */
async function fetchDist(url){
  const r=await fetch(url, {cache:"no-cache", redirect:"manual"});
  if(r.type==="opaqueredirect"){ avisoLoginVencido(); const e=new Error("LOGIN_VENCIDO"); e.loginVencido=true; throw e; }
  return r;
}
async function lerEstatico(arquivo, chaveCache){
  try{
    let j=null;
    // 11/12/26: no endereço novo, com a chave da tela ligada, o mesmo JSON vem do banco (ver LER DO BANCO abaixo)
    try{ j=await lerDoBanco(arquivo); }
    catch(eb){ j=null; console.warn("[portal] banco indisponível, lendo o arquivo", arquivo, eb&&eb.message); }
    if(!j){
      // cache-busting leve: o Pages serve com cache agressivo e seguraria dado velho
      const r=await fetchDist("dist/"+arquivo+"?v="+Math.floor(Date.now()/60000));
      if(!r.ok) throw new Error("HTTP "+r.status);
      j=await r.json();
    }
    if(chaveCache) cacheSet(chaveCache, j);
    return Object.assign({online:true}, j);
  }catch(e){
    if(chaveCache){ const c=cacheGet(chaveCache); if(c) return Object.assign({online:false,offline:true,loginVencido:!!e.loginVencido,_ts:c.t}, c.v); }
    if(e.loginVencido) return { online:navigator.onLine, ok:false, loginVencido:true, erro:"LOGIN_VENCIDO" };
    return { online:navigator.onLine, ok:false, erro: navigator.onLine ? "SEM_DADOS_PUBLICADOS" : "OFFLINE_SEM_CACHE" };
  }
}

/* AO VIVO (15/12/26): leituras que a tela sabe repintar sozinha (lerEstaticoJa e lerStore com `pintar`).
   Quando chega o aviso de que outra pessoa gravou nesta tela, relemos estas em vez de mostrar a faixa. */
const _aoVivoReler = new Map();

/* ---------- LER DO BANCO (11/12/26, mesmo molde das RAS) ----------
   No endereço novo, a TELA pergunta ao Worker portal-api se já deve ler do banco (espelho do Notion no Supabase)
   em vez do dist/. Quem decide é o servidor: GET /api/portal/<tela>/modo -> { modo, usarNovo } (usarNovo = "novo",
   ou "teste" com ADM/MASTER no token assinado). Só com usarNovo === true, e só para arquivo que tem conversor em
   BANCO_DIST, busca a rota do banco e monta o MESMO JSON do dist/. Qualquer erro, demora ou formato estranho: lê o
   dist/ de sempre (e dali o cache, como antes). No github.io: só o dist/. O token vai no cabeçalho X-Sessao, nunca
   na URL. Arquivo sem conversor nem pergunta o modo. */
const HOST_NOVO_PORTAL = "portal.moraisengenhariaeconstrucao.com";
const TEMPO_BANCO = 8000;               // banco lento não pode segurar a tela: cai no dist/
const BANCO_DIST = {
  // mesmo JSON do dist/vendas.json, montado no Worker (worker/src/vendas.js, equivalência testada lá)
  "vendas.json":      { urls: ["/api/vendas/dados"],    montar: vendasDoBanco },
  // as demais: leitura genérica /api/base/<apelido> (com a migration 0010 do PORTAL-API: esquema, ocultas, sens,
  // títulos); o formato de cada fetch_*.py é montado aqui (CONVERSORES DO DIST/, abaixo)
  "documentos.json":  { urls: ["/api/base/documentos"], montar: documentosDoBanco },     // fetch_vendas.py
  "schema.json":      { urls: ["/api/base/vendas"],     montar: schemaDoBanco },         // fetch_vendas.py
  "ligacoes.json":    { urls: ["/api/base/ligacoes"],   montar: ligacoesDoBanco },       // fetch_vendas.py
  "mapa_vendas.json": { urls: ["/api/vendas/dados", "/api/base/tipos_casa"], montar: mapaVendasDoBanco },  // fetch_vendas.py
  "docs.json":        { urls: ["/api/base/docs", "/api/base/docs_atv"],      montar: docsDoBanco },        // fetch_documentos.py
  "pos_obra.json":    { urls: ["/api/base/pos_obra", "/api/base/pos_obra_atv"], montar: posObraDoBanco },  // fetch_pos_obra.py
  // KPIs do index.html: as mesmas contas do fetch_vendas.py ("portal.json: KPIs do Dashboard"), com o relógio daqui
  "portal.json":      { urls: ["/api/vendas/dados", "/api/base/documentos", "/api/base/metas"], montar: portalDoBanco },
};
/* dist/pos_obra/<id da obra>.json (fetch_pos_obra.py, um por obra): as mesmas duas bases do pos_obra.json */
function conversorDist(arquivo){
  if(Object.prototype.hasOwnProperty.call(BANCO_DIST, arquivo)) return BANCO_DIST[arquivo];
  const m = /^pos_obra\/([0-9a-f]{32})\.json$/.exec(String(arquivo));
  return m ? { urls: BANCO_DIST["pos_obra.json"].urls, montar: (a, b) => posObraPaginaDoBanco(a, b, m[1]) } : null;
}
let _modoTela = null;                   // uma pergunta de modo por carregamento da página
function telaPortal(){
  const t = (String(location.pathname||"").split("/").pop()||"index.html").replace(/\.html$/,"") || "index";
  return /^[a-z0-9-]{1,40}$/.test(t) ? t : "";
}
/* AO VIVO (16/12/26): hora (ms) do último aviso recebido; vai no X-Desde para o Worker não devolver a cópia guardada
   de antes do aviso (ele remonta na hora). 0 = sem aviso ainda, cópia guardada serve. */
let _aoVivoDesde = 0;
async function apiPortal(url, tok){
  const ctl = (typeof AbortController !== "undefined") ? new AbortController() : null;
  const t = ctl ? setTimeout(() => ctl.abort(), TEMPO_BANCO) : 0;
  try{
    const cab = { "X-Sessao": tok }; if(_aoVivoDesde > 0) cab["X-Desde"] = String(_aoVivoDesde);
    const r = await fetch(url, { headers: cab, credentials: "same-origin", cache: "no-store",
                                 redirect: "manual", signal: ctl ? ctl.signal : undefined });
    if(!r || !r.ok) throw new Error("api " + (r && r.status));
    return await r.json();
  } finally { if(t) clearTimeout(t); }
}
async function lerDoBanco(arquivo){
  const conv = conversorDist(arquivo);
  if(!conv || location.hostname !== HOST_NOVO_PORTAL) return null;
  const tela = telaPortal(); if(!tela) return null;
  const s = sessao(); const tok = s && s.token; if(!tok) return null;
  if(!_modoTela) _modoTela = apiPortal("/api/portal/" + tela + "/modo", tok).catch(() => null);
  const m = await _modoTela;
  if(!m || m.usarNovo !== true) return null;
  const respostas = await Promise.all(conv.urls.map(u => apiPortal(u, tok)));
  return conv.montar(...respostas);                         // formato estranho: exceção -> dist/
}
function vendasDoBanco(d){
  if(!d || d.ok !== true || !Array.isArray(d.vendas)) throw new Error("formato vendas");
  return d;
}
/* norm() do fetch_vendas.py: some º ª °, tira acento, maiúsculas, espaços colapsados. */
function normPy(s){
  return String(s == null ? "" : s).replace(/[ºª°]/g, "").normalize("NFD").replace(/\p{Mn}/gu, "")
    .toUpperCase().split(/\s+/).filter(Boolean).join(" ");
}
/* sorted() do Python compara por ponto de código */
function porCodigoPy(a, b){
  const x = Array.from(a, c => c.codePointAt(0)), y = Array.from(b, c => c.codePointAt(0));
  for(let i = 0; i < Math.min(x.length, y.length); i++) if(x[i] !== y[i]) return x[i] - y[i];
  return x.length - y.length;
}
/* valor() do fetch_vendas.py aplicado ao valor JÁ simplificado do espelho, reconhecido pelo formato (a leitura
   genérica não traz o tipo da coluna): data {start,end} -> start; pessoas -> nomes; anexos -> {name,url};
   relation -> ids com hífen (o Python troca pelo título da página ligada: o documentos.json não usa relation). */
function valorPy(v){
  const obj = x => x !== null && typeof x === "object" && !Array.isArray(x);
  if(v === undefined || v === null) return null;
  if(Array.isArray(v)){
    if(v.length && v.every(x => typeof x === "string" && /^[0-9a-f]{32}$/.test(x)))
      return v.map(x => x.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5"));
    if(v.length && v.every(x => obj(x) && "nome" in x && "url" in x)) return v.map(f => ({ name: f.nome ?? null, url: f.url ?? null }));
    if(v.length && v.every(x => obj(x) && "id" in x && "nome" in x)) return v.map(u => u.nome || u.id || null);
    return v.map(valorPy);
  }
  if(obj(v)) return ("start" in v && "end" in v) ? (v.start ?? null) : null;
  return v;
}
/* "x or padrão" do Python: None, False, 0, "", [] e {} são falsos */
function ouPy(v, padrao){
  const falso = v == null || v === false || v === 0 || v === "" ||
                (Array.isArray(v) && !v.length) || (typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length);
  return falso ? padrao : v;
}
/* dist/documentos.json a partir de GET /api/base/documentos: mesma regra do fetch_vendas.py (bloco DOCUMENTOS). */
function documentosDoBanco(d){
  if(!d || d.ok !== true || !Array.isArray(d.paginas)) throw new Error("formato documentos");
  const t = d.ultima_varredura ? new Date(d.ultima_varredura) : null;
  if(!t || isNaN(t)) throw new Error("documentos sem ultima_varredura");
  // colunas: as que aparecem nas páginas, na ordem do montar_schema (norm), para o achar() escolher igual
  const nomes = [];
  d.paginas.forEach(p => Object.keys((p && p.props) || {}).forEach(n => { if(nomes.indexOf(n) < 0) nomes.push(n); }));
  const cn = nomes.map(n => [n, normPy(n)]).sort((a, b) => porCodigoPy(a[1], b[1]));
  const achar = (...frags) => { for(const f of frags){ const alvo = normPy(f); for(const [real, n] of cn) if(n.indexOf(alvo) >= 0) return real; } return null; };
  const c = {
    end: achar("ENDERECO", "OBRA", "NOME"), hab: achar("APROVOU HABITE", "HABITE"), obr: achar("OBRA INICIADA", "OBRA INCIADA"),
    ncasas: achar("N DE CASAS", "NO DE CASAS", "N. DE CASAS", "NUMERO DE CASAS", "QUANTIDADE DE CASAS",
                  "QTD DE CASAS", "QTD CASAS", "CASAS COMPORTADAS", "N CASAS"),
    cota: achar("COTA DA EMPRESA", "COTA EMPRESA", "COTA"),
    dini: achar("DATA DE INICIO DA OBRA", "DATA INICIO DA OBRA", "INICIO DA OBRA"),
    daq: achar("DATA DE AQUISICAO DO LOTE", "DATA AQUISICAO DO LOTE", "AQUISICAO DO LOTE", "AQUISICAO LOTE"),
    impl: achar("IMPLANTACAO"), cert: achar("DATA DAS CERTIDOES", "DATA CERTIDOES", "CERTIDOES"),
    setor: achar("SETOR"), fim: achar("OBRA FINALIZADA?", "OBRA FINALIZADA"),
    dhab: achar("DATA DE APROVACAO DO HABITE-SE", "DATA DE APROVACAO DO HABITE", "DATA APROVACAO HABITE",
                "DATA DO HABITE", "DATA HABITE", "APROVACAO DO HABITE"),
  };
  const docs = {}, lista = [];
  for(const p of d.paginas){
    const props = (p && p.props) || {};
    const pega = col => (col && Object.prototype.hasOwnProperty.call(props, col)) ? valorPy(props[col]) : null;
    const end = pega(c.end);
    if(!ouPy(end, null)) continue;
    const habite = pega(c.hab), obraIniciada = pega(c.obr), cota = pega(c.cota);
    docs[normPy(end)] = { habite: habite, obra_iniciada: obraIniciada };
    lista.push({
      id: p.id, endereco: end, n_casas: ouPy(pega(c.ncasas), 1), cota_empresa: cota !== null ? cota : 1.0,
      data_inicio_obra: pega(c.dini), data_aquisicao_lote: pega(c.daq), obra_iniciada: obraIniciada,
      implantacao: pega(c.impl), data_certidoes: pega(c.cert), setor: pega(c.setor), habite: habite,
      data_habite: pega(c.dhab), obra_finalizada: pega(c.fim),
    });
  }
  return { ok: true, total: Object.keys(docs).length, docs: docs, lista: lista,
           colunas: { endereco: c.end, habite: c.hab, obra_iniciada: c.obr, setor: c.setor, obra_finalizada: c.fim,
                      n_casas: c.ncasas, data_habite: c.dhab },
           updated_at: t.toISOString().slice(0, 19) };   // UTC sem fuso, como o time.gmtime do gerador
}

/* ---- dist/portal.json (fetch_vendas.py, blocos METAS e "portal.json: KPIs do Dashboard") ----
   Entradas: vendas.json (/api/vendas/dados), documentos (a "lista" do documentos.json = docs_full do Python) e METAS.
   O relógio é o do aparelho (o Python usa o do GitHub): ano pelo UTC, mês pela hora de Brasília (UTC-3), como lá. */
/* round(x, nd) do Python: decide pelo valor binário exato; empate exato só existe quando x·2^(nd+1) é inteiro ímpar
   (ex.: 0,125 com 2 casas) e aí vai para o par. Fora disso o toFixed (que também usa o valor exato) dá o mesmo. */
function roundPy(x, nd){
  if(typeof x !== "number" || !isFinite(x)) return x;
  const m = x * Math.pow(2, nd + 1), f = Math.pow(10, nd);
  if(Number.isInteger(m) && Math.abs(m % 2) === 1){
    const lo = Math.floor(x * f);
    return (lo % 2 === 0 ? lo : lo + 1) / f;
  }
  return Number(x.toFixed(nd));
}
/* str() do Python para os valores simples do espelho (lista/objeto nunca casam com data nem número) */
function strValPy(v){
  if(v === null || v === undefined) return "None";
  if(typeof v === "boolean") return v ? "True" : "False";
  if(typeof v === "number") return Number.isInteger(v) ? String(v) : (Number.isNaN(v) ? "nan" : String(v));
  if(typeof v === "string") return v;
  return "\u0000" + JSON.stringify(v);
}
/* int(texto) do Python (só dígitos ASCII); null = ValueError */
function intPy(t){
  const s = String(t).trim();
  if(!/^[+-]?\d+(_\d+)*$/.test(s)) return null;
  return parseInt(s.replace(/_/g, ""), 10);
}
/* float(x) do Python; exceção = o gerador quebraria (o conversor recusa e a tela lê o dist/) */
function floatPy(v){
  if(typeof v === "number") return v;
  if(typeof v === "boolean") return v ? 1 : 0;
  if(typeof v === "string"){
    const s = v.trim().replace(/(\d)_(?=\d)/g, "$1");
    if(/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) return Number(s);
  }
  throw new Error("float " + strValPy(v));
}
/* norm(x or "") do Python */
function normOuPy(v){ return verdadePy(v) ? normPy(strValPy(v)) : ""; }
const MESES_PT_PY = ["janeiro", "fevereiro", "março", "abril", "maio", "junho",
                     "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const ROT_TRI_PY = ["Jan–Mar", "Abr–Jun", "Jul–Set", "Out–Dez"];
function portalDoBanco(vj, dd, dm){
  vendasDoBanco(vj); baseDoBanco(dm, "metas");
  if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(String(vj.updated_at))) throw new Error("vendas sem updated_at");
  const docsFull = documentosDoBanco(dd).lista;
  // METAS: ANO e META DE CASAS, colunas achadas como o achar() do Python (montar_schema em ordem de norm)
  const cm = schemaPy(dm).map(c => [c.nome, normPy(c.nome)]);
  const achar = (...frags) => { for(const f of frags){ const a = normPy(f); for(const [real, n] of cm) if(n.indexOf(a) >= 0) return real; } return null; };
  const cAno = achar("ANO"), cMeta = achar("META DE CASAS", "META CASAS");
  const valor = valorDoBanco(dm);
  const pega = (pr, col) => (col && Object.prototype.hasOwnProperty.call(pr, col)) ? valor(pr[col], tipoNoBanco(dm, col)) : null;
  const metas = new Map();
  for(const p of dm.paginas){
    const pr = p.props || {};
    const ano = intPy(strValPy(pega(pr, cAno)));
    if(ano === null) continue;
    metas.set(ano, pega(pr, cMeta));
  }
  const metaDe = a => (metas.has(a) ? metas.get(a) : null);
  // relógio: ano UTC (time.gmtime) e mês de Brasília (localtime(time - 3h) no runner em UTC)
  const agora = Date.now();
  const anoAtual = new Date(agora).getUTCFullYear();
  const mesAtual = new Date(agora - 3 * 3600 * 1000).getUTCMonth() + 1;
  const triAtual = Math.floor((mesAtual - 1) / 3) + 1, mesIniTri = (triAtual - 1) * 3, mesesCheios = mesAtual - 1;
  const getV = (val, nome) => {
    if(Object.prototype.hasOwnProperty.call(val, nome)) return val[nome];
    const a = normPy(nome);
    for(const k of Object.keys(val)) if(normPy(k) === a) return val[k];
    return null;
  };
  const ehNum = x => typeof x === "number" || typeof x === "boolean";
  const trimestreDe = d => { const m = intPy(strValPy(d).slice(5, 7)); if(m === null) throw new Error("mês " + strValPy(d)); return Math.floor((m - 1) / 3) + 1; };
  const cotaM = d => (d.cota_empresa === null || d.cota_empresa === undefined) ? 1.0 : floatPy(d.cota_empresa);
  const doAno = x => verdadePy(x) && strValPy(x).slice(0, 4) === String(anoAtual);
  // Casas Vendidas (ano vigente)
  let casasVend = 0, vgv = 0.0;
  const mesesV = new Set(), trimV = new Set();
  for(const v of vj.vendas){
    const val = v.valores || {}, dv = getV(val, "DATA DA VENDA");
    if(doAno(dv)){
      casasVend += 1; mesesV.add(strValPy(dv).slice(0, 7)); trimV.add(trimestreDe(dv));
      const vlr = getV(val, "VALOR DE COMPRA E VENDA NO CONTRATO (VENDIDA)");
      if(ehNum(vlr)) vgv += +vlr;
    }
  }
  // Início de Obras: soma n_casas × cota
  let inicM = 0.0, inicI = 0.0;
  for(const d of docsFull){
    const oi = normOuPy(d.obra_iniciada), di = d.data_inicio_obra;
    if((oi === "SIM" || oi === "SIM SEM PRAZO") && doAno(di)){
      const n = floatPy(ouPy(d.n_casas, 1)), c = cotaM(d);
      inicM += n * c; inicI += n * (1 - c);
      trimestreDe(di);
    }
  }
  const inicTotal = inicM + inicI;
  const metaCasas = metaDe(anoAtual);
  // Lotes Comprados (por lote)
  let lotesM = 0, lotesI = 0;
  for(const d of docsFull){
    if(doAno(d.data_aquisicao_lote)){ const c = cotaM(d); if(c > 0) lotesM += 1; if(c < 1) lotesI += 1; }
  }
  const lotesTotal = lotesM + lotesI;
  // séries mensais por ano
  const sVendas = new Map(), sVgv = new Map(), sObras = new Map(), sLotes = new Map();
  const acumular = (dest, data, quanto) => {
    const t = strValPy(data), ano = intPy(t.slice(0, 4)), mes = intPy(t.slice(5, 7));
    if(ano === null || mes === null) return;
    if(!(mes >= 1 && mes <= 12) || !(ano >= 2000 && ano <= 2100)) return;
    if(!dest.has(ano)) dest.set(ano, new Array(12).fill(0.0));
    dest.get(ano)[mes - 1] += quanto;
  };
  for(const v of vj.vendas){
    const val = v.valores || {}, dv = getV(val, "DATA DA VENDA");
    if(!verdadePy(dv)) continue;
    acumular(sVendas, dv, 1);
    const vlr = getV(val, "VALOR DE COMPRA E VENDA NO CONTRATO (VENDIDA)");
    if(ehNum(vlr)) acumular(sVgv, dv, floatPy(vlr));
  }
  for(const d of docsFull){
    const oi = normOuPy(d.obra_iniciada), di = d.data_inicio_obra;
    if((oi === "SIM" || oi === "SIM SEM PRAZO") && verdadePy(di)) acumular(sObras, di, floatPy(ouPy(d.n_casas, 1)));
    if(verdadePy(d.data_aquisicao_lote)) acumular(sLotes, d.data_aquisicao_lote, 1);
  }
  const ordenados = m => Array.from(m.keys()).sort((a, b) => a - b);
  const arredondar = m => { const o = {}; for(const a of ordenados(m)) o[String(a)] = m.get(a).map(x => roundPy(x, 2)); return o; };
  const anos = Array.from(new Set([...sVendas.keys(), ...sObras.keys(), ...sLotes.keys(), ...metas.keys()])).sort((a, b) => a - b);
  const soma = a => a.reduce((x, y) => x + y, 0);       // sum() do Python: da esquerda para a direita, começando em 0
  const media = (s, n) => n ? s / n : null;
  const trimestres = (vet, metaMes) => {
    const out = [];
    for(let t = 0; t < 4; t++){
      const ini = t * 3, mt = vet.slice(ini, ini + 3);
      const iniciados = Math.max(0, Math.min(3, mesAtual - ini)), fechados = Math.max(0, Math.min(3, mesAtual - 1 - ini));
      const emCurso = fechados === 0 && iniciados > 0, contados = emCurso ? iniciados : fechados;
      const md = media(soma(mt.slice(0, contados)), contados);
      out.push({ n: t + 1, rotulo: ROT_TRI_PY[t], total: roundPy(soma(mt), 2), mesesContados: contados,
                 temMesEmCurso: (t + 1) === triAtual, mediaComMesEmCurso: emCurso,
                 media: md !== null ? roundPy(md, 2) : null,
                 pct: (md !== null && verdadePy(metaMes)) ? roundPy(md / metaMes * 100, 1) : null,
                 corrente: (t + 1) === triAtual, futuro: ini >= mesAtual });
    }
    return out;
  };
  const recorte = (serie, ano, metaMes = null) => {
    const vet = serie.get(ano) || new Array(12).fill(0.0);
    const somaCheios = soma(vet.slice(0, mesesCheios)), md = media(somaCheios, mesesCheios);
    return { mensal: vet.map(x => roundPy(x, 2)), total: roundPy(soma(vet), 2), mesCorrente: roundPy(vet[mesAtual - 1], 2),
             mesAnterior: mesAtual > 1 ? roundPy(vet[mesAtual - 2], 2) : 0, totalMesesCheios: roundPy(somaCheios, 2),
             mediaMes: md !== null ? roundPy(md, 2) : null, trimestres: trimestres(vet, metaMes) };
  };
  const metaAnterior = metaDe(anoAtual - 1), metaVendas = metaAnterior;
  const rv = recorte(sVendas, anoAtual, verdadePy(metaVendas) ? metaVendas / 12.0 : null);
  const rvg = recorte(sVgv, anoAtual);
  const ro = recorte(sObras, anoAtual, verdadePy(metaCasas) ? metaCasas / 12.0 : null);
  const rl = recorte(sLotes, anoAtual);
  const metasDe = m => verdadePy(m) ? { meta: m, metaMes: m / 12.0, metaTrimestre: m / 4.0 } : { meta: m, metaMes: null, metaTrimestre: null };
  const metasObj = {};
  for(const a of ordenados(metas)) if(verdadePy(metas.get(a))) metasObj[String(a)] = metas.get(a);
  return {
    ok: true, ano: anoAtual, mesAtual: mesAtual, mesAtualNome: MESES_PT_PY[mesAtual - 1],
    mesAnteriorNome: mesAtual > 1 ? MESES_PT_PY[mesAtual - 2] : "", trimestreAtual: triAtual,
    mesesCheios: mesesCheios, mesesDecorridos: mesAtual, metas: metasObj, anos: anos,
    series: { vendas: arredondar(sVendas), vgv: arredondar(sVgv), obras: arredondar(sObras), lotes: arredondar(sLotes) },
    vendaCasas: Object.assign({
      total: casasVend, mesCorrente: rv.mesCorrente, mesAnterior: rv.mesAnterior, mediaMes: rv.mediaMes, meses: mesesCheios,
      totalMesesCheios: rv.totalMesesCheios, trimestres: rv.trimestres,
      vgv: vgv, vgvMes: rvg.mesCorrente, vgvMesAnterior: rvg.mesAnterior,
      ticket: casasVend ? vgv / casasVend : 0, ticketMes: verdadePy(rv.mesCorrente) ? rvg.mesCorrente / rv.mesCorrente : 0,
      metaAnoAnterior: metaAnterior,
    }, metasDe(metaVendas)),
    inicioObras: Object.assign({
      iniciadas: roundPy(inicTotal, 2), iniciadasMorais: roundPy(inicM, 2), iniciadasInvestidores: roundPy(inicI, 2),
      mesCorrente: ro.mesCorrente, mesAnterior: ro.mesAnterior, mediaMes: ro.mediaMes, meses: mesesCheios,
      totalMesesCheios: ro.totalMesesCheios, trimestres: ro.trimestres,
      pct: verdadePy(metaCasas) ? inicTotal / metaCasas : null,
    }, metasDe(metaCasas)),
    lotes: { total: lotesTotal, morais: lotesM, investidores: lotesI, mesCorrente: rl.mesCorrente, mesAnterior: rl.mesAnterior,
             mediaMes: rl.mediaMes, meses: mesesCheios, totalMesesCheios: rl.totalMesesCheios, trimestres: rl.trimestres,
             meta: null, metaMes: null, metaTrimestre: null },
    updated_at: carimboPy(vj.updated_at + "Z", dd.ultima_varredura, dm.ultima_varredura),
  };
}

/* ---------- CONVERSORES DO DIST/ (11/12/26) ----------
   Montam, a partir de GET /api/base/<apelido> (PORTAL-API migration 0010: esquema das colunas que saem, "ocultas"
   = nome+tipo das escondidas, por página "sens" = tem valor? e "titulos" de relation), o MESMO JSON que o fetch_*.py
   grava no dist/. Equivalência testada contra os geradores Python de verdade em tests/test_portal_ler_banco_telas.py.
   Diferenças CONHECIDAS (todas para o lado de mostrar menos; detalhe no teste):
     - coluna escondida pelo piso do banco (CLIENTE, TELEFONE, CONTATO...) que o fetch publicava vira "sensível";
     - das escondidas não vêm as opções (select): "opcoes" sai null; checkbox false/número 0 escondidos contam "vazio";
     - ordem das colunas: a do banco (jsonb), não a do Notion — só pesa quando dois nomes casam o mesmo fragmento;
     - coluna que só aparece nas páginas (fora do esquema) sai com tipo deduzido do formato (lista de ids = relation);
     - updated_at = a cópia MAIS VELHA entre as bases usadas (edição local mais nova continua aplicada na tela). */
const _objPy = x => x !== null && typeof x === "object" && !Array.isArray(x);
const _HEX32 = /^[0-9a-f]{32}$/;
const _TIPOS_OPCOES = ["select", "status", "multi_select"];
/* TIPOS_EDITAVEIS do fetch_vendas.py */
const EDITAVEIS_PY = ["title", "rich_text", "select", "status", "multi_select", "date", "checkbox", "number", "url",
                      "email", "phone_number", "people"];
function hifensPy(id){
  const s = String(id == null ? "" : id).replace(/-/g, "");
  return _HEX32.test(s) ? s.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5") : String(id);
}
/* verdade do Python: None, False, 0, "", [] e {} são falsos */
function verdadePy(v){
  if(v === null || v === undefined || v === false || v === 0 || v === "") return false;
  if(Array.isArray(v)) return v.length > 0;
  if(_objPy(v)) return Object.keys(v).length > 0;
  return true;
}
function ordenarPorNorm(campos){
  return campos.map((c, i) => [normPy(c.nome), i, c]).sort((a, b) => porCodigoPy(a[0], b[0]) || a[1] - b[1]).map(x => x[2]);
}
/* resposta de /api/base/<apelido> com a 0010; sem ela (ou estranha) recusa -> dist/ */
function baseDoBanco(d, nome){
  if(!d || d.ok !== true || !Array.isArray(d.paginas) || !_objPy(d.esquema) || !Array.isArray(d.ocultas) || !_objPy(d.titulos))
    throw new Error("formato " + nome);
  return d;
}
/* updated_at no formato do gerador (UTC, sem fuso): a cópia mais velha entre as bases */
function carimboPy(...datas){
  let menor = null;
  for(const x of datas){
    const t = x ? new Date(x) : null;
    if(!t || isNaN(t)) throw new Error("sem ultima_varredura");
    if(!menor || t < menor) menor = t;
  }
  return menor.toISOString().slice(0, 19);
}
function tipoNoBanco(d, nome){
  const e = d.esquema[nome];
  if(e) return e.tipo || null;
  const o = d.ocultas.find(x => x.nome === nome);
  return o ? o.tipo || null : null;
}
/* valor() do fetch_vendas.py a partir do valor simplificado do espelho + tipo do esquema (mesma regra do
   worker/src/vendas.js do PORTAL-API); relation -> título da página ligada (titulos), senão o id com hífens */
function valorDoBanco(d){
  const tit = d.titulos || {};
  const rel = id => { const k = String(id).replace(/-/g, ""); const t = tit[k]; return t ? t : hifensPy(k); };
  const ehData = x => _objPy(x) && "start" in x && "end" in x;
  const ehArq = x => _objPy(x) && "nome" in x && "url" in x;
  const ehPes = x => _objPy(x) && "id" in x && "nome" in x;
  const comFuso = v => ehData(v) ? { start: v.start ?? null, end: v.end ?? null, time_zone: null } : (v ?? null);
  function lista(v){
    if(v.length && v.every(x => typeof x === "string" && _HEX32.test(x))) return v.map(rel);
    if(v.length && v.every(ehArq)) return v.map(f => ({ name: f.nome ?? null, url: f.url ?? null }));
    if(v.length && v.every(ehPes)) return v.map(u => u.nome || u.id || null);
    return v.map(item);
  }
  function item(x){
    if(Array.isArray(x)) return lista(x);
    if(ehData(x)) return x.start ?? null;
    if(_objPy(x)) return null;
    return x ?? null;
  }
  return function(v, tipo){
    switch(tipo){
      case "title": case "rich_text": return v ?? "";
      case "select": case "status": case "number": case "url": case "email": case "phone_number":
      case "created_time": case "last_edited_time": return v ?? null;
      case "multi_select": return Array.isArray(v) ? v : [];
      case "date": return _objPy(v) ? v.start ?? null : null;
      case "checkbox": return !!v;
      case "people": return (v || []).map(u => (u && (u.nome || u.id)) || null);
      case "files": return (v || []).map(f => ({ name: f.nome ?? null, url: f.url ?? null }));
      case "relation": return (v || []).map(rel);
      case "formula": return comFuso(v);
      case "rollup": return Array.isArray(v) ? v.map(item) : comFuso(v);
      case null: case undefined:
        if(Array.isArray(v)) return lista(v);
        if(ehData(v)) return comFuso(v);
        return _objPy(v) ? null : (v ?? null);
      default: return null;
    }
  };
}
/* colunas de uma página no formato "props" do Python: [nome, valor do espelho, tipo, escondida?] */
function colunasDoBanco(d, p){
  const out = [];
  for(const [n, v] of Object.entries((p && p.props) || {})) out.push({ nome: n, v: v, tipo: tipoNoBanco(d, n), oculta: false });
  for(const [n, s] of Object.entries((p && p.sens) || {})) out.push({ nome: n, sens: s, tipo: tipoNoBanco(d, n), oculta: true });
  return out;
}
/* montar_schema() do fetch_vendas.py: esquema (as que saem) + ocultas ("sensivel"), ordem do norm.
   tipoExtra: colunas que só aparecem nas páginas entram também (o "extras" do fetch_vendas.py/fetch_documentos.py) */
function schemaPy(d, { sensivel = false, extras = false, opcoesSoSel = false, editavel = c => EDITAVEIS_PY.indexOf(c) >= 0 } = {}){
  const campos = [], vistos = new Set();
  const poe = (nome, tipo, opcoes, oculta) => {
    const c = { nome: nome, tipo: tipo };
    if(opcoesSoSel){ if(_TIPOS_OPCOES.indexOf(tipo) >= 0 && opcoes) c.opcoes = opcoes; }
    else c.opcoes = _TIPOS_OPCOES.indexOf(tipo) >= 0 && opcoes ? opcoes : null;
    c.editavel = editavel(tipo);
    if(sensivel && oculta) c.sensivel = true;
    campos.push(c); vistos.add(normPy(nome));
  };
  for(const [n, e] of Object.entries(d.esquema)) poe(n, e.tipo || null, Array.isArray(e.opcoes) ? e.opcoes : null, false);
  for(const o of d.ocultas) if(!vistos.has(normPy(o.nome))) poe(o.nome, o.tipo || null, null, true);
  if(extras){
    // tipo deduzido do formato: lista de ids em alguma página = relation (o caso de base ligada não compartilhada)
    const ids = v => Array.isArray(v) && v.length > 0 && v.every(x => typeof x === "string" && _HEX32.test(x));
    const novas = [];
    for(const p of d.paginas) for(const n of Object.keys(p.props || {}))
      if(!vistos.has(normPy(n)) && !novas.some(x => normPy(x) === normPy(n))) novas.push(n);
    for(const n of novas)
      poe(n, d.paginas.some(p => ids((p.props || {})[n])) ? "relation" : null, null, false);
  }
  return ordenarPorNorm(campos);
}

/* dist/schema.json (fetch_vendas.py: montar_schema(VENDAS, marcar_sensiveis=True) + extras das páginas) */
function schemaDoBanco(d){
  baseDoBanco(d, "schema");
  return { ok: true, campos: schemaPy(d, { sensivel: true, extras: true }), updated_at: carimboPy(d.ultima_varredura) };
}

/* dist/ligacoes.json (fetch_vendas.py, bloco LIGAÇÕES) */
function ligacoesDoBanco(d){
  baseDoBanco(d, "ligacoes");
  const valor = valorDoBanco(d);
  const ligacoes = [];
  for(const p of d.paginas){
    const item = { id: hifensPy(p.id), obraIds: [], obra: null, uc: null, concessionaria: null, status: null, v: {}, sens: {} };
    for(const c of colunasDoBanco(d, p)){
      if(!c.oculta && c.tipo === "relation" && normPy(c.nome).indexOf("OBRA") >= 0) item.obraIds = (c.v || []).map(hifensPy);
      if(!c.oculta && c.tipo === "title") item.obra = valor(c.v, c.tipo);
    }
    for(const c of colunasDoBanco(d, p)){
      const n = normPy(c.nome);
      let v;
      if(c.oculta){
        // anexo publica a quantidade; o resto só sim/não (bool do valor)
        item.sens[c.nome] = c.tipo === "files" ? (typeof c.sens === "number" ? c.sens : 0)
                                               : (typeof c.sens === "number" ? c.sens > 0 : c.sens === true);
        v = null;
      } else item.v[c.nome] = v = valor(c.v, c.tipo);
      if(c.oculta) continue;
      if(n === "UC") item.uc = v;
      else if(n.startsWith("CONCESSIONARIA")) item.concessionaria = v;
      else if(n === "STATUS") item.status = v;
    }
    if(item.obraIds.length || verdadePy(item.obra)) ligacoes.push(item);
  }
  return { ok: true, total: ligacoes.length, ligacoes: ligacoes, schema: schemaPy(d, { sensivel: true }), titulo: "OBRA",
           updated_at: carimboPy(d.ultima_varredura) };
}

/* dist/mapa_vendas.json (fetch_vendas.py, REGRA TRAVADA do mapa) a partir do vendas.json do banco + TIPOS DE CASA */
const REF_PARA_SETOR_PY = { "TB": "TERRABELA CERRADO", "RR": "RAVENA", "RPB": "PQ DOS BURITIS", "J": "JOÃO BRAZ",
  "I": "IPANEMA", "IT": "ITAIPU", "A": "ACROPOLE", "M": "MARQUES DE ABREU", "EF": "ST EFIGÊNIA", "FE": "ST FÉ",
  "PS": "PORTO SEGURO" };
// 15/12/2026 (Morais): PROCESSO DA VENDA = INICIADO/FINALIZADO (clique em CASA VENDIDA) reserva como se já tivesse cliente
function emProcessoPy(p){ return typeof p === "string" && ["INICIADO", "FINALIZADO"].indexOf(normPy(p)) >= 0; }
function situacaoMapaPy(temCliente, reservada, dataReserva, armazenou, processo){
  if(Array.isArray(armazenou) || _objPy(armazenou)) armazenou = "";
  const vendida = ["SIM", "AGIO"].indexOf(normPy(armazenou || "")) >= 0;
  if(!vendida && (temCliente || emProcessoPy(processo))) return { vendida: false, reservada: "SIM", dataReserva: null, motivoReserva: "CLIENTE", reservaAte: null };
  return { vendida: vendida, reservada: reservada, dataReserva: dataReserva, motivoReserva: "", reservaAte: null };
}
function mapaVendasDoBanco(vj, tc){
  vendasDoBanco(vj); baseDoBanco(tc, "tipos_casa");
  const simples = v => (Array.isArray(v) || _objPy(v)) ? null : (v === undefined ? null : v);
  const campo = (v, ...frags) => {
    for(const f of frags){ const a = normPy(f); for(const k of Object.keys(v)) if(normPy(k) === a) return v[k]; }
    for(const f of frags){ const a = normPy(f); for(const k of Object.keys(v)) if(normPy(k).indexOf(a) >= 0) return v[k]; }
    return null;
  };
  const setorPorRef = ref => {
    if(!ref || ref === "-") return "";
    const prefixo = Array.from(String(ref)).filter(c => !/\p{Nd}/u.test(c)).join("").trim();
    return REF_PARA_SETOR_PY[prefixo.toUpperCase()] || "";
  };
  const rows = vj.vendas.map(reg => {
    const v = reg.valores || {}, sens = reg.sens || {};
    const processo = simples(campo(v, "PROCESSO DA VENDA"));
    const comCliente = Object.keys(sens).some(k => normPy(k).startsWith("CLIENTE") && verdadePy(sens[k])) || emProcessoPy(processo);
    const sm = situacaoMapaPy(comCliente, simples(campo(v, "RESERVADA")) || "", simples(campo(v, "DATA DA RESERVA", "DATA RESERVA")),
                              simples(campo(v, "ARMAZENOU CONTRATO COMPRA E VENDA?", "ARMAZENOU CONTRATO")), processo);
    const ref = simples(campo(v, "REF")) || "";
    return {
      id: reg.id, endereco: simples(campo(v, "ENDEREÇO")) || "", casa: simples(campo(v, "CASA")) || "", ref: ref,
      setor: simples(campo(v, "SETOR")) || setorPorRef(ref), tipo: simples(campo(v, "TIPO")),
      modelo: simples(campo(v, "MODELO?", "MODELO")) || "", vendida: !!sm.vendida, comCliente: comCliente,
      avaliacao: simples(campo(v, "AVALIAÇÃO")), valorMao: simples(campo(v, "VALOR NA MÃO")),
      valorVenda: simples(campo(v, "VALOR DE COMPRA E VENDA NO CONTRATO (VENDIDA)", "VALOR DE COMPRA E VENDA")),
      entregou: simples(campo(v, "ENTEGOU A CASA E PEGOU TERMO DE ENTREGA?", "ENTREGOU A CASA")) || "",
      fotos: simples(campo(v, "FOTOS")) || "", layout: simples(campo(v, "LAYOUT")) || "",
      localizacao: simples(campo(v, "LOCALIZAÇÃO", "LOCALIZACAO")) || "",
      reservada: sm.reservada, dataReserva: sm.dataReserva, motivoReserva: sm.motivoReserva, reservaAte: sm.reservaAte,
    };
  });
  // ler_tipos_casa(): SETOR/TIPO pelo nome exato, duplicada (setor, tipo) vale a primeira
  const valor = valorDoBanco(tc), tipos = [], vistos = new Set();
  for(const p of tc.paginas){
    const pr = p.props || {}, tem = n => Object.prototype.hasOwnProperty.call(pr, n);
    const setor = String((tem("SETOR") ? valor(pr.SETOR, tipoNoBanco(tc, "SETOR")) : "") || "").trim().toUpperCase();
    const tipo = String((tem("TIPO") ? valor(pr.TIPO, tipoNoBanco(tc, "TIPO")) : "") || "").trim();
    if(!setor || !tipo || vistos.has(setor + "\u0000" + tipo)) continue;
    vistos.add(setor + "\u0000" + tipo);
    const url = n => (tem(n) && tipoNoBanco(tc, n) === "url" && pr[n]) || "";
    const rel = tem("CASA MODELO") && tipoNoBanco(tc, "CASA MODELO") === "relation" && Array.isArray(pr["CASA MODELO"]) ? pr["CASA MODELO"] : [];
    tipos.push({ setor: setor, tipo: tipo, layout: url("LAYOUT"), fotos: url("FOTOS"), casaModeloId: rel.length ? hifensPy(rel[0]) : "" });
  }
  if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(String(vj.updated_at))) throw new Error("vendas sem updated_at");
  return { ok: true, total: rows.length, rows: rows, tipos: tipos, updated_at: carimboPy(vj.updated_at + "Z", tc.ultima_varredura) };
}

/* ---- dist/docs.json (fetch_documentos.py) ---- */
const BAIXA_MAP_DOCS_PY = {
  "CERTIDAO DO LOTE": "CERTIDÃO DO LOTE", "ALVARA": "TAXAS ENTRADA ALVAR", "APROVACAO DE PROJETO": "PROJETO APROVADO E ALVARA",
  "PROJETO APROVADO": "PROJETO APROVADO E ALVARA", "INCORPORACAO": "FOI DADO ENTRADA NA INCORPORA",
  "INCORP. FINALIZADA": "INCORPORAÇÃO FINALI", "RET": "FOI DATA A ENTRADA NO RET", "ARMAZENAR RET": "RET ARMAZENADO",
  "ANEXAR RET": "RET ARMAZENADO", "AGENDOU HABITE-SE": "AGENDOU HABITE-SE", "ARMAZENAR HABITE-SE": "ARMAZENOU HABITE-SE",
  "SCPO E VISTORIA": "EMITIU DOCUMENTOS DE VISTORIA E SCPO", "ART DE ACRESCIMO": "EMITIU ART DE ACRESC",
  "CERTIDOES FINAIS": "SAIRAM AS CERTIDOES", "ISSQN": "GEROU E ARMAZENOU I", "CND + CNO": "EMITIU CNO E CND",
  "CONTRATO MESTRE": "CONTRATO MESTRE",
};
const RUIDO_DOCS_PY = new Set(["DE", "DO", "DA", "DOS", "DAS", "E", "A", "O", "EM", "NA", "NO", "PARA", "COM", "?", "OBRA",
  "DATA", "FAZER", "CONFERIR", "EMITIR", "ARMAZENAR", "PAGAR", "SOLICITAR", "ENVIAR"]);
const TIPO_SETOR_DOCS_PY = { "CERTIDAO DO LOTE": "Departamento de Projetos" };
const PROJETOS_PESSOAS_PY = ["José Arthur", "felipe berçan"];
function palavrasPy(s){ return normPy(s).split(/[^A-Z0-9]+/).filter(p => p && !RUIDO_DOCS_PY.has(p)); }
function colunaDaBaixaPy(tipo, colunasSim){
  if(!tipo) return null;
  const tem = k => Object.prototype.hasOwnProperty.call(BAIXA_MAP_DOCS_PY, k) ? BAIXA_MAP_DOCS_PY[k] : null;
  const exato = tem(tipo) || tem(normPy(tipo));
  if(exato){
    const alvo = normPy(exato);
    for(const c of colunasSim) if(normPy(c) === alvo) return c;
    for(const c of colunasSim) if(normPy(c).indexOf(alvo) >= 0) return c;
    return exato;
  }
  const alvo = new Set(palavrasPy(tipo));
  if(!alvo.size) return null;
  let melhor = null, nota = 0;
  for(const col of colunasSim){
    const c = new Set(palavrasPy(col));
    if(!c.size) continue;
    let comuns = 0; alvo.forEach(x => { if(c.has(x)) comuns++; });
    if(!comuns) continue;
    const n = comuns / Math.max(alvo.size, 1) + comuns / Math.max(c.size, 1) * 0.5;
    if(n > nota){ melhor = col; nota = n; }
  }
  return nota >= 0.6 ? melhor : null;
}
/* prop_tol(): nome exato, depois igual sem acento/caixa, depois "contém" (contem=false: só os dois primeiros) */
function propTolPy(cols, nomes, contem = true){
  for(const n of nomes){ const c = cols.find(x => x.nome === n); if(c) return c; }
  for(const n of nomes){ const a = normPy(n); const c = cols.find(x => normPy(x.nome) === a); if(c) return c; }
  if(contem) for(const n of nomes){ const a = normPy(n); const c = cols.find(x => normPy(x.nome).indexOf(a) >= 0); if(c) return c; }
  return null;
}
function textoValorPy(v){
  if(v === null || v === undefined) return "";
  if(typeof v === "boolean") return v ? "SIM" : "";
  if(Array.isArray(v)) return v.length ? v.map(x => String(x)).join(", ") : "";
  return String(v);
}
function docsDoBanco(dd, da){
  baseDoBanco(dd, "docs"); baseDoBanco(da, "docs_atv");
  const valor = valorDoBanco(dd), valorA = valorDoBanco(da);
  const campos = schemaPy(dd, { sensivel: true, extras: true });
  const ocultas = campos.filter(c => c.sensivel).map(c => c.nome).sort(porCodigoPy);
  const colunasSim = schemaPy(dd).filter(c => (c.tipo === "select" || c.tipo === "status") && c.opcoes && c.opcoes.length &&
                                              c.opcoes.some(o => normPy(o) === "SIM")).map(c => c.nome);
  const obras = dd.paginas.map(p => {
    const valores = {}, sens = {};
    for(const c of colunasDoBanco(dd, p)){
      if(c.oculta){
        if(typeof c.sens === "number"){ if(c.sens > 0) sens[c.nome] = c.sens; }
        else if(c.sens === true) sens[c.nome] = true;
        continue;
      }
      valores[c.nome] = valor(c.v, c.tipo);
    }
    const reg = { id: hifensPy(p.id), valores: valores };
    if(Object.keys(sens).length) reg.sens = sens;
    return reg;
  });
  const obraCols = {};
  dd.paginas.forEach(p => { obraCols[String(p.id).replace(/-/g, "")] = colunasDoBanco(dd, p).filter(c => !c.oculta); });
  const vTol = (cols, ...nomes) => { const c = propTolPy(cols, nomes); return c ? valorA(c.v, c.tipo) : null; };
  const feita = cols => {
    let sinal = false;
    for(const c of cols){
      if(c.tipo !== "formula") continue;
      const v = typeof c.v === "string" ? c.v : "";
      if(v.indexOf("🟢") >= 0) return true;
      if(v.indexOf("🔴") >= 0 || v.indexOf("🔵") >= 0) sinal = true;
    }
    if(sinal) return false;
    const fin = vTol(cols, "ATIVIDADE FINALIZADA");
    if(fin === true) return true;
    if(!verdadePy(fin)) return false;
    return normPy(fin).indexOf("NAO") < 0;
  };
  const relObra = cols => { let r = []; for(const c of cols) if(c.tipo === "relation" && normPy(c.nome).indexOf("OBRA") >= 0)
                                                    r = (c.v || []).map(hifensPy); return r; };
  let atividades = [];
  for(const a of da.paginas){
    const cols = colunasDoBanco(da, a).filter(c => !c.oculta);
    const tipo0 = vTol(cols, "TIPO"), col0 = colunaDaBaixaPy(tipo0, colunasSim);
    const rel0 = relObra(cols);
    const op = rel0.length ? obraCols[rel0[0].replace(/-/g, "")] : null;
    const pc = (op && col0) ? propTolPy(op, [col0]) : null;
    if(pc){
      const t = normPy(textoValorPy(valor(pc.v, pc.tipo)));
      if(!(t === "" || t === "NAO" || t === "NO")) continue;
    } else if(feita(cols)) continue;
    let resp = [];
    for(const c of cols) if(c.tipo === "people" && normPy(c.nome).indexOf("RESPONS") >= 0)
      resp = (c.v || []).map(u => (u && (u.nome || u.id)) || null);
    const tipo = vTol(cols, "TIPO");
    const setor = TIPO_SETOR_DOCS_PY[normPy(tipo || "")] || null;
    if(setor === "Departamento de Projetos") resp = PROJETOS_PESSOAS_PY.slice();
    const titulo = cols.find(c => c.tipo === "title");
    const rel = relObra(cols);
    atividades.push({
      setor: setor, criado: a.criado_em ? new Date(a.criado_em).toISOString() : "", id: hifensPy(a.id),
      nome: titulo ? (valorA(titulo.v, "title") || "") : "", tipo: tipo, responsavel: resp, obraId: rel.length ? rel[0] : null,
      dataInicial: vTol(cols, "DATA INICIAL"), dataFinal: vTol(cols, "DATA FINAL PREVISTA", "DATA FINAL"),
      coluna: colunaDaBaixaPy(tipo, colunasSim),
    });
  }
  // deduplicar(): uma por obra+tipo (a de prazo mais cedo); as outras em "dups"
  const grupos = new Map();
  for(const a of atividades){
    const k = a.obraId ? a.obraId.replace(/-/g, "") + "|" + normPy(a.tipo || "") : "id|" + a.id;
    if(!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(a);
  }
  atividades = [];
  grupos.forEach(g => {
    const chave = x => [String(x.dataFinal || "9999"), String(x.criado || "")];
    const o = g.map((x, i) => [chave(x), i, x]).sort((a, b) => porCodigoPy(a[0][0], b[0][0]) || porCodigoPy(a[0][1], b[0][1]) || a[1] - b[1])
               .map(x => x[2]);
    o[0].dups = o.slice(1).map(x => x.id);
    atividades.push(o[0]);
  });
  return { ok: true, updated_at: carimboPy(dd.ultima_varredura, da.ultima_varredura), total: obras.length, campos: campos,
           obras: obras, ocultas: ocultas, colunasSim: colunasSim, atividades: atividades, schemaAtv: schemaPy(da),
           atividadesOk: true };
}

/* ---- dist/pos_obra.json e dist/pos_obra/<id>.json (fetch_pos_obra.py) ---- */
const FINALIZADO_POS_PY = normPy("SERVIÇO FINALIZADO");
const EDITAVEIS_POS_PY = ["title", "rich_text", "number", "select", "status", "multi_select", "date", "checkbox", "url",
                          "email", "phone_number", "files", "people"];
const OBRIGATORIOS_POS_PY = [["SERVICO", "Serviço", "multi"], ["RESPONSAVEL", "Responsável", "sel"],
  ["DATA AGENDAMENTO", "Data de agendamento", "data"], ["INFORMACOES SERVICO", "Informações serviço", "texto"],
  ["ANDAMENTO DA SOLICITACAO", "Andamento da solicitação", "sel"], ["STATUS MATERIAL", "Status material", "sel"]];
function strPy(v){ return typeof v === "boolean" ? (v ? "True" : "False") : String(v); }
function montarPosObra(dp, da){
  baseDoBanco(dp, "pos_obra"); baseDoBanco(da, "pos_obra_atv");
  // o fetch_pos_obra.py não resolve o nome das páginas ligadas (relation sai como id): sem os títulos aqui também
  const valorP = valorDoBanco(Object.assign({}, dp, { titulos: {} })), valorA = valorDoBanco(Object.assign({}, da, { titulos: {} }));
  const nivel = nome => { const m = /(\d+)\s*$/.exec(String(nome)); return m ? m[1] : null; };
  const mesmoNivel = (nome, n) => { const x = nivel(nome); return x !== null && parseInt(x, 10) === parseInt(n, 10); };
  const retorno = n => n.indexOf("REMARCA") >= 0 || n.indexOf("RETORNO") >= 0;
  const vTol = (cols, valor, nome) => { const c = propTolPy(cols, [nome], false); return c ? valor(c.v, c.tipo) : null; };
  const valoresChamado = (cols, valor) => {
    const out = {};
    for(const c of cols){
      if(c.tipo === "files") out[c.nome] = (c.v || []).map(f => ({ name: (f && f.nome) ?? null }));
      else if(c.tipo === "rollup") out[c.nome] = "(rollup)";
      else out[c.nome] = valor(c.v, c.tipo);
    }
    return out;
  };
  const faltando = cols => {
    const faltas = [];
    for(const [chave, rotulo, tipo] of OBRIGATORIOS_POS_PY){
      let achou = false, preenchido = false;
      for(const c of cols){
        const n = normPy(c.nome);
        if(n.indexOf(chave) < 0) continue;
        if(chave === "DATA AGENDAMENTO" && /\d\s*$/.test(n)) continue;
        achou = true;
        const v = valorA(c.v, c.tipo);
        preenchido = tipo === "texto" ? (verdadePy(v) && strPy(v).trim() !== "") : verdadePy(v);
        if(preenchido) break;
      }
      if(achou && !preenchido) faltas.push(rotulo);
    }
    return faltas;
  };
  const infoDaColuna = (cols, col) => {
    const n = normPy(col), nv = nivel(col);
    if(retorno(n) && nv){
      for(const c of cols){ const k = normPy(c.nome);
        if(k.indexOf("INFORMAC") >= 0 && retorno(k) && mesmoNivel(c.nome, nv)) return valorA(c.v, c.tipo) || ""; }
    }
    return vTol(cols, valorA, "INFORMAÇÕES SERVIÇO") || "";
  };
  const andamentoDaColuna = (cols, col, geral) => {
    const n = normPy(col), nv = nivel(col);
    if(retorno(n) && nv){
      for(const c of cols){ const k = normPy(c.nome);
        if(k.indexOf("ANDAMENTO") >= 0 && retorno(k) && mesmoNivel(c.nome, nv)) return valorA(c.v, c.tipo); }
      return null;
    }
    if(n.startsWith("DATA") && n.indexOf("SERVICO") >= 0){
      for(const c of cols){ const k = normPy(c.nome);
        if(k.indexOf("ANDAMENTO") >= 0 && k.indexOf("SERVICO") >= 0 && !retorno(k)) return valorA(c.v, c.tipo); }
      return null;
    }
    return geral;
  };
  const semHifen = x => String(x == null ? "" : x).replace(/-/g, "");
  const porObra = {}, marcacoes = [], chamados = [], porObraAtv = {}, abertos = [];
  for(const a of da.paginas){
    const cols = colunasDoBanco(da, a).filter(c => !c.oculta);
    chamados.push(hifensPy(a.id));
    const cRel = cols.find(c => c.nome === "PÓS OBRA");
    const rel = cRel && Array.isArray(cRel.v) ? cRel.v.map(hifensPy) : [];
    const geral = vTol(cols, valorA, "ANDAMENTO DA SOLICITAÇÃO");
    const aberta = normPy(geral || "") !== FINALIZADO_POS_PY;
    const faltas = aberta ? faltando(cols) : [];
    for(const o of rel){
      const k = semHifen(o); if(!k) continue;
      const m = porObra[k] || (porObra[k] = { total: 0, abertas: 0, incompletos: 0 });
      m.total++; if(aberta) m.abertas++; if(faltas.length) m.incompletos++;
    }
    const tc = cols.find(c => c.tipo === "title");
    const nome = tc ? (valorA(tc.v, "title") || "") : "";
    let servicos = vTol(cols, valorA, "SERVIÇO");
    servicos = verdadePy(servicos) ? servicos : [];
    if(!Array.isArray(servicos)) servicos = [servicos];
    const base = { atividadeId: hifensPy(a.id), obraId: rel.length ? rel[0] : null, nome: nome, andamento: geral,
                   responsavel: vTol(cols, valorA, "RESPONSÁVEL"), servico: servicos,
                   statusMaterial: vTol(cols, valorA, "STATUS MATERIAL"), faltando: faltas };
    for(const c of cols){
      if(c.tipo !== "date" || normPy(c.nome).indexOf("CHAMADO") >= 0) continue;
      const d = valorA(c.v, "date");
      if(!verdadePy(d)) continue;
      marcacoes.push(Object.assign({}, base, { coluna: c.nome, data: d, info: infoDaColuna(cols, c.nome),
                                               andamentoEvento: andamentoDaColuna(cols, c.nome, geral) }));
    }
    if(aberta) abertos.push({ id: semHifen(a.id), obraId: rel.length ? semHifen(rel[0]) : null, nome: nome, andamento: geral,
      responsavel: vTol(cols, valorA, "RESPONSÁVEL"), servico: servicos, dataChamado: vTol(cols, valorA, "DATA DO CHAMADO"),
      agendamento: vTol(cols, valorA, "DATA AGENDAMENTO SERVIÇO"),
      criado: a.criado_em ? new Date(a.criado_em).toISOString().slice(0, 10) : "" });
    if(rel.length){
      const k = semHifen(rel[0]);
      (porObraAtv[k] || (porObraAtv[k] = [])).push({ id: hifensPy(a.id), nome: nome, andamento: geral, faltando: faltas,
                                                     valores: valoresChamado(cols, valorA) });
    }
  }
  marcacoes.forEach((m, i) => { m.__i = i; });
  marcacoes.sort((x, y) => porCodigoPy(String(x.data), String(y.data)) || x.__i - y.__i);
  marcacoes.forEach(m => { delete m.__i; });

  const obras = [], obrasValores = {};
  for(const r of dp.paginas){
    const todas = colunasDoBanco(dp, r), cols = todas.filter(c => !c.oculta);
    const tc = cols.find(c => c.tipo === "title");
    const endereco = tc ? valorP(tc.v, "title") : null;
    if(!verdadePy(endereco)) continue;
    const cc = propTolPy(todas, ["CLIENTES"], false);
    const temCliente = !cc ? false : cc.oculta ? (typeof cc.sens === "number" ? cc.sens > 0 : cc.sens === true)
                                               : (verdadePy(valorP(cc.v, cc.tipo)) && strPy(valorP(cc.v, cc.tipo)).trim() !== "");
    if(!temCliente) continue;
    const casa = vTol(cols, valorP, "CASA");
    const vals = valoresChamado(cols, valorP);
    Object.keys(vals).forEach(k => { if(["CLIENTES", "CLIENTE", "TELEFONE"].indexOf(normPy(k)) >= 0) delete vals[k]; });
    obrasValores[semHifen(r.id)] = vals;
    const textoLivre = nome => {
      let v = vTol(cols, valorP, nome);
      if(Array.isArray(v)) v = v.filter(x => verdadePy(x)).map(strPy).join(", ");
      if(v === null || v === undefined) return null;
      v = strPy(v).trim();
      return v || null;
    };
    const flex = (() => {
      const p = propTolPy(cols, ["HORÁRIO FLEXÍVEL"], false);
      if(!p) return null;
      if(p.tipo === "checkbox") return p.v ? "SIM" : null;
      let v = valorP(p.v, p.tipo);
      if(Array.isArray(v)) v = v.filter(x => verdadePy(x)).map(strPy).join(", ");
      return verdadePy(v) ? (strPy(v).trim() || null) : null;
    })();
    const c = porObra[semHifen(r.id)] || { total: 0, abertas: 0, incompletos: 0 };
    obras.push({ id: hifensPy(r.id), endereco: endereco, casa: casa,
      titulo: endereco + (casa === null || casa === undefined ? "" : " CS " + String(casa)),
      dataAssinatura: vTol(cols, valorP, "DATA DE ASSINATURA DO CONTRATO"), horarioFlexivel: flex,
      agio: vTol(cols, valorP, "ÁGIO"), cidade: textoLivre("CIDADE"), setor: textoLivre("SETOR"),
      servicos: c.total, servicosAbertos: c.abertas, servicosIncompletos: c.incompletos,
      status: c.abertas > 0 ? "PÓS OBRA EM ANDAMENTO" : "SEM PÓS OBRA" });
  }
  const ordenadas = obras.map((o, i) => [normPy(o.titulo), i, o]).sort((a, b) => porCodigoPy(a[0], b[0]) || a[1] - b[1]).map(x => x[2]);
  // schema_da_base(): opcoes só nas de seleção; editável = TIPOS_EDITAVEIS do fetch_pos_obra.py, menos o título
  const editavel = t => EDITAVEIS_POS_PY.indexOf(t) >= 0 && t !== "title";
  const camposAtv = schemaPy(da, { opcoesSoSel: true, editavel: editavel });
  let tituloProp = "Nome";
  for(const [n, e] of Object.entries(da.esquema)) if(e.tipo === "title") tituloProp = n;
  const camposObra = schemaPy(dp, { opcoesSoSel: true, editavel: editavel });
  const fc = camposObra.find(c => normPy(c.nome) === normPy("HORÁRIO FLEXÍVEL"));
  return {
    updated_at: carimboPy(dp.ultima_varredura, da.ultima_varredura), obras: ordenadas, marcacoes: marcacoes,
    chamados: chamados, abertos: abertos, porObraAtv: porObraAtv, obrasValores: obrasValores,
    flexCampo: fc ? { nome: fc.nome, tipo: fc.tipo, opcoes: fc.opcoes === undefined ? null : fc.opcoes } : null,
    schema: { ok: true, tituloProp: tituloProp, campos: camposAtv },
  };
}
function posObraDoBanco(dp, da){
  const m = montarPosObra(dp, da);
  return { ok: true, updated_at: m.updated_at, total: m.obras.length, obras: m.obras, marcacoes: m.marcacoes,
           chamados: m.chamados, abertos: m.abertos, flexCampo: m.flexCampo, schema: m.schema };
}
function posObraPaginaDoBanco(dp, da, id){
  const m = montarPosObra(dp, da);
  const o = m.obras.find(x => x.id.replace(/-/g, "") === id);
  if(!o) throw new Error("obra fora do pós obra");       // o dist/ também não tem o arquivo: 404 lá
  return { ok: true, updated_at: m.updated_at, id: o.id, endereco: o.endereco, casa: o.casa, titulo: o.titulo,
           valores: m.obrasValores[id] || {}, horarioFlexivel: o.horarioFlexivel, agio: o.agio, cidade: o.cidade,
           setor: o.setor, atividades: m.porObraAtv[id] || [] };
}

/* ---------- LEITURA ESTÁTICA "instantânea" (stale-while-revalidate) ----------
   Pinta NA HORA com a última cópia salva no localStorage (0 ms, sem rede) e
   repinta sozinha quando o dist/ chegar. É isto que tira o "Carregando…".
   `pintar` é chamada 1x (só rede, primeiro acesso) ou 2x (cache e depois rede).
   Devolve a resposta da REDE, pra quem precisar esperar o dado definitivo. */
function lerEstaticoJa(arquivo, chaveCache, pintar){
  /* AO VIVO (15/12/26): quem tem onde pintar entra na releitura automática
     quando outra pessoa grava nesta tela (ver aoVivo, mais abaixo). */
  if(typeof pintar==="function") _aoVivoReler.set("est:"+arquivo, ()=>lerEstatico(arquivo, chaveCache).then(r=>{
    if(r && r.online!==false && r.ok!==false){ try{ pintar(r); }catch(e){} }
  }));
  if(chaveCache && typeof pintar==="function"){
    const c=cacheGet(chaveCache);
    if(c) { try{ pintar(Object.assign({online:navigator.onLine, doCache:true, _ts:c.t}, c.v)); }catch(e){} }
  }
  return lerEstatico(arquivo, chaveCache).then(r=>{
    if(typeof pintar==="function"){ try{ pintar(r); }catch(e){} }
    return r;
  });
}

/* ===================== FILA DE REQUISIÇÕES AO APPS SCRIPT =====================
 * CAUSA DA LENTIDÃO E DAS FALHAS (set/26): o Apps Script publicado como
 * "Executar como: Eu" atende as requisições de TODO MUNDO como se fossem do
 * mesmo usuário — e o Google enfileira execuções simultâneas do mesmo usuário.
 * Abrir uma tela que dispara 5 chamadas de uma vez não deixa o carregamento
 * 5x mais rápido: deixa 5 execuções empilhadas, cada uma esperando a
 * anterior, e as do fim da fila estouram o tempo (era o "Em execução" que
 * ficava aparecendo na tela de Execuções).
 *
 * Aqui a fila passa a ser explícita e do lado do NAVEGADOR: no máximo
 * MAX_SIMULTANEAS pedidos em voo. O tempo total é o mesmo (o servidor já
 * serializava), mas nada mais estoura o tempo e a ordem fica previsível.
 * =================================================================== */
/* DUAS FAIXAS (set/26). Antes existia UMA fila com MAX_SIMULTANEAS = 1 e um
   "prioritário" que dava unshift. Isso nunca resolveu o caso real: a leitura
   que já estava EM VOO há 8 s não é cancelada por ninguém, então a criação
   entrava na frente da fila e mesmo assim esperava.
   Agora são duas filas independentes, uma por implantação. Cada uma continua
   com uma requisição por vez (o Apps Script serializa por implantação mesmo),
   mas leitura e escrita não se enxergam. */
/* 22/10/26 — MEDIDO AO VIVO: 4 chamadas juntas na implantação de LEITURA
   terminaram em 2,7–3,6 s; UMA sozinha leva 2,3–2,7 s. O servidor atende em
   paralelo; quem empilhava era esta fila (Ligações abria com 3 chamadas em
   fila ≈ 7 s). A LEITURA passa a ter 4 em voo. A ESCRITA continua curta (o
   rf-rotas.js a deixa em 2) para gravações do mesmo campo não trocarem de ordem. */
const _faixas = {
  leitura: { max: 4, emVoo: 0, fila: [] },
  escrita: { max: 1, emVoo: 0, fila: [] }
};
/* Sem a segunda implantação configurada, as duas faixas apontariam para a
   MESMA URL — e aí duas requisições em voo voltariam a se atrapalhar no
   servidor. Neste caso tudo volta a andar numa faixa só. */
function faixaDe(action){
  if(!API_ESCRITA) return _faixas.leitura;
  return ehAcaoDeEscrita(action) ? _faixas.escrita : _faixas.leitura;
}
function _proximoDaFaixa(f){
  if(f.emVoo >= f.max || !f.fila.length) return;
  f.emVoo++;
  const tarefa = f.fila.shift();
  tarefa().then(
    v => { f.emVoo--; _proximoDaFaixa(f); return v; },
    e => { f.emVoo--; _proximoDaFaixa(f); throw e; }
  );
}
/* PRIORIDADE (set/26) — criação fura a fila.
 * Só existe UMA requisição em voo (MAX_SIMULTANEAS=1), porque o Apps Script
 * serializa tudo mesmo. A consequência é que uma criação clicada no meio de
 * uma revalidação automática ficava atrás dela e podia estourar o tempo por
 * culpa de uma leitura que ninguém pediu. Agora quem cria entra na FRENTE:
 * não torna o servidor mais rápido, mas garante que a ação da pessoa não
 * espera trabalho de fundo. Leitura continua entrando pelo fim. */
function _enfileirarPedido(fn, prioritario, action){
  const f = faixaDe(action);
  return new Promise((ok, falha)=>{
    const tarefa = ()=> fn().then(ok, falha);
    if(prioritario) f.fila.unshift(tarefa); else f.fila.push(tarefa);
    _proximoDaFaixa(f);
  });
}

/* ---------- chamada crua ao backend (lança em erro de rede ou timeout) ---------- */
async function chamar(payload, timeoutMs, prioritario){
  return _enfileirarPedido(()=>_chamarDireto(payload, timeoutMs), prioritario, payload && payload.action);
}
/* ===== AÇÕES LIGADAS (12/2026) — gravar pelo programa novo, ação por ação, com chave =====
   Só no endereço novo. A lista de ações ligadas vem do programa novo (GET /api/acoes/ligadas), uma vez
   por página; se ela falhar ou vier vazia, TUDO segue para o Apps Script exatamente como antes.
   Ação ligada vai para POST /api/acao/<ação> com o mesmo corpo (sem o token: ele vai no X-Sessao).
   Se o programa novo responder usarAntigo (ou recusar a sessão), ele NÃO gravou nada: o pedido segue
   para o Apps Script igual a hoje. Qualquer outra resposta volta para a tela e não repete (gravaria 2x).
   Ligar/desligar: tabela portal_api.acao_ligada no banco (antigo / teste / novo). */
const HOST_PROGRAMA_NOVO = "portal.moraisengenhariaeconstrucao.com";
/* 15/12/26: reserva do download do 3D sem o Apps Script. Quando o navegador não baixa o link do Notion (CORS), o Worker
   repassa o arquivo inteiro (GET /api/3d/arquivo, PORTAL-API 0088, chave modelo3dArquivo). Devolve a resposta (ok) ou
   null = "vá pelos pedaços do Apps Script (modelo3dParte) como sempre" (endereço antigo, chave desligada, erro). */
async function baixar3dNovo(obraId, nome){
  /* 18/12: semAntigo = o programa novo respondeu (chave ligada) e não entregou; aí o Apps Script (modelo3dParte) não
     acharia outra coisa e a tela mostra o erro em vez de cair nele. Só a chave desligada (usarAntigo) volta ao antigo. */
  baixar3dNovo.semAntigo = false; baixar3dNovo.erro = "";
  if(location.hostname !== HOST_PROGRAMA_NOVO) return null;
  const s = sessao(); if(!s || !s.token) return null;
  try{
    const r = await fetch("/api/3d/arquivo?obra=" + encodeURIComponent(String(obraId || "").replace(/-/g, "")) + "&nome=" + encodeURIComponent(nome),
      { headers: { "X-Sessao": s.token }, credentials: "same-origin", redirect: "manual", cache: "no-store" });
    if(r.ok && r.type !== "opaqueredirect") return r;
    if(r.type !== "opaqueredirect" && r.status !== 401){
      let j = null; try{ j = await r.json(); }catch(e){ j = null; }
      if(!(j && j.usarAntigo)){ baixar3dNovo.semAntigo = true; baixar3dNovo.erro = (j && j.erro) || ("HTTP " + r.status); }
    }
    return null;
  }catch(e){ return null; }
}
/* 11/12/26: só as ações PORTADAS podem ir ao programa novo (o banco liga/desliga; esta lista só diz quais existem lá).
   Não usar ehAcaoDeEscrita: o obraEndValidar sai pela implantação de LEITURA (MapaObras) e ficaria sempre no antigo. */
const ACOES_PROGRAMA_NOVO = new Set([
  "me","renovarSessao",                                                           // 18/12: sessão sem o Apps Script (PORTAL-API 0215)
  "ligBaixa","ligExcluir","ligUpdate",                                            // Ligações
  "docUpdate","docExcluir",                                                       // Documentos
  "posObraAtvUpdate","posObraRetornoExcluir","posObraAtvExcluir","posObraUpdate", // Pós-obra
  "obraAtvUpdate","obraEndValidar",                                               // Obras
  "ligCriar","posObraServicoNovo","opStatus",                                     // lote 2: criações (0015)
  "docBaixa",                                                                     // lote 3 (0016)
  "atvMinhas","atvOutras","atvEquipe","atvDelta",                                 // tela Atividades lendo do banco (0016)
  "atvUpdate","atvCriar","atvOp",                                                 // tela Atividades gravando (0016)
  "docAnexar","posObraAnexar","ligAnexar",                                        // anexos: Storage -> fila -> Notion (0022)
  "atvAbrir","atvComentarios","atvComentarioNovo","atvComentarioExcluir","atvAnexoUrl", // abrir atividade e comentários (0025)
  "blocos","blocoUpdate","blocoNovo","blocoExcluir","blocoMover",                 // conteúdo das atividades (0025)
  "blocoAnexar","blocoAnexarUrl","blocoAnexarDoSupa",
  "atvAlertas",                                                                   // o sino de toda tela (0025)
  "atvMural","atvMuralCheck","atvMuralVisivel",                                   // MURAL do painel (0025); quem vê (0222, 18/12)
  "ckLista","ckCriar","ckMarcar","ckExcluir",                                     // checklists (0025)
  "atvModelos","atvModeloUpdate","atvModeloExcluir","atvModeloCriar",             // checklists prontos (0025)
  "aniversariantes",                                                               // aniversários do LOGINS (0025)
  "atvLote",                                                                       // pré-carga da tela Atividades (0025)
  "ligVendaUpdate",                                                                // aba Casas vendidas das Ligações (0025)
  "ligSensiveis","ligVendasSensiveis",                                             // CPF/nascimento e cliente/WhatsApp das Ligações, do banco (0056)
  "procLista","procLote","procCriar","procUpdate",                                 // Processos e Arquivos, direto no Notion (0025)
  // Projetos e Cadastros (PORTAL-API 0020/0021): Correções de projeto, Logins e Analista de projetos
  "corrVersao","corrLista","corrEnviarPreparar","corrEnviar","corrCancelar","corrRefazer","corrOk","corrExcluir",
  "loginsLista","loginSalvar","loginSenha",
  "analistaVersao","analistaRegras","analistaLer","analistaLaudo","analistaRetorno","analistaPropostas","analistaDecidir",
  "analistaEnviarPreparar","analistaEnviar","analistaTarefa","analistaCancelar","analistaAprendidas","analistaDesfazer",
  "simsPropostaStatus",                                                            // só o Reservar; o resto volta ao Apps Script (0025)
  "simsStatusInternoAcao",                                                         // só o DISTRATO; o resto volta ao Apps Script (PORTAL-API 0042)
  /* restante sem Apps Script (PORTAL-API #10) */
  "obraUpdate","obraConta","obraVivo","contasBancarias","contasTodas","contaAparece",  // Obras e contas (0032)
  "investidores","investidoresSensiveis","investidorUpdate",                       // investidores (0032)
  "invLista","invSalvar",                                                           // 15/12: tela Investidores com cônjuge (0130; só no programa novo)
  "corretoresLista","corretorNovo","pixSinalPrevia","pixSinalGerar","pixContaAlterar",
  "pixDinLista","pixDinGerar","pixDinConferir",                                    // 19/12: Pix dinâmico Sicoob na proposta (0210; só no programa novo). Faltava: a tela ia ao Apps Script
  "ambTesteDados","ambTesteIncluir","ambTesteDecidir","ambTesteAlterar","ambTesteZerar","ambTestePixSimular","ambTestePixFicticio",  // 19/12: ambiente de teste da reserva (0216)
  "propFluxoLista","propFluxoRegistrar","propFluxoEscolher","propFluxoTirar","vendaFluxosSimulados","propFluxoSalvos","propFluxoSalvar","propFluxoApagar",   // 18/12: fluxos simulados da proposta (PORTAL-API 0143; só no programa novo)                                                 // 17/12: listas de Corretor/Imobiliária da venda pelo cadastro (0122; só no programa novo)
  "obraAtvCheck","obraAtvConteudo","obraAtvAcao",                                  // conteúdo das atividades de projeto (0032)
  "updateVenda","baixa","obra","excluirVenda",                                     // Gestão de Vendas (0033)
  "posObra","posObraSensiveis",                                                    // Pós Obra, leituras (0033)
  "comentarios","comentarioNovo","usuarios","titulos","novaOpcao",                 // Vendas: conversa, pessoas e opção nova (0034)
  "posObraSchema","posObraArquivos",                                               // Pós Obra: colunas e anexos, direto no Notion (0035)
  "posObraBoot",                                                                   // Pós Obra: abertura da tela (0036)
  "agendaLink",                                                                     // link da agenda do responsável, chave no banco (0038; liga junto com agendaDia)
  "mpVersao","mpCiclos","mpCiclo","mpImportarBook","mpPessoa",                      // Metas e Projetos Anuais, Supabase ORÇADO/REALIZADO (0039)
  "mpImportarProjeto","mpApelido","mpAtividade","mpLancar","mpPlano","mpValidar","mpNotas","mpNota", // 18/12: Metas etapa 2 (PORTAL-API 0224; só no programa novo)
  "mpCicloSalvar","mpCadastro","mpMetaSalvar","mpProjetoSalvar","mpAtivSalvar",  // 22/12: Metas etapa 3, criar e editar pelo portal (PORTAL-API 0230)
  "mpModelo",                                                                       // 22/12: Metas, modelos de Excel em branco (PORTAL-API 0233)
  "bfVersao","bfBoot","bfSegurar","bfAtualizar",                                    // Boletos e Financeiro (0040)
  "afVersao","afBoot","afHistorico","afValidar","afExcecao","afManualSalvar","afManualDesativar","afReprocessar","adCfgLer","adCfgSalvar", // Auditoria Financeira e config. da Análise de Dados (0040)
  "simsLista","simsUnidades","simsPropostas","simsContato","simsPropostaObsNova","simsPropostaFluxo","simsPropostasSetup", // aba Simulações, Notion ao vivo (0041)
  "orcCatalogo","orcPreviaLer","orcPreviaSalvar",                                  // orçamento da obra (obras.html), Supabase ORÇADO/REALIZADO (0046)
  "orcEnviarMC","orcPendenciaResolver","orcEnvioDesbloquear",                     // 18/12: envio ao Mais Controle; desbloqueio pela senha no Cognito (PORTAL-API 0225)
  "diarioVersao","diarioLer","diarioEquipe","diarioEnviar","diarioExcluir","diarioCheck","diarioConfig", // Diário do curso, Supabase ORÇADO/REALIZADO (0047)
  "hfAlertaLer", // 24/12: alerta do HyperFlow nas telas (PORTAL-API 0325; so no programa novo)
  "posPrestadoresLer","posPrestadoresSalvar",                                      // 23/12: prestadores do Pós Obra com WhatsApp (0293; só no programa novo)
  "posFeriasLer","posFeriasSalvar",                                                // férias dos empreiteiros do pós obra (0048)
  "analiseInsumoObras","analiseDetalheObra","analiseDados",                         // Análises e Análise de Dados, Supabase ORÇADO/REALIZADO (0049)
  "escritorioVersao","escritorioBoot","escritorioRodar","escritorioPdf","escritorioResolver","escritorioReabrir", // Escritório de Robôs (0050)
  "posObraValidarAdm",                                                             // sábado: senha do ADM conferida no Cognito (0037)
  "obraNova",                                                                      // Nova obra + atividades da obra nova, direto no Notion (0052)
  /* Reserva dos Ipês: o mesmo código do PORTAL-LEITURA + SIMULADOR rodando no programa novo (PORTAL-API 0060) */
  "simsVendasCond","simsVendaSalvar","simsVendaSalvarVarios","simsVendaLink","simsVendaArquivos", // planilha Casas Condomínio
  "simsVendaComparar","simsVendaAplicar",                                          // atualizar venda pela proposta
  "simsReservasVencendo","simsReservaAdiar","simsReservaReabrir",                  // prazo da reserva
  "simsDetalheRapido","simsLinkRapido",                                            // detalhe e link rápidos da proposta
  "simsPropostaAlterar","simsSimAlterar","simsUnidadeUpdate","simsRefazer","simsDiag", // aba Simulações: alterar, unidade, refazer, diagnóstico
  "simsPropostaPdf","simsPropostaEmail","simsEnviarCorrespondente",                // PDF da proposta e e-mails (Gmail da mesma conta)
  "simsPropostaDetalhe","simsPropostaLink","simsEmailsNovos",                     // conversa completa e e-mails novos (as duas caixas)
  "tiposCasa","tipoCasaSalvar","vendasBuscaSens",                                  // tipos de casa e busca protegida da planilha de vendas
  "ligResponsaveis","ligAtividades","ligArquivo",                                  // Ligações: responsáveis, atividades de transferência e anexos (0062)
  "aoVivoConfig","forcarAtualizacao","orcSyncLerAgora",                            // ao vivo, Recarregar do ADM e "⚡ Ler o MC agora" (0062)
  "docObra","docAtividades","docAgendaLink",                                       // Gestão de Documentos (0062/0063)
  "posObraNovo","posObraEndereco","posObraPendencias","posObraValidar",           // Pós Obra: obra nova, endereço e validação do ADM (0064)
  "obraProprietario","obraComentarios","obraComentarioNovo","obraAtvConteudoLote", // janela da obra: proprietário, comentários e checklists (0065)
  "atvOutraAbrir","atvOutraGravar","atvOutraConteudo","atvOutraCheck",             // atividade de Obras/Vendas/Documentos na aba Atividades (0066)
  "obraAtvTexto","obraAtvAnexo","obraAtvArquivos","obraAtvTirar",                 // formulários da aba Obras (0066)
  "atvDetalhe","atvObsProjeto",                                                    // detalhe da atividade e observações de projeto (0066)
  "obraLigacoes",                                                                  // 15/12: "Gerar ligações" da obra (0065; a chave já estava em novo, a tela não mandava)
  "modelo3d","modelo3dInfo","modelo3dLayout","modelo3dExcluir","modelo3dSo","modelo3dFontes", // 15/12: Visualizador 3D (0085); modelo3dParte fica no Apps Script
  "mkVersao","mkCampanhas","mkLeads","mkContatos",
  "mkClassificar","mkClassImport","mkEnviar","mkHudson","mkDesfazer","mkSiteEditar",   // 23/12: as que gravam nas planilhas (PORTAL-API 0286; em teste = ADM/MASTER). Links e cruzamento ficam para a virada
                                 // 23/12: Análise de Marketing, só as leituras (PORTAL-API 0263/0285; em teste = ADM/MASTER)
]);
/* Página criada pelo programa novo volta com id provisório (local-<uuid>) até a fila copiar para o Notion.
   O Apps Script não conhece esse id: um pedido que iria para lá com ele é barrado aqui, sem gravar nada. */
function _temIdProvisorio(v){
  if(typeof v==="string") return /^local-[0-9a-f-]{36}$/i.test(v);
  if(v && typeof v==="object") return Object.keys(v).some(k=>k!=="token" && _temIdProvisorio(v[k]));
  return false;
}
let _acoesLigadas = null;
/* 13/12/26 — reserva na AWS das ações pesadas (vendas/reservas da Reserva dos Ipês): o /ligadas traz motor
   {modo, pesadas} fora do padrão. Em "auto", ação pesada com 503 sem JSON (Cloudflare recusou por processamento, 1102)
   repete UMA vez com "X-Motor: aws" e, nesta página, as próximas pesadas já vão com ele. Sem motor, nada muda. */
let _acoesMotor = null, _acoesAws = false;
function acoesLigadas(){
  if(!_acoesLigadas) _acoesLigadas = (async ()=>{
    try{
      const s=sessao(); if(!s||!s.token) return [];
      const r=await fetch("/api/acoes/ligadas",{ method:"GET", headers:{ "X-Sessao":s.token }, cache:"no-store" });
      const j=await r.json();
      _acoesMotor=(j&&j.motor&&Array.isArray(j.motor.pesadas)) ? j.motor : null;
      return (j&&j.ok&&Array.isArray(j.acoes)) ? j.acoes : [];
    }catch(e){ return []; }
  })();
  return _acoesLigadas;
}
/* devolve a resposta do programa novo, ou null = "vá pelo Apps Script como sempre" */
/* Criação feita pelo programa novo e reenviada depois da destroca (a tela repetindo ou a fila offline): o Apps
   Script não conhece o opId e criaria de novo. Por isso o "criou?" (opStatus) sempre pergunta primeiro ao programa
   novo, e uma criação com opId que vai ao Apps Script pergunta antes. Qualquer falha = segue como hoje. */
const ACOES_SEMPRE_NOVO = new Set(["opStatus","atvOp"]);
/* criação -> a quem perguntar "criou?" e o que dizer se ainda está criando (a tela Atividades usa o atvOp e o
   EM_ANDAMENTO do rfRotear_; o opStatus exige o acesso PÓS OBRA, que nem todo mundo da tela Atividades tem) */
const CRIACOES_COM_MEMORIA = { ligCriar:["opStatus","BACKEND_OCUPADO"], posObraServicoNovo:["opStatus","BACKEND_OCUPADO"],
                               atvCriar:["atvOp","EM_ANDAMENTO"],
                               /* anexo feito no novo e reenviado pela fila offline depois da destroca */
                               docAnexar:["atvOp","BACKEND_OCUPADO"], posObraAnexar:["atvOp","BACKEND_OCUPADO"],
                               ligAnexar:["atvOp","BACKEND_OCUPADO"],
                               /* comentário feito no novo e retomado pela tela depois da destroca */
                               atvComentarioNovo:["atvOp","EM_ANDAMENTO"],
                               blocoAnexar:["atvOp","EM_ANDAMENTO"], blocoAnexarDoSupa:["atvOp","EM_ANDAMENTO"],
                               /* SOLICITAR PROJETOS da atividade de projeto (opId na 0015) */
                               obraAtvAcao:["atvOp","BACKEND_OCUPADO"] };
async function _criadaNoProgramaNovo(acao, opId, signal){
  try{
    const [pergunta, ocupado]=CRIACOES_COM_MEMORIA[acao];
    const s=sessao(); if(!s||!s.token) return null;
    const r=await fetch("/api/acao/"+pergunta,{ method:"POST",
      headers:{ "Content-Type":"application/json", "X-Sessao":s.token }, body:JSON.stringify({ opId:opId }), signal });
    if(!r.ok) return null;
    const j=JSON.parse(await r.text());
    if(j && j.ok===true && j.achado===true && j.resultado) return j.resultado;
    if(j && j.ok===true && j.andando===true) return { ok:false, erro:ocupado };
  }catch(e){ if(e && e.name==="AbortError") throw e; }
  return null;
}
/* upload_ do Apps Script (arquivo numa coluna da VENDAS) -> /api/upload do programa novo: o arquivo vai DIRETO ao
   Storage por URL assinada (PUT) e a conclusão registra e enfileira para o Notion. A chave 'upload' desligada (404
   usarAntigo), base sem 'arquivo', coluna recusada ou qualquer falha ANTES do envio = segue pelo Apps Script como
   hoje. Depois do PUT nada volta ao Apps Script (gravaria duas vezes). "substituir" vai junto (0027). */
const UPLOAD_APELIDO = { upload:"vendas" };
async function _uploadNoProgramaNovo(acao, payload, signal){
  if(!payload || !payload.pageId || !payload.prop || !payload.dataBase64) return null;
  const substituir=[].concat(payload.substituir||[]).filter(x=>typeof x==="string"&&x.trim());
  const s=sessao(); if(!s||!s.token) return null;
  let bytes;
  try{ const bin=atob(String(payload.dataBase64)); bytes=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) bytes[i]=bin.charCodeAt(i); }
  catch(e){ return null; }
  const cab={ "Content-Type":"application/json", "X-Sessao":s.token };
  const tipo=payload.mimeType||"application/octet-stream";
  let j1=null;
  try{
    const r1=await fetch("/api/upload/iniciar",{ method:"POST", headers:cab, signal, body:JSON.stringify(Object.assign({ apelido:UPLOAD_APELIDO[acao],
      pagina:payload.pageId, coluna:payload.prop, nome:payload.filename||"arquivo", tamanho:bytes.length, tipo },
      substituir.length?{ substituir }:{})) });
    j1=JSON.parse(await r1.text());
  }catch(e){ if(e && e.name==="AbortError") throw e; return null; }
  if(!j1 || j1.ok!==true || !j1.upload_id || !j1.url) return null;
  /* "substituir" só com o servidor que entende (0027 ecoa substituir:true); sem o eco, Apps Script (nada subiu ainda) */
  if(substituir.length && j1.substituir!==true) return null;
  const r2=await fetch(j1.url,{ method:"PUT", headers:{ "Content-Type":tipo }, body:bytes, signal });
  if(!r2.ok) return { ok:false, erro:"UPLOAD_FALHOU ("+r2.status+")" };
  const r3=await fetch("/api/upload/concluir",{ method:"POST", headers:cab, signal, body:JSON.stringify({ upload_id:j1.upload_id }) });
  let j3; try{ j3=JSON.parse(await r3.text()); }catch(e){ return { ok:false, erro:"RESPOSTA_INVALIDA ("+r3.status+")" }; }
  return (j3 && j3.ok===true) ? { ok:true, nome:j3.nome } : { ok:false, erro:(j3&&j3.erro)||"UPLOAD_FALHOU" };
}
async function _acaoNoProgramaNovo(acao, payload, signal){
  if(location.hostname === HOST_PROGRAMA_NOVO && Object.prototype.hasOwnProperty.call(UPLOAD_APELIDO, acao)) return _uploadNoProgramaNovo(acao, payload, signal);
  if(location.hostname !== HOST_PROGRAMA_NOVO || !ACOES_PROGRAMA_NOVO.has(acao)) return null;
  const sempre=ACOES_SEMPRE_NOVO.has(acao);
  if(!sempre && (await acoesLigadas()).indexOf(acao) < 0){
    if(Object.prototype.hasOwnProperty.call(CRIACOES_COM_MEMORIA, acao) && payload && payload.opId) return _criadaNoProgramaNovo(acao, payload.opId, signal);
    return null;
  }
  if(sempre){
    try{ const j=await _acaoNoProgramaNovoPost(acao, payload, signal); return (j && j.ok===true) ? j : null; }
    catch(e){ if(e && e.name==="AbortError") throw e; return null; }
  }
  return _acaoNoProgramaNovoPost(acao, payload, signal);
}
async function _acaoNoProgramaNovoPost(acao, payload, signal){
  const s=sessao(); if(!s||!s.token) return null;
  const corpo=Object.assign({}, payload); delete corpo.token;
  const enviar=async aws=>{
    const r=await fetch("/api/acao/"+encodeURIComponent(acao),{ method:"POST",
      headers:Object.assign({ "Content-Type":"application/json", "X-Sessao":s.token }, aws?{ "X-Motor":"aws" }:{}), body:JSON.stringify(corpo), signal });
    const texto=await r.text(); let obj;
    try{ obj=JSON.parse(texto); }catch(e){ obj=undefined; }
    return { status:r.status, obj };
  };
  const auto=!!(_acoesMotor && _acoesMotor.modo==="auto" && _acoesMotor.pesadas.indexOf(acao)>=0);
  /* 21/12/26: ação pesada no automático leva o id do clique (_pedido), o mesmo na repetição pela AWS. Se a Cloudflare
     matar o pedido (503), a trava da proposta que ele deixou é retomada pelo mesmo clique (PORTAL-API 0217) em vez de
     responder "já está sendo gravada". */
  if(auto) corpo._pedido=(typeof crypto!=="undefined" && crypto.randomUUID) ? crypto.randomUUID() : (Date.now().toString(36)+Math.random().toString(36).slice(2,12));
  let r=await enviar(auto && _acoesAws);
  if(r.obj===undefined && r.status===503 && auto && !_acoesAws){ _acoesAws=true; r=await enviar(true); }
  if(r.status===401) return null;
  if(r.obj===undefined) throw new Error("RESPOSTA_INVALIDA ("+r.status+")");
  if(r.obj && r.obj.usarAntigo===true) return null;
  return r.obj;
}
/* Projetos e Cadastros (11/12/26): a tela pergunta se a ação já vai pelo programa novo, para escolher o jeito de
   mandar arquivos (no programa novo eles sobem direto para o Storage por um link assinado, em vez de base64 no pedido)
   e o que mostrar (a senha do portal novo é a do Cognito). Fora do endereço novo ou com a chave em "antigo": false. */
async function acaoNoProgramaNovo(acao){
  if(location.hostname !== HOST_PROGRAMA_NOVO || !ACOES_PROGRAMA_NOVO.has(acao)) return false;
  return (await acoesLigadas()).indexOf(acao) >= 0;
}
/* 22/12/26 (Morais): distrato do condomínio travado pelo contrato do banco (PORTAL-API 0245, contratoBancoTrava). Confere na
   hora do clique, porque o distrato ainda é feito pelo Apps Script, que não conhece a trava, e a tela pode estar velha.
   Devolve o motivo ou "" (livre). Sem resposta = não deixa seguir. Fora do endereço novo não há como conferir: "". */
async function distratoTravaBanco(propostaId){
  if(location.hostname !== HOST_PROGRAMA_NOVO) return "";
  try{
    const s=sessao();
    const r=await fetch("/api/venda/contratoBancoTrava",{ method:"POST", cache:"no-store", headers:{ "Content-Type":"application/json", "X-Sessao":(s&&s.token)||"" },
      body:JSON.stringify({ action:"contratoBancoTrava", pageId:propostaId }) });
    const j=await r.json();
    if(j && j.ok===true) return j.bloqueado===true ? String(j.mensagem||"Distrato bloqueado até segunda ordem.") : "";
  }catch(e){}
  return "Não consegui conferir se o contrato do banco já foi assinado. O distrato não foi feito; tente de novo.";
}
/* sobe um arquivo pelo link assinado de upload do Storage (vale 2 h, um caminho só) */
async function subirPeloLink(url, arquivo, tipo){
  const r=await fetch(url,{ method:"PUT", headers:{ "Content-Type": tipo||arquivo.type||"application/octet-stream", "x-upsert":"true" }, body:arquivo });
  if(!r.ok) throw new Error("UPLOAD_"+r.status);
}
/* ===== FIM AÇÕES LIGADAS ===== */
async function _chamarDireto(payload, timeoutMs){
  const s=sessao(); if(s&&s.token&&!payload.token) payload.token=s.token;
  const ctrl=new AbortController();
  const timer=setTimeout(()=>ctrl.abort(), timeoutMs||45000); // evita "Carregando…" travado pra sempre
  /* 25/09/26 — O Google às vezes devolve uma PÁGINA DE ERRO (HTML, 404 na
     etapa "echo") em vez da resposta, mesmo com a execução concluída — é
     intermitente: repetido na hora, responde normal. Antes isso virava "não
     consegui falar com o servidor" e a gravação ia parar na fila. Agora a
     leitura e a gravação de campo (que dá no mesmo se repetir) são refeitas
     sozinhas até 2 vezes. Ação que NÃO pode repetir (criar, enviar e-mail,
     comentar, gerar link/PDF) continua falhando na primeira, como antes. */
  const acao=String((payload&&payload.action)||"");
  const repetivel=!/(Novo|Nova|Criar|criar|Email|Enviar|Acao|Ligacoes|Link|Pdf|Distrato|distrato|Refazer|Setup|aixa|pload|Anexar|xcluir|Liberar)/.test(acao);
  try{
    const nova=await _acaoNoProgramaNovo(acao, payload, ctrl.signal);
    if(nova){ if(nova.tokenNovo) atualizarToken(nova.tokenNovo); return nova; }   /* 18/12: renovarSessao pelo programa novo */
    if(_temIdProvisorio(payload)) return { ok:false, erro:"PAGINA_AINDA_NAO_COPIADA" };
    for(let tent=0;;tent++){
      const r=await fetch(urlDe(acao),{ method:"POST", headers:{ "Content-Type":"text/plain;charset=utf-8" }, body:JSON.stringify(payload), signal:ctrl.signal });
      const txt=await r.text();
      try{ const obj=JSON.parse(txt); if(obj&&obj.tokenNovo) atualizarToken(obj.tokenNovo); return obj; }
      catch(e){
        if(!repetivel||tent>=2) throw new Error("RESPOSTA_INVALIDA ("+r.status+")");
        await new Promise(ok=>setTimeout(ok, tent?1500:700));
      }
    }
  } finally { clearTimeout(timer); }
}

/* ---------- DEDUPE: dois pedidos iguais em voo viram um só ----------
   Duas partes da tela pedindo a mesma coisa ao mesmo tempo (o calendário e a
   lista pedindo a agenda, por exemplo) gastavam duas execuções do Apps
   Script para trazer exatamente o mesmo JSON. Agora a segunda espera na
   promessa da primeira. Vale só para LEITURA — escrita nunca é deduplicada. */
const _pedidosEmVoo = new Map();
function _assinatura(payload){
  const c = Object.assign({}, payload); delete c.token;
  return JSON.stringify(c);
}

/* ---------- LEITURA com cache (online → salva cache; offline → usa cache) ---------- */
async function ler(payload, chaveCache){
  const chave = _assinatura(payload);
  if(_pedidosEmVoo.has(chave)) return _pedidosEmVoo.get(chave);
  const pr = (async ()=>{
    try{
      const r=await chamar(payload);
      if(r && r.ok && chaveCache) cacheSet(chaveCache, r);
      return Object.assign({ online:true }, r);
    }catch(e){
      if(chaveCache){ const c=cacheGet(chaveCache); if(c) return Object.assign({ online:false, offline:true, _ts:c.t }, c.v); }
      // distingue "sem internet de verdade" de "API não respondeu/erro/timeout" — ajuda a diagnosticar
      const motivo = navigator.onLine ? (e && e.name==="AbortError" ? "TEMPO_ESGOTADO" : "ERRO_API") : "OFFLINE_SEM_CACHE";
      return { online:false, ok:false, erro:motivo };
    } finally {
      _pedidosEmVoo.delete(chave);
    }
  })();
  _pedidosEmVoo.set(chave, pr);
  return pr;
}

/* ===================== STORE DE SESSÃO (carrega 1x, revalida sozinho) ======
 * É o que você pediu: os dados são carregados uma vez, ficam guardados
 * enquanto a pessoa navega pelas abas (sem NENHUMA chamada nova ao servidor)
 * e são recarregados sozinhos de tempos em tempos.
 *
 * Diferença para o cacheGet/cacheSet que já existia: aquele é uma cópia de
 * segurança para funcionar offline — a tela pintava com ele e MESMO ASSIM
 * pedia tudo de novo ao servidor. Aqui o pedido só sai quando o dado está
 * VELHO (passou do ttl). Trocar de aba, voltar pro hub, abrir e fechar uma
 * obra: zero requisição.
 *
 * Quem chama passa `pintar`, que roda com o dado do cache na hora e de novo
 * quando a rede trouxer coisa nova — a tela nunca fica em branco esperando.
 * =================================================================== */
const STORE_PRE = "morais_store_v1_";
const STORE_TTL_PADRAO = 10*60*1000;    // 10 min: o "a cada x minutos"
const _storeMem = new Map();            // evita reler/reparsear o localStorage
const _storeReg = new Map();            // o que precisa ser revalidado sozinho

function storeLer(chave){
  if(_storeMem.has(chave)) return _storeMem.get(chave);
  try{
    const o=JSON.parse(localStorage.getItem(STORE_PRE+chave)||"null");
    if(o && o.v){ _storeMem.set(chave,o); return o; }
  }catch(e){}
  return null;
}
function storeGravar(chave, valor){
  const o={t:Date.now(), v:valor};
  _storeMem.set(chave,o);
  /* localStorage tem ~5 MB no total. Se estourar, o dado continua valendo em
     MEMÓRIA (a navegação entre abas segue instantânea), mas se perde ao
     recarregar a página — e aí a tela busca de novo. Quando isso acontecer
     o aviso aparece no console, para não virar um mistério silencioso:
     é o sinal de que a resposta daquela ação precisa ser enxugada no
     Code.gs, e não de que o cache "não está funcionando". */
  try{ localStorage.setItem(STORE_PRE+chave, JSON.stringify(o)); }
  catch(e){ console.warn("[store] \""+chave+"\" nao coube no localStorage — vale so nesta aba.", e && e.name); }
  return o;
}
/* Depois de GRAVAR alguma coisa: derruba o que ficou velho para o próximo
   lerStore ir buscar de verdade, em vez de repintar o estado anterior. */
function storeInvalidar(){
  for(const chave of arguments){
    _storeMem.delete(chave);
    try{ localStorage.removeItem(STORE_PRE+chave); }catch(e){}
  }
}
function storeIdade(chave){ const c=storeLer(chave); return c ? Date.now()-c.t : null; }

/* opts: { ttl, pintar, forcar } */
async function lerStore(payload, chave, opts){
  opts = opts || {};
  const ttl = opts.ttl || STORE_TTL_PADRAO;
  /* Só entra na revalidação automática quem tem `pintar` — ou seja, quem tem
     onde mostrar o dado novo. Sem esta condição, chaves de consulta pontual
     (o detalhe de um grupo de obras, por exemplo) iam se acumulando e a
     revalidação passaria a buscar dezenas delas de dez em dez minutos,
     recriando o empilhamento que estamos justamente tirando do caminho. */
  if(typeof opts.pintar==="function") _storeReg.set(chave, { payload:payload, ttl:ttl, pintar:opts.pintar });

  const cache = storeLer(chave);
  if(cache && typeof opts.pintar==="function"){
    try{ opts.pintar(Object.assign({ doCache:true, _ts:cache.t }, cache.v)); }catch(e){}
  }
  const fresco = cache && (Date.now()-cache.t) < ttl;
  if(fresco && !opts.forcar) return Object.assign({ doCache:true, _ts:cache.t }, cache.v);

  const r = await ler(payload);
  if(r && r.ok){
    storeGravar(chave, r);
    if(typeof opts.pintar==="function"){ try{ opts.pintar(r); }catch(e){} }
    return r;
  }
  /* Falhou e existe cópia: devolve a cópia marcada como velha, em vez de
     apagar a tela. "SESSÃO EXPIRADA" por causa de um soluço do servidor era
     justamente o que derrubava a pessoa pro login sem motivo. */
  /* set/26 — a cópia velha continua sendo devolvida (a tela não apaga), mas
     agora leva JUNTO o motivo da falha. Antes o erro sumia aqui: a tela
     mostrava "Do cache" de um dia atrás e ninguém sabia que o servidor estava
     recusando (foi o caso das Simulações em 23/09). */
  if(cache) return Object.assign({ doCache:true, velho:true, _ts:cache.t,
                                   erroAoVivo:(r && r.erro) || "SEM_RESPOSTA" }, cache.v);
  return r;
}

/* Revalidação automática: roda de minuto em minuto, mas só busca o que já
   passou do ttl. Uma coisa de cada vez, para não recriar o empilhamento. */
let _revalidando = false;
async function revalidarStore(){
  /* _criando > 0 significa que alguém está criando um registro AGORA. Enquanto
     isso, nada de trabalho de fundo: cada leitura nossa é uma execução a mais
     na fila do Apps Script disputando com a criação. */
  if(_revalidando || _criando > 0 || !navigator.onLine || document.hidden) return;
  _revalidando = true;
  try{
    for(const [chave, reg] of _storeReg){
      const c = storeLer(chave);
      if(c && (Date.now()-c.t) < reg.ttl) continue;
      await lerStore(reg.payload, chave, { ttl:reg.ttl, pintar:reg.pintar, forcar:true });
    }
  } finally { _revalidando = false; }
}
setInterval(revalidarStore, 60000);
document.addEventListener("visibilitychange", ()=>{ if(!document.hidden) revalidarStore(); });

/* ---------- ESCRITA com fila (tenta agora; senão enfileira) ----------
 * IDEMPOTÊNCIA (set/26) — a correção do "serviço em looping de criação".
 *
 * O Apps Script é POST -> 302 -> GET: ele EXECUTA (grava no Notion) e só
 * depois o navegador busca o resultado. Se a rede engasgar nesse meio, ou se
 * bater o timeout de 45 s do chamar(), a gravação ACONTECEU e esta função
 * cai no catch achando que falhou. Aí o item entra na fila e o sincronizar()
 * reenvia o MESMO payload — e, numa ação de criar, cada reenvio criava outra
 * página. Era o looping infinito.
 *
 * Agora toda escrita carrega um opId: um identificador da OPERAÇÃO, gerado
 * UMA vez aqui e preservado em todos os reenvios daquele mesmo item. O
 * backend lembra o que já fez com aquele opId e devolve o mesmo resultado em
 * vez de gravar de novo (ver opIdLer_/opIdGravar_ no Code.gs).
 *
 * Repare que o opId nasce ANTES da primeira tentativa e vai junto para a
 * fila. Gerar um novo a cada reenvio não resolveria nada — seria o mesmo
 * bug com outro nome. */
function novoOpId(){
  return Date.now().toString(36) + "_" + Math.random().toString(36).slice(2,10);
}

/* Erros que significam "o servidor engasgou", NUNCA "seu pedido foi recusado".
   Quem cai aqui merece nova tentativa ou conferência por opId, jamais uma
   mensagem de erro definitiva na cara da pessoa.
   NAO_AUTORIZADO entra nesta lista de propósito: o token dura 30 dias e é HMAC
   puro, então ele não vence no meio do expediente. Um NAO_AUTORIZADO durante
   o uso normal é quase sempre falha interna do backend, não sessão vencida
   (ver verificar_ / _SESSAO_ERRO_ no Code.gs r32). Se for expiração real, o
   opStatus vai responder a mesma coisa e a criação termina em
   FALHOU_SEM_CRIAR, que é honesto: nada foi criado. */
const ERROS_TRANSITORIOS = ["NAO_AUTORIZADO", "BACKEND_OCUPADO", "BACKEND_SEM_CONFIG",
                            "TEMPO_ESGOTADO", "ERRO_API"];
/* Ações que NUNCA entram na fila offline — são as CRIAÇÕES de registro novo.
 *
 * POR QUÊ: enfileirar uma criação é o pior dos mundos. Se o pedido falhou
 * depois de o servidor já ter criado, o item fica na fila prometendo criar
 * algo que já existe; e se ninguém drenar a fila, ele fica pendurado para
 * sempre e a tela mente dizendo "vai ser criado quando a conexão voltar".
 *
 * Estas ações são TRATADAS COMO PRIORITÁRIAS: furam a fila do navegador,
 * pausam a revalidação de fundo, esperam mais tempo e, se a resposta se
 * perder, conferem pelo opId em vez de chutar. */
const SEM_FILA = ["posObraServicoNovo", "posObraNovo", "ligCriar", "criarVenda"];

/* Quantas criações estão em andamento (segura a revalidação de fundo). */
let _criando = 0;
const _pausa = ms => new Promise(r => setTimeout(r, ms));

/* ===================== CRIAÇÃO PROTEGIDA (set/26) =========================
 * Regra desta função: NUNCA declarar "não criou" sem ter perguntado ao
 * servidor, e NUNCA criar duas vezes. As duas garantias vêm do mesmo lugar —
 * o opId, gerado uma vez e repetido em toda tentativa.
 *
 * Sequência:
 *   1. envia (90 s de paciência — abortar antes não cancela nada no servidor,
 *      só faz a tela achar que falhou uma gravação que está acontecendo);
 *   2. se a resposta se perdeu, pergunta pelo opId de 5 em 5 s, por até 90 s.
 *      O servidor responde uma de TRÊS coisas: criou (devolve o registro),
 *      está criando (esperamos), ou nada consta;
 *   3. "nada consta" com o servidor respondendo bem = a execução não chegou a
 *      começar. Aí sim reenvia — o mesmo opId torna isso seguro, porque se
 *      tiver criado no meio tempo o backend devolve o registro existente em
 *      vez de criar outro.
 * =================================================================== */
async function criarProtegido(payload){
  _criando++;
  try{
    for(let tentativa = 0; tentativa < 2; tentativa++){
      let bruto = null;
      try{
        bruto = await chamar(payload, 90000, true);   // true = fura a fila
      }catch(e){ /* timeout ou rede: cai na conferência */ }

      if(bruto && bruto.ok)   return { ok:true, enviado:true, resposta:bruto };
      /* BURACO QUE ISTO FECHA (set/26): antes QUALQUER erro saía aqui, sem
         nunca consultar o opStatus. Um NAO_AUTORIZADO transitório (soluço do
         PropertiesService no servidor) abortava a criação e a tela dizia
         "sessão expirada" — com o chamado JÁ criado no Notion. Era o "cria no
         banco e se perde no sistema".
         Erro transitório NÃO é recusa: ele agora cai na conferência por opId,
         igual ao timeout. Só recusa lógica de verdade sai daqui. */
      if(bruto && bruto.erro && !ERROS_TRANSITORIOS.includes(bruto.erro))
        return { ok:false, erro:bruto.erro, resposta:bruto };

      let nadaConsta = false;
      /* r33: a primeira conferência sai em 2 s, não em 5. Com a tela já
         desenhada (registro otimista no pos-obra.html), quem espera aqui é só
         o acerto do id — quanto antes ele chegar, antes o chamado fica
         editável. */
      for(let i = 0; i < 20; i++){                    // ~2 s + 19 x 4 s
        await _pausa(i === 0 ? 2000 : 4000);
        let c = null;
        try{ c = await chamar({ action:"opStatus", opId: payload.opId }, 15000, true); }
        catch(e){ continue; }                          // sem resposta: insiste
        if(c && c.ok && c.achado && c.resultado)
          return { ok:true, enviado:true, recuperado:true, resposta:c.resultado };
        if(c && c.ok && c.andando) continue;           // está criando: espera
        if(c && c.ok){ nadaConsta = true; break; }     // servidor respondeu: não começou
        /* c.ok false com erro transitório: o servidor engasgou na CONFERÊNCIA,
           não na criação. Insistir é a única resposta certa — declarar
           "não criou" aqui é exatamente o que fazia a tela mentir. */
      }
      if(!nadaConsta) break;                           // servidor mudo: não reenvia às cegas
    }
    return { ok:false, erro:"FALHOU_SEM_CRIAR" };
  } finally { _criando--; }
}

/* 08/10/26 — CONFERÊNCIA DA SESSÃO ANTES DE DESLOGAR
 * Um NAO_AUTORIZADO isolado no meio de várias gravações não prova que o token
 * venceu (o token dura 30 dias; ver ERROS_TRANSITORIOS). Esta função pergunta
 * "quem sou eu?" (ação "me") na MESMA implantação que recusou, fora da fila
 * das faixas, até 3 vezes com pausa. Só devolve false (= sessão inválida de
 * verdade) quando o token já venceu no relógio ou o servidor recusar duas
 * vezes seguidas. Na dúvida (rede caiu, servidor ocupado), NÃO desloga.
 * Várias gravações falhando juntas dividem a MESMA conferência. */
let _confSessao = null;
function confirmarSessao(action){
  if(_confSessao) return _confSessao;
  _confSessao = (async ()=>{
    const s = sessao();
    if(!s || !s.token || sessaoVencida(s)) return false;
    /* 18/12: no endereço novo, com a chave "me" ligada, a conferência é no programa novo (o Apps Script fica de reserva) */
    if(location.hostname === HOST_PROGRAMA_NOVO){
      let ligada = false;
      try{ ligada = (await acoesLigadas()).indexOf("me") >= 0; }catch(e){ ligada = false; }
      if(ligada){
        let rec = 0, antigo = false;
        for(let t=0; t<3 && !antigo; t++){
          if(t) await new Promise(ok=>setTimeout(ok, 2500*t));
          try{
            const r = await fetch("/api/acao/me", { method:"POST", headers:{ "Content-Type":"application/json", "X-Sessao":(sessao()||s).token }, body:"{}" });
            const o = JSON.parse(await r.text());
            if(o && o.ok) return true;
            if(r.status === 401 && o && (o.erro === "NAO_AUTORIZADO" || o.erro === "ACESSO_CORTADO")){ if(++rec >= 2) return false; }
            else if(o && o.usarAntigo) antigo = true;
            else rec = 0;
          }catch(e){ /* rede: não conta como recusa */ }
        }
        if(!antigo) return true;                         // na dúvida, não desloga (como abaixo)
      }
    }
    let recusas = 0;
    for(let t=0; t<3; t++){
      if(t) await new Promise(ok=>setTimeout(ok, 2500*t));
      const ctrl = new AbortController(), timer = setTimeout(()=>ctrl.abort(), 25000);
      try{
        const resp = await fetch(urlDe(action||"me"), { method:"POST", headers:{ "Content-Type":"text/plain;charset=utf-8" },
                                 body:JSON.stringify({ action:"me", token:(sessao()||s).token }), signal:ctrl.signal });
        const o = JSON.parse(await resp.text());
        if(o && o.ok) return true;
        if(o && o.erro==="NAO_AUTORIZADO"){ if(++recusas>=2) return false; }
        else recusas = 0;
      }catch(e){ /* página de erro do Google / rede: não conta como recusa */ }
      finally{ clearTimeout(timer); }
    }
    return true;
  })();
  const p = _confSessao;
  p.finally(()=>setTimeout(()=>{ if(_confSessao===p) _confSessao=null; }, 20000));
  return p;
}

/* 13/10/26 — GRAVAÇÃO EM SEGUNDO PLANO (sair da página não perde mais nada)
 * O caso: na aba Obras a pessoa trocou o Liberar de várias obras e saiu da
 * página. Ao voltar, estavam "Não" de novo. Motivo: o pedido só ia para a
 * fila GUARDADA (localStorage) depois de FALHAR. Enquanto esperava a vez na
 * fila do navegador (uma por vez, e o Liberar demora porque cria as
 * atividades), ele vivia só na memória da página — fechar ou trocar de página
 * jogava fora. E 3 min depois a leitura ao vivo do Notion (ainda "Não")
 * derrubava o valor da tela.
 * Agora as ações de "gravar valor num campo" são guardadas na fila ANTES de
 * sair e só saem dela quando o servidor confirma. Se a página fechar no meio,
 * a próxima página aberta (qualquer uma do portal) termina o envio sozinha, e
 * a tela continua mostrando o valor novo enquanto ele estiver na fila.
 * Só entram aqui ações que dá para repetir sem estrago (gravar o mesmo valor
 * de novo; o Liberar confere se as atividades já existem antes de criar). */
const GRAVA_ANTES = ["obraUpdate", "obraLiberar", "obraConta", "obraAtvUpdate",
                     "updateVenda", "docUpdate", "posObraUpdate", "posObraAtvUpdate",
                     /* 05/11/26 — FALTAVAM as Ligações (e investidores). Eram as
                        únicas gravações de campo que ainda viviam só na memória
                        enquanto esperavam a vez: no CELULAR, travar a tela ou
                        trocar de app (WhatsApp) no meio do envio jogava a
                        gravação fora, e a edição local continuava mostrando o
                        valor novo SÓ naquele aparelho — no Notion e para os
                        outros ficava o antigo ("SANESC APROVADA? = NÃO"). */
                     "ligUpdate", "ligVendaUpdate", "investidorUpdate"];
const _emVooFila = new Set();          // itens da fila que ESTA página está enviando agora
function _chaveCampo(q){
  q = q || {};
  return [q.action, String(q.pageId||"").replace(/-/g,""), q.prop || q.campo || (q.conta!==undefined ? "#conta" : "")].join("|");
}
function _guardarAntes(payload, rotulo){
  if(GRAVA_ANTES.indexOf(payload.action) < 0) return null;
  if(payload.admSenha || payload.senha) return null;        // senha nunca vai para o localStorage
  const id = Date.now()+"_"+Math.random().toString(36).slice(2,7);
  const chave = _chaveCampo(payload);
  /* edição mais nova do MESMO campo substitui a antiga que ainda não saiu */
  const a = fila().filter(it => !(it && it.payload && _chaveCampo(it.payload)===chave && !_emVooFila.has(it.id)));
  a.push({ id:id, payload:payload, rotulo:rotulo||payload.action, ts:Date.now() });
  if(!filaSet(a)) return null;
  _emVooFila.add(id);
  atualizarBadge();
  return id;
}
function _tirarDaFila(id){
  if(!id) return;
  _emVooFila.delete(id);
  filaSet(fila().filter(it => it && it.id !== id));
  atualizarBadge();
}

async function escrever(payload, rotulo){
  if(!payload.opId) payload.opId = novoOpId();

  if(SEM_FILA.indexOf(payload.action) >= 0) return criarProtegido(payload);

  const guardado = _guardarAntes(payload, rotulo);
  if(guardado){
    try{ return await _escreverGuardado(payload, guardado); }
    finally{ _emVooFila.delete(guardado); }
  }

  if(navigator.onLine){
    try{
      const r=await chamar(payload);
      // "resposta" leva o corpo devolvido pelo backend. Sem isto, quem chama
      // escrever() só sabe que deu certo — e algumas ações precisam do que
      // veio junto (ex.: a baixa cruzada das ligações informa qual obra foi
      // marcada como TRANSFERIDO, ou que não achou o endereço).
      if(r && r.ok) return { ok:true, enviado:true, resposta:r };
      /* Rejeição lógica (SEM_PERMISSAO, OPCAO_INEXISTENTE, DOMINGO_BLOQUEADO):
         enfileirar não adianta, a fila bateria na mesma recusa pra sempre. */
      if(r && r.erro && !ERROS_TRANSITORIOS.includes(r.erro)) return { ok:false, erro:r.erro };
      /* Sessão realmente inválida também não vira "salvo": a pessoa precisa
         relogar, e a fila só empurraria o problema. */
      /* 08/10/26 — antes daqui saía direto para o login. Com várias edições
         seguidas (Atividades: conteúdo, checklist, campos), UMA resposta
         NAO_AUTORIZADO perdida no meio da rajada derrubava a pessoa, mesmo com
         o token valendo. Agora a sessão é CONFERIDA antes (ver
         confirmarSessao): só desloga se o servidor recusar o token de novo,
         com calma. Se a sessão estiver boa, a gravação vai para a fila e sobe
         sozinha, como os outros soluços do servidor. */
      if(r && r.erro==="NAO_AUTORIZADO"){
        const valida = await confirmarSessao(payload.action);
        if(!valida){ setTimeout(irParaLogin, 3500); return { ok:false, erro:"NAO_AUTORIZADO" }; }
      }
      /* BACKEND_OCUPADO / BACKEND_SEM_CONFIG: o servidor engasgou, a gravação
         é válida. Cai pra fila e sobe sozinha depois. */
      // resposta estranha (sem ok e sem erro): cai pra fila
    }catch(e){ /* rede caiu: enfileira */ }
  }
  const ok=enfileirar({ id:Date.now()+"_"+Math.random().toString(36).slice(2,7), payload:payload, rotulo:rotulo||payload.action, ts:Date.now() });
  if(!ok) return { ok:false, erro:"FILA_CHEIA" };
  return { ok:true, enfileirado:true };
}

/* caminho da gravação já guardada na fila (ver GRAVA_ANTES) */
async function _escreverGuardado(payload, id){
  if(!navigator.onLine) return { ok:true, enfileirado:true };
  let r;
  try{ r = await chamar(payload); }
  catch(e){ return { ok:true, enfileirado:true }; }          // rede caiu: fica na fila e sobe sozinha
  if(r && r.ok){ _tirarDaFila(id); return { ok:true, enviado:true, resposta:r }; }
  if(r && r.erro && !ERROS_TRANSITORIOS.includes(r.erro)){ _tirarDaFila(id); return { ok:false, erro:r.erro }; }
  if(r && r.erro==="NAO_AUTORIZADO"){
    const valida = await confirmarSessao(payload.action);
    if(!valida){ _tirarDaFila(id); setTimeout(irParaLogin, 3500); return { ok:false, erro:"NAO_AUTORIZADO" }; }
  }
  return { ok:true, enfileirado:true };                      // servidor engasgou: fica na fila
}

/* ---------- SINCRONIZAÇÃO da fila ---------- */
let _sinc=false;
async function sincronizar(){
  if(_sinc || !navigator.onLine) return;
  _sinc=true;
  let feitos=[], saiu=0;   // saiu: itens que deixaram a fila (gravados OU recusados de vez)
  try{
    /* 13/10/26: anda pelos itens por id (a fila agora também recebe itens da
       gravação em segundo plano enquanto esta rodada acontece) e pula o que
       esta própria página já está enviando, para não mandar duas vezes */
    const tentados=new Set();
    for(;;){
      const item=fila().find(it=>it && !tentados.has(it.id) && !_emVooFila.has(it.id));
      if(!item) break;
      tentados.add(item.id);
      _emVooFila.add(item.id);
      try{
        const r=await chamar(item.payload);
        /* BURACO QUE ISTO FECHA: até aqui a resposta do reenvio era jogada
           fora — a fila só olhava se deu ok. Quem criou um serviço sem sinal
           ficava sem saber o ID do chamado que acabou de nascer, então a tela
           não conseguia desenhá-lo e a pessoa via "criou no banco mas não
           aparece na página" até o próximo build. Agora o que voltou é
           entregue para a tela decidir o que fazer. */
        if(r && r.ok) feitos.push({ payload:item.payload, resposta:r });
        /* BACKEND_SEM_CONFIG é o servidor engasgado (SESSION_SECRET
           indisponível na execução), não uma recusa da gravação. Descartar o
           item aqui perderia a escrita de vez; melhor parar e tentar depois,
           igual ao NAO_AUTORIZADO. */
        const transitorio = r && r.erro && (r.erro==="NAO_AUTORIZADO" || r.erro==="BACKEND_SEM_CONFIG");
        if(r && (r.ok || (r.erro && !transitorio))){ _emVooFila.delete(item.id); _tirarDaFila(item.id); saiu++; }
        else { _emVooFila.delete(item.id); break; }
      }catch(e){ _emVooFila.delete(item.id); break; }        // rede caiu de novo → para
    }
  } finally {
    _sinc=false; atualizarBadge();
    /* 22/10/26 — só avisa a tela quando algum item SAIU da fila (gravou ou foi recusado). Antes rodava a cada
       tentativa, mesmo com o item preso na fila: em Ligações isso rebaixava o
       ligacoes.json (1,3 MB), redesenhava tudo e forçava a leitura ao vivo a
       cada 20–30 s (146 chamadas "ligacoes" de uma pessoa só, numa hora). */
    if(saiu && typeof window.aoSincronizar==="function") window.aoSincronizar(feitos);
  }
}

/* ---------- indicadores de status/fila (se existirem no HTML) ---------- */
function atualizarBadge(){
  const el=document.getElementById("fila-badge"); if(!el) return;
  const n=fila().length; el.textContent=n; el.style.display=n?"inline-flex":"none";
  const b=document.getElementById("btn-sync"); if(b) b.style.display=n?"inline-flex":"none";
}
function atualizarStatus(){
  const el=document.getElementById("net-status"); if(!el) return;
  const on=navigator.onLine; el.textContent=on?"online":"offline"; el.className="net "+(on?"on":"off");
}
window.addEventListener("online",  ()=>{ atualizarStatus(); sincronizar(); });
/* A fila era drenada SÓ no evento "online" (ou no botão ↻). Um pedido que
   estoura o tempo com a internet funcionando nunca dispara esse evento, então
   o item ficava parado indefinidamente. Estas duas linhas cobrem o buraco:
   tenta de tempos em tempos e ao voltar para a aba. Só faz algo quando há
   fila (ver tentarSincronizar). */
/* 22/10/26: o setInterval de 30 s e o visibilitychange que ficavam aqui eram
   duplicata dos de baixo (20 s) — a fila era tentada nos dois ritmos. */
window.addEventListener("offline", atualizarStatus);

/* CAUSA DO "PREENCHI E SUMIU DE NOVO": quando a chamada ao Apps Script falha
   uma vez (tempo esgotado, oscilação, aba em segundo plano), o item vai pra
   fila e escrever() devolve ok — a pessoa vê "salvo". Só que o reenvio
   dependia do evento "online", que só dispara se o navegador tiver ficado
   OFFLINE. Estando online o tempo todo, o evento nunca vinha: a fila ficava
   parada pra sempre, o Notion nunca recebia a data e cada publicação do site
   apagava o que tinha sido digitado. Daí o ciclo de preencher de novo.
   Agora a fila é reenviada sozinha: ao abrir a página, a cada 20 s enquanto
   houver item, e toda vez que a aba volta pro primeiro plano. */
function tentarSincronizar(){ if(fila().length) sincronizar(); }
setInterval(tentarSincronizar, 20000);

/* ===================== 05/11/26 — CELULAR =====================
 * Dois buracos que só aparecem no toque (relato de quem preenche pelo
 * celular: "às vezes não salva"):
 *  1) DATA que grava ao SAIR do campo (onblur — feito assim para o
 *     computador, onde o "change" avisa com o ano pela metade enquanto a
 *     pessoa digita). No celular a data vem pronta do seletor, mas o campo
 *     continua com o foco: se a pessoa fecha o painel arrastando, trava a
 *     tela ou troca de app, o blur nunca vem e a data não é enviada.
 *     Agora, no toque, escolher a data já encerra o campo (e grava).
 *     Só type="date": no datetime-local o iPhone escolhe dia e hora em dois
 *     passos — fechar no primeiro cortaria a hora (e lá já grava no change).
 *  2) TEXTO digitado (observação, UC) só grava no "change", que só vem ao
 *     sair do campo. Trocar de app com o teclado aberto perdia o texto.
 *     Agora, ao a página ir para segundo plano, o campo em edição é
 *     encerrado: o change dispara e a gravação vai para a fila guardada
 *     (GRAVA_ANTES) antes de o celular congelar a página. */
(function(){
  const toque = () => { try{ return matchMedia("(pointer: coarse)").matches; }catch(e){ return false; } };
  document.addEventListener("change", e => {
    const el = e.target;
    if(!toque() || !el || el.tagName !== "INPUT" || el.type !== "date" || !el.value) return;
    setTimeout(() => { if(document.activeElement === el) el.blur(); }, 0);   // depois dos onchange da própria tela
  }, true);
  const encerrarCampo = () => {
    if(!toque()) return;
    const el = document.activeElement;
    if(!el || el === document.body) return;
    const t = el.tagName;
    if(t === "INPUT" || t === "TEXTAREA" || t === "SELECT"){ try{ el.blur(); }catch(err){} }
  };
  document.addEventListener("visibilitychange", () => { if(document.hidden) encerrarCampo(); });
  window.addEventListener("pagehide", encerrarCampo);
})();
document.addEventListener("visibilitychange", ()=>{ if(!document.hidden) tentarSincronizar(); });
window.addEventListener("load", tentarSincronizar);
/* renova a sessão em segundo plano quando faltar menos de 15 dias (ver tokenExp) */
window.addEventListener("load", ()=>{
  setTimeout(()=>{
    const s=sessao(); if(!s||!s.token||!navigator.onLine) return;
    const e=tokenExp(s.token); if(!e || e-Date.now() > 15*24*3600*1000) return;
    if(Date.now()>e){ return; }
    try{ chamar({ action:"renovarSessao" }, 30000).catch(()=>{}); }catch(err){}
  }, 4000);
});

/* Tem escrita esperando envio? Enquanto tiver, nenhuma edição local pode ser
   descartada por tempo — ela ainda não chegou ao Notion, então o arquivo
   publicado vir sem ela não significa nada (ver aplicarEdicoesLocais). */
function filaPendente(){ return fila().length > 0; }

/* ---------- textos de erro amigáveis ---------- */
const ERROS_TEXTO = {
  CAMPO_DA_ESTEIRA: "esse campo vem do formulário da venda. Clique em CRIAR VENDA + na planilha do Gestor de Vendas",
  OFFLINE_SEM_CACHE: "sem internet e sem dados salvos ainda",
  /* conferência de ADM no sábado do pós obra (programa novo: senha do Cognito, PORTAL-API 0037) */
  SENHA_PRECISA_TROCAR: "esse ADM ainda está com a senha provisória — entre no portal novo e troque a senha antes",
  SEM_DADOS_PUBLICADOS: "os dados ainda não foram publicados — rode o workflow 'Publicar site' no GitHub",
  ERRO_API: "o servidor não respondeu, toque em Atualizar e tente de novo",
  TEMPO_ESGOTADO: "o servidor demorou demais pra responder — tente de novo",
  NAO_AUTORIZADO: "sua sessão venceu — abrindo o login para você entrar de novo",
  /* devolvido quando o Apps Script não conseguiu ler as Propriedades do
     script (acontece sob concorrência). NÃO é sessão expirada — a tela não
     deve deslogar ninguém por causa disso. */
  BACKEND_SEM_CONFIG: "o servidor está sobrecarregado — tente de novo em alguns segundos",
  BACKEND_OCUPADO: "o servidor está ocupado — tente de novo em alguns segundos",
  PAGINA_AINDA_NAO_COPIADA: "este item acabou de ser criado e ainda está sendo copiado — atualize a página em 1 minuto e tente de novo",
  JA_CRIADO_AGORA: "este chamado acabou de ser criado — confira a lista antes de criar de novo",
  /* devolvidos pelo Code.gs quando a ação existe mas o perfil não pode */
  MODO_TESTE: "modo teste — este login só visualiza, nada é gravado",
  SEM_PERMISSAO: "seu login não tem permissão para esta ação",
  APENAS_ADM: "só um ADM pode fazer isso",
  MASTER_NAO_EDITA_ENDERECO: "o perfil MASTER não edita o endereço",
  /* cadastro de opção nova (corretor, tipo de serviço, responsável) — antes
     estes códigos apareciam crus na tela, e ninguém entendia o que fazer */
  SEM_VIRGULA: "o nome não pode ter vírgula (o Notion separa opções por vírgula)",
  NOME_MUITO_LONGO: "o nome passou de 60 caracteres",
  CAMPO_NAO_LIBERADO: "esta coluna não aceita cadastro de item novo pelo site",
  CAMPO_INEXISTENTE: "esta coluna não existe mais no Notion",
  CAMPO_NAO_EDITAVEL: "esta coluna é calculada pelo Notion — não dá para gravar",
  TIPO_NAO_SUPORTA_OPCAO: "só colunas do tipo Seleção aceitam item novo",
  STATUS_NAO_ACEITA_NOVA_OPCAO: "coluna do tipo Status é fechada — crie a opção no próprio Notion",
  OPCAO_INEXISTENTE: "essa opção não existe na coluna",
  BASE_DESCONHECIDA: "erro interno: base não reconhecida pelo servidor",
  USE_UPLOAD_PARA_ARQUIVOS: "use o botão de anexar para colunas de arquivo",
  SEM_PAGINA: "erro interno: a tela não informou qual registro gravar",
  FALTA_PARAM: "erro interno: faltou informação na chamada",
  VENDA_NAO_ACHADA: "não achei a casa (venda) desta atividade — confira o endereço no título",
  APENAS_ADM_MASTER: "só ADM e MASTER",
  FILA_CHEIA: "a fila de envios offline está cheia — reconecte para esvaziar",
  // MELHORIAS item 7: chamado com SERVIÇO FINALIZADO só o ADM reescreve
  CHAMADO_FINALIZADO: "este chamado está FINALIZADO — só um ADM pode alterá-lo. "
    + "Para reabrir, mude o ANDAMENTO DA SOLICITAÇÃO"
};
function erroTexto(codigo){
  if(!codigo) return "erro desconhecido";
  if(ERROS_TEXTO[codigo]) return ERROS_TEXTO[codigo];
  /* o backend às vezes devolve o código com um detalhe colado
     ("APENAS_ADM: RESPONSÁVEL", "CAMPO_NAO_LIBERADO: OBRA") — sem isto a tela
     mostrava o código cru, que não diz nada pra quem está usando */
  const i=String(codigo).indexOf(":");
  if(i>0){
    const base=String(codigo).slice(0,i).trim(), det=String(codigo).slice(i+1).trim();
    if(ERROS_TEXTO[base]) return ERROS_TEXTO[base]+(det?" ("+det+")":"");
  }
  return codigo;
}

/* ---------- TELEFONE BRASILEIRO ----------
   O Notion devolve o número como a pessoa digitou: "62993636381", "62 99363
   6381", "+5562993636381". Na tela isso virava uma tira de dígitos ilegível.
   fmtTel normaliza para (DDD) XXXXX-XXXX (celular, 11 dígitos) ou
   (DDD) XXXX-XXXX (fixo, 10 dígitos).

   Regras de borda que importam:
   - "+55" / "0055" na frente é código do país e é descartado antes de contar
     os dígitos, senão 5562993636381 (13) não casaria com nenhum formato;
   - "0" de operadora na frente (0xx) também sai;
   - o que NÃO for 10 nem 11 dígitos volta como veio. Número estrangeiro,
     ramal ou campo com anotação ("62 99363-6381 (recado)") não pode ser
     mutilado só porque não coube na máscara — melhor exibir o original. */
function telDigitos(v){
  let d = String(v==null?"":v).replace(/\D/g,"");
  if(d.length > 11 && d.indexOf("00") === 0) d = d.slice(2);   // 00 + país
  if(d.length > 11 && d.indexOf("55") === 0) d = d.slice(2);   // +55
  if(d.length === 11 && d.charAt(0) === "0") d = d.slice(1);   // 0 de operadora
  if(d.length === 12 && d.charAt(0) === "0") d = d.slice(1);
  return d;
}
function fmtTel(v){
  if(v == null || v === "") return "";
  const d = telDigitos(v);
  if(d.length === 11) return "(" + d.slice(0,2) + ") " + d.slice(2,7) + "-" + d.slice(7);
  if(d.length === 10) return "(" + d.slice(0,2) + ") " + d.slice(2,6) + "-" + d.slice(6);
  return String(v);   // não reconhecido: devolve como está, sem estragar
}
/* Só os dígitos, para href="tel:" e para o WhatsApp (que exige o 55). */
function telLink(v){
  const d = telDigitos(v);
  return d ? "+55" + d : String(v||"").replace(/[^\d+]/g,"");
}

/* ---------- utilidades ---------- */
const brl = n => (Number(n)||0).toLocaleString("pt-BR",{ style:"currency", currency:"BRL", maximumFractionDigits:0 });
const num = n => (Number(n)||0).toLocaleString("pt-BR");
function esc(s){ return String(s==null?"":s).replace(/[&<>"]/g, c=>({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;" }[c])); }
/* ---------- DINHEIRO EM REAIS (máscara ao digitar) ----------
   O bug: o campo era <input type="number"> e a pessoa digitava "350000"
   esperando R$ 350.000,00. Quando o valor era colado ou digitado com ponto
   ("350.000"), o navegador lia o ponto como separador DECIMAL e gravava 350
   no Notion — daí o "R$ 350,00".
   Solução: campo de TEXTO com máscara visível. Regra combinada:
     - o ponto de milhar entra sozinho enquanto digita;
     - centavos só se a pessoa escrever a vírgula: 350000,25 -> R$ 350.000,25.
   O que vai pro Notion é sempre número puro (moedaParse). */
const MOEDA_FRAG = ["VALOR","VGV","COMISS","AVALIA","PRECO","PREÇO","CUSTO",
                    "ENTRADA","SUBSIDIO","SUBSÍDIO","FGTS","SALDO","TOTAL",
                    "PARCELA","FINANCIAMENT","RECURSO","TAXA","GCAP","ITBI","MULTA"];
/* Coluna de dinheiro? Só faz sentido para colunas numéricas — uma coluna de
   texto chamada "OBS. VALOR" não deve virar campo de moeda. */
function ehColunaMoeda(nome, tipo){
  if(tipo && tipo!=="number") return false;
  const n=String(nome||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase();
  return MOEDA_FRAG.some(f=>n.indexOf(f.normalize("NFD").replace(/[\u0300-\u036f]/g,""))>=0);
}
/* Número -> "R$ 350.000,00" (para mostrar). Vazio continua vazio: forçar
   "R$ 0,00" num campo em branco faria a pessoa gravar zero sem querer. */
const _MOEDA_FMT=new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL",minimumFractionDigits:2,maximumFractionDigits:2});
function moedaFormatar(v){
  if(v===null||v===undefined||v==="") return "";
  const n=Number(v); if(isNaN(n)) return "";
  return _MOEDA_FMT.format(n);   // 14/12/2026: um Intl.NumberFormat só (toLocaleString com opções criava um por célula)
}
/* Texto digitado -> número. Aceita o que a pessoa escrever: "350000",
   "350.000", "R$ 350.000,25", "350000,25". A VÍRGULA é o decimal; ponto é
   sempre milhar (é assim que se escreve dinheiro em português). */
function moedaParse(txt){
  if(txt===null||txt===undefined) return null;
  let s=String(txt).replace(/[^\d,.-]/g,"").trim();
  if(!s) return null;
  const neg = s.indexOf("-")===0;
  s=s.replace(/-/g,"");
  const iv=s.lastIndexOf(",");
  if(iv>=0){ s=s.slice(0,iv).replace(/[.,]/g,"")+"."+s.slice(iv+1).replace(/[^\d]/g,""); }
  else{ s=s.replace(/\./g,""); }
  const n=parseFloat(s);
  if(isNaN(n)) return null;
  return neg?-n:n;
}
/* Máscara enquanto digita: põe o ponto de milhar na parte inteira e deixa a
   vírgula (e o que vier depois dela) como a pessoa escreveu — sem isso, o
   cursor pularia e não daria pra digitar os centavos. */
function moedaMascara(txt){
  let s=String(txt==null?"":txt).replace(/[^\d,]/g,"");
  if(!s) return "";
  const iv=s.indexOf(",");
  let inteiro = iv<0 ? s : s.slice(0,iv);
  let dec     = iv<0 ? null : s.slice(iv+1).replace(/,/g,"").slice(0,2);
  inteiro=inteiro.replace(/^0+(?=\d)/,"");
  const milhar=inteiro.replace(/\B(?=(\d{3})+(?!\d))/g,".");
  return "R$ "+(milhar||"0")+(dec===null?"":","+dec);
}
/* Liga a máscara num <input> já criado. Devolve o próprio input. */
function ligarMascaraMoeda(el){
  if(!el||el.dataset.moeda==="1") return el;
  el.dataset.moeda="1";
  el.setAttribute("inputmode","decimal");
  el.addEventListener("input",()=>{
    const fim = el.selectionStart===el.value.length;
    el.value=moedaMascara(el.value);
    if(fim){ try{ el.setSelectionRange(el.value.length,el.value.length); }catch(e){} }
  });
  el.addEventListener("blur",()=>{
    const n=moedaParse(el.value);
    el.value = n===null?"":moedaFormatar(n);
  });
  return el;
}

/* ---------- "última atualização" (todas as páginas) ----------
   Preenche qualquer elemento com id="updated" ou classe .updated. Recebe o
   updated_at publicado no dist/*.json; quando não vier, mostra a hora local
   e avisa que é a hora da leitura, não a da publicação. */
function pintarAtualizado(updatedAt, offline, tsCache){
  const alvos=[];
  const byId=document.getElementById("updated"); if(byId) alvos.push(byId);
  document.querySelectorAll(".updated").forEach(el=>{ if(alvos.indexOf(el)<0) alvos.push(el); });
  if(!alvos.length) return;
  const d=dataPublicacao(updatedAt) || (tsCache?new Date(tsCache):null);
  let txt;
  if(offline && tsCache) txt="Sem internet — últimos dados salvos em "+new Date(tsCache).toLocaleString("pt-BR");
  else if(d)             txt="Última atualização: "+d.toLocaleString("pt-BR");
  else                   txt="Última atualização: "+new Date().toLocaleString("pt-BR")+" (hora desta consulta)";
  alvos.forEach(el=>{ el.textContent=txt; });
}

/* Carimbo automático, em TODA página que tenha um elemento #updated ou .updated.
   POR QUE ISTO EXISTE: antes cada tela carimbava a hora dentro da sua própria
   rotina de pintura — e essas rotinas nem sempre rodam. No vendas.html, por
   exemplo, a hora só era escrita dentro de carregarPlanilha(), então quem
   ficasse na tela inicial (cards de setor) nunca via hora nenhuma.
   Aqui a hora vem do dist/updated.json, que o fetch_vendas.py grava em toda
   publicação e é minúsculo. Roda uma vez ao abrir, independente de qual
   view está aberta. Quem tiver dado mais específico depois sobrescreve — é o
   mesmo instante do mesmo build, então não conflita. */
async function carimbarAtualizacao(){
  if(!document.getElementById("updated") && !document.querySelector(".updated")) return;
  try{
    const r=await fetchDist("dist/updated.json?v="+Math.floor(Date.now()/60000));
    if(!r.ok) throw new Error("HTTP "+r.status);
    const j=await r.json();
    cacheSet("updated", j);
    pintarAtualizado(j.updated_at, false, null);
  }catch(e){
    // sem rede: mostra a última que foi vista, em vez de ficar em branco
    const c=cacheGet("updated");
    if(c && c.v && c.v.updated_at) pintarAtualizado(c.v.updated_at, true, c.t);
    else pintarAtualizado(null, false, null);
  }
}
window.addEventListener("load", carimbarAtualizacao);

/* lookup tolerante (nomes do Notion às vezes têm espaço no fim, ex.: "CPF ") */
function getV(obj, nome){
  if(obj[nome]!==undefined) return obj[nome];
  const alvo=nome.trim().toUpperCase();
  for(const k in obj){ if(k.trim().toUpperCase()===alvo) return obj[k]; }
  return undefined;
}
/* grava no MESMO nome de chave que já existe (não cria chave duplicada com espaço) */
function setV(obj, nome, valor){
  if(obj[nome]!==undefined){ obj[nome]=valor; return; }
  const alvo=nome.trim().toUpperCase();
  for(const k in obj){ if(k.trim().toUpperCase()===alvo){ obj[k]=valor; return; } }
  obj[nome]=valor;
}

/* ---------- EDIÇÕES LOCAIS (o que você acabou de salvar) ----------
   PROBLEMA QUE ISTO RESOLVE: as telas pintam a partir do dist/*.json, que só
   é regerado quando o workflow roda. A escrita vai pro Notion na hora, mas o
   arquivo publicado continua com o valor ANTIGO até a próxima publicação.
   As páginas atualizavam só a cópia em memória — então bastava recarregar a
   página (ou voltar pra ela pela navegação, ou a pintura da rede chegar
   depois da pintura do cache) pra o valor digitado sumir da tela e parecer
   que não tinha salvo. Era exatamente o caso das DATAS da aba de ligações,
   mas valia pra QUALQUER campo editável (UC, status, observação, responsável).

   Aqui o que foi salvo fica guardado no localStorage e é reaplicado por cima
   de toda cópia nova que chegar do dist/, até uma destas coisas acontecer:
     - o arquivo publicado já vier com aquele valor (o Notion assumiu);
     - o arquivo tiver sido publicado DEPOIS da edição e vier diferente
       (alguém mudou no Notion, ou a escrita foi recusada) — o Notion manda;
     - passar o prazo de segurança (EDITS_TTL).
   Ou seja: é uma ponte para cobrir a janela entre salvar e republicar, não
   um banco paralelo. */
const EDITS       = "morais_edits_v1";
const EDITS_TTL   = 24*3600*1000;     // teto de segurança: 24 h (era 7 dias; ver "DADOS GUARDADOS")
const EDITS_FOLGA = 3*60*1000;        // publicação só "vence" a edição 3 min depois

/* O fetch_vendas.py grava updated_at em UTC SEM o "Z" ("2026-08-25T13:04:00").
   String de data-hora sem fuso é lida pelo JS como hora LOCAL: em UTC-3 a
   publicação vinha 3 h no futuro, o que sozinho já descartaria toda edição
   feita nas últimas 3 h. Por isso o "Z" é acrescentado quando falta. */
function tsPublicacao(iso){
  if(!iso) return 0;
  const s = String(iso).trim();
  const t = Date.parse(/(Z|[+\-]\d{2}:?\d{2})$/.test(s) ? s : s+"Z");
  return isNaN(t) ? 0 : t;
}
/* Mesma correção para exibir "Atualizado em ..." na tela. */
function dataPublicacao(iso){ const t=tsPublicacao(iso); return t?new Date(t):null; }

let _EDITS=null;
function edicoes(){
  if(_EDITS) return _EDITS;
  try{ _EDITS=JSON.parse(localStorage.getItem(EDITS)||"{}"); }catch(e){ _EDITS={}; }
  return _EDITS;
}
function edicoesGravar(o){ _EDITS=o; _EDITS_IDX=null; try{ localStorage.setItem(EDITS, JSON.stringify(o)); }catch(e){} }
// outra aba do mesmo navegador salvou: joga fora a cópia em memória
window.addEventListener("storage", e => { if(e.key===EDITS){ _EDITS=null; _EDITS_IDX=null; } });

/* Índice base+linha -> edições daquela linha. Existe por causa da LEITURA:
   getL() consulta as edições a cada célula, filtro e cálculo — varrer o mapa
   inteiro toda vez custaria caro numa tabela de centenas de linhas. */
let _EDITS_IDX=null;
function _indiceEdicoes(){
  if(_EDITS_IDX) return _EDITS_IDX;
  const o=edicoes(), idx={};
  for(const k in o){
    const e=o[k]; if(!e||!e.id) continue;
    const ch=e.b+"\u0001"+e.id;
    (idx[ch]=idx[ch]||[]).push(e);
  }
  _EDITS_IDX=idx; return idx;
}

/* Edição pendente de UMA coluna de UMA linha, ou undefined.
   `norm` é opcional: quando vem, o nome da coluna é comparado normalizado
   (sem acento/caixa/espaço sobrando). Isso é essencial porque quem GRAVA usa
   o nome do schema e quem LÊ costuma usar o nome fixo no código da tela —
   as duas grafias precisam casar. Devolve o registro inteiro (e.v é o valor)
   pra dar pra distinguir "não tem edição" de "edição com valor vazio". */
function edicaoLocal(base,pageId,prop,norm){
  if(!pageId||!prop) return undefined;
  const lista=_indiceEdicoes()[base+"\u0001"+pageId];
  if(!lista) return undefined;
  for(let i=0;i<lista.length;i++) if(lista[i].p===prop) return lista[i];
  if(typeof norm==="function"){
    const alvo=norm(prop);
    for(let i=0;i<lista.length;i++) if(norm(lista[i].p)===alvo) return lista[i];
  }
  return undefined;
}

function chaveEdicao(base,pageId,prop){ return base+"\u0001"+pageId+"\u0001"+prop; }

/* Chamar SEMPRE com o nome REAL da coluna (o do schema), o mesmo que vai pro
   Apps Script — senão a reaplicação erra a coluna. */
function registrarEdicao(base,pageId,prop,valor){
  if(!pageId||!prop) return;
  const o=edicoes();
  o[chaveEdicao(base,pageId,prop)]={b:base,id:pageId,p:prop,v:valor,ts:Date.now()};
  edicoesGravar(o);
}
/* Servidor recusou: a edição não existe: tirar da ponte, senão a tela ficaria
   mostrando pra sempre um valor que o Notion nunca aceitou. */
function esquecerEdicao(base,pageId,prop){
  const o=edicoes(), k=chaveEdicao(base,pageId,prop);
  if(o[k]!==undefined){ delete o[k]; edicoesGravar(o); }
}
function temEdicaoLocal(base,pageId,prop){ return edicoes()[chaveEdicao(base,pageId,prop)]!==undefined; }

/* Comparação tolerante: data do Notion às vezes volta com hora
   ("2026-08-25T00:00:00.000-03:00") e vazio ora é "", ora null. */
function _valEdicao(v){
  if(v===undefined||v===null) return "";
  if(Array.isArray(v)) return v.map(x=>String(x==null?"":x)).join("|");
  if(typeof v==="number") return String(v);
  if(typeof v==="boolean") return v?"SIM":"";
  const s=String(v);
  return /^\d{4}-\d{2}-\d{2}T/.test(s) ? s.slice(0,10) : s.trim();
}
function iguaisEdicao(a,b){ return _valEdicao(a)===_valEdicao(b); }

/* Aplica (e faz a faxina) das edições de uma base sobre a cópia recém-chegada.
     base      -> "ligacoes" | "vendas" (a mesma string usada ao registrar)
     updatedAt -> updated_at do JSON publicado
     ler(id,prop)          -> valor publicado; undefined = a linha não está
                              nesta tela (ex.: edição de vendas numa cópia só
                              de ligações) — nesse caso não mexe nem apaga
     gravar(id,prop,valor) -> escreve o valor na linha em memória
   Devolve quantas edições continuaram valendo. */
function aplicarEdicoesLocais(base, updatedAt, ler, gravar){
  const pub=tsPublicacao(updatedAt), agora=Date.now();
  const o=edicoes(); let mudou=false, aplicadas=0;
  for(const k in o){
    const e=o[k];
    if(!e||e.b!==base) continue;
    if(agora-e.ts>EDITS_TTL){ delete o[k]; mudou=true; continue; }
    const publicado=ler(e.id,e.p);
    if(publicado===undefined) continue;                       // linha não está aqui
    if(iguaisEdicao(publicado,e.v)){ delete o[k]; mudou=true; continue; }   // já publicou
    // publicou depois e veio diferente -> o Notion mandou. MENOS se ainda
    // houver escrita na fila: nesse caso o valor sequer chegou ao Notion, e
    // descartar aqui apagaria da tela um trabalho que ainda vai ser enviado.
    if(pub && pub>e.ts+EDITS_FOLGA && !filaPendente()){ delete o[k]; mudou=true; continue; }
    gravar(e.id,e.p,e.v); aplicadas++;
  }
  if(mudou) edicoesGravar(o);
  return aplicadas;
}

/* =======================================================================
 * 24/09/26 — DADOS GUARDADOS NO NAVEGADOR NÃO FICAM VELHOS
 * -----------------------------------------------------------------------
 * O portal guarda cópias no localStorage para abrir rápido e funcionar sem
 * sinal: cache das leituras (morais_cache_v2_*), store de sessão
 * (morais_store_v1_*), edições ainda não publicadas (morais_edits_v1),
 * conteúdo das atividades e lista de contas (obras_*). Isso é bom, mas não
 * pode sobreviver a uma atualização do sistema nem a uma troca de usuário.
 * Três regras, todas automáticas:
 *
 *  1. VERSÃO DOS DADOS. Quando DADOS_VERSAO muda (sobe junto com mudanças de
 *     formato/regra), tudo que é cópia é apagado na primeira abertura. Ficam
 *     só a sessão (não desloga ninguém) e a fila de gravações pendentes (é
 *     trabalho de alguém que ainda vai subir).
 *  2. TROCA DE USUÁRIO / SAIR. Ao sair, as cópias vão embora junto — o
 *     próximo que usar o navegador não herda dados do anterior.
 *  3. IDADE MÁXIMA. Cópia com mais de 24 h é apagada, mesmo sem versão nova.
 *     Edição local (a "ponte" entre salvar e o Notion publicar) vale no
 *     máximo 24 h — antes eram 7 dias.
 *
 * E um botão de emergência: limparDadosLocais() (também no console) apaga
 * todas as cópias e recarrega. As telas mostram o atalho Ctrl+Shift+L.
 * ===================================================================== */
const DADOS_VERSAO = "2026-09-24a";
const _PREFIXOS_COPIA = ["morais_cache_", "morais_store_", "obras_cont_", "obras_contas_", "obras_coms_", "morais_edits_"];
function _ehCopia(k){ return _PREFIXOS_COPIA.some(p=>k.indexOf(p)===0); }
/* 28/09/26 — CÓPIAS DO PAINEL QUE NÃO SOMEM
 * Medido: ao entrar de manhã (cópia com mais de 24 h), depois do "Recarregar"
 * ou de sair e entrar, o painel abria SEM Mural, SEM aniversários e com
 * "Nenhuma atividade" até o Apps Script responder — parecia quebrado.
 *   - DA EMPRESA (iguais para todos): aniversários e Mural. Nunca são
 *     apagadas; a tela pinta com elas e troca quando o servidor responde.
 *   - DA PESSOA (atividades, sino): sobrevivem ao "Recarregar" e à faxina
 *     de 24 h (a tela sempre relê do servidor por cima), mas saem no "Sair" —
 *     outra pessoa pode entrar no mesmo computador. */
const _COPIAS_EMPRESA = ["morais_cache_v2_aniversariantes","morais_cache_v2_atv_mural"];
const _COPIAS_PESSOA  = ["morais_cache_v2_atv_minhas","morais_cache_v2_atv_outras","morais_cache_v2_atv_alertas","morais_cache_v2_atv_cks","morais_cache_v2_atv_modelos"];
function _copiaFica(k, saindo){ return _COPIAS_EMPRESA.indexOf(k)>=0 || (!saindo && _COPIAS_PESSOA.indexOf(k)>=0); }
function limparDadosLocais(recarregar, saindo){
  try{
    const ks=[]; for(let i=0;i<localStorage.length;i++){ const k=localStorage.key(i); if(k&&_ehCopia(k)&&!_copiaFica(k,saindo)) ks.push(k); }
    ks.forEach(k=>localStorage.removeItem(k));
  }catch(e){}
  try{ if(typeof _storeMem!=="undefined") _storeMem.clear(); }catch(e){}
  try{ _EDITS=null; _EDITS_IDX=null; }catch(e){}
  try{ if(window.caches) caches.keys().then(ks=>ks.filter(k=>k.indexOf("portal-morais-")===0).forEach(k=>caches.delete(k))); }catch(e){}
  if(recarregar!==false) location.reload();
}
(function faxina(){
  try{
    if(localStorage.getItem("morais_dados_versao")!==DADOS_VERSAO){
      limparDadosLocais(false);
      localStorage.setItem("morais_dados_versao",DADOS_VERSAO);
      return;
    }
    const lim=Date.now()-24*3600*1000;
    for(let i=localStorage.length-1;i>=0;i--){
      const k=localStorage.key(i); if(!k||!_ehCopia(k)||k==="morais_edits_v1"||_copiaFica(k,false)) continue;
      let t=0; try{ const o=JSON.parse(localStorage.getItem(k)); t=(o&&(o.t||o.ts))||0; }catch(e){}
      if(t&&t<lim) localStorage.removeItem(k);
    }
    const ed=JSON.parse(localStorage.getItem("morais_edits_v1")||"{}"); let mudou=false;
    for(const k in ed){ if(!ed[k]||!ed[k].ts||ed[k].ts<lim){ delete ed[k]; mudou=true; } }
    if(mudou) localStorage.setItem("morais_edits_v1",JSON.stringify(ed));
  }catch(e){}
})();
/* sair também leva as cópias embora */
const _sairOriginal = sair;
sair = function(){ limparDadosLocais(false, true); _sairOriginal(); };
document.addEventListener("keydown",e=>{
  if(e.ctrlKey&&e.shiftKey&&(e.key==="L"||e.key==="l")){
    e.preventDefault();
    if(confirm("Apagar os dados guardados neste navegador e recarregar do servidor?\n(Você continua logado; gravações pendentes são mantidas.)")) limparDadosLocais();
  }
});

/* =======================================================================
 * 24/09/26 — BOTÃO "RECARREGAR" EM TODAS AS TELAS
 * -----------------------------------------------------------------------
 * Aparece sozinho no cabeçalho, ao lado do "Sair", em toda tela que carrega
 * o app.js. O que ele faz:
 *   - para TODOS: apaga as cópias guardadas no navegador (menos as edições
 *     ainda não publicadas e as gravações pendentes) e recarrega a tela direto
 *     do servidor;
 *   - para ADM, antes disso: limpa o cache do Apps Script daquele setor e
 *     pede ao GitHub a republicação do site (o mesmo "Atualizar dados agora"
 *     que existia só no Pós Obra e nas Ligações) — aí o dado novo chega para
 *     todo mundo em 1-2 min, e não só para quem clicou.
 * O botão antigo de ADM do Pós Obra e das Ligações some: este faz o mesmo.
 * ===================================================================== */
function _escopoDaTela(){
  const p=(location.pathname.split("/").pop()||"").toLowerCase();
  if(p.indexOf("pos-obra")===0) return "POS_OBRA";
  if(p.indexOf("ligacoes")===0) return "LIGACOES";
  if(p.indexOf("vendas")===0||p.indexOf("casas-vendidas")===0) return "VENDAS";
  if(p.indexOf("documentos")===0) return "DOCUMENTOS";
  if(p.indexOf("analise")===0) return "ANALISES";
  return "TUDO";
}
async function recarregarTela(bt){
  if(bt){ bt.disabled=true; bt.textContent="🔄 Recarregando…"; }
  const s=sessao()||{};
  let msg="";
  if(String(s.tipo||"").toUpperCase()==="ADM"){
    try{
      const r=await _chamarDireto({action:"forcarAtualizacao",escopo:_escopoDaTela()},60000);
      msg = r&&r.ok ? (r.build?"Servidor atualizado; a publicação para todos sai em 1-2 min.":"Servidor atualizado (a publicação para todos não foi disparada).")
                    : "Não consegui limpar o servidor — recarregando só este navegador.";
    }catch(e){ msg="Servidor não respondeu — recarregando só este navegador."; }
  }
  /* cópias do navegador, menos edições não publicadas (morais_edits_) e fila */
  try{
    const ks=[]; for(let i=0;i<localStorage.length;i++){ const k=localStorage.key(i); if(k&&_ehCopia(k)&&k.indexOf("morais_edits_")!==0) ks.push(k); }
    ks.forEach(k=>localStorage.removeItem(k));
  }catch(e){}
  try{ _storeMem.clear(); }catch(e){}
  try{ if(msg) sessionStorage.setItem("morais_msg_recarga",msg); }catch(e){}
  location.reload();
}
(function botaoRecarregar(){
  if(typeof document==="undefined") return;
  const css=document.createElement("style");
  css.textContent="#bt-atualizar{display:none!important}"+
    ".bt-recarregar{margin-right:8px;background:transparent;border:1px solid rgba(255,255,255,.45);color:inherit;border-radius:8px;padding:6px 10px;font:inherit;font-size:12.5px;font-weight:700;cursor:pointer}"+
    ".bt-recarregar:hover{background:rgba(255,255,255,.12)}.bt-recarregar:disabled{opacity:.6;cursor:wait}"+
    "#msg-recarga{position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:9999;background:#1d5433;color:#fff;padding:8px 14px;border-radius:10px;font-size:13px;box-shadow:0 6px 18px rgba(0,0,0,.2)}";
  document.head.appendChild(css);
  function por(){
    const sair=document.querySelector("button.sair");
    if(!sair||document.querySelector(".bt-recarregar")) return;
    const b=document.createElement("button");
    b.className="bt-recarregar"; b.type="button"; b.textContent="🔄 Recarregar";
    const adm=String((sessao()||{}).tipo||"").toUpperCase()==="ADM";
    b.title=adm?"Recarrega do servidor, limpa o cache do Apps Script e republica o site para todos (ADM)"
               :"Recarrega esta tela direto do servidor, sem as cópias guardadas no navegador";
    b.onclick=()=>recarregarTela(b);
    sair.parentNode.insertBefore(b, sair);
    try{
      const m=sessionStorage.getItem("morais_msg_recarga");
      if(m){ sessionStorage.removeItem("morais_msg_recarga"); const d=document.createElement("div"); d.id="msg-recarga"; d.textContent=m; document.body.appendChild(d); setTimeout(()=>d.remove(),6000); }
    }catch(e){}
  }
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",por); else por();
})();

/* =======================================================================
 * 24/09/26 — AO VIVO (igual a um site "de verdade")
 * -----------------------------------------------------------------------
 * Quando alguém grava algo pelo portal, o Apps Script manda um aviso pelo
 * Realtime do Supabase (canal "portal"). Toda tela aberta recebe em ~1 s e
 * dispara o evento "portal-ao-vivo" com {tela, acao, id, obraId, quem}.
 *   - Telas que sabem se atualizar sozinhas (obras) tratam o evento e
 *     releem só o que mudou — sem recarregar a página.
 *   - As demais mostram uma faixa: "Fulano alterou dados desta tela —
 *     🔄 Atualizar", que recarrega com um clique.
 * A mensagem não carrega dado nenhum (só ids e o nome de quem gravou); o
 * dado novo vem pelo caminho normal, com login.
 * Sem a Propriedade SUPABASE_ANON_KEY no Apps Script, nada disso liga e o
 * portal funciona como antes.
 * ===================================================================== */
/* 16/12/26 — ouvinte do aviso do banco para leituras que não passam por lerEstaticoJa (ações, arquivos dos robôs):
   aoVivoQuando(d => (d.apelidos||[]).includes("atividades-emp"), avisos => lerMural())
   Roda junto da releitura ao vivo: espera quem estiver digitando ou com janela aberta e junta vários avisos seguidos. */
const _aoVivoOuvintes=[];
function aoVivoQuando(teste, fn){ if(typeof teste==="function"&&typeof fn==="function") _aoVivoOuvintes.push({teste, fn}); }
const aoVivoTemApelido=(d, ...aps)=>Array.isArray(d&&d.apelidos)&&aps.some(a=>d.apelidos.indexOf(a)>=0);
(function aoVivo(){
  if(typeof document==="undefined") return;
  const tela=(location.pathname.split("/").pop()||"index.html").replace(/\.html$/,"")||"index";
  const TELAS={obras:"obras",ligacoes:"ligacoes","pos-obra":"pos-obra",documentos:"documentos",simulacoes:"simulacoes",vendas:"vendas"};
  /* 15/12/26 — sem esperar ninguém clicar: a tela relê sozinha o que sabe repintar (lerEstaticoJa/lerStore com
     `pintar`, ou window.aoVivoRecarregar se a tela tiver um próprio). Se a pessoa estiver digitando ou com uma
     janela aberta, espera ela terminar. Tela que não sabe repintar continua com a faixa "🔄 Atualizar". */
  function ocupado(){
    const a=document.activeElement;
    if(a&&a!==document.body&&(/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)||a.isContentEditable)) return true;
    return [...document.querySelectorAll(".modal,.modal-overlay,.overlay,.modal-fundo,dialog[open]")]
      .some(el=>el.offsetWidth>0||el.offsetHeight>0);
  }
  let _tAuto=null, _relendo=false, _avisos=[];
  function podeSozinho(){ return typeof window.aoVivoRecarregar==="function" || _aoVivoReler.size>0 || _storeReg.size>0; }
  function agendarAuto(ms){
    clearTimeout(_tAuto);
    _tAuto=setTimeout(async ()=>{
      _tAuto=null;
      if(document.hidden){ _tAuto=-1; return; }                 // relê ao voltar para a aba
      if(_relendo||_criando>0||ocupado()){ agendarAuto(3000); return; }
      _relendo=true;
      try{
        const todos=_avisos; _avisos=[];
        /* 16/12/26: avisos do banco que só interessam a um ouvinte da tela (aoVivoQuando) não releem a tela inteira */
        const avisos=todos.filter(d=>d.origem==="banco"?leDaBasePropria(d):TELAS[tela]===d.tela);
        if(avisos.length || !todos.length){
          if(typeof window.aoVivoRecarregar==="function") await window.aoVivoRecarregar(avisos);
          else{
            const jobs=[..._aoVivoReler.values()].map(fn=>Promise.resolve().then(fn).catch(()=>{}));
            for(const [chave,reg] of _storeReg) jobs.push(lerStore(reg.payload, chave, { ttl:reg.ttl, pintar:reg.pintar, forcar:true }).catch(()=>{}));
            await Promise.all(jobs);
          }
        }
        for(const o of _aoVivoOuvintes){
          const meus=todos.filter(d=>{ try{ return o.teste(d); }catch(e){ return false; } });
          if(meus.length){ try{ await o.fn(meus); }catch(e){} }
        }
        const f=document.getElementById("faixa-ao-vivo"); if(f) f.remove();
      } finally { _relendo=false; }
    }, ms);
  }
  document.addEventListener("visibilitychange",()=>{ if(!document.hidden&&_tAuto===-1){ _tAuto=null; agendarAuto(300); } });
  /* 16/12/26 — O BANCO também avisa (PORTAL-API 0096): toda mudança numa base, venha do portal, da Secretaria, dos
     robôs ou do Notion, chega com {origem:"banco", base, apelidos, ids}. A tela relê se lê aquela base: pelas leituras
     que registrou (lerEstaticoJa → /api/base/<apelido> ou /api/vendas/dados) ou pelo window.aoVivoBanco(d) dela. */
  function leDaBase(d){
    if(leDaBasePropria(d)) return true;
    return _aoVivoOuvintes.some(o=>{ try{ return o.teste(d); }catch(e){ return false; } });
  }
  function leDaBasePropria(d){
    const aps=Array.isArray(d.apelidos)?d.apelidos:[];
    for(const k of _aoVivoReler.keys()){
      if(k.indexOf("est:")!==0) continue;
      const conv=conversorDist(k.slice(4)); if(!conv) continue;
      if(conv.urls.some(u=>(u==="/api/vendas/dados"&&aps.indexOf("vendas")>=0)||aps.some(a=>u==="/api/base/"+a))) return true;
    }
    try{ if(typeof window.aoVivoBanco==="function" && window.aoVivoBanco(d)) return true; }catch(e){}
    return false;
  }
  function marcarDesde(d){
    const em=Number(d.em)||Date.parse(d.em)||0;
    if(em>_aoVivoDesde && em<=Date.now()+5*60*1000) _aoVivoDesde=em;
  }
  function faixa(d){
    if(d.origem==="banco"){
      if(!leDaBase(d)) return;
      marcarDesde(d);
      _avisos.push(d);
      if(document.hidden){ clearTimeout(_tAuto); _tAuto=-1; return; }
      if(_tAuto&&_tAuto!==-1) return;                          // já tem releitura marcada: entra nela
      agendarAuto(800+Math.floor(Math.random()*1200));         // espalha as telas: a 1ª remonta a cópia, as outras pegam pronta
      return;
    }
    if(window.AO_VIVO_TRATA===d.tela) return;                 // a tela cuida sozinha
    const ouvinte=_aoVivoOuvintes.some(o=>{ try{ return o.teste(d); }catch(e){ return false; } });
    if(TELAS[tela]!==d.tela && !ouvinte) return;
    marcarDesde(d);
    const me=(sessao()||{}).nome||""; if(d.quem&&me&&d.quem===me) return;
    if(podeSozinho()||ouvinte){
      _avisos.push(d);
      if(document.hidden){ clearTimeout(_tAuto); _tAuto=-1; return; }   // relê ao voltar para a aba
      agendarAuto(800); return;                                // junta vários avisos seguidos numa leitura só
    }
    let f=document.getElementById("faixa-ao-vivo");
    if(!f){
      f=document.createElement("div"); f.id="faixa-ao-vivo";
      f.style.cssText="position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:9998;background:#1f3b57;color:#fff;padding:9px 14px;border-radius:12px;font-size:13px;box-shadow:0 6px 18px rgba(0,0,0,.25);display:flex;gap:10px;align-items:center";
      document.body.appendChild(f);
    }
    f.innerHTML="<span>🟢 "+String(d.quem||"Alguém").replace(/</g,"&lt;")+" alterou dados desta tela.</span>"+
      "<button type='button' style='background:#4ade80;color:#0b2e1a;border:0;border-radius:8px;padding:5px 10px;font-weight:700;cursor:pointer' title='Recarrega esta tela com os dados novos'>🔄 Atualizar</button>"+
      "<button type='button' style='background:transparent;color:#fff;border:0;cursor:pointer;font-size:15px' title='Fechar'>×</button>";
    const [bAt,bX]=f.querySelectorAll("button");
    bAt.onclick=()=>{ if(typeof recarregarTela==="function") recarregarTela(bAt); else location.reload(); };
    bX.onclick=()=>f.remove();
  }
  window.addEventListener("portal-ao-vivo",e=>faixa(e.detail||{}));
  async function iniciar(){
    if(!sessao()) return;
    let cfg=null;
    try{ cfg=JSON.parse(sessionStorage.getItem("morais_aovivo")||"null"); }catch(e){}
    if(!cfg){
      let r=null; try{ r=await _chamarDireto({action:"aoVivoConfig"},20000); }catch(e){}
      if(!(r&&r.ok&&r.url&&r.anon)) return;                    // não configurado: segue sem ao vivo
      cfg={url:r.url,anon:r.anon,canal:r.canal||"portal"};
      try{ sessionStorage.setItem("morais_aovivo",JSON.stringify(cfg)); }catch(e){}
    }
    await new Promise((ok,err)=>{
      if(window.supabase&&window.supabase.createClient) return ok();
      const sc=document.createElement("script");
      sc.src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js";
      sc.onload=ok; sc.onerror=err; document.head.appendChild(sc);
    }).catch(()=>null);
    if(!(window.supabase&&window.supabase.createClient)) return;
    const sb=window.supabase.createClient(cfg.url,cfg.anon,{auth:{persistSession:false,autoRefreshToken:false}});
    sb.channel(cfg.canal).on("broadcast",{event:"mudou"},msg=>{
      window.dispatchEvent(new CustomEvent("portal-ao-vivo",{detail:(msg&&msg.payload)||{}}));
    }).subscribe();
    window._aoVivo=sb;
  }
  /* espera a tela abrir e as primeiras leituras saírem, para não disputar a fila */
  window.addEventListener("load",()=>setTimeout(iniciar,2500));
})();

/* ---------- service worker (abre offline) ---------- */
/* 22/12/26 (dono) — versão nova NÃO recarrega mais a tela sozinha (antes: location.reload no controllerchange, desde
   16/12; a unidade do condomínio aberta perdia o que estava digitado). Procura sw.js novo ao abrir, a cada 5 min e ao
   voltar para a aba; quando ele assume, mostra o aviso "Tem versão nova" e só recarrega no clique. Fechar e abrir já
   traz a versão nova (a página vem sempre da rede), então quem acabou de abrir na versão nova não vê o aviso. */
if("serviceWorker" in navigator){
  window.addEventListener("load", ()=>{
    const tinha=!!navigator.serviceWorker.controller;
    const versaoNoServidor=()=>fetch("sw.js",{cache:"no-store"}).then(r=>r.ok?r.text():"")
      .then(t=>(t.match(/^const CACHE = "([^"]+)"/m)||[])[1]||"").catch(()=>"");
    const versaoDaPagina=versaoNoServidor();
    navigator.serviceWorker.register("sw.js").then(reg=>{
      const procurar=()=>{ try{ reg.update().catch(()=>{}); }catch(e){} };
      setInterval(procurar, 5*60*1000);
      document.addEventListener("visibilitychange",()=>{ if(!document.hidden) procurar(); });
    }).catch(()=>{});
    function avisarVersaoNova(){
      if(document.getElementById("aviso-versao-nova")) return;
      const d=document.createElement("div");
      d.id="aviso-versao-nova"; d.setAttribute("role","status");
      d.style.cssText="position:fixed;left:50%;bottom:76px;transform:translateX(-50%);z-index:2147482000;width:max-content;max-width:calc(100vw - 24px);box-sizing:border-box;display:flex;align-items:center;gap:8px;background:#1f3b57;color:#fff;padding:6px 6px 6px 14px;border-radius:12px;font:600 14px/1.3 system-ui,sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.25)";
      d.innerHTML="<span>Tem versão nova</span>"+
        "<button type='button' style='min-height:44px;padding:0 16px;background:#4ade80;color:#0b2e1a;border:0;border-radius:8px;font:700 14px system-ui,sans-serif;cursor:pointer' title='Recarrega a tela na versão nova'>Atualizar</button>"+
        "<button type='button' aria-label='Fechar' title='Fechar o aviso' style='min-width:44px;min-height:44px;background:transparent;color:#fff;border:0;font-size:20px;cursor:pointer'>×</button>";
      const [bAt,bX]=d.querySelectorAll("button");
      bAt.onclick=()=>location.reload();
      bX.onclick=()=>d.remove();
      document.body.appendChild(d);
    }
    navigator.serviceWorker.addEventListener("controllerchange",async ()=>{
      if(!tinha) return;
      const [antes,agora]=await Promise.all([versaoDaPagina, versaoNoServidor()]);
      if(antes&&agora&&antes===agora) return;
      avisarVersaoNova();
    });
  });
}

/* =======================================================================
 * 23/09/26 — DICAS NOS BOTÕES E DESEMPENHO, EM TODAS AS TELAS
 * -----------------------------------------------------------------------
 * Vale para qualquer página que carregue o app.js. Duas coisas:
 *
 * 1) DICAS (tooltip + aria-label). Todo botão/aba/filtro sem `title` ganha
 *    uma dica ao passar o mouse, dizendo o que ele faz. Os textos comuns do
 *    portal ("Sair", "Cancelar", "↻ Sincronizar", "×"...) têm frases próprias;
 *    abas viram "Abre a aba X", filtros viram "Filtra: X", e o resto usa o
 *    próprio rótulo (útil quando ele está cortado numa tela pequena). Botão
 *    só com ícone ganha um nome para leitor de tela. Um observador aplica o
 *    mesmo aos botões desenhados depois (as telas montam o HTML por JS).
 *
 * 2) LISTAS GRANDES. Tabela com muitas linhas ganha `content-visibility`:
 *    o navegador só desenha as linhas visíveis e as demais quando rolar.
 *    Só entra em tabelas com 60+ linhas, para não mexer em nada pequeno.
 * ===================================================================== */
(function(){
  if(typeof document==="undefined") return;
  const DICAS={
    "SAIR":"Sai do portal e encerra a sessão neste navegador",
    "CANCELAR":"Fecha sem gravar nada",
    "FECHAR":"Fecha este painel",
    "X":"Fechar (Esc)",
    "SALVAR":"Grava no Notion",
    "SINCRONIZAR":"Busca no Notion os dados mais recentes",
    "ATUALIZAR":"Recarrega os dados",
    "ATUALIZAR DADOS AGORA":"Limpa o cache do servidor e pede um build do site — só ADM",
    "TENTAR DE NOVO":"Tenta carregar novamente",
    "VOLTAR":"Volta para a tela anterior",
    "VOLTAR PARA O DASHBOARD":"Volta para a página inicial do portal",
    "VOLTAR PARA POS OBRA":"Volta para a lista do pós obra",
    "MARCAR TODAS":"Marca todas as opções da lista",
    "ENVIAR":"Envia para o Notion",
    "VISUALIZAR":"Abre o arquivo numa nova aba",
    "ARQ.":"Abre a obra para ver os arquivos",
    "ABRIR OBRA":"Abre o painel desta obra",
    "CONFIRMAR DISTRATO":"Limpa os dados da venda e arquiva as atividades — não tem desfazer",
    "CRIAR":"Grava no Notion",
    "CRIAR OBRA":"Grava a obra e fecha o formulário",
    "CRIAR E CONTINUAR":"Grava e deixa o formulário aberto para a próxima",
    "NOVA OBRA":"Abre o formulário de obra nova",
    "NOVO SERVICO":"Abre o formulário de chamado de pós obra",
    "SERVICO DE POS OBRA":"Cria um chamado de assistência para esta obra",
    "GERAR PDF":"Monta o PDF da proposta e guarda no Notion",
    "COPIAR":"Copia para a área de transferência",
    "WHATSAPP":"Abre a conversa no WhatsApp com o texto pronto",
    "IMPRIMIR":"Abre a versão para impressão",
    "EXPORTAR":"Baixa os dados em arquivo",
    "DIAGNOSTICO":"Confere as colunas das bases no Notion e mostra o que falta",
    "DAR BAIXA":"Marca a atividade como feita, gravando na obra",
    "EXCLUIR":"Remove — no Notion fica na lixeira por 30 dias",
    "ANEXAR":"Envia um arquivo para o Notion"
  };
  const N=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase()
            .replace(/^[\s→←↻🔄✕×✓⚠📎👁🔓📷🌙+\-·•]+|[\s…:]+$/g,"").replace(/\s+/g," ").trim();
  const POR_CLASSE=[
    ["pfechar","Fechar (Esc)"],["hdr-fechar","Volta para a tela anterior"],["hdr-back","Volta para a tela anterior"],
    ["btema","Alterna entre tema claro e escuro"],["bt-graf","Mostra ou esconde o gráfico"],
    ["exp-toggle","Expande ou recolhe"],["gar-toggle","Mostra ou esconde os detalhes da garantia"],
    ["gar-cab","Mostra ou esconde os detalhes"],["scard","Abre os detalhes"],["btn-sync","Busca no Notion os dados mais recentes"],
    ["recarregar","Recarrega os dados"],["btn-volta-dash","Volta para a página inicial do portal"],
    ["btn-voltar","Volta para a tela anterior"],["sair","Sai do portal e encerra a sessão neste navegador"]
  ];
  function dicaDe(el){
    const cls=el.className||"";
    for(const [c,t] of POR_CLASSE) if(el.classList.contains(c)) return t;
    const txt=(el.innerText||el.textContent||"").trim(), n=N(txt);
    if(DICAS[n]) return DICAS[n];
    if(!txt||/^[^\wÀ-ÿ]{1,3}$/.test(txt)) return el.getAttribute("aria-label")||"";   // só ícone, sem rótulo conhecido
    if(/\btab\b|sub-tab|nav-btn/.test(cls)) return "Abre: "+txt;
    if(/seg-bt|\btg\b|\bsw\b|chip|filtro/.test(cls)) return "Filtra: "+txt;
    if(/\bth\b/.test(el.tagName.toLowerCase())) return "Ordena por "+txt;
    return txt;   // rótulo completo (útil quando cortado)
  }
  function aplicar(raiz){
    (raiz||document).querySelectorAll("button:not([title]),[role=button]:not([title]),th.ord:not([title]),.tab:not([title]),.seg-bt:not([title])").forEach(el=>{
      const t=dicaDe(el); if(!t) return;
      el.title=t;
      if(!el.getAttribute("aria-label")&&!(el.innerText||"").trim()) el.setAttribute("aria-label",t);
    });
    (raiz||document).querySelectorAll("table:not(.cv-rows)").forEach(tb=>{
      if(tb.tBodies[0]&&tb.tBodies[0].rows.length>=60) tb.classList.add("cv-rows");
    });
  }
  const css=document.createElement("style");
  css.textContent=".cv-rows tbody tr{content-visibility:auto;contain-intrinsic-size:auto 44px}";
  document.head.appendChild(css);
  let agendado=false;
  const obs=new MutationObserver(()=>{ if(agendado) return; agendado=true; requestAnimationFrame(()=>{ agendado=false; aplicar(); }); });
  function iniciar(){ aplicar(); obs.observe(document.body,{childList:true,subtree:true}); }
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",iniciar); else iniciar();
})();

/* 16/10/26 — MODO ESCURO LEGÍVEL: confere o contraste dos textos no tema
   escuro e clareia a cor que ficou ruim (ver tema-escuro.js). Carregado aqui
   para valer em todas as páginas que usam o app.js. */
(function(){ try{ if(window.__temaEscuroOk||document.querySelector('script[src*="tema-escuro.js"]')) return;
  const s=document.createElement("script"); s.src="tema-escuro.js?v=3"; s.async=true; (document.head||document.documentElement).appendChild(s); }catch(e){} })();

/* ---------- TIJOLINHO (24/12/26): o assistente do portal ----------
   Carrega o tijolinho.js em toda tela que usa este arquivo. O próprio tijolinho.js decide se aparece (o servidor
   libera por perfil: chave "tijolinho"). Falha aqui nunca derruba a tela. */
(function(){
  try{
    if(window.__tjCarga) return; window.__tjCarga=1;
    var eu=document.currentScript&&document.currentScript.src, base=eu?eu.replace(/[^\/]*$/,""):"";
    var s=document.createElement("script"); s.src=base+"tijolinho.js?v=6"; s.defer=true;
    (document.head||document.documentElement).appendChild(s);
  }catch(e){}
})();
