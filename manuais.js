/* MANUAIS (28/12/2026) — página Manuais e acessos (processos.html): manuais editados dentro do portal, com revisões e com quem vê por categoria.
   Servidor: PORTAL-API, worker/src/manuais.js (ação "manuais", migration 0362). Quem não recebe a ação "manuais" na lista
   de ligadas vê só a parte de senhas e acessos, que continua sendo a lista antiga da página.
   O corpo é uma lista de blocos: cap, sub, int, p, passos, lista, cx, tab, ficha, etapas, fluxo, tela, faq, img.
   Editar = rascunho (grava sozinho). Só vira revisão no botão "Salvar nova revisão", que pergunta o que mudou.
   Word: "Editar no Word" baixa o manual no modelo da Morais (manuais-word.js) e recebe o arquivo editado como rascunho. */
(function(){
"use strict";
const $=(s,r)=>(r||document).querySelector(s), $$=(s,r)=>[...(r||document).querySelectorAll(s)];
const E=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const N=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const copia=o=>JSON.parse(JSON.stringify(o));
const dia=iso=>{ const d=new Date(iso); return isNaN(d)?"":d.toLocaleDateString("pt-BR"); };
const hora=iso=>{ const d=new Date(iso); return isNaN(d)?"":d.toLocaleString("pt-BR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}); };
const ERROS={ REDE:"Sem internet agora. Tento de novo sozinho.", OUTRA_PESSOA:"Outra pessoa guardou este rascunho depois de você.", REVISAO_MUDOU:"Alguém salvou uma revisão nova enquanto você editava.", NADA_MUDOU:"Nada mudou em relação à revisão que está valendo.",
  DIGA_O_QUE_MUDOU:"Escreva o que mudou.", RASCUNHO_SUMIU:"Este rascunho não existe mais. Abra o manual de novo.", NAO_ENCONTRADO:"Manual não encontrado.", SEM_PERMISSAO:"Você não pode fazer isso neste manual.",
  MODO_TESTE:"Modo teste: não grava.", INFORME_O_TITULO:"Escreva o título.", INFORME_O_NOME:"Escreva o nome da categoria.", NOME_REPETIDO:"Já existe uma categoria com esse nome.", CATEGORIA_COM_MANUAIS:"Tire os manuais desta categoria antes de arquivar.",
  IMAGEM_GRANDE:"A imagem passa de 8 MB.", TIPO_DE_IMAGEM:"Use imagem PNG, JPG ou WEBP.", CONTEUDO_INVALIDO:"O manual está vazio ou grande demais.", GRANDE_DEMAIS:"O manual ficou grande demais. Divida em dois.", NAO_AUTORIZADO:"Sua sessão venceu. Entre de novo." };
const PROIB={ CPF:"Há um CPF no texto. Tire antes de salvar.", CHAVE:"Há uma chave de acesso no texto. Tire antes de salvar.", SENHA:"Há uma senha escrita no texto. Tire e diga só onde ela fica guardada." };
const frase=r=>r&&r.erro==="DADO_PROIBIDO"?(PROIB[r.qual]||"Há um dado proibido no texto."):(ERROS[r&&r.erro]||"Não deu certo. Tente de novo.");
const avisa=t=>{ const e=$("#toast"); if(!e) return; e.textContent=t; e.classList.add("on"); clearTimeout(avisa.t); avisa.t=setTimeout(()=>e.classList.remove("on"),4200); };

async function api(op,p){
  const s=sessao(); if(!s||!s.token) return {ok:false,erro:"NAO_AUTORIZADO"};
  try{
    const r=await fetch("/api/acao/manuais",{method:"POST",headers:{"Content-Type":"application/json","X-Sessao":s.token},body:JSON.stringify(Object.assign({op},p||{}))});
    return await r.json();
  }catch(e){ return {ok:false,erro:"REDE"}; }
}

/* ================= texto com **negrito** e `código` ================= */
function fmt(t,links){
  let h=E(String(t||"").trim()).replace(/`([^`]+)`/g,"<code>$1</code>").replace(/\*\*(.+?)\*\*/g,"<b>$1</b>");
  if(links) h=h.replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:])/g,'$1<a href="$2" target="_blank" rel="noopener">$2</a>');
  return h.replace(/\n/g,"<br>");
}
function doEditavel(el){
  const anda=n=>{ let o=""; for(const c of n.childNodes){
    if(c.nodeType===3){ o+=c.nodeValue; continue; }
    if(c.nodeType!==1) continue;
    if(c.tagName==="BR"){ o+="\n"; continue; }
    const m=anda(c), neg=/^(B|STRONG)$/.test(c.tagName)||(c.style&&/^(bold|[6-9]00)$/.test(c.style.fontWeight));
    const [,a,x,z]=m.match(/^(\s*)([\s\S]*?)(\s*)$/);
    if(neg&&x) o+=a+"**"+x.replace(/\*\*/g,"")+"**"+z; else if(c.tagName==="CODE"&&x) o+=a+"`"+x+"`"+z; else o+=(/^(DIV|P)$/.test(c.tagName)&&o?"\n":"")+m;
  } return o; };
  return anda(el).replace(/\u00a0/g," ").replace(/\n+$/,"");
}

/* ================= desenho dos blocos (o mesmo na tela e no PDF) ================= */
const FIXO=new Set(["cap","sub","int","p","passos","lista","cx","tab","ficha","etapas","fluxo","tela","faq","img"]);
function no(l,i){
  const lado=l.k==="decisao"?`<div class="dv"><b class="r">${fmt(l.r)}</b>${l.v?": "+fmt(l.v):""}</div>`:l.q?`<div class="quem">${fmt(l.q)}</div>`:"";
  return `<div class="fw"><div class="fl"><div class="no ${l.k}"><b class="k">${fmt(l.x)}</b>${l.k==="decisao"?`<span class="sg">${fmt(l.s||"Sim")} ↓</span>`:fmt(l.d)}</div>${lado}</div></div>`;
}
function bloco(b,cx){
  const par=c=>`<div><b class="k">${fmt(c[0])}</b>${fmt(c[1],1)}</div>`;
  switch(b.t){
    case "cap": return `<h2 class="cap" id="${cx.pre||"mc"}${cx.n}"><span class="n">${cx.n}</span>${fmt(b.x)}</h2>`;
    case "sub": return `<h3>${fmt(b.x)}</h3>`;
    case "int": return `<p class="int">${fmt(b.x,1)}</p>`;
    case "p": return `<p>${fmt(b.x,1)}</p>`;
    case "passos": return `<ol class="pas">${b.i.map((x,i)=>`<li data-n="${cx.ini+i}">${fmt(x,1)}</li>`).join("")}</ol>`;
    case "lista": return `<ul class="pt">${b.i.map(x=>`<li>${fmt(x,1)}</li>`).join("")}</ul>`;
    case "cx": return `<div class="cx ${b.k}"><b class="t">${fmt(b.x)}</b>${fmt(b.d,1)}</div>`;
    case "tab": return `<div class="rola"><table><thead><tr>${(b.c[0]||[]).map(x=>`<th>${fmt(x)}</th>`).join("")}</tr></thead><tbody>${b.c.slice(1).map(l=>`<tr>${l.map(x=>`<td>${fmt(x,1)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    case "ficha": return `<div class="rola"><table class="ficha"><tbody>${b.c.map(l=>`<tr><td>${fmt(l[0])}</td><td>${fmt(l[1],1)}</td></tr>`).join("")}</tbody></table></div>`;
    case "etapas": return `<div class="flx">${b.c.map(par).join("")}</div>`;
    case "fluxo": return `<div class="flu">${b.l.map(no).join("")}</div>`;
    case "tela": return `<div class="tela"><div class="bar">${fmt(b.x)}</div>${b.abas.length?`<div class="abas">${b.abas.map(a=>`<span>${fmt(a)}</span>`).join("")}</div>`:""}<div class="zs">${b.c.map(c=>`<div class="z"><b class="k">${fmt(c[0])}</b>${fmt(c[1])}</div>`).join("")}</div></div><div class="legtela">Desenho da tela, para se localizar. Não é uma foto do sistema.</div>`;
    case "faq": return `<dl>${b.c.map(c=>`<div class="pr"><dt>${fmt(c[0])}</dt><dd>${fmt(c[1],1)}</dd></div>`).join("")}</dl>`;
    case "img": { const u=cx.img&&cx.img[b.a]; return `<figure>${u?`<img src="${E(u)}" alt="${E(b.x)}">`:`<div class="semimg">Imagem não encontrada</div>`}${b.x?`<figcaption>${fmt(b.x)}</figcaption>`:""}</figure>`; }
  } return "";
}
/* número do capítulo e do primeiro passo de cada lista ("c" = continua a lista anterior do mesmo capítulo) */
function contas(corpo){ let n=0,p=1; return corpo.map(b=>{ if(b.t==="cap"){ n++; p=1; } const ini=b.t==="passos"?(b.c?p:1):1; if(b.t==="passos") p=ini+b.i.length; return {n,ini}; }); }
const semMarca=s=>String(s||"").replace(/\*\*|`/g,"");

/* ================= PDF: folhas A4 montadas no navegador, com o visual dos manuais ================= */
const CSS_PDF=`@page{size:A4;margin:0}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}html,body{margin:0}body{font:400 10.3pt/1.55 Inter,sans-serif;color:#152c3e;background:#8fa3ae}
h1,h2,h3{font-family:'Barlow Condensed',sans-serif;text-transform:uppercase;line-height:1.08;margin:0}
.folha{width:210mm;height:297mm;background:#fff;position:relative;overflow:hidden;margin:6mm auto;break-after:page}.folha:last-child{break-after:auto}@media print{body{background:#fff}.folha{margin:0;height:296.9mm}.barra{display:none!important}}
.ptopo,.pfim{position:absolute;left:17mm;right:17mm;display:flex;justify-content:space-between;font:700 8.5pt 'Barlow Condensed';letter-spacing:.8px;color:#3f6277}.ptopo{top:10mm}.ptopo span+span{color:#23824c}.pfim{bottom:9mm;font:500 8pt Inter;letter-spacing:0;align-items:baseline}.pfim b{font:800 12pt 'Barlow Condensed';color:#295778}
.miolo{position:absolute;left:17mm;right:17mm;top:21mm;height:257mm;overflow:hidden}.miolo>:first-child{margin-top:0!important}
.capa{background:linear-gradient(150deg,#1e3f58,#295778 60%,#1f6f6b);color:#fff;padding:24mm 20mm 18mm;display:flex;flex-direction:column}.capa:before{content:"";position:absolute;left:0;right:0;top:0;height:7mm;background:linear-gradient(90deg,#4cd964,#8FDCD2)}
.capa .lg{background:#fff;border-radius:6mm;width:58mm;padding:5mm}.capa .lg img{width:100%;display:block}.capa .tp{margin-top:30mm;font:700 14pt 'Barlow Condensed';letter-spacing:2px;color:#8FDCD2;text-transform:uppercase}.capa h1{font-size:46pt;font-weight:800;margin:4mm 0 6mm;line-height:.98;overflow-wrap:break-word}.capa p{font-size:13.5pt;line-height:1.5;max-width:145mm;margin:0;color:#dceaef}
.capa .nv{align-self:flex-start;margin-top:9mm;border:.4mm solid #8FDCD2;border-radius:9px;padding:1.2mm 4mm;font:600 9.5pt Inter}.capa .nv.restrito{background:#ffefc4;border-color:#ffefc4;color:#6b4600}.capa .pe{margin-top:auto;display:flex;justify-content:space-between;border-top:.4mm solid rgba(255,255,255,.3);padding-top:5mm;font-size:10pt;color:#dceaef}
h2.cap,h2.st{font-size:22pt;font-weight:800;color:#1e3f58;padding-bottom:3mm;border-bottom:1mm solid #2a9d5c;margin:11mm 0 5mm}h2.st{font-size:25pt}h2.cap .n{color:#23824c;margin-right:3mm}
.sum{padding:0}.sum a{display:flex;align-items:baseline;gap:3mm;color:#152c3e;text-decoration:none;padding:1.85mm 0;font-weight:600;font-size:10.8pt}.sum a i{flex:1;border-bottom:.35mm dotted #7f9fb0}.sum a b{font:800 12.5pt 'Barlow Condensed';color:#295778;min-width:7mm;text-align:right}.sum a .n{font:800 12.5pt 'Barlow Condensed';color:#23824c;width:7mm}
h3{font-size:14.5pt;font-weight:700;color:#295778;margin:6mm 0 2mm}p{margin:0 0 3mm}p.int{font-size:11.3pt;color:#3f6277}a{color:#1d5f8f;overflow-wrap:anywhere}code{font:500 9.2pt Consolas,monospace;background:#eaf2f6;border-radius:1mm;padding:.2mm 1.2mm;overflow-wrap:anywhere}
ol.pas{list-style:none;margin:0 0 4mm;padding:0}ol.pas>li{position:relative;padding:.5mm 0 2.6mm 11mm}ol.pas>li:before{content:attr(data-n);position:absolute;left:0;top:0;width:7mm;height:7mm;border-radius:50%;background:#295778;color:#fff;font:800 11pt/7mm 'Barlow Condensed';text-align:center}
ul.pt{margin:0 0 4mm;padding-left:5.5mm}ul.pt li{margin-bottom:1.3mm}ul.pt li::marker{color:#2a9d5c}.cx{border-radius:2.5mm;padding:3.2mm 4.5mm;margin:3mm 0 4.5mm;border-left:1.3mm solid}.cx b.t{display:block}.cx.ok{background:#dff5e7;border-color:#2a9d5c}.cx.at{background:#ffefc4;border-color:#d99a00}.cx.in{background:#ddeefa;border-color:#1d5f8f}
table{width:100%;border-collapse:collapse;margin:2mm 0 5mm;font-size:9.5pt}th{background:#295778;color:#fff;text-align:left;font:700 10.5pt 'Barlow Condensed';text-transform:uppercase;letter-spacing:.4px}th,td{padding:2.1mm 3mm;border-bottom:.3mm solid #b0cad6;vertical-align:top;overflow-wrap:break-word}tbody tr:nth-child(even){background:#f4f9fb}.ficha td:first-child{width:42mm;font-weight:700;color:#295778}
.flx{display:flex;flex-wrap:wrap;gap:4mm 7mm;margin:4mm 0 6mm}.flx div{flex:1 1 36mm;background:#f4f9fb;border:.3mm solid #b0cad6;border-top:1.3mm solid #2a9d5c;border-radius:2.5mm;padding:3mm;font-size:9pt;line-height:1.4;position:relative}b.k{display:block;font:700 12pt/1.15 'Barlow Condensed';text-transform:uppercase;color:#295778;margin-bottom:.6mm}.flx div:not(:last-child):after{content:"›";position:absolute;right:-5.4mm;top:50%;transform:translateY(-55%);font:800 20pt 'Barlow Condensed';color:#2a9d5c}
.flu{margin:4mm 0 6mm}.fl{display:grid;grid-template-columns:92mm 1fr;column-gap:12mm;position:relative;padding-bottom:7.5mm}.fw:last-child .fl{padding-bottom:0}.fw:not(:last-child) .fl:after{content:"";position:absolute;left:46mm;bottom:1.6mm;width:.6mm;height:5mm;background:#2a9d5c}.fw:not(:last-child) .fl:before{content:"";position:absolute;left:44.8mm;bottom:.4mm;border:1.5mm solid transparent;border-top:2.2mm solid #2a9d5c;border-bottom:0}
.no{border-radius:2.5mm;padding:2.6mm 4mm;font-size:9.3pt;line-height:1.4;border:.35mm solid #b0cad6;background:#f4f9fb}.no.inicio,.no.fim{background:#295778;border-color:#295778;color:#fff;border-radius:8mm;text-align:center}.no.inicio b.k,.no.fim b.k{color:#fff}.no.fim{background:#23824c;border-color:#23824c}.no.decisao{background:#ffefc4;border:.5mm solid #d99a00}.no.decisao b.k{color:#6b4600}.quem{align-self:center;font:600 8.6pt/1.35 Inter;color:#3f6277}.quem:before{content:"Quem: ";font-weight:500}
.dv{align-self:center;border:.35mm dashed #d99a00;border-radius:2.5mm;padding:2.2mm 3mm;font-size:8.9pt;line-height:1.38;position:relative}.dv:before{content:"";position:absolute;left:-12mm;top:50%;width:11.6mm;border-top:.5mm dashed #d99a00}.dv b.r{color:#7d5200}.sg{display:block;margin-top:1mm;font-weight:600;color:#23824c}
.tela{border:.35mm solid #7f9fb0;border-radius:3mm;overflow:hidden;margin:4mm 0 2mm}.tela .bar{background:#1e3f58;color:#fff;font:700 11.5pt 'Barlow Condensed';padding:2mm 4mm;text-transform:uppercase}.tela .abas{display:flex;flex-wrap:wrap;gap:1.5mm;padding:2.5mm 4mm;background:#eaf2f6}.tela .abas span{border:.3mm solid #b0cad6;border-radius:9px;background:#fff;padding:.6mm 3mm;font-size:8.4pt;font-weight:600}.tela .abas span:first-child{background:#295778;color:#fff}.tela .zs{display:flex;flex-wrap:wrap;gap:2mm;padding:3mm 4mm 4mm}.tela .z{flex:1 1 44mm;border:.3mm solid #b0cad6;border-radius:2mm;padding:2.2mm 3mm;font-size:8.7pt;line-height:1.38}.tela .z b.k{font:700 8.7pt Inter;text-transform:none}.legtela,figcaption{font-size:8.6pt;color:#3f6277;text-align:center;margin-bottom:5mm}
dl{margin:0 0 4mm}dt{font-weight:700;color:#295778;margin-top:3mm}dd{margin:1mm 0 0}figure{margin:3mm 0 5mm;text-align:center}figure img{max-width:176mm;max-height:115mm;border:.3mm solid #b0cad6}figcaption{margin:1.5mm 0 0}.semimg{border:.3mm dashed #b0cad6;padding:8mm;color:#3f6277}
.barra{position:sticky;top:0;z-index:5;display:flex;gap:12px;justify-content:center;align-items:center;flex-wrap:wrap;padding:12px;background:#1e3f58;color:#fff;font:500 15px Inter}.barra button{font:700 15px Inter;border:0;border-radius:8px;padding:12px 20px;background:#4cd964;color:#0c3f22;cursor:pointer}`;

function gerarPdf(m,cat){
  const w=window.open("","_blank"); if(!w){ avisa("O navegador bloqueou a janela do PDF. Permita abrir janelas para este site."); return; }
  const d=w.document, selo=m.reservado?"Uso restrito · Não repassar":"Uso interno · Toda a equipe", base=location.href.replace(/[^/]*$/,"");
  d.open(); d.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Manual - ${E(semMarca(m.titulo))} - Rev ${m.numero}</title><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700;800&family=Inter:wght@400;500;600;700&display=block"><style>${CSS_PDF}</style></head><body><div class="barra"><span>Montando as páginas…</span></div></body></html>`); d.close();
  const mes=new Date(m.em).toLocaleDateString("pt-BR",{month:"long",year:"numeric"}).replace(/^./,c=>c.toUpperCase());
  const capa=d.createElement("div"); capa.className="folha capa";
  capa.innerHTML=`<div class="lg"><img src="${E(base)}img/logo.png"></div><div class="tp">${E(cat||"")}</div><h1>${fmt(m.titulo)}</h1><p>${fmt(m.sub)}</p><div class="nv ${m.reservado?"restrito":""}">${selo}</div><div class="pe"><span>Morais Engenharia e Construção</span><span>Revisão ${m.numero} · ${E(mes)}</span></div>`;
  d.body.appendChild(capa);
  const caps=[], C=contas(m.corpo); let pag=1, atual=null;
  const folha=()=>{ pag++; const f=d.createElement("div"); f.className="folha";
    f.innerHTML=`<div class="ptopo"><span>MANUAL · ${E(semMarca(m.titulo).toUpperCase())}</span><span>MORAIS ENGENHARIA E CONSTRUÇÃO</span></div><div class="miolo"></div><div class="pfim"><span>${selo} · Revisão ${m.numero}</span><b>${pag}</b></div>`;
    d.body.appendChild(f); atual=f.querySelector(".miolo"); return atual; };
  const cheia=()=>atual.scrollHeight>atual.clientHeight+1;
  const PRENDE=e=>e.matches("h2,h3,p.int")||e._junto;
  /* passa para a folha nova levando junto o título que ficaria sozinho no fim da anterior */
  const vira=()=>{ const leva=[]; let u=atual.lastElementChild; while(u&&PRENDE(u)){ leva.unshift(u); u=u.previousElementSibling; }
    if(!u) return folha(); const nova=folha(); leva.forEach(x=>nova.appendChild(x)); return nova; };
  const unidades=e=>{ const t=e.querySelector("table"); if(t) return [...t.tBodies[0].rows]; return e.matches("ol,ul,.flu,dl,.sum")?[...e.children]:null; };
  const poe=e=>{ atual.appendChild(e); if(!cheia()) return;
    const us=unidades(e); e.remove();
    if(!us||us.length<2){ vira(); atual.appendChild(e); return; }
    const casca=()=>{ const c=e.cloneNode(true), t=c.querySelector("table"); (t?t.tBodies[0]:c).replaceChildren(); return c; }, dentro=c=>{ const t=c.querySelector("table"); return t?t.tBodies[0]:c; };
    let c=casca(), q=0; atual.appendChild(c);
    for(const u of us){ dentro(c).appendChild(u); if(!cheia()){ q++; continue; }
      u.remove(); if(!q){ c.remove(); if(atual.children.length) vira(); } else { folha(); } c=casca(); atual.appendChild(c); dentro(c).appendChild(u); q=1; } };
  const el=h=>{ const x=d.createElement("div"); x.innerHTML=h; return [...x.children]; };
  const monta=async()=>{
    /* a letra precisa estar pronta antes de medir: primeiro a folha de letras, depois cada peso usado */
    const lk=d.querySelector("link"); await new Promise(ok=>{ if(lk.sheet) return ok(); lk.onload=lk.onerror=ok; setTimeout(ok,10000); });
    try{ await Promise.all(["600 20px 'Barlow Condensed'","700 20px 'Barlow Condensed'","800 20px 'Barlow Condensed'","400 14px Inter","500 14px Inter","600 14px Inter","700 14px Inter"].map(f=>d.fonts.load(f,"Aaãçé›↓·"))); await d.fonts.ready; }catch(e){}
    const todos=m.corpo.map((b,i)=>({b,h:bloco(b,{n:C[i].n,ini:C[i].ini,img:m.imagens,pre:"c"})}));
    let ult=C.length?C[C.length-1].n:0; ult++;
    todos.push({b:{t:"cap",x:"Revisões"},h:`<h2 class="cap" id="c${ult}"><span class="n">${ult}</span>Revisões</h2>`},{b:{t:"tab"},h:bloco({t:"tab",c:[["Revisão","Data","Quem","O que mudou"]].concat(m.revisoes.filter(r=>r.n<=m.numero).map(r=>[String(r.n),dia(r.em),r.quem,r.mudou]))},{})});
    folha(); poe(el(`<h2 class="st">Sumário</h2>`)[0]); let k=0;
    const linhas=todos.filter(x=>x.b.t==="cap").map(x=>{ k++; return `<a href="#c${k}"><span class="n">${k}</span><span>${fmt(x.b.x)}</span><i></i><b data-c="${k}"></b></a>`; });
    poe(el(`<div class="sum">${linhas.join("")}</div>`)[0]);
    folha();
    /* as imagens precisam do tamanho antes de paginar */
    const urls=[...new Set(Object.values(m.imagens||{}))]; await Promise.all(urls.map(u=>new Promise(ok=>{ const i=new w.Image(); i.onload=i.onerror=ok; i.src=u; setTimeout(ok,15000); })));
    for(let i=0;i<todos.length;i++){ const es=el(todos[i].h);
      for(const e of es){ if(todos[i+1]&&todos[i+1].b.t==="img"&&e.matches("p")) e._junto=true; const fs=[...e.querySelectorAll("img")]; if(fs.length) await Promise.all(fs.map(f=>f.decode?f.decode().catch(()=>0):0)); poe(e); } }
    d.querySelectorAll("h2.cap").forEach((h,i)=>{ const f=h.closest(".folha"); const b=d.querySelector(`[data-c="${i+1}"]`); if(b&&f) b.textContent=f.querySelector(".pfim b").textContent; });
    const bar=d.querySelector(".barra"); bar.innerHTML=`<button type="button">Salvar em PDF</button><span>Na janela que abrir, escolha <b>Salvar como PDF</b>.</span>`; bar.querySelector("button").onclick=()=>w.print();
    w._pronto=pag;
  };
  monta().catch(()=>{ d.querySelector(".barra").textContent="Não consegui montar o PDF. Feche esta janela e tente de novo."; });
  return w;
}

/* ================= Word do modelo da Morais -> blocos ================= */
async function abreZip(buf){
  const v=new DataView(buf), u=new Uint8Array(buf); let i=u.length-22; while(i>=0&&v.getUint32(i,true)!==0x06054b50) i--; if(i<0) throw new Error("ZIP");
  const n=v.getUint16(i+10,true); let p=v.getUint32(i+16,true); const m={};
  for(let k=0;k<n;k++){ const met=v.getUint16(p+10,true), tam=v.getUint32(p+20,true), ln=v.getUint16(p+28,true), le=v.getUint16(p+30,true), lc=v.getUint16(p+32,true), of=v.getUint32(p+42,true);
    m[new TextDecoder().decode(u.subarray(p+46,p+46+ln))]={met,tam,of}; p+=46+ln+le+lc; }
  const le=async nome=>{ const a=m[nome]; if(!a) return null; const ini=a.of+30+v.getUint16(a.of+26,true)+v.getUint16(a.of+28,true), d=u.slice(ini,ini+a.tam);
    if(a.met===0) return d; return new Uint8Array(await new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer()); }; le.nomes=Object.keys(m); return le;
}
const sinal=async b=>[...new Uint8Array(await crypto.subtle.digest("SHA-256",b))].slice(0,8).map(x=>x.toString(16).padStart(2,"0")).join("");
async function lerWord(arq){
  const zip=await abreZip(await arq.arrayBuffer()), xml=async n=>{ const b=await zip(n); return b?new DOMParser().parseFromString(new TextDecoder().decode(b),"application/xml"):null; };
  const doc=await xml("word/document.xml"); if(!doc) throw new Error("NAO_E_WORD");
  const W="http://schemas.openxmlformats.org/wordprocessingml/2006/main", at=(e,n)=>e?(e.getAttributeNS(W,n)||e.getAttribute("w:"+n)||""):"";
  const f=(e,n)=>e?[...e.children].filter(c=>c.localName===n):[], f1=(e,...ns)=>ns.reduce((x,n)=>f(x,n)[0]||null,e), todos=(e,n)=>[...e.getElementsByTagNameNS(W,n)];
  const est={}; const sx=await xml("word/styles.xml"); if(sx) for(const s of todos(sx,"style")) est[at(s,"styleId")]=N(at(f1(s,"name"),"val"));
  const rel={}; const rx=await xml("word/_rels/document.xml.rels"); if(rx) for(const r of rx.getElementsByTagName("Relationship")) rel[r.getAttribute("Id")]=r.getAttribute("Target");
  const estilo=p=>{ const id=at(f1(p,"pPr","pStyle"),"val"); return est[id]||N(id)||"normal"; };
  const acima=(e,n)=>{ while(e&&e.localName!==n) e=e.parentElement; return e; };
  /* cru: sem **negrito** e sem quebra de linha (título, nome de coluna); sem cru: com as marcas do portal */
  const texto=(p,cru)=>{ const o=[]; for(const r of todos(p,"r")){ if(f1(r,"instrText")||acima(r,"Fallback")) continue; let t=""; for(const c of r.children){ if(c.localName==="t") t+=c.textContent; else if(c.localName==="tab") t+=" "; else if(c.localName==="noBreakHyphen") t+="-"; else if(c.localName==="cr"||(c.localName==="br"&&!at(c,"type"))) t+="\n"; }
      if(!t) continue; const pr=f1(r,"rPr"), n=f1(pr,"b"), b=!!n&&!/^(0|false|off)$/.test(at(n,"val")), c=/codigo/.test(est[at(f1(pr,"rStyle"),"val")]||""), u=o[o.length-1]; if(u&&u.b===b&&u.c===c) u.t+=t; else o.push({t,b,c}); }
    const veste=(s,k)=>s.split("\n").map(l=>{ if(!l.trim()) return l; const [,a,m,z]=l.match(/^(\s*)([\s\S]*?)(\s*)$/); return a+k+m+k+z; }).join("\n"), cod=x=>x.c?veste(x.t,"`"):x.t, arruma=s=>s.replace(/\u00a0/g," ").replace(/[ \t\r]+/g," ").replace(/ ?\n ?/g,"\n").trim();
    if(cru) return arruma(o.map(x=>x.t).join("")).replace(/\n+/g," ");
    let s=""; for(let i=0;i<o.length;){ if(!o[i].b){ s+=cod(o[i++]); continue; } let g=""; while(i<o.length&&o[i].b) g+=cod(o[i++]); s+=veste(g,"**"); } return arruma(s); };
  const ps=c=>f(c,"p"), cel=(c,cru)=>ps(c).map(p=>texto(p,cru)).filter(Boolean).join(cru?" ":"\n"), linhas=t=>f(t,"tr").map(r=>f(r,"tc"));
  const r={titulo:"",sub:"",corpo:[],imagens:[],perdidas:0}, C=r.corpo; let capa={}, comecou=false, pulaLeg=false, lista=null;
  const cx0=await xml("docProps/core.xml"), kw=cx0&&[...cx0.documentElement.children].find(x=>x.localName==="keywords"), og=kw&&/portal-manual (\d+) rev (\d+)/.exec(kw.textContent); if(og) r.origem={id:+og[1],rev:+og[2]};
  for(const p of todos(doc,"p")){ const e=estilo(p).replace(/\s/g,""); if(/^capatitulo/.test(e)) capa.t=texto(p,1); else if(/^capafrase/.test(e)) capa.s=texto(p,1); else if(/^capasetor/.test(e)) capa.setor=texto(p,1); }
  r.titulo=capa.t||arq.name.replace(/\.docx$/i,"").replace(/^Manual\s*-\s*/i,"").replace(/\s*-\s*Rev\s*\d+$/i,""); r.sub=capa.s||""; r.setor=capa.setor||"";
  const tabela=t=>{ const cap=N(at(f1(t,"tblPr","tblCaption"),"val")).replace("bloco:",""), L=linhas(t); if(!L.length) return;
    if(/^(dica|cuidado|informacao)$/.test(cap)){ const q=ps(L[0][0]); C.push({t:"cx",k:{dica:"ok",cuidado:"at",informacao:"in"}[cap],x:texto(q[0],1),d:q.slice(1).map(x=>texto(x)).join(" ")}); return; }
    if(cap==="fluxo"){ const ns=L.filter(l=>/[^\s▼↓]/.test(cel(l[0],1))), COR={"295778":"inicio","23824C":"fim","F4F9FB":"passo","FFEFC4":"decisao"}; C.push({t:"fluxo",l:ns.map((l,i)=>{ const q=ps(l[0]), x=texto(q[0],1), seg=q.slice(1).map(z=>texto(z)).filter(Boolean).join(" "), lado=cel(l[l.length-1],1);
      if(/↓\s*$/.test(seg)){ const j=lado.indexOf(":"); return {k:"decisao",x,s:semMarca(seg).replace(/\s*↓\s*$/,""),r:j<0?lado:lado.slice(0,j).trim(),v:j<0?"":lado.slice(j+1).trim()}; }
      const k=COR[at(f1(l[0],"tcPr","shd"),"fill").toUpperCase()]; return {k:k&&k!=="decisao"?k:i===0?"inicio":i===ns.length-1?"fim":"passo",x,d:seg,q:lado.replace(/^quem:\s*/i,"")}; })}); return; }
    if(cap==="etapas"){ C.push({t:"etapas",c:L.flat().map(c=>ps(c).map((p,i)=>texto(p,!i))).filter(q=>/[^\s›>]/.test(q.join(""))).map(q=>[q[0],q.slice(1).filter(Boolean).join(" ")])}); return; }
    if(cap==="tela"){ const c=L.slice(1), ab=c.length&&c[0].length===1&&ps(c[0][0]).length===1?c.shift():null; const abas=ab?todos(ab[0],"r").map(x=>todos(x,"t").map(y=>y.textContent).join("").replace(/\u00a0/g," ").trim()).filter(Boolean):[];
      C.push({t:"tela",x:cel(L[0][0],1),abas,c:c.flat().map(z=>{ const q=ps(z).map((p,i)=>texto(p,!i)); return [q[0]||"",q.slice(1).filter(Boolean).join(" ")]; }).filter(z=>z[0]||z[1])}); pulaLeg=true; return; }
    const q=L.map((l,i)=>l.map((c,j)=>{ const s=cel(c); return i===0&&cap!=="ficha"?semMarca(s):s; })), m=Math.max(...q.map(l=>l.length));
    C.push(cap==="ficha"?{t:"ficha",c:q.map(l=>[semMarca(l[0]||""),l.slice(1).join(" ")])}:{t:"tab",c:q.map(l=>l.concat(Array(m-l.length).fill("")))}); };
  const corpo=f1(doc.documentElement,"body"), fila=[...corpo.children].flatMap(e=>e.localName==="sdt"?[...(f1(e,"sdtContent")||e).children]:[e]);
  for(const e of fila){
    if(e.localName==="tbl"){ if(comecou){ r.perdidas+=[...e.getElementsByTagName("*")].filter(x=>x.localName==="blip").length; tabela(e); lista=null; } continue; }
    if(e.localName!=="p") continue;
    const s=estilo(e).replace(/\s/g,""), emb=[...e.getElementsByTagName("*")].filter(x=>x.localName==="blip"&&!acima(x,"Fallback"));
    if(/^(heading|titulo)1$/.test(s)){ comecou=true; lista=null; r._num=null; const x=texto(e,1); if(x) C.push({t:"cap",x}); continue; }
    if(!comecou) continue;
    for(const bl of emb){ const alvo=rel[bl.getAttribute("r:embed")||bl.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships","embed")]; if(!alvo){ r.perdidas++; continue; } const b=await zip("word/"+alvo.replace(/^\/?(word\/)?/,"")), ext=(alvo.split(".").pop()||"").toLowerCase(), tipo={png:"image/png",jpg:"image/jpeg",jpeg:"image/jpeg",webp:"image/webp"}[ext];
      if(!b||!tipo){ r.perdidas++; continue; }
      /* imagem que saiu do portal e não mudou: o nome dela no Word diz qual é, e o sinal confirma que é a mesma */
      const de=[...((acima(bl,"drawing")||bl).getElementsByTagName("*"))].map(x=>/^mn ([0-9a-f-]{36}) ([0-9a-f]{16})$/.exec(x.getAttribute("name")||"")).find(Boolean), a=crypto.randomUUID();
      r.imagens.push({a,blob:new Blob([b],{type:tipo}),orig:de&&de[2]===await sinal(b)?de[1]:null}); C.push({t:"img",a,x:""}); lista=null; }
    const t=texto(e); if(!t) continue; const u=C[C.length-1];
    if(/^legenda|^caption/.test(s)){ if(pulaLeg){ pulaLeg=false; if(/^desenho da tela/i.test(t)) continue; } if(u&&u.t==="img"&&!u.x) u.x=t; else C.push({t:"p",x:t}); continue; }
    if(/^(heading|titulo)[2-9]$/.test(s)){ C.push({t:"sub",x:semMarca(t)}); lista=null; continue; }
    if(/^(intro|frasedeabertura|abertura)/.test(s)||N(at(f1(e,"pPr","pStyle"),"val"))==="intro"){ C.push({t:"int",x:t}); lista=null; continue; }
    if(/^pergunta/.test(s)){ if(u&&u.t==="faq") u.c.push([semMarca(t),""]); else C.push({t:"faq",c:[[semMarca(t),""]]}); continue; }
    if(/^resposta/.test(s)&&u&&u.t==="faq"){ const z=u.c[u.c.length-1]; z[1]=(z[1]?z[1]+" ":"")+t; continue; }
    const num=f1(e,"pPr","numPr"), nid=num?at(f1(num,"numId"),"val"):"", ol=/^listnumber|^numerada/.test(s), ul=/^listbullet|^commarcadores/.test(s);
    if(ol||ul||(nid&&nid!=="0")){ const tipo=ul||(!ol&&/bullet|marcador/.test(s))?"lista":ol?"passos":"lista"; if(u&&u.t===tipo&&(tipo==="lista"||lista===nid)) u.i.push(t); else C.push(Object.assign({t:tipo,i:[t]},tipo==="passos"&&nid&&r._num===nid?{c:true}:{})); lista=nid; if(tipo==="passos") r._num=nid; continue; }
    C.push({t:"p",x:t}); lista=null;
  }
  delete r._num;
  /* o capítulo Revisões é do portal: o que veio no Word sai */
  for(const n of ["revisoes","blocos prontos para copiar"]){ const i=C.map(b=>b.t==="cap"?N(b.x).trim():"").lastIndexOf(n); if(i>=0){ let j=i+1; while(j<C.length&&C[j].t!=="cap") j++; C.splice(i,j-i); } }
  for(let i=C.length-1;i>=0;i--) if((C[i].t==="tab"&&N(C[i].c[0].join("|"))==="revisao|data|quem|o que mudou")||(C[i].t==="p"&&/^Este capítulo é preenchido pelo portal/.test(C[i].x))) C.splice(i,1);
  if(!C.length) throw new Error("SEM_CAPITULO");
  return r;
}

/* ================= estado e telas ================= */
let L=null, ABRE=null, ED=null, CATSEL=0, BUSCA="", OPC=null, raiz=null;
const cat=id=>(L.categorias||[]).find(c=>c.id===id)||{nome:""};

/* editando ou com janela aberta, o botao do Tijolinho sai da frente dos botoes de salvar */
const CSS=`body:has(#mn-miolo) #tj-fab,body:has(#mn-m.on) #tj-fab{display:none!important}#mn-abas{display:flex;gap:8px;margin:0 0 14px;flex-wrap:wrap}#mn-abas button{border:2px solid var(--border);background:var(--sup);color:var(--text3);border-radius:10px;padding:10px 20px;min-height:44px;font:800 15px 'Barlow Condensed',sans-serif;letter-spacing:.06em;text-transform:uppercase;cursor:pointer}#mn-abas button.on{background:var(--azul);border-color:var(--azul);color:#fff}
.mn-barra{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px}.mn-barra .busca{min-height:44px;flex:1 1 220px;width:auto;font-size:16px}.mn-bt{border:0;border-radius:9px;min-height:44px;padding:10px 16px;font:700 13px Inter,sans-serif;color:#fff;background:#23824c;cursor:pointer}.mn-bt.az{background:var(--azul)}.mn-bt.cl{background:var(--bg3);color:var(--text)}.mn-bt.vm{background:#b83227}.mn-bt:disabled{opacity:.5;cursor:default}.mn-bt:focus-visible,.mn-card:focus-visible,#mn-abas button:focus-visible{outline:3px solid var(--verde);outline-offset:2px}
#mn .tabs-outer{margin:0 0 14px}#mn-cs .tab{min-height:44px}#mn-cs .tab:focus-visible{outline:3px solid var(--azul);outline-offset:1px}
.mn-card{display:block;width:100%;text-align:left;font:inherit;color:inherit;background:var(--sup);border:1px solid var(--border2);border-left:4px solid var(--verde);border-radius:10px;padding:12px 14px;cursor:pointer}.mn-card:hover{border-color:var(--azul)}.mn-card b{display:block;font-size:14px;color:var(--text)}.mn-card span{display:block;font-size:12.5px;color:var(--text3);margin-top:3px}.mn-card .ro2{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}.mn-card .ro2 i{font:700 11px Inter;background:var(--bg3);color:var(--text);border-radius:20px;padding:3px 9px}.mn-card .ro2 i.am{background:#ffefc4;color:#6b4600}.mn-card.arq{opacity:.65}
#mn-p{position:fixed;inset:0;z-index:45;background:var(--bg2);display:none;flex-direction:column}#mn-p.on{display:flex}.mn-top{background:linear-gradient(120deg,var(--azul-esc),#295778);color:#fff;padding:12px 18px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}.mn-top .tt{flex:1;min-width:200px}.mn-top .tt b{display:block;font:800 23px/1.05 'Barlow Condensed',sans-serif;text-transform:uppercase}.mn-top .tt span{font-size:12.5px;color:#bfe9e3;font-weight:600}.mn-top .mn-bt.cl{background:rgba(255,255,255,.16);color:#fff}
.mn-abas2{display:flex;gap:4px;padding:0 18px;background:var(--bg3);flex-wrap:wrap}.mn-abas2 button{border:0;background:none;color:var(--text);font:700 14px Inter;padding:13px 14px;min-height:44px;cursor:pointer;border-bottom:3px solid transparent}.mn-abas2 button.on{border-color:var(--verde)}
.mn-corpo{flex:1;overflow:auto;padding:20px 18px 90px}.mn-folha{max-width:860px;margin:0 auto;background:var(--sup);border:1px solid var(--border2);border-radius:12px;padding:26px 34px 40px}.mn-aviso{max-width:860px;margin:0 auto 14px;background:#ffefc4;color:#5a3b00;border-radius:10px;padding:12px 16px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:14px}.mn-aviso span{flex:1;min-width:200px}
.mn-doc{font-size:15px;line-height:1.6;color:var(--text)}.mn-doc h1{font:800 34px/1 'Barlow Condensed',sans-serif;text-transform:uppercase;margin:0 0 6px;color:var(--azul-esc)}.mn-doc .fr{color:var(--text3);margin:0 0 18px}.mn-doc h2{font:800 25px/1.1 'Barlow Condensed',sans-serif;text-transform:uppercase;color:var(--azul-esc);border-bottom:3px solid var(--verde);padding-bottom:7px;margin:34px 0 14px;scroll-margin-top:12px}.mn-doc h2 .n{color:#23824c;margin-right:10px}.mn-doc h3{font:700 19px/1.15 'Barlow Condensed',sans-serif;text-transform:uppercase;color:#295778;margin:20px 0 8px}.mn-doc p{margin:0 0 10px}.mn-doc .int{font-size:16px;color:var(--text3)}.mn-doc a{color:#1d5f8f;overflow-wrap:anywhere}.mn-doc code{background:var(--bg3);border-radius:4px;padding:1px 5px;font-size:13.5px;overflow-wrap:anywhere}
.mn-doc ol.pas{list-style:none;padding:0;margin:0 0 14px}.mn-doc ol.pas>li{position:relative;padding:2px 0 10px 40px}.mn-doc ol.pas>li:before{content:attr(data-n);position:absolute;left:0;top:0;width:27px;height:27px;border-radius:50%;background:#295778;color:#fff;font:800 15px/27px 'Barlow Condensed';text-align:center}.mn-doc ul.pt{padding-left:20px;margin:0 0 14px}.mn-doc ul.pt li{margin-bottom:5px}
.mn-doc .cx{border-left:5px solid;border-radius:8px;padding:11px 15px;margin:12px 0 16px;color:#152c3e}.mn-doc .cx b.t{display:block}.mn-doc .cx.ok{background:#dff5e7;border-color:#2a9d5c}.mn-doc .cx.at{background:#ffefc4;border-color:#d99a00}.mn-doc .cx.in{background:#ddeefa;border-color:#1d5f8f}.mn-doc .rola{overflow-x:auto;margin:8px 0 16px}.mn-doc table{width:100%;min-width:0;border-collapse:collapse;font-size:14px}.mn-doc thead th{position:static;background:#295778;color:#fff;text-align:left;font:700 14px 'Barlow Condensed';text-transform:uppercase;padding:9px 11px;white-space:normal}.mn-doc tbody td,.mn-doc tbody tr:nth-child(even) td,.mn-doc tbody tr:hover td{padding:9px 11px;border:0;border-bottom:1px solid var(--border2);vertical-align:top;white-space:normal;background:none;cursor:auto;color:var(--text);min-width:90px}.mn-doc .ficha td:first-child{font-weight:700;width:30%}
.mn-doc .flx{display:flex;flex-wrap:wrap;gap:10px;margin:12px 0 18px}.mn-doc .flx>div,.mn-doc .tela .z{flex:1 1 150px;border:1px solid var(--border);border-top:4px solid #2a9d5c;border-radius:8px;padding:10px 12px;font-size:13.5px;background:var(--bg2)}.mn-doc b.k{display:block;font:700 16px/1.2 'Barlow Condensed';text-transform:uppercase}.mn-doc .flu{margin:14px 0 20px}.mn-doc .fl{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:18px;padding-bottom:22px;position:relative}.mn-doc .fw:not(:last-child) .fl:after{content:"↓";position:absolute;left:28%;bottom:-2px;color:#2a9d5c;font-weight:800}.mn-doc .no{border:1px solid var(--border);border-radius:9px;padding:9px 14px;font-size:13.5px;background:var(--bg2)}.mn-doc .no.inicio,.mn-doc .no.fim{background:#295778;color:#fff;border-radius:22px;text-align:center}.mn-doc .no.fim{background:#23824c}.mn-doc .no.decisao{background:#ffefc4;border-color:#d99a00;color:#5a3b00}.mn-doc .sg{display:block;font-weight:600}.mn-doc .quem{align-self:center;font-size:13px;color:var(--text3)}.mn-doc .quem:before{content:"Quem: "}.mn-doc .dv{align-self:center;border:1px dashed #d99a00;border-radius:8px;padding:8px 11px;font-size:13px}
.mn-doc .tela{border:1px solid var(--border);border-radius:10px;overflow:hidden;margin:12px 0 4px}.mn-doc .tela .bar{background:#1e3f58;color:#fff;font:700 16px 'Barlow Condensed';padding:8px 14px;text-transform:uppercase}.mn-doc .tela .abas{display:flex;flex-wrap:wrap;gap:6px;padding:9px 14px;background:var(--bg3)}.mn-doc .tela .abas span{border:1px solid var(--border);border-radius:14px;padding:2px 11px;font-size:12.5px;background:var(--sup)}.mn-doc .tela .zs{display:flex;flex-wrap:wrap;gap:8px;padding:12px 14px}.mn-doc .tela .z{border-top-width:1px;border-top-color:var(--border)}.mn-doc .legtela,.mn-doc figcaption{font-size:12.5px;color:var(--text3);text-align:center;margin:4px 0 16px}.mn-doc dt{font-weight:700;margin-top:12px}.mn-doc dd{margin:3px 0 0}.mn-doc figure{margin:12px 0 16px;text-align:center}.mn-doc figure img{max-width:100%;max-height:520px;border:1px solid var(--border);border-radius:6px}.semimg{border:1px dashed var(--border);border-radius:8px;padding:26px;color:var(--text3)}
.mn-sum{border:1px solid var(--border2);border-radius:10px;padding:10px 16px;margin:0 0 8px}.mn-sum summary{font-weight:700;cursor:pointer;min-height:28px}.mn-sum a{display:block;padding:7px 0;color:var(--text);text-decoration:none;font-weight:600}
.mn-ed{position:relative;border:1px solid var(--border2);border-radius:10px;padding:34px 12px 10px;margin-bottom:0;background:var(--sup)}.mn-ed:focus-within{border-color:var(--verde)}.mn-ctl{position:absolute;top:0;left:0;right:0;display:flex;align-items:center;gap:2px;padding:0 6px;font-size:12px;color:var(--text3)}.mn-ctl em{flex:1;font-style:normal;font-weight:600;padding-left:6px}.mn-ctl button,.mn-lin>button{border:0;background:none;color:var(--text3);min-width:36px;height:34px;border-radius:7px;font-size:15px;cursor:pointer}.mn-ctl button:hover,.mn-lin>button:hover{background:var(--bg3);color:var(--text)}
.mn-mais{display:flex;justify-content:center;flex-wrap:wrap;gap:6px;padding:5px 0}.mn-mais>button{border:1px dashed var(--border);background:none;color:var(--text3);border-radius:16px;padding:5px 14px;min-height:32px;font:600 12.5px Inter;cursor:pointer}.mn-mais>button:hover{color:var(--text);border-color:var(--verde)}.mn-mais.ab{background:var(--bg3);border-radius:10px;padding:10px;margin:6px 0}.mn-mais.ab>button{border-style:solid;background:var(--sup);color:var(--text);min-height:44px}
.mn-t{display:block;border:1px solid transparent;border-radius:7px;padding:7px 9px;min-height:36px;outline:none;overflow-wrap:anywhere;white-space:pre-wrap;font-size:15px;background:var(--bg2);color:var(--text)}.mn-t:focus{border-color:var(--verde);background:var(--sup)}.mn-t:empty:before{content:attr(data-dica);color:var(--text3);opacity:.85}.mn-t.g{font:800 23px/1.15 'Barlow Condensed';text-transform:uppercase}.mn-t.m{font:700 18px/1.2 'Barlow Condensed';text-transform:uppercase}.mn-t.b{font-weight:700}.mn-lin{display:flex;gap:6px;align-items:flex-start;margin-bottom:6px}.mn-lin>.mn-t{flex:1;min-width:0}.mn-lin>.num{min-width:26px;height:26px;margin-top:5px;border-radius:50%;background:#295778;color:#fff;font:800 14px/26px 'Barlow Condensed';text-align:center}.mn-lin.cab .mn-t{background:var(--bg3);font-weight:700}.mn-lin select,.mn-ed select{min-height:36px;font-size:14px}.mn-nof{border:1px solid var(--border2);border-radius:9px;padding:8px;margin-bottom:8px}.mn-ed .mini{border:1px solid var(--border);background:none;color:var(--text);border-radius:14px;padding:5px 13px;min-height:34px;font:600 12.5px Inter;cursor:pointer;margin:2px 4px 2px 0}.mn-ed img{max-width:100%;max-height:340px;display:block;margin:0 auto 8px}
.mn-pe{position:absolute;left:0;right:0;bottom:0;background:var(--sup);border-top:1px solid var(--border);padding:10px 18px;display:flex;gap:10px;align-items:center;flex-wrap:wrap}.mn-pe .st{flex:1;min-width:150px;font-size:13px;color:var(--text3)}.mn-rev{display:flex;gap:14px;align-items:flex-start;border-bottom:1px solid var(--border2);padding:14px 0;flex-wrap:wrap}.mn-rev .nn{font:800 26px/1 'Barlow Condensed';color:#23824c;min-width:44px}.mn-rev .dd{flex:1;min-width:200px}.mn-rev .dd b{display:block}.mn-rev .dd span{font-size:13px;color:var(--text3)}
#mn-m{position:fixed;inset:0;z-index:70;background:rgba(15,30,40,.6);display:none;align-items:flex-start;justify-content:center;overflow:auto;padding:30px 12px}#mn-m.on{display:flex}.mn-cx{background:var(--sup);color:var(--text);border-radius:14px;width:min(640px,100%);padding:22px 24px}.mn-cx h4{font:800 24px/1.1 'Barlow Condensed';text-transform:uppercase;margin:0 0 10px}.mn-cx label{display:block;font-weight:700;font-size:13px;margin:14px 0 5px}.mn-cx input[type=text],.mn-cx textarea,.mn-cx select{width:100%;border:1.5px solid var(--border);border-radius:8px;padding:10px 12px;font:16px Inter;min-height:44px;background:var(--sup2);color:var(--text)}.mn-cx textarea{min-height:90px}.mn-cx .ac{display:flex;gap:10px;justify-content:flex-end;margin-top:20px;flex-wrap:wrap}.mn-cx .er{color:var(--verm);font-weight:600;font-size:14px;min-height:20px;margin-top:8px}.mn-op{display:flex;gap:6px;flex-wrap:wrap;max-height:190px;overflow:auto;margin-top:8px}.mn-op label{display:inline-flex;gap:7px;align-items:center;margin:0;font-weight:500;border:1px solid var(--border);border-radius:16px;padding:7px 12px;cursor:pointer}.mn-op input{width:18px;height:18px}.mn-pw{border:1px solid var(--border2);border-radius:10px;padding:13px 15px;margin-top:10px}.mn-pw b,.mn-pw span{display:block}.mn-pw span{font-size:14px;color:var(--text3);margin:3px 0 0}.mn-pw .mn-bt{margin-top:10px}.mn-lc{display:flex;gap:10px;align-items:center;border-bottom:1px solid var(--border2);padding:11px 0;flex-wrap:wrap}.mn-lc div{flex:1;min-width:180px}.mn-lc small{display:block;color:var(--text3);font-size:13px}
html[data-tema="escuro"] .mn-doc h1,html[data-tema="escuro"] .mn-doc h2,html[data-tema="escuro"] .mn-doc h3{color:var(--teal)}html[data-tema="escuro"] .mn-doc a{color:#8fd3ee}html[data-tema="escuro"] .mn-doc h2 .n,html[data-tema="escuro"] .mn-rev .nn{color:#5fd38a}html[data-tema="escuro"] .mn-cx .er{color:#f3a29a}
@media(max-width:680px){#mn .tabs-outer{padding:8px}#mn-cs{flex-wrap:nowrap;justify-content:flex-start;width:max-content}#mn-cs .tab{flex:none}#mn-abas button{flex:1 1 auto;padding:10px 12px}.mn-ctl button,.mn-lin>button{min-width:44px;height:44px}.mn-ed{padding-top:46px}.mn-ed .mini,.mn-mais>button,.mn-lin select,.mn-ed select{min-height:44px}.mn-lin select,.mn-ed select{font-size:16px}.mn-top .mn-bt{flex:1 1 auto}.mn-folha{padding:16px 14px 30px}.mn-corpo{padding:12px 8px 130px}.mn-doc .fl{grid-template-columns:1fr;gap:8px}.mn-doc .fw:not(:last-child) .fl:after{left:48%}.mn-top{padding:10px 12px}.mn-t{font-size:16px}.mn-lin.cel{flex-wrap:wrap}.mn-lin.cel>.mn-t{flex:1 1 40%}}`;

function modal(h){ let m=$("#mn-m"); if(!m){ m=document.createElement("div"); m.id="mn-m"; document.body.appendChild(m); } m.innerHTML=`<div class="mn-cx" role="dialog" aria-modal="true">${h}</div>`; m.classList.add("on"); const f=$("input,textarea,select,button",m); if(f) f.focus(); return m; }
const fechaModal=()=>{ const m=$("#mn-m"); if(m){ m.classList.remove("on"); m.innerHTML=""; } };
function pergunta(tit,txt,sim,cor){ return new Promise(ok=>{ const m=modal(`<h4>${E(tit)}</h4><p>${E(txt)}</p><div class="ac"><button class="mn-bt cl" data-x="0">Cancelar</button><button class="mn-bt ${cor||""}" data-x="1">${E(sim)}</button></div>`); m.onclick=ev=>{ const b=ev.target.closest("[data-x]"); if(!b) return; fechaModal(); ok(b.dataset.x==="1"); }; }); }

/* ---------- lista ---------- */
async function carrega(){ const r=await api("lista"); if(r.ok){ L=r; pintaLista(); } else if(!L) raiz.innerHTML=`<div class="vazio">${E(frase(r))} <button class="mn-bt cl" data-a="recarrega">Tentar de novo</button></div>`; return r.ok; }
function pintaLista(){
  const q=N(BUSCA), ms=L.manuais.filter(m=>!q||N(m.titulo+" "+m.sub).includes(q)), cs=L.categorias.filter(c=>L.manuais.some(m=>m.cat===c.id)||L.cuida), pode=L.categorias.some(c=>c.cria);
  if(!$("#mn-busca",raiz)) raiz.innerHTML=`<div class="tabs-outer"><div class="tabs" id="mn-cs" role="group" aria-label="Categorias"></div></div><div class="mn-barra"><input class="busca" id="mn-busca" type="search" placeholder="Procurar um manual" aria-label="Procurar um manual"><span id="mn-acoes" style="display:contents"></span></div><div id="mn-l"></div>`;
  $("#mn-acoes",raiz).innerHTML=(pode?`<button class="mn-bt" data-a="novo">+ Novo manual</button>`:"")+`<button class="mn-bt az" data-a="kit">Kit para criar manuais</button>`+(L.cuida?`<button class="mn-bt az" data-a="cats">Categorias e acessos</button>`:"");
  const aba=(id,nome,n)=>`<button class="tab ${CATSEL===id?"on":""}" data-c="${id}" aria-pressed="${CATSEL===id}">${nome}<span class="qt">${n}</span></button>`;
  $("#mn-cs",raiz).innerHTML=aba(0,"Todos",L.manuais.length)+cs.map(c=>aba(c.id,(c.reservada?"🔒 ":"")+E(c.nome),L.manuais.filter(m=>m.cat===c.id).length)).join("");
  $("#mn-l",raiz).innerHTML=cs.filter(c=>!CATSEL||c.id===CATSEL).map(c=>{ const x=ms.filter(m=>m.cat===c.id); return x.length?`<div class="gtit">${E(c.nome)} <span class="n">${x.length}</span></div><div class="pgrid">${x.map(m=>`<button class="mn-card ${m.arquivado?"arq":""}" data-m="${m.id}"><b>${E(m.titulo)}</b><span>${E(m.sub)}</span><div class="ro2"><i>Revisão ${m.revisao}</i><i>${dia(m.em)}</i>${m.proprio?`<i>🔒 acesso próprio</i>`:""}${m.rascunho?`<i class="am">${m.rascunho.meu?"Seu rascunho":"Em edição por "+E(m.rascunho.quem)}</i>`:""}${m.arquivado?`<i>Arquivado</i>`:""}</div></button>`).join("")}</div>`:""; }).join("")||`<div class="vazio">Nenhum manual ${BUSCA?"com esse nome":"aqui ainda"}.</div>`;
}

/* ---------- leitura ---------- */
function painel(){ let p=$("#mn-p"); if(!p){ p=document.createElement("div"); p.id="mn-p"; p.setAttribute("role","dialog"); document.body.appendChild(p); p.addEventListener("click",cliquePainel); ligaEditor(p); } return p; }
async function abre(id,numero){
  const p=painel(); if(!p.classList.contains("on")){ p.innerHTML=`<div class="mn-top"><div class="tt"><b>Abrindo…</b></div><button class="mn-bt cl" data-a="fecha">Fechar</button></div>`; p.classList.add("on"); }
  const r=await api("abrir",numero===undefined?{id}:{id,numero}); if(!r.ok){ avisa(frase(r)); fecha(true); return; }
  ABRE=r; ED=null; history.replaceState(null,"","#m"+id); pintaLeitura("doc");
}
function pintaLeitura(aba){
  const m=ABRE, p=painel(), velha=m.numero!==m.revisao, C=contas(m.corpo), rv=m.revisoes[m.revisoes.length-1];
  const caps=m.corpo.filter(b=>b.t==="cap");
  p.innerHTML=`<div class="mn-top"><div class="tt"><b>${E(m.titulo)}</b><span>${E(cat(m.cat).nome)} · Revisão ${m.numero}${velha?" (antiga)":""} · ${dia(m.em)}</span></div>
    ${m.edita&&!velha?`<button class="mn-bt" data-a="edita">${m.rascunho?(m.rascunho.meu?"Continuar meu rascunho":"Editar"):"Editar"}</button><button class="mn-bt cl" data-a="word">Editar no Word</button>`:""}<button class="mn-bt cl" data-a="pdf">Baixar PDF</button>${L&&L.cuida?`<button class="mn-bt cl" data-a="ajusta">Quem vê</button>`:""}<button class="mn-bt cl" data-a="fecha">Fechar</button></div>
    <div class="mn-abas2"><button data-ab="doc" class="${aba==="doc"?"on":""}">Manual</button><button data-ab="rev" class="${aba==="rev"?"on":""}">Revisões (${m.revisoes.length})</button></div>
    <div class="mn-corpo">${velha?`<div class="mn-aviso"><span>Você está vendo a revisão ${m.numero}. A que está valendo é a <b>${m.revisao}</b>.</span><button class="mn-bt az" data-a="atual">Ver a atual</button>${m.edita?`<button class="mn-bt" data-a="volta">Voltar a esta</button>`:""}</div>`:""}
    ${!velha&&m.rascunho&&!m.rascunho.meu?`<div class="mn-aviso"><span>${E(m.rascunho.quem)} está editando este manual desde ${hora(m.rascunho.em)}. Aqui aparece a revisão que está valendo.</span></div>`:""}
    <div class="mn-folha">${aba==="rev"?`<div class="mn-doc"><h1>Revisões</h1></div>${m.revisoes.slice().reverse().map(r=>`<div class="mn-rev"><div class="nn">${r.n}</div><div class="dd"><b>${E(r.mudou)}</b><span>${dia(r.em)} · ${E(r.quem)}${r.n===m.revisao?" · está valendo":""}</span></div><button class="mn-bt cl" data-ver="${r.n}">Ver</button></div>`).join("")}`:
    `<div class="mn-doc"><h1>${fmt(m.titulo)}</h1><p class="fr">${fmt(m.sub)}</p><details class="mn-sum" ${innerWidth>680?"open":""}><summary>Sumário</summary>${caps.map((c,i)=>`<a href="#mc${i+1}" data-ir="mc${i+1}">${i+1}. ${fmt(c.x)}</a>`).join("")}</details>${m.corpo.map((b,i)=>bloco(b,{n:C[i].n,ini:C[i].ini,img:m.imagens})).join("")}</div>`}</div></div>`;
}
async function fecha(ja){ if(!ja&&ED&&!(await guardaJa())){ if(!(await pergunta("Sair sem guardar?","A última mudança ainda não foi guardada no rascunho.","Sair assim","vm"))) return; }
  ED=null; ABRE=null; $("#mn-p").classList.remove("on"); $("#mn-p").innerHTML=""; history.replaceState(null,"",location.pathname); carrega(); }

/* ---------- edição ---------- */
const NOVO={ p:()=>({t:"p",x:""}), sub:()=>({t:"sub",x:""}), passos:()=>({t:"passos",i:[""]}), lista:()=>({t:"lista",i:[""]}), img:null, cx:()=>({t:"cx",k:"in",x:"",d:""}), tab:()=>({t:"tab",c:[["",""],["",""]]}), cap:()=>({t:"cap",x:""}), fluxo:()=>({t:"fluxo",l:[{k:"inicio",x:"",d:"",q:""},{k:"passo",x:"",d:"",q:""},{k:"fim",x:"",d:"",q:""}]}), ficha:()=>({t:"ficha",c:[["",""]]}), faq:()=>({t:"faq",c:[["",""]]}), etapas:()=>({t:"etapas",c:[["",""],["",""],["",""]]}), int:()=>({t:"int",x:""}), tela:()=>({t:"tela",x:"",abas:[],c:[["",""]]}) };
const ROT={ cap:"Capítulo",sub:"Subtítulo",int:"Frase de abertura",p:"Texto",passos:"Passo a passo",lista:"Lista",cx:"Quadro de aviso",tab:"Tabela",ficha:"Ficha",etapas:"Etapas em cartões",fluxo:"Desenho do caminho",tela:"Desenho de tela",faq:"Perguntas e respostas",img:"Imagem" };
async function edita(){
  const m=ABRE; let r=m.rascunho;
  if(r&&!r.meu){ if(!(await pergunta(`${r.quem} está editando`,`O rascunho dessa pessoa é de ${hora(r.em)}. Se você continuar, assume o rascunho e ela não consegue mais guardar por cima.`,"Assumir o rascunho"))) return; }
  ED={id:m.id,versao:r?r.versao:0,base:r?r.base:m.revisao,titulo:r?r.titulo:m.titulo,sub:r?r.sub:m.sub,corpo:copia(r?r.corpo:m.corpo),img:Object.assign({},m.imagens),assumir:!!(r&&!r.meu),sujo:false,estado:r?"Rascunho guardado em "+hora(r.em):"Nada mudou ainda"};
  pintaEditor();
}
const T=(p,v,cl,dica)=>`<div class="mn-t ${cl||""}" contenteditable="true" role="textbox" data-p="${p}" data-dica="${E(dica||"")}">${fmt(v)}</div>`;
function linhasEd(b,i,dicas,op){ op=op||{}; return b.c.map((l,j)=>`<div class="mn-lin cel ${op.cab&&!j?"cab":""}">${l.map((x,k)=>T(`${i}.c.${j}.${k}`,x,k?"":"b",op.cab?(j?"":"Título da coluna"):dicas[k])).join("")}<button data-e="tiraL" data-i="${i}" data-j="${j}" title="Tirar esta linha" aria-label="Tirar esta linha">✕</button></div>`).join("")+`<button class="mini" data-e="maisL" data-i="${i}">+ Linha</button>${op.cab?`<button class="mini" data-e="maisC" data-i="${i}">+ Coluna</button>${b.c[0].length>1?`<button class="mini" data-e="tiraC" data-i="${i}">Tirar a última coluna</button>`:""}`:""}`; }
function blocoEd(b,i,c){ let h="";
  switch(b.t){
    case "cap": h=T(i+".x",b.x,"g","Nome do capítulo"); break; case "sub": h=T(i+".x",b.x,"m","Subtítulo"); break;
    case "int": h=T(i+".x",b.x,"","Uma frase que abre o capítulo"); break; case "p": h=T(i+".x",b.x,"","Escreva aqui"); break;
    case "passos": case "lista": h=b.i.map((x,j)=>`<div class="mn-lin">${b.t==="passos"?`<span class="num">${c.ini+j}</span>`:""}${T(`${i}.i.${j}`,x,"",b.t==="passos"?"O que fazer neste passo":"Item")}<button data-e="tiraI" data-i="${i}" data-j="${j}" title="Tirar" aria-label="Tirar">✕</button></div>`).join("")+`<button class="mini" data-e="maisI" data-i="${i}">+ ${b.t==="passos"?"Passo":"Item"}</button>${b.t==="passos"?`<button class="mini" data-e="cont" data-i="${i}">${b.c?"Começar do 1":"Continuar a numeração anterior"}</button>`:""}`; break;
    case "cx": h=`<select data-s="${i}.k" aria-label="Tipo do quadro"><option value="ok" ${b.k==="ok"?"selected":""}>Dica (verde)</option><option value="at" ${b.k==="at"?"selected":""}>Cuidado (amarelo)</option><option value="in" ${b.k==="in"?"selected":""}>Informação (azul)</option></select>`+T(i+".x",b.x,"b","Título do quadro")+T(i+".d",b.d,"","Texto do quadro"); break;
    case "tab": h=linhasEd(b,i,[],{cab:1}); break; case "ficha": h=linhasEd(b,i,["O que é","Resposta"]); break; case "etapas": h=linhasEd(b,i,["Nome da etapa","O que acontece"]); break; case "faq": h=linhasEd(b,i,["Pergunta","Resposta"]); break;
    case "tela": h=T(i+".x",b.x,"b","Nome da tela")+T(i+".abas",b.abas.join("; "),"","Abas, separadas por ponto e vírgula")+linhasEd(b,i,["Parte da tela","O que aparece nela"]); break;
    case "fluxo": h=b.l.map((l,j)=>`<div class="mn-nof"><div class="mn-lin"><select data-s="${i}.l.${j}.k" aria-label="Tipo"><option value="inicio" ${l.k==="inicio"?"selected":""}>Começo</option><option value="passo" ${l.k==="passo"?"selected":""}>Passo</option><option value="decisao" ${l.k==="decisao"?"selected":""}>Pergunta</option><option value="fim" ${l.k==="fim"?"selected":""}>Fim</option></select><span style="flex:1"></span><button data-e="sobeN" data-i="${i}" data-j="${j}" title="Subir" aria-label="Subir">↑</button><button data-e="desceN" data-i="${i}" data-j="${j}" title="Descer" aria-label="Descer">↓</button><button data-e="tiraN" data-i="${i}" data-j="${j}" title="Tirar" aria-label="Tirar">✕</button></div>${T(`${i}.l.${j}.x`,l.x,"b",l.k==="decisao"?"A pergunta":"O que acontece")}${l.k==="decisao"?T(`${i}.l.${j}.s`,l.s,"","Resposta que segue em frente (ex.: Sim)")+T(`${i}.l.${j}.r`,l.r,"","A outra resposta (ex.: Não)")+T(`${i}.l.${j}.v`,l.v,"","O que acontece nesse caso"):T(`${i}.l.${j}.d`,l.d,"","Detalhe curto (se precisar)")+T(`${i}.l.${j}.q`,l.q,"","Quem faz (se precisar)")}</div>`).join("")+`<button class="mini" data-e="maisN" data-i="${i}">+ Passo</button><button class="mini" data-e="maisD" data-i="${i}">+ Pergunta</button>`; break;
    case "img": h=(ED.img[b.a]?`<img src="${E(ED.img[b.a])}" alt="">`:`<div class="semimg">A imagem não chegou. Escolha de novo.</div>`)+T(i+".x",b.x,"","Legenda da imagem")+`<button class="mini" data-e="trocaImg" data-i="${i}">Trocar a imagem</button>`; break;
  }
  return `<div class="mn-ed" data-b="${i}"><div class="mn-ctl"><em>${ROT[b.t]}</em><button data-e="sobe" data-i="${i}" title="Subir" aria-label="Subir">↑</button><button data-e="desce" data-i="${i}" title="Descer" aria-label="Descer">↓</button><button data-e="tira" data-i="${i}" title="Tirar" aria-label="Tirar">🗑</button></div>${h}</div>`; }
const mais=i=>`<div class="mn-mais" data-m="${i}"><button data-e="menu" data-i="${i}">+ Adicionar aqui</button></div>`;
function miolo(){ const C=contas(ED.corpo); return mais(0)+ED.corpo.map((b,i)=>blocoEd(b,i,C[i])+mais(i+1)).join(""); }
function pintaEditor(foco){
  const p=painel(), y=$(".mn-corpo",p)?$(".mn-corpo",p).scrollTop:0, ja=!!$("#mn-miolo",p);
  if(!ja) p.innerHTML=`<div class="mn-top"><div class="tt"><b>Editando: ${E(ABRE.titulo)}</b><span>Vai virar a revisão ${ABRE.revisao+1}. Os outros continuam vendo a revisão ${ABRE.revisao}.</span></div><button class="mn-bt cl" data-a="word">Editar no Word</button><button class="mn-bt cl" data-a="sai">Sair da edição</button></div>
    <div class="mn-corpo"><div class="mn-folha"><div class="mn-doc"><label style="font-weight:700;font-size:13px">Título</label>${T("titulo",ED.titulo,"g","Título do manual")}<label style="font-weight:700;font-size:13px;display:block;margin-top:10px">Para que serve</label>${T("sub",ED.sub,"","Uma frase")}</div><div id="mn-miolo" style="margin-top:16px"></div></div></div>
    <div class="mn-pe"><span class="st" id="mn-st" role="status"></span><button class="mn-bt cl" data-a="negrito" title="Selecione o texto e toque aqui (Ctrl+B)">Negrito</button><button class="mn-bt cl" data-a="descarta">Descartar rascunho</button><button class="mn-bt" data-a="revisa">Salvar nova revisão</button></div>`;
  $("#mn-miolo",p).innerHTML=miolo(); $("#mn-st",p).textContent=ED.estado; $(".mn-corpo",p).scrollTop=y;
  if(foco){ const e=$(`[data-p="${foco}"]`,p); if(e){ e.focus(); const s=getSelection(), g=document.createRange(); g.selectNodeContents(e); g.collapse(false); s.removeAllRanges(); s.addRange(g); } }
}
function poeEm(cam,v){ const c=cam.split("."); if(c.length===1){ ED[c[0]]=semMarca(v).replace(/\s+/g," ").trim(); return; } let o=ED.corpo[+c[0]]; if(c[1]==="abas"){ o.abas=v.split(";").map(s=>s.trim()).filter(Boolean); return; } for(let k=1;k<c.length-1;k++) o=o[c[k]]; o[c[c.length-1]]=v; }
const diz=t=>{ if(!ED) return; ED.estado=t; const e=$("#mn-st"); if(e) e.textContent=t; };
function mudou(){ if(!ED) return; ED.sujo=true; diz("Guardando o rascunho…"); clearTimeout(ED.rel); ED.rel=setTimeout(guardaJa,1300); }
/* um envio por vez; o que mudou durante o envio vai no próximo */
async function guardaJa(){
  if(!ED) return true; clearTimeout(ED.rel); if(ED.indo) await ED.indo; if(!ED||!ED.sujo) return true; const e=ED;
  e.indo=(async()=>{ e.sujo=false; const r=await api("rascunho",{id:e.id,versao:e.versao,titulo:e.titulo,sub:e.sub,corpo:e.corpo,assumir:e.assumir});
    if(r.ok){ e.versao=r.versao; e.base=r.base; e.assumir=false; if(ED===e&&!e.sujo) diz("Rascunho guardado às "+new Date().toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"})); return true; }
    e.sujo=true; if(ED===e){ diz("Não guardou: "+(r.erro==="OUTRA_PESSOA"?(r.mesma?"este rascunho foi guardado em outra janela sua.":r.quem+" assumiu o rascunho."):frase(r))); if(r.erro==="REDE"||r.erro==="GRAVACAO_PARCIAL") e.rel=setTimeout(guardaJa,8000); } return false; })();
  const ok=await e.indo; e.indo=null; return ok;
}
function pegaImagem(){ return new Promise(ok=>{ const i=document.createElement("input"); i.type="file"; i.accept="image/png,image/jpeg,image/webp"; i.onchange=()=>ok(i.files[0]||null); i.oncancel=()=>ok(null); i.click(); }); }
async function sobeImagem(id,blob,a){
  const r=await api("imagem",Object.assign({id,tipo:blob.type,tamanho:blob.size},a?{a}:{})); if(!r.ok) return r;
  try{ const u=await fetch(r.envio,{method:"PUT",headers:{"Content-Type":blob.type},body:blob}); return u.ok?{ok:true,a:r.id}:{ok:false,erro:"REDE"}; }catch(e){ return {ok:false,erro:"REDE"}; }
}
async function poeImagem(i,troca,arq){ arq=arq||await pegaImagem(); if(!arq||!ED) return; diz("Enviando a imagem…"); const r=await sobeImagem(ED.id,arq); if(!ED) return; if(!r.ok){ diz(frase(r)); avisa(frase(r)); return; }
  ED.img[r.a]=URL.createObjectURL(arq); if(troca) ED.corpo[i].a=r.a; else ED.corpo.splice(i,0,{t:"img",a:r.a,x:""}); mudou(); pintaEditor(); }
function acaoEd(b){
  const e=b.dataset.e, i=+b.dataset.i, j=+b.dataset.j, c=ED.corpo, k=c[i]; let foco="";
  const troca=(l,a,z)=>{ if(z<0||z>=l.length) return; [l[a],l[z]]=[l[z],l[a]]; };
  if(e==="menu"){ const d=b.parentNode; d.classList.add("ab"); d.innerHTML=Object.keys(NOVO).map(t=>`<button data-e="poe" data-t="${t}" data-i="${i}">${ROT[t]}</button>`).join("")+`<button data-e="nada">Cancelar</button>`; return; }
  if(e==="nada"){ pintaEditor(); return; }
  if(e==="poe"){ const t=b.dataset.t; if(t==="img"){ poeImagem(i); return; } const n=NOVO[t](); c.splice(i,0,n); foco=i+(n.x!==undefined?".x":n.i?".i.0":n.c?".c.0.0":".l.0.x"); }
  if(e==="trocaImg"){ poeImagem(i,true); return; }
  if(e==="sobe") troca(c,i,i-1); if(e==="desce") troca(c,i,i+1); if(e==="tira"){ if(c.length===1){ avisa("O manual precisa ter ao menos um item."); return; } c.splice(i,1); }
  if(e==="maisI"){ k.i.push(""); foco=`${i}.i.${k.i.length-1}`; } if(e==="tiraI"){ k.i.splice(j,1); if(!k.i.length) c.splice(i,1); } if(e==="cont"){ if(k.c) delete k.c; else k.c=true; }
  if(e==="maisL"){ k.c.push(k.c.length?k.c[0].map(()=>""):["",""]); foco=`${i}.c.${k.c.length-1}.0`; } if(e==="tiraL"){ k.c.splice(j,1); if(!k.c.length) c.splice(i,1); } if(e==="maisC") k.c.forEach(l=>l.push("")); if(e==="tiraC") k.c.forEach(l=>l.pop());
  if(e==="maisN"||e==="maisD"){ const n=e==="maisD"?{k:"decisao",x:"",s:"Sim",r:"Não",v:""}:{k:"passo",x:"",d:"",q:""}, z=k.l.length&&k.l[k.l.length-1].k==="fim"?k.l.length-1:k.l.length; k.l.splice(z,0,n); foco=`${i}.l.${z}.x`; } if(e==="tiraN"){ k.l.splice(j,1); if(!k.l.length) c.splice(i,1); } if(e==="sobeN") troca(k.l,j,j-1); if(e==="desceN") troca(k.l,j,j+1);
  if(!c.length) c.push(NOVO.p()); mudou(); pintaEditor(foco);
}
function ligaEditor(p){
  p.addEventListener("input",ev=>{ const t=ev.target.closest("[data-p]"); if(t&&ED){ poeEm(t.dataset.p,doEditavel(t)); mudou(); } });
  p.addEventListener("change",ev=>{ const s=ev.target.closest("[data-s]"); if(s&&ED){ const c=s.dataset.s.split("."); poeEm(s.dataset.s,s.value); if(c[1]==="l"){ const n=ED.corpo[+c[0]].l[+c[2]]; if(n.k==="decisao"){ n.s=n.s||"Sim"; n.r=n.r||"Não"; n.v=n.v||n.d||""; } else { n.d=n.d||n.v||""; n.q=n.q||""; } } mudou(); pintaEditor(); } });
  p.addEventListener("paste",ev=>{ const t=ev.target.closest("[data-p]"); if(!t||!ED) return; ev.preventDefault(); const f=[...(ev.clipboardData.files||[])].find(x=>/^image\//.test(x.type)); if(f&&/^\d/.test(t.dataset.p)){ poeImagem(+t.dataset.p.split(".")[0]+1,false,f); return; } document.execCommand("insertText",false,ev.clipboardData.getData("text/plain").replace(/\s*\n\s*/g," ")); });
  p.addEventListener("mousedown",ev=>{ if(ev.target.closest('[data-a="negrito"]')) ev.preventDefault(); });
  p.addEventListener("drop",ev=>{ if(ev.target.closest("[data-p]")) ev.preventDefault(); });
  p.addEventListener("keydown",ev=>{ const t=ev.target.closest("[data-p]"); if(!t||!ED) return; const c=t.dataset.p.split("."), l=c[1]==="i"?ED.corpo[+c[0]]:null;
    if(ev.key==="Enter"){ ev.preventDefault(); if(l){ l.i.splice(+c[2]+1,0,""); mudou(); pintaEditor(`${c[0]}.i.${+c[2]+1}`); } else if(c[1]==="x"&&/^(p|sub|int|cap)$/.test(ED.corpo[+c[0]].t)){ ED.corpo.splice(+c[0]+1,0,NOVO.p()); mudou(); pintaEditor(`${+c[0]+1}.x`); } }
    if(ev.key==="Backspace"&&!t.textContent&&l&&l.i.length>1){ ev.preventDefault(); l.i.splice(+c[2],1); mudou(); pintaEditor(`${c[0]}.i.${Math.max(0,+c[2]-1)}`); } });
}
/* o que ficou em branco sai antes de virar revisão */
function semVazios(c){ const v=s=>String(s||"").trim(); return c.map(b=>{ b=copia(b); if(b.i) b.i=b.i.filter(v); if(b.c&&b.t!=="passos") b.c=b.c.filter(l=>l.some(v)); if(b.l) b.l=b.l.filter(n=>v(n.x)); return b; }).filter(b=>b.t==="img"||(b.i?b.i.length:b.l?b.l.length:b.t==="tela"?v(b.x):b.t==="cx"?v(b.x)||v(b.d):Array.isArray(b.c)?b.c.length:v(b.x))); }
async function revisa(){
  const limpo=semVazios(ED.corpo); if(!limpo.length){ avisa("O manual está vazio."); return; } if(JSON.stringify(limpo)!==JSON.stringify(ED.corpo)){ ED.corpo=limpo; ED.sujo=true; pintaEditor(); }
  if(!(await guardaJa())) return; if(!ED.versao){ avisa("Nada mudou ainda."); return; }
  const m=modal(`<h4>Salvar a revisão ${ABRE.revisao+1}</h4><label for="mn-q">O que mudou?</label><textarea id="mn-q" maxlength="500" placeholder="Ex.: o prazo do passo 3 passou para 5 dias"></textarea><p style="font-size:14px">Todos que podem ver este manual passam a ver esta revisão. A ${ABRE.revisao} continua guardada na aba Revisões.</p><div class="er" id="mn-er" role="alert"></div><div class="ac"><button class="mn-bt cl" data-x="0">Continuar editando</button><button class="mn-bt" data-x="1">Salvar revisão</button></div>`);
  m.onclick=async ev=>{ const b=ev.target.closest("[data-x]"); if(!b) return; if(b.dataset.x==="0"){ fechaModal(); return; } const q=$("#mn-q").value.trim(); if(q.length<3){ $("#mn-er").textContent=ERROS.DIGA_O_QUE_MUDOU; return; }
    b.disabled=true; const r=await api("revisar",{id:ED.id,versao:ED.versao,mudou:q}); if(!r.ok){ b.disabled=false; $("#mn-er").textContent=r.erro==="OUTRA_PESSOA"&&!r.mesma?r.quem+" assumiu este rascunho.":frase(r); return; }
    fechaModal(); const id=ED.id; ED=null; avisa("Revisão "+r.revisao+" salva."); await abre(id); carrega(); };
}
async function volta(){
  const v=ABRE; if(!(await pergunta(`Voltar à revisão ${v.numero}?`,`O texto da revisão ${v.numero} vira a revisão ${v.revisao+1}. Nenhuma revisão é apagada.${v.rascunho?" O rascunho que está aberto neste manual será trocado.":""}`,"Voltar a esta"))) return;
  const r=await api("rascunho",{id:v.id,versao:v.rascunho?v.rascunho.versao:0,titulo:v.titulo,sub:v.sub,corpo:v.corpo,assumir:true}); if(!r.ok){ avisa(frase(r)); return; }
  const z=r.base!==v.revisao?{ok:false,erro:"REVISAO_MUDOU"}:await api("revisar",{id:v.id,versao:r.versao,mudou:`Voltou ao texto da revisão ${v.numero}`}); avisa(z.ok?"Revisão "+z.revisao+" salva.":frase(z)); await abre(v.id); carrega();
}

/* ---------- novo manual e Word ---------- */
const pegaWord=()=>new Promise(ok=>{ const i=document.createElement("input"); i.type="file"; i.accept=".docx"; i.onchange=()=>ok(i.files[0]||null); i.oncancel=()=>ok(null); i.click(); });
async function leWord(arq){ try{ return await lerWord(arq); }catch(e){ avisa(e.message==="SEM_CAPITULO"?"Este Word não tem capítulos do modelo da Morais (estilo Título 1).":"Não consegui ler este arquivo. Envie um Word (.docx)."); return null; } }
async function mandaImagens(id,ims){ let ruins=0; for(const x of ims){ const r=await sobeImagem(id,x.blob,x.a); if(!r.ok) ruins++; } return ruins; }
function novo(){
  const cs=L.categorias.filter(c=>c.cria); let w=null;
  const m=modal(`<h4>Novo manual</h4><p>Envie o Word feito no modelo da Morais ou comece em branco. Ele entra como revisão 0.</p><button class="mn-bt az" data-x="w">Escolher o Word</button> <button class="mn-bt cl" data-x="k">Não tenho o Word: ver o kit</button> <span id="mn-wn"></span><label for="mn-nt">Título</label><input type="text" id="mn-nt" maxlength="120"><label for="mn-ns">Para que serve</label><input type="text" id="mn-ns" maxlength="400"><label for="mn-nc">Categoria</label><select id="mn-nc">${cs.map(c=>`<option value="${c.id}" ${c.id===CATSEL?"selected":""}>${E(c.nome)}</option>`).join("")}</select><div class="er" id="mn-er" role="alert"></div><div class="ac"><button class="mn-bt cl" data-x="0">Cancelar</button><button class="mn-bt" data-x="1">Criar a revisão 0</button></div>`);
  m.onclick=async ev=>{ const b=ev.target.closest("[data-x]"); if(!b) return; const x=b.dataset.x;
    if(x==="0"){ fechaModal(); return; }
    if(x==="k"){ janelaKit(); return; }
    if(x==="w"){ const a=await pegaWord(); if(!a) return; const r=await leWord(a); if(!r) return; w=r; $("#mn-wn").textContent=`${a.name}: ${r.corpo.filter(c=>c.t==="cap").length} capítulos, ${r.imagens.length} imagens`; $("#mn-nt").value=r.titulo; $("#mn-ns").value=r.sub; return; }
    const titulo=$("#mn-nt").value.trim(); if(titulo.length<2){ $("#mn-er").textContent=ERROS.INFORME_O_TITULO; return; } b.disabled=true;
    const r=await api("criar",{cat:+$("#mn-nc").value,titulo,sub:$("#mn-ns").value,corpo:w?w.corpo:[{t:"cap",x:"Para que serve"},{t:"p",x:""},{t:"cap",x:"Passo a passo"},{t:"passos",i:[""]},{t:"cap",x:"Quem procurar"},{t:"p",x:""}]});
    if(!r.ok){ b.disabled=false; $("#mn-er").textContent=frase(r); return; }
    if(w&&w.imagens.length){ $("#mn-er").textContent="Enviando as imagens…"; const n=await mandaImagens(r.id,w.imagens); if(n) avisa(n+" imagem(ns) não subiram. Abra Editar e escolha de novo."); }
    fechaModal(); await carrega(); await abre(r.id); if(!w) edita(); };
}
/* kit-manuais.zip = a pasta "Kit para criar manuais" (leia primeiro, prompt para a IA e modelo do Word). Trocou o kit? Subir o zip novo e aumentar o v= */
const GUIA_KIT=35;   // manual "Criar o manual do seu setor"
function janelaKit(){
  const pode=L.categorias.some(c=>c.cria), guia=L.manuais.some(m=>m.id===GUIA_KIT);
  const m=modal(`<h4>Kit para criar manuais</h4><p>Com ele, a inteligência artificial escreve o manual no padrão da Morais. Serve no Claude, no ChatGPT ou em outra que crie arquivo do Word.</p><div class="mn-pw"><b>1. Baixe o kit</b><span>São três arquivos: Leia primeiro, Prompt para a IA e Modelo do Word. Vêm juntos, compactados: no Windows, clique com o botão direito e escolha Extrair Tudo.</span><button class="mn-bt" data-x="b">Baixar o kit</button></div><div class="mn-pw"><b>2. Converse com a IA</b><span>Anexe os arquivos 2 e 3 e conte como o trabalho é feito. Se preferir, faça a tarefa e mande um print de cada passo. Não envie senha nem dado de cliente.</span></div><div class="mn-pw"><b>3. Traga o manual para cá</b><span>${pode?"Leia o Word que a IA montou. Depois, em + Novo manual, toque em Escolher o Word.":"Leia o Word que a IA montou e envie ao Felipe, que coloca aqui."}</span></div><div class="er" id="mn-er" role="alert"></div><div class="ac">${guia?`<button class="mn-bt cl" data-x="g">Ver o passo a passo</button>`:""}<button class="mn-bt cl" data-x="0">Fechar</button></div>`);
  m.onclick=async ev=>{ const b=ev.target.closest("[data-x]"); if(!b) return; const x=b.dataset.x; if(x==="0"){ fechaModal(); return; } if(x==="g"){ fechaModal(); abre(GUIA_KIT); return; }
    b.disabled=true; b.textContent="Baixando…"; let e=""; try{ const q=await fetch(location.href.replace(/[^/]*$/,"")+"kit-manuais.zip?v=1"); if(!q.ok) throw new Error("KIT"); const a=document.createElement("a"); a.href=URL.createObjectURL(await q.blob()); a.download="Kit para criar manuais.zip"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),60000); }catch(_){ e="Não consegui baixar o kit. Confira a internet e tente de novo."; }
    b.disabled=false; b.textContent="Baixar o kit"; const r=$("#mn-er"); if(r) r.textContent=e; };
}
function janelaWord(){
  const m=modal(`<h4>Editar no Word</h4><div class="mn-pw"><b>1. Baixe o Word deste manual</b><span>Já vem com o texto, as tabelas e as imagens, no modelo da Morais.</span><button class="mn-bt az" data-x="b">Baixar o Word</button></div><div class="mn-pw"><b>2. Edite e salve no Word</b><span>Se aparecer uma faixa amarela, toque em Habilitar Edição. Para um capítulo novo, use o estilo Título 1. Imagem nova: cole fora das tabelas.</span></div><div class="mn-pw"><b>3. Suba o arquivo editado</b><span>Ele entra como rascunho. Você confere aqui e só então salva a nova revisão.</span><button class="mn-bt" data-x="s">Subir o Word editado</button></div><div class="er" id="mn-er" role="alert"></div><div class="ac"><button class="mn-bt cl" data-x="0">Fechar</button></div>`);
  m.onclick=async ev=>{ const b=ev.target.closest("[data-x]"); if(!b) return; if(b.dataset.x==="0"){ fechaModal(); return; } if(b.dataset.x==="s"){ sobeWord(); return; }
    b.disabled=true; b.textContent="Preparando…"; const e=await baixaWord(); b.disabled=false; b.textContent="Baixar o Word"; const x=$("#mn-er"); if(x) x.textContent=e; };
}
/* baixa o que está na tela: o rascunho da pessoa, se houver, ou a revisão que vale */
async function baixaWord(){
  try{
    if(ED&&!(await guardaJa())) return "O rascunho ainda não foi guardado. Tente de novo.";
    const m=ABRE, base=location.href.replace(/[^/]*$/,""), r=await api("abrir",{id:m.id}); if(!r.ok) return frase(r);   // links novos das imagens
    if(!window.ManuaisWord) await new Promise((ok,er)=>{ const s=document.createElement("script"); s.src=base+"manuais-word.js?v=1"; s.onload=ok; s.onerror=er; document.head.appendChild(s); });
    const q=await fetch(base+"modelo-manual.zip?v=1"); if(!q.ok) throw new Error("MODELO");
    const x=r.rascunho&&r.rascunho.meu?r.rascunho:r, w=await window.ManuaisWord.gerarWord(Object.assign({},r,{titulo:x.titulo,sub:x.sub,corpo:x.corpo}),cat(r.cat).nome,await q.arrayBuffer());
    if(window.ManuaisWord.gerarWord.faltou) return "Não consegui pegar todas as imagens deste manual. Tente de novo em instantes.";   // sem elas, subir de volta apagaria as imagens
    const a=document.createElement("a"); a.href=URL.createObjectURL(w); a.download=`Manual - ${semMarca(r.titulo).replace(/[\\/:*?"<>|]+/g," ").replace(/\s+/g," ").trim()} - Rev ${r.numero}.docx`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),60000); return "";
  }catch(e){ return "Não consegui montar o Word. Confira a internet e tente de novo."; }
}
const mesmo=(a,b)=>{ const k=o=>JSON.stringify(o,(n,v)=>v&&typeof v==="object"&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([x],[y])=>x<y?-1:1)):typeof v==="string"?v.replace(/[ \t]+/g," ").trim():v); return k(a)===k(b); };
async function sobeWord(){
  const a=await pegaWord(); if(!a||!ABRE) return; const w=await leWord(a); if(!w||!ABRE) return; const av=[], o=w.origem, x=ABRE;
  if(o&&o.id!==x.id){ const n=(L&&L.manuais||[]).find(m=>m.id===o.id); av.push(`Atenção: este Word saiu de outro manual${n?` ("${semMarca(n.titulo)}")`:""}.`); }
  else if(o&&o.rev<x.revisao) av.push(`Este Word saiu da revisão ${o.rev}, e a que vale hoje é a ${x.revisao}. O que mudou depois dela será desfeito.`);
  if(w.perdidas) av.push(`${w.perdidas} imagem(ns) não entram: estão dentro de tabela ou em formato que o portal não aceita. Use PNG ou JPG, fora de tabela.`);
  fechaModal(); if(!ED){ await edita(); if(!ED) return; }
  w.imagens=w.imagens.filter(i=>{ if(!i.orig||!ED.img[i.orig]) return true; w.corpo.forEach(b=>{ if(b.t==="img"&&b.a===i.a) b.a=i.orig; }); return false; });
  if(mesmo([w.titulo,w.sub||ED.sub,w.corpo],[ED.titulo,ED.sub,semVazios(ED.corpo)])){ avisa("Este Word está igual ao que já está aqui. Nada mudou."); return; }
  if(av.length||ED.versao){ if(!(await pergunta("Usar o texto do Word?",av.concat(ED.versao?["O rascunho que está aberto será trocado pelo do Word."]:[]).join(" ")+" A revisão que está valendo não muda até você salvar.","Usar o Word"))) return; if(!ED) return; }
  ED.titulo=w.titulo; ED.sub=w.sub||ED.sub; ED.corpo=w.corpo; w.imagens.forEach(i=>{ ED.img[i.a]=URL.createObjectURL(i.blob); }); ED.sujo=true; $("#mn-miolo").remove(); pintaEditor();
  if(!(await guardaJa())) return; const n=ED?await mandaImagens(ED.id,w.imagens):0; avisa(n?n+" imagem(ns) não subiram. Toque em Trocar a imagem.":"O Word entrou no rascunho. Confira e toque em Salvar nova revisão.");
}

/* ---------- quem vê ---------- */
const QUEM=r=>!r?"Igual à categoria":r.quem==="todos"?"Toda a equipe":r.quem==="adm"?"ADM e MASTER":r.quem==="so_adm"?"Só ADM":"ADM, MASTER, "+(r.acessos||[]).concat(r.logins||[]).join(", ");
async function opcoes(){ if(OPC) return OPC; const r=await api("opcoes"); return r.ok?(OPC=r):{acessos:[],pessoas:[]}; }
function escolhe(id,r,o,herda){ const q=r?r.quem:herda?"":"adm", tem=(l,v)=>(l||[]).some(x=>N(x)===N(v)); return `<select id="${id}" data-q>${herda?`<option value="">Igual à categoria</option>`:""}<option value="todos" ${q==="todos"?"selected":""}>Toda a equipe</option><option value="lista" ${q==="lista"?"selected":""}>Só alguns setores ou pessoas</option><option value="adm" ${q==="adm"?"selected":""}>Só ADM e MASTER</option>${L.soAdm?`<option value="so_adm" ${q==="so_adm"?"selected":""}>Só ADM</option>`:""}</select><div data-l="${id}" ${q==="lista"?"":"hidden"}><div class="mn-op">${o.acessos.map(a=>`<label><input type="checkbox" data-ac value="${E(a)}" ${r&&tem(r.acessos,a)?"checked":""}>${E(a)}</label>`).join("")}</div><div class="mn-op">${o.pessoas.map(p=>`<label><input type="checkbox" data-lo value="${E(p.login)}" ${r&&tem(r.logins,p.login)?"checked":""}>${E(p.nome)}</label>`).join("")}</div></div>`; }
function leEscolha(id){ const q=$("#"+id).value; if(!q) return null; if(q!=="lista") return {quem:q}; const d=$(`[data-l="${id}"]`), v=s=>$$(s,d).filter(x=>x.checked).map(x=>x.value); return {quem:"lista",acessos:v("[data-ac]"),logins:v("[data-lo]")}; }
document.addEventListener("change",ev=>{ if(ev.target.matches&&ev.target.matches("#mn-m [data-q]")) $(`[data-l="${ev.target.id}"]`).hidden=ev.target.value!=="lista"; });
async function ajusta(){
  const o=await opcoes(), m=L.manuais.find(x=>x.id===ABRE.id)||{}; const d=modal(`<h4>Quem vê este manual</h4><label for="mn-ac">Categoria</label><select id="mn-ac">${L.categorias.map(c=>`<option value="${c.id}" ${c.id===ABRE.cat?"selected":""}>${E(c.nome)}: ${E(QUEM(c.ver))}</option>`).join("")}</select><label for="mn-av">Quem vê</label>${escolhe("mn-av",m.ver,o,true)}<label style="display:flex;gap:9px;align-items:center"><input type="checkbox" id="mn-aq" style="width:20px;height:20px" ${m.arquivado?"checked":""}> Arquivar (some para a equipe, sem apagar)</label><div class="er" id="mn-er" role="alert"></div><div class="ac"><button class="mn-bt cl" data-x="0">Cancelar</button><button class="mn-bt" data-x="1">Salvar</button></div>`);
  d.onclick=async ev=>{ const b=ev.target.closest("[data-x]"); if(!b) return; if(b.dataset.x==="0"){ fechaModal(); return; } b.disabled=true; const r=await api("ajustar",{id:ABRE.id,cat:+$("#mn-ac").value,ver:leEscolha("mn-av"),arquivado:$("#mn-aq").checked}); if(!r.ok){ b.disabled=false; $("#mn-er").textContent=frase(r); return; } fechaModal(); avisa("Salvo."); await carrega(); abre(ABRE.id); };
}
async function categorias(){
  const o=await opcoes(), m=modal(`<h4>Categorias e acessos</h4><p>Cada categoria diz quem vê e quem edita os manuais dela. ADM vê tudo.</p>${L.categorias.map(c=>`<div class="mn-lc"><div><b>${E(c.nome)}</b><small>Vê: ${E(QUEM(c.ver))}</small><small>Edita: ${E(QUEM(c.editar))}</small></div><button class="mn-bt cl" data-x="${c.id}">Mudar</button></div>`).join("")}<div class="ac"><button class="mn-bt cl" data-x="f">Fechar</button><button class="mn-bt" data-x="n">+ Nova categoria</button></div>`);
  m.onclick=ev=>{ const b=ev.target.closest("[data-x]"); if(!b) return; if(b.dataset.x==="f"){ fechaModal(); return; } const c=L.categorias.find(x=>x.id===+b.dataset.x)||{nome:"",descricao:"",ordem:100,ver:{quem:"adm"},editar:{quem:"adm"}};
    const d=modal(`<h4>${c.id?"Mudar categoria":"Nova categoria"}</h4><label for="mn-cn">Nome</label><input type="text" id="mn-cn" maxlength="60" value="${E(c.nome)}"><label for="mn-cv">Quem vê</label>${escolhe("mn-cv",c.ver,o)}<label for="mn-ce">Quem edita</label>${escolhe("mn-ce",c.editar,o)}<div class="er" id="mn-er" role="alert"></div><div class="ac">${c.id&&!L.manuais.some(x=>x.cat===c.id)?`<button class="mn-bt vm" data-x="a">Arquivar</button>`:""}<button class="mn-bt cl" data-x="0">Voltar</button><button class="mn-bt" data-x="1">Salvar</button></div>`);
    d.onclick=async e2=>{ const k=e2.target.closest("[data-x]"); if(!k) return; if(k.dataset.x==="0"){ categorias(); return; } k.disabled=true; const r=await api("categoria",{id:c.id||null,nome:$("#mn-cn").value,descricao:c.descricao,ordem:c.ordem,ver:leEscolha("mn-cv"),editar:leEscolha("mn-ce"),arquivada:k.dataset.x==="a"}); if(!r.ok){ k.disabled=false; $("#mn-er").textContent=frase(r); return; } await carrega(); categorias(); }; };
}

async function cliquePainel(ev){
  const e=ev.target.closest("[data-e]"); if(e&&ED){ acaoEd(e); return; }
  const ir=ev.target.closest("[data-ir]"); if(ir){ ev.preventDefault(); const x=document.getElementById(ir.dataset.ir); if(x) x.scrollIntoView({block:"start"}); return; }
  const ab=ev.target.closest("[data-ab]"); if(ab){ pintaLeitura(ab.dataset.ab); return; }
  const v=ev.target.closest("[data-ver]"); if(v){ abre(ABRE.id,+v.dataset.ver); return; }
  const b=ev.target.closest("[data-a]"); if(!b) return; const a=b.dataset.a;
  if(a==="fecha") fecha(); if(a==="edita") edita(); if(a==="pdf") gerarPdf(ABRE,cat(ABRE.cat).nome); if(a==="ajusta") ajusta(); if(a==="atual") abre(ABRE.id); if(a==="volta") volta(); if(a==="revisa") revisa(); if(a==="word") janelaWord(); if(a==="negrito"){ const s=getSelection(); if(s.isCollapsed||!s.anchorNode||!s.anchorNode.parentElement.closest("[data-p]")) avisa("Selecione o texto antes."); else document.execCommand("bold"); }
  if(a==="sai"){ if(!(await guardaJa())&&!(await pergunta("Sair sem guardar?","A última mudança ainda não foi guardada no rascunho.","Sair assim","vm"))) return; const id=ED.id; ED=null; abre(id); }
  if(a==="descarta"){ if(!(await pergunta("Descartar o rascunho?",`O que você mudou é apagado. A revisão ${ABRE.revisao} continua igual.`,"Descartar","vm"))) return; const x=ED; clearTimeout(x.rel); if(x.indo) await x.indo; x.sujo=false; if(x.versao){ const r=await api("descartar",{id:x.id,versao:x.versao}); if(!r.ok&&r.erro!=="RASCUNHO_SUMIU"){ avisa(frase(r)); return; } } ED=null; avisa("Rascunho descartado."); abre(x.id); }
}
window.addEventListener("beforeunload",ev=>{ if(ED&&(ED.sujo||ED.indo)){ ev.preventDefault(); ev.returnValue=""; } });
document.addEventListener("keydown",ev=>{ if(ev.key!=="Escape") return; if($("#mn-m.on")) fechaModal(); else if(ABRE&&!ED) fecha(); });

/* ---------- entrada ---------- */
async function inicia(){
  if(/arquivos/.test(location.pathname)||!$("#app")) return;
  if((await acoesLigadas()).indexOf("manuais")<0) return;
  const st=document.createElement("style"); st.textContent=CSS; document.head.appendChild(st);
  const app=$("#app"), antigos=[".tabs-outer",".toolbar","#view"].map(s=>$(s,app)), ab=document.createElement("div"); ab.id="mn-abas"; ab.innerHTML=`<button data-t="m">Manuais</button><button data-t="p">Senhas e acessos</button>`;
  raiz=document.createElement("div"); raiz.id="mn"; raiz.innerHTML=`<div class="vazio"><span class="load"></span> Carregando os manuais…</div>`; $(".crumb",app).after(ab,raiz);
  const mostra=t=>{ $$("button",ab).forEach(b=>b.classList.toggle("on",b.dataset.t===t)); raiz.hidden=t!=="m"; antigos.forEach(x=>{ if(x) x.style.display=t==="m"?"none":""; }); };
  ab.onclick=ev=>{ const b=ev.target.closest("[data-t]"); if(b) mostra(b.dataset.t); };
  raiz.addEventListener("input",ev=>{ if(ev.target.id==="mn-busca"){ BUSCA=ev.target.value; pintaLista(); } });
  raiz.addEventListener("click",ev=>{ const c=ev.target.closest("[data-c]"); if(c){ CATSEL=+c.dataset.c; pintaLista(); return; } const m=ev.target.closest("[data-m]"); if(m){ abre(+m.dataset.m); return; } const a=ev.target.closest("[data-a]"); if(!a) return; if(a.dataset.a==="novo") novo(); if(a.dataset.a==="kit") janelaKit(); if(a.dataset.a==="cats") categorias(); if(a.dataset.a==="recarrega") carrega(); });
  const h=location.hash.slice(1); mostra(/^[0-9a-f-]{32,36}$/i.test(h)?"p":"m"); await carrega(); if(/^m\d+$/.test(h)) abre(+h.slice(1));
}
window.Manuais={lerWord,abreZip,sinal,mesmo,contas,bloco,gerarPdf,fmt,doEditavel,semVazios,api,sobeImagem};
inicia();
})();
