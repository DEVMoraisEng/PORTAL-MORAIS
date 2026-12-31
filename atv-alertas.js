/* atv-alertas.js — PORTAL-MORAIS · 25/09/26
 * Sino no cabeçalho (painel e Atividades) com as MINHAS atividades atrasadas
 * e as que vencem hoje — de todas as abas (Atividades, Obras, Vendas,
 * Documentos). Clicar abre a lista; clicar num item leva até ele.
 * Fonte: ação atvAlertas (RetaFinal.gs). Mostra a cópia salva na hora e
 * atualiza por trás; relê a cada 10 minutos (só com a aba visível, 01/11) e quando o ao vivo avisa.
 * v2: a mesma chamada traz as atividades da pessoa (comDados) e guarda no
 * navegador — a aba Atividades já abre pronta. ADM/MASTER também deixam a
 * visão da Equipe pré-carregada.
 * v4 (28/09): guarda também os aniversários (r.aniv) — o painel abre com eles.
 * v7 (01/10): MENSAGENS NOVAS — comentários de outras pessoas nas atividades
 *   em que você é responsável/solicitante + @menções, ainda não abertas
 *   (servidor: r.mensagens, "lida" = abriu a atividade). Para o ADM, as
 *   criações do Pós Obra esperando validação (r.validacoes).
 * v10 (28/12): aba VALIDAÇÕES, separada dos atrasos: baixas que o robô achou no Mais
 *   Controle (r.baixas) e que só entram na planilha quando o responsável toca em "Correto".
 * v13 (31/12): DATAS PARA CONFERIR, na mesma aba (r.datas): ano impossível, data no futuro ou ordem trocada nas
 *   planilhas de Documentos e de Vendas. Quem preenche a coluna corrige aqui ou diz que está certa.
 */
(function(){
  if(typeof document==="undefined") return;
  const CSS=`
  .aa-sino{position:relative;display:inline-flex;align-items:center;gap:6px;border:0;border-radius:20px;padding:6px 12px;
    font:inherit;font-size:12.5px;font-weight:800;cursor:pointer;background:#c0392b;color:#fff;box-shadow:0 0 0 2px rgba(255,255,255,.25);
    animation:aa-pulso 2.2s ease-in-out infinite}
  .aa-sino.so-hoje{background:#E67E22;animation:none}
  @keyframes aa-pulso{0%,100%{box-shadow:0 0 0 2px rgba(255,255,255,.25)}50%{box-shadow:0 0 0 6px rgba(192,57,43,.35)}}
  .aa-caixa{position:fixed;z-index:9990;width:min(420px,94vw);max-height:70vh;overflow:auto;background:var(--sup,#fff);color:var(--text,#1a3347);
    border:1px solid var(--border2,#d0e4ec);border-radius:12px;box-shadow:0 14px 40px rgba(0,0,0,.28);display:none}
  .aa-caixa.on{display:block}
  .aa-h{font-family:'Barlow Condensed';font-weight:800;font-size:15px;letter-spacing:.4px;text-transform:uppercase;padding:11px 14px 6px;color:var(--azul-esc,#1e3f58)}
  .aa-i{display:block;padding:9px 14px;border-top:1px solid var(--border2,#d0e4ec);text-decoration:none;color:inherit}
  .aa-i:hover{background:rgba(41,87,120,.07)}
  .aa-i b{display:block;font-size:13px}
  .aa-i span{font-size:11.5px;color:var(--text3,#5a8099)}
  .aa-i .atr{color:#c0392b;font-weight:800}
  .aa-vazio{padding:12px 14px;color:var(--text4,#8aacbb);font-size:13px}
  html[data-tema="escuro"] .aa-h{color:var(--teal)}
  .aa-sino.so-val{background:#2f7d5b;animation:none}
  .aa-abas{position:sticky;top:0;z-index:1;display:flex;background:var(--sup,#fff);border-bottom:1px solid var(--border2,#d0e4ec)}
  .aa-aba{flex:1;min-height:44px;border:0;border-bottom:3px solid transparent;background:none;color:var(--text3,#5a8099);font:inherit;font-size:13px;font-weight:700;cursor:pointer}
  .aa-aba.on{color:var(--azul-esc,#1e3f58);border-bottom-color:#2f7d5b}
  html[data-tema="escuro"] .aa-aba.on{color:var(--teal)}
  .aa-v{padding:11px 14px;border-top:1px solid var(--border2,#d0e4ec);font-size:13px;line-height:1.4;overflow-wrap:anywhere}
  .aa-v b{display:block;font-size:13.5px}
  .aa-v p{margin:4px 0 0}
  .aa-v .cz{color:var(--text3,#5a8099);font-size:12px}
  .aa-v .av{color:#b45f06;font-size:12px;font-weight:700}
  html[data-tema="escuro"] .aa-v .av{color:#f0b35e}
  .aa-bs{display:flex;flex-wrap:wrap;gap:8px;margin-top:9px}
  .aa-b{min-height:44px;padding:0 14px;border-radius:9px;border:1px solid var(--border2,#d0e4ec);background:none;color:inherit;font:inherit;font-size:13px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;text-decoration:none}
  .aa-b.ok{background:#2f7d5b;border-color:#2f7d5b;color:#fff}
  .aa-b:disabled{opacity:.55;cursor:default}
  .aa-dt{display:flex;flex-wrap:wrap;align-items:flex-end;gap:8px;margin-top:9px}
  .aa-dt label{flex:1 1 170px;min-width:0;font-size:12px;font-weight:700;color:var(--text3,#5a8099)}
  .aa-dt input{display:block;box-sizing:border-box;width:100%;min-height:44px;margin-top:4px;padding:6px 10px;border:1.5px solid var(--border2,#d0e4ec);border-radius:9px;background:var(--sup,#fff);color:inherit;font:inherit;font-size:16px}
  .aa-dt input:focus{outline:2px solid #2f7d5b;outline-offset:-1px}
  html[data-tema="escuro"] .aa-dt input{color-scheme:dark}
  .aa-aba:focus-visible,.aa-b:focus-visible{outline:2px solid #2f7d5b;outline-offset:-2px}
  /* v12 (29/12): com "para validar" o botão cresceu e o topo quebrava, jogando tudo para a esquerda */
  @media(min-width:681px){header .user{margin-left:auto}header .aa-sino{white-space:nowrap}}
  @media(min-width:681px) and (max-width:1500px){header .hupd{display:none}}
  @media(max-width:680px){header .user{flex-wrap:wrap;justify-content:flex-end;row-gap:6px;min-width:0;max-width:100%}}`;
  const e=s=>String(s==null?"":s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const br=iso=>iso?iso.slice(8,10)+"/"+iso.slice(5,7):"";
  let dados=null, bt=null, cx=null, aba="", deTodos=null;
  const dec={};   // id -> {x, s:"indo"|"feita"|"nao"|"erro", t}: o que a pessoa decidiu nesta página

  const decD={}, rasc={};   // datas: chave -> {x, s, t} e o que a pessoa já escolheu no calendário (não se perde quando o sino se redesenha)
  const kD=x=>x.pagina+"|"+x.regra+"|"+x.valores;

  function montar(){
    if(bt) return;
    const alvo=document.querySelector("header .user"); if(!alvo) return;
    const s=document.createElement("style"); s.textContent=CSS; document.head.appendChild(s);
    bt=document.createElement("button"); bt.type="button"; bt.className="aa-sino"; bt.style.display="none";
    bt.title="Atividades atrasadas e de hoje, mensagens novas e o que espera validação";
    alvo.insertBefore(bt, alvo.firstChild);
    cx=document.createElement("div"); cx.className="aa-caixa"; document.body.appendChild(cx);
    cx.addEventListener("click",ev=>{ ev.stopPropagation(); const b=ev.target.closest&&ev.target.closest("[data-aa]"); if(!b) return;
      const k=b.getAttribute("data-aa"); if(k==="aba"){ aba=b.getAttribute("data-v"); pintar(dados); cx.scrollTop=0; } else if(k==="todos") verTodos(); else if(k.indexOf("dt-")===0) decidirData(b.getAttribute("data-id"),k.slice(3),b.getAttribute("data-col")); else decidir(b.getAttribute("data-id"),k); });
    cx.addEventListener("input",ev=>{ const i=ev.target, r=i.getAttribute&&i.getAttribute("data-rasc"); if(r) rasc[r]=i.value; });
    bt.addEventListener("click",ev=>{ ev.stopPropagation(); const r=bt.getBoundingClientRect();
      cx.style.top=(r.bottom+8)+"px"; cx.style.right=Math.max(8,Math.min(innerWidth-r.right,innerWidth-Math.min(420,innerWidth*.94)-8))+"px"; cx.classList.toggle("on"); });
    document.addEventListener("click",ev=>{ if(cx&&!cx.contains(ev.target)) cx.classList.remove("on"); });
  }
  /* v6 (28/09): @menções — quem te citou nos comentários (7 dias). As que
     você ainda não abriu contam no sino; abrir uma marca como vista. */
  const K_VISTAS="aa_mencoes_vistas";
  const vistas=()=>{ try{ return JSON.parse(localStorage.getItem(K_VISTAS)||"[]"); }catch(x){ return []; } };
  /* v7: clicou na mensagem / abriu a atividade -> some daqui na hora (o
     servidor também marca como lida ao abrir; isto só evita esperar a próxima leitura) */
  const K_ATV="aa_atv_vistas";
  const atvVistas=()=>{ try{ return JSON.parse(localStorage.getItem(K_ATV)||"{}"); }catch(x){ return {}; } };
  window.AA_atvVista=id=>{ if(!id) return; const v=atvVistas(); v[id]=new Date().toISOString();
    const ks=Object.keys(v); if(ks.length>300) ks.sort((a,b)=>v[a]<v[b]?-1:1).slice(0,ks.length-300).forEach(k=>delete v[k]);
    try{ localStorage.setItem(K_ATV,JSON.stringify(v)); }catch(x){} if(dados) pintar(dados); };
  window.AA_mencaoVista=id=>{ const v=vistas(); if(v.indexOf(id)<0){ v.push(id); try{ localStorage.setItem(K_VISTAS,JSON.stringify(v.slice(-200))); }catch(x){} } };
  /* v11 (28/12, Felipe): o robô já marca SIM (x.feita); aqui a pessoa só confirma ou volta para NÃO. As com ressalva ainda esperam. */
  /* v10: decidir uma baixa. O servidor confere de novo quem é o responsável e se a coluna ainda está vazia. */
  const ERROS={JA_DECIDIDA:"Outra pessoa já decidiu esta.",PLANILHA_JA_PREENCHIDA:"A planilha já foi preenchida.",PLANILHA_MUDOU:"A planilha mudou depois. Acerte por lá.",
    SO_O_RESPONSAVEL:"Só o responsável pode decidir.",MODO_TESTE:"O perfil de teste não grava.",SO_AVISO:"Esta é só um aviso. Dê a baixa na planilha."};
  async function chamar(nome,corpo){
    const r=await fetch("/api/acao/"+nome,{method:"POST",headers:{"Content-Type":"application/json","X-Sessao":sessao().token},body:JSON.stringify(Object.assign({action:nome},corpo))});
    return r.json(); }
  const achar=id=>(dec[id]&&dec[id].x)||[].concat((dados&&dados.baixas)||[],deTodos||[]).find(x=>String(x.id)===String(id));
  async function decidir(id,op){
    const x=achar(id); if(!x||(dec[id]&&dec[id].s==="indo")) return;
    dec[id]={x,s:"indo"}; pintar(dados);
    let r=null; try{ r=await chamar(x.base==="vendas"?"vendaBaixaValidar":"docBaixaValidar",{id:x.id,op}); }catch(err){}
    if(r&&r.ok){ if(op==="desfazer") delete dec[id]; else dec[id]={x,s:op==="correto"?"feita":"nao",t:r.faltouData?"A data não foi acertada: confira na planilha.":""};
      if(op==="desfazer"&&dados&&!(dados.baixas||[]).some(y=>y.id===x.id)&&x.minha) dados.baixas=(dados.baixas||[]).concat(x); }
    else dec[id]={x,s:"erro",t:(r&&ERROS[r.erro])||"Não consegui gravar. Tente de novo."};
    pintar(dados); }
  async function verTodos(){
    if(deTodos){ deTodos=null; return pintar(dados); }
    try{ const r=await chamar("baixasLista",{todas:true}); if(r&&r.ok) deTodos=r.baixas.filter(x=>!x.minha); }catch(err){} pintar(dados); }
  function cartao(x){
    const d=dec[x.id], s=d&&d.s, id=e(x.id), onde=e(x.obra)+(x.casa?" · casa "+e(x.casa):"");
    const cab=`<b>${e(x.titulo)}</b><span class="cz">${onde}${x.minha?"":" · responsável: "+e(x.resp)}</span>`;
    if(s==="feita"||s==="nao") return `<div class="aa-v" role="status">${cab}<p>${s==="feita"?(x.feita?"✓ Confirmado. Continua SIM na planilha.":"✓ Baixa feita na planilha."):x.soAviso?"✓ Aviso retirado.":x.feita?"✓ A coluna voltou para NÃO.":"Não vai dar baixa. A planilha ficou como estava."} ${e(d.t||"")}</p><div class="aa-bs"><button type="button" class="aa-b" data-aa="desfazer" data-id="${id}">Desfazer</button></div></div>`;
    const dis=s==="indo"?" disabled":"", ano=x.data?x.data.slice(8,10)+"/"+x.data.slice(5,7)+"/"+x.data.slice(0,4):"";
    return `<div class="aa-v">${cab}<p>${e(x.prova)}</p>${x.aviso?`<p class="av">⚠ ${e(x.aviso)}</p>`:""}`+
      (x.soAviso?"":x.feita?`<p class="cz">Já marquei SIM na coluna “${e(x.coluna)}”${x.gravaData?`, com a data ${ano}`:""}. Se não estiver certo, ela volta para NÃO.</p>`:`<p class="cz">Ainda não marquei. Se estiver correto, a coluna “${e(x.coluna)}” vira SIM${x.gravaData?` e a data entra como ${ano}`:""}.</p>`)+
      (s==="erro"?`<p class="av" role="alert">${e(d.t)}</p>`:"")+
      `<div class="aa-bs">${x.soAviso?"":`<button type="button" class="aa-b ok" data-aa="correto" data-id="${id}"${dis}>${s==="indo"?"Gravando…":"Correto"}</button>`}<button type="button" class="aa-b" data-aa="errado" data-id="${id}"${dis}>${x.soAviso?"Já vi":"Não está certo"}</button><a class="aa-b" href="${e(x.link)}">Abrir planilha</a></div></div>`; }
  /* v13: datas estranhas. O servidor confere de novo o responsável, o valor atual e a data nova. */
  const ERROS_DT={PLANILHA_MUDOU:"A data já mudou na planilha. Feche e abra o sino.",SO_O_RESPONSAVEL:"Só o responsável pode corrigir.",MODO_TESTE:"O perfil de teste não grava.",DATA_INVALIDA:"Escolha uma data válida.",
    SO_NA_PLANILHA:"Esta data só se corrige na planilha.",CAMPO_DA_ESTEIRA:"Esta data vem da esteira da venda. Corrija por lá."};
  const brA=d=>/^\d{4}-\d\d-\d\d$/.test(d||"")?d.slice(8,10)+"/"+d.slice(5,7)+"/"+d.slice(0,4):(d||"");
  async function decidirData(k,op,col){
    const x=(decD[k]&&decD[k].x)||((dados&&dados.datas)||[]).find(y=>kD(y)===k); if(!x||(decD[k]&&decD[k].s==="indo")) return;
    const c=x.campos.find(y=>y.col===col), valor=rasc[k+"|"+col]||"";
    if(op==="gravar"&&(!c||!valor)){ decD[k]={x,s:"erro",t:"Escolha a data certa antes de gravar."}; return pintar(dados); }
    decD[k]={x,s:"indo"}; pintar(dados);
    let r=null; try{ r=await chamar(x.base==="vendas"?"vendaDataAcertar":"docDataAcertar",Object.assign({pagina:x.pagina,regra:x.regra,op},op==="gravar"?{col,antes:c.data,valor}:{valores:x.valores})); }catch(err){}
    if(r&&r.ok){ if(op==="desfazer"){ delete decD[k]; if(dados&&!(dados.datas||[]).some(y=>kD(y)===k)) dados.datas=(dados.datas||[]).concat(x); }
      else decD[k]={x,s:op==="gravar"?"feita":"certa",t:op==="gravar"?col+": "+brA(valor):""}; }
    else decD[k]={x,s:"erro",t:r&&r.erro==="AINDA_ESTRANHA"?"Essa data também não bate. "+(r.motivo||""):(r&&ERROS_DT[r.erro])||"Não consegui gravar. Tente de novo."};
    pintar(dados); }
  function cartaoData(x){
    const k=kD(x), d=decD[k], s=d&&d.s, id=e(k), par=x.campos.length>1, dis=s==="indo"?" disabled":"";
    const cab=`<b>${e(x.obra)}${x.casa?" · casa "+e(x.casa):""}</b>${x.minha?"":`<span class="cz">responsável: ${e(x.resp)}</span>`}`;
    if(s==="feita") return `<div class="aa-v" role="status">${cab}<p>✓ Data corrigida na planilha. ${e(d.t)}</p></div>`;
    if(s==="certa") return `<div class="aa-v" role="status">${cab}<p>✓ Certo. Só aviso de novo se a data mudar.</p><div class="aa-bs"><button type="button" class="aa-b" data-aa="dt-desfazer" data-id="${id}">Desfazer</button></div></div>`;
    return `<div class="aa-v">${cab}<p class="av">⚠ ${e(x.motivo)}</p>`+x.campos.map(c=>c.fixa?`<p class="cz">${e(c.col)}: hoje está ${e(brA(c.data))}. Corrija na planilha.</p>`:
      `<div class="aa-dt"><label>${e(c.col)}: hoje está ${e(brA(c.data))}<input type="date" min="2015-01-01" max="2099-12-31" data-rasc="${id}|${e(c.col)}" value="${e(rasc[k+"|"+c.col]||"")}"${dis}></label><button type="button" class="aa-b ok" data-aa="dt-gravar" data-id="${id}" data-col="${e(c.col)}"${dis}>${s==="indo"?"Gravando…":"Gravar"}</button></div>`).join("")+
      (s==="erro"?`<p class="av" role="alert">${e(d.t)}</p>`:"")+
      `<div class="aa-bs"><button type="button" class="aa-b" data-aa="dt-certa" data-id="${id}"${dis}>${par?"As datas estão certas":"A data está certa"}</button><a class="aa-b" href="${e(x.link)}">Abrir planilha</a></div></div>`; }
  function pintar(r){
    if(!r||!r.ok) return; dados=r; montar(); if(!bt) return;
    const a=r.atrasadas||[], h=r.hoje||[], vs=vistas(), av=atvVistas();
    /* v7: com r.mensagens (servidor novo) as menções já vêm dentro dela */
    const novoSrv=Array.isArray(r.mensagens);
    const msgs=novoSrv?r.mensagens.filter(x=>!(av[x.atv]&&new Date(x.em)<=new Date(av[x.atv]))&&vs.indexOf(x.id)<0):[];
    const m=novoSrv?[]:(r.mencoes||[]), mn=m.filter(x=>vs.indexOf(x.id)<0);
    const val=r.validacoes||[];
    const bx=(r.baixas||[]).filter(x=>!(dec[x.id]&&(dec[x.id].s==="feita"||dec[x.id].s==="nao"))), prontas=Object.keys(dec).map(k=>dec[k]).filter(d=>d.s==="feita"||d.s==="nao").map(d=>d.x);
    const adm=typeof sessao==="function"&&String((sessao()||{}).tipo||"").toUpperCase()==="ADM", dFeitas=Object.keys(decD).map(k=>decD[k]).filter(d=>d.s==="feita"||d.s==="certa").map(d=>d.x), dMinhas=dFeitas.filter(x=>x.minha), dDeles=dFeitas.filter(x=>!x.minha),
      dAbertas=(r.datas||[]).filter(x=>!(decD[kD(x)]&&/feita|certa/.test(decD[kD(x)].s))), dt=dAbertas.filter(x=>x.minha), nv=val.length+bx.length+dt.length, na=a.length+h.length+mn.length+msgs.length;
    if(!na&&!nv&&!prontas.length&&!dFeitas.length){ bt.style.display="none"; cx.classList.remove("on"); return; }
    bt.style.display="";
    bt.classList.toggle("so-hoje",!a.length);
    bt.innerHTML=(a.length?`⚠ ${a.length} atrasada${a.length>1?"s":""}${h.length?` · ${h.length} hoje`:""}`:h.length?`⏰ ${h.length} vence${h.length>1?"m":""} hoje`:"")+
      (mn.length?`${a.length||h.length?" · ":""}💬 ${mn.length}`:"")+
      (msgs.length?`${a.length||h.length?" · ":""}💬 ${msgs.length}`:"")+
      (nv||!na?`${na?" · ":""}☑ ${nv} para validar`:"");
    if(!a.length&&msgs.length) bt.classList.add("so-hoje");
    bt.classList.toggle("so-val",!na);
    /* 16/10: atividade de Obras/Vendas/Documentos abre na aba Atividades (dá para dar baixa sem ter acesso à aba de origem) */
    const lk=x=>(x.origem&&x.origem!=="Atividades"&&x.id)?"atividades.html#outra="+String(x.id).replace(/-/g,""):x.link;
    const item=(x,atr)=>`<a class="aa-i" href="${e(lk(x))}"><b>${e(x.titulo)}</b><span>${e(x.origem)} · ${atr?`<span class="atr">venceu ${br(x.fim)}</span>`:"vence hoje"}</span></a>`;
    const itemM=x=>`<a class="aa-i" href="${e(x.link)}" onclick="AA_mencaoVista('${e(x.id)}')"><b>${vs.indexOf(x.id)<0?"🔵 ":""}${e(x.autor)} te mencionou · ${e(x.titulo)}</b><span>${e(x.texto)} · ${br(String(x.em||"").slice(0,10))}</span></a>`;
    const itemMsg=x=>`<a class="aa-i" href="${e(x.link)}" onclick="AA_atvVista('${e(x.atv)}')"><b>🔵 ${e(x.autor)}${x.mencao?" te mencionou":""} · ${e(x.titulo)}</b><span>${e(x.texto)} · ${br(String(x.em||"").slice(0,10))} ${e(String(x.em||"").slice(11,16))}</span></a>`;
    const itemVal=x=>`<a class="aa-i" href="pos-obra.html#validar"><b>${x.tipo==="obra"?"🏠 Obra":(x.tipo==="responsavel"?"👤 Responsável":"🔧 Serviço")}: ${e(x.nome)}</b><span>criado por ${e(x.por||"?")} · ${br(String(x.em||"").slice(0,10))} · aguardando validação</span></a>`;
    const qual=aba||(na?"atrasos":"validar"), rol=cx.scrollTop;
    const abas=`<div class="aa-abas" role="tablist">`+[["atrasos","Atrasos e avisos",na],["validar","Validações",nv]].map(([k,n,q])=>`<button type="button" role="tab" class="aa-aba${qual===k?" on":""}" aria-selected="${qual===k}" data-aa="aba" data-v="${k}">${n} (${q})</button>`).join("")+`</div>`;
    if(qual==="validar"){
      cx.innerHTML=abas+(bx.length||prontas.length?`<div class="aa-h">Baixas para conferir (${bx.length})</div>`+prontas.concat(bx).map(cartao).join(""):"")+
        (dt.length||dMinhas.length?`<div class="aa-h">📅 Datas para conferir (${dt.length})</div>`+dMinhas.concat(dt).map(cartaoData).join(""):"")+
        (val.length?`<div class="aa-h">🛠 Pós Obra — para validar (${val.length})</div>`+val.slice(0,8).map(itemVal).join(""):"")+
        (!nv&&!prontas.length&&!dMinhas.length?`<div class="aa-vazio">Nada para validar agora.</div>`:"")+
        (adm&&Array.isArray(r.baixas)?`<div class="aa-v"><button type="button" class="aa-b" data-aa="todos">${deTodos?"Esconder as dos outros":"Ver as dos outros responsáveis"}</button>${deTodos&&!deTodos.length&&!dAbertas.some(x=>!x.minha)?`<p class="cz">Nenhuma pendente com os outros.</p>`:""}</div>`+(deTodos||[]).filter(x=>!prontas.some(y=>y.id===x.id)).map(cartao).join("")+(deTodos?dDeles.concat(dAbertas.filter(x=>!x.minha)).map(cartaoData).join(""):""):"");
      cx.scrollTop=rol; return; }
    cx.innerHTML=abas+(!na?`<div class="aa-vazio">Nenhum atraso ou aviso novo.</div>`:"")+
      (msgs.length?`<div class="aa-h">💬 Mensagens novas (${msgs.length})</div>`+msgs.slice(0,12).map(itemMsg).join(""):"")+
      (m.length?`<div class="aa-h">💬 Mencionaram você (${mn.length} nova${mn.length===1?"":"s"})</div>`+m.slice(0,8).map(itemM).join(""):"")+
      (a.length?`<div class="aa-h">Atrasadas (${a.length})</div>`+a.map(x=>item(x,true)).join(""):"")+
      (h.length?`<div class="aa-h">Vencem hoje (${h.length})</div>`+h.map(x=>item(x,false)).join(""):"");
  }
  async function atualizar(fresco){
    if(typeof sessao!=="function"||!sessao()) return;
    try{
      const r=await ler(Object.assign({action:"atvAlertas",comDados:true},fresco?{fresco:true}:{}),"atv_alertas");
      pintar(r);
      if(r&&r.ok&&r.minhas&&typeof cacheSet==="function"){ cacheSet("atv_minhas",r.minhas); if(r.outras) cacheSet("atv_outras",r.outras); }
      /* v5 (28/09 fim do dia): Mural e checklists também vêm junto */
      if(r&&r.ok&&r.mural&&r.mural.ok&&typeof cacheSet==="function"){ cacheSet("atv_mural",r.mural); if(typeof window.pintarMural==="function") window.pintarMural(r.mural); }
      if(r&&r.ok&&r.checklists&&r.checklists.ok&&typeof cacheSet==="function") cacheSet("atv_cks",r.checklists);
      if(r&&r.ok&&r.modelos&&r.modelos.ok&&typeof cacheSet==="function") cacheSet("atv_modelos",r.modelos);
      /* v4 (28/09): os aniversários vêm junto — o painel já abre com eles */
      if(r&&r.ok&&r.aniv&&r.aniv.ok&&typeof cacheSet==="function"){
        const antes=typeof cacheGet==="function"?cacheGet("aniversariantes"):null;
        cacheSet("aniversariantes",r.aniv);
        if(typeof window.pintarAniversarios==="function"&&(!antes||JSON.stringify(antes.v&&antes.v.lista)!==JSON.stringify(r.aniv.lista))) window.pintarAniversarios(r.aniv);
      }
    }catch(err){}
    try{
      const s=sessao(), t=String((s&&s.tipo)||"").toUpperCase();
      if(!fresco&&(t==="ADM"||t==="MASTER")&&!/atividades\.html/.test(location.pathname)){
        const c=typeof cacheGet==="function"?cacheGet("atv_equipe"):null;
        if(!c||Date.now()-c.t>10*60*1000) ler({action:"atvEquipe"},"atv_equipe").catch(()=>{});
      }
    }catch(err){}
  }
  /*POLL-INI*/
  /* 01/11 (cota do Google): consulta periódica só com a aba visível; ao voltar a ficar visível,
     atualiza uma vez se a última consulta for mais velha que o intervalo. 'slot' guarda o
     temporizador e o ouvinte para refazer sem acumular. */
  function pollSoVisivel(fn, ms, slot){
    slot = slot || {};
    if(slot.id) clearInterval(slot.id);
    if(slot.on) document.removeEventListener('visibilitychange', slot.on);
    let ultimo = Date.now();
    const rodar = () => { if(document.hidden) return; ultimo = Date.now(); fn(); };
    slot.id = setInterval(rodar, ms);
    slot.on = () => { if(!document.hidden && Date.now() - ultimo >= ms) rodar(); };
    document.addEventListener('visibilitychange', slot.on);
    return slot;
  }
  function pollParar(slot){ if(!slot) return; if(slot.id) clearInterval(slot.id); if(slot.on) document.removeEventListener('visibilitychange', slot.on); slot.id = null; slot.on = null; }
  /*POLL-FIM*/
  const POLL_SINO_MS=10*60*1000;   // 01/11: era 5 min
  const _pollSino={};
  function iniciar(){
    vistaPeloHash();
    try{ const c=cacheGet("atv_alertas"); if(c&&c.v) pintar(c.v); }catch(err){}
    /* na própria aba Atividades a tela já pede tudo; o sino espera para não disputar a fila */
    setTimeout(()=>atualizar(false),/atividades\.html/.test(location.pathname)?20000:1200);
    pollSoVisivel(()=>atualizar(false),POLL_SINO_MS,_pollSino);   // 01/11: só com a aba visível, a cada 10 min
  }
  /* v7: abriu a atividade pela própria aba Atividades -> mensagens dela somem */
  function vistaPeloHash(){ if(/atividades\.html/.test(location.pathname)){ const h=location.hash.slice(1); if(h) window.AA_atvVista(h.replace(/-/g,"")); } }
  window.addEventListener("hashchange",vistaPeloHash);
  window.addEventListener("portal-ao-vivo",ev=>{ const d=ev.detail||{}; if(/^atv/.test(d.acao||"")) setTimeout(()=>atualizar(false),1500); });
  window.AtvAlertas={atualizar, pintar};
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",iniciar); else iniciar();
})();
