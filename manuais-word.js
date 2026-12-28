/* MANUAIS -> WORD (28/12/2026) — monta no navegador o Word de um manual, no modelo da Morais, para editar e subir de volta.
   Só é baixado quando alguém pede o Word (manuais.js). O modelo é modelo-manual.zip: é o próprio .docx do kit com outro final de
   nome, porque a publicação do site não leva .docx. Quem lê de volta é lerWord, em manuais.js: mudou um lado, confira o outro. */
(function(){
"use strict";
const W="http://schemas.openxmlformats.org/wordprocessingml/2006/main", R="http://schemas.openxmlformats.org/officeDocument/2006/relationships", WP="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing", A="http://schemas.openxmlformats.org/drawingml/2006/main", PIC="http://schemas.openxmlformats.org/drawingml/2006/picture";
const NS=`xmlns:w="${W}" xmlns:r="${R}" xmlns:wp="${WP}" xmlns:a="${A}" xmlns:pic="${PIC}"`, LARG=9978, MM=36000;
const limpo=s=>String(s==null?"":s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,""), X=s=>limpo(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const semMarca=s=>String(s||"").replace(/\*\*|`/g,"");
const ler=b=>new DOMParser().parseFromString(new TextDecoder().decode(b),"application/xml");
const escreveXml=d=>new TextEncoder().encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'+new XMLSerializer().serializeToString(d.documentElement));

/* ---------- arquivo compactado ---------- */
const TAB=(()=>{ const t=new Uint32Array(256); for(let i=0;i<256;i++){ let c=i; for(let k=0;k<8;k++) c=c&1?0xedb88320^(c>>>1):c>>>1; t[i]=c>>>0; } return t; })();
const crc=u=>{ let c=0xffffffff; for(let i=0;i<u.length;i++) c=TAB[(c^u[i])&255]^(c>>>8); return (c^0xffffffff)>>>0; };
async function fazZip(arqs){
  const partes=[], indice=[]; let pos=0;
  for(const [nome,b] of arqs){
    const n=new TextEncoder().encode(nome), junta=/\.(xml|rels)$/.test(nome), z=junta?new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer()):b;
    const cab=(tam,sig)=>{ const v=new DataView(new ArrayBuffer(tam)); v.setUint32(0,sig,true); return v; }, comum=(v,p)=>{ v.setUint16(p,20,true); v.setUint16(p+2,0x800,true); v.setUint16(p+4,junta?8:0,true); v.setUint16(p+6,0,true); v.setUint16(p+8,0x21,true); v.setUint32(p+10,crc(b),true); v.setUint32(p+14,z.length,true); v.setUint32(p+18,b.length,true); v.setUint16(p+22,n.length,true); };
    const l=cab(30,0x04034b50); comum(l,4); partes.push(l.buffer,n,z);
    const c=cab(46,0x02014b50); c.setUint16(4,20,true); comum(c,6); c.setUint32(42,pos,true); indice.push(c.buffer,n); pos+=30+n.length+z.length;
  }
  const tam=indice.reduce((s,x)=>s+x.byteLength,0), f=new DataView(new ArrayBuffer(22)); f.setUint32(0,0x06054b50,true); f.setUint16(8,arqs.length,true); f.setUint16(10,arqs.length,true); f.setUint32(12,tam,true); f.setUint32(16,pos,true);
  return new Blob([...partes,...indice,f.buffer],{type:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"});
}

/* imagem do manual -> bytes, medida e tipo que o Word aceita (webp vira png) */
async function figura(url){
  const r=await fetch(url); if(!r.ok) return null; let b=await r.blob(); const bm=await createImageBitmap(b), w=bm.width, h=bm.height;
  if(!/^image\/(png|jpeg)$/.test(b.type)){ const c=document.createElement("canvas"); c.width=w; c.height=h; c.getContext("2d").drawImage(bm,0,0); b=await new Promise(ok=>c.toBlob(ok,"image/png")); }
  bm.close(); const u=new Uint8Array(await b.arrayBuffer()); return {u,w,h,ext:b.type==="image/jpeg"?"jpg":"png",sinal:await window.Manuais.sinal(u)};
}

/* m: {id, revisao, titulo, sub, corpo, em, reservado, revisoes, imagens}; contas e abreZip vêm de manuais.js */
async function gerarWord(m,setor,modelo){
  const zip=await window.Manuais.abreZip(modelo), arqs=new Map(); for(const n of zip.nomes) if(!n.endsWith("/")) arqs.set(n,await zip(n));
  const D=ler(arqs.get("word/document.xml")), body=D.getElementsByTagNameNS(W,"body")[0];
  const de=(e,n)=>[...e.children].filter(c=>c.localName===n&&c.namespaceURI===W), um=(e,...ns)=>ns.reduce((x,n)=>x&&de(x,n)[0]||null,e), val=(e,n)=>e?e.getAttributeNS(W,n||"val")||"":"", poe=(e,n,v)=>e.setAttributeNS(W,"w:"+n,v);
  const novo=s=>{ const r=new DOMParser().parseFromString(`<x ${NS}>${s}</x>`,"application/xml").documentElement; return D.importNode(r.firstElementChild,true); };
  const estilo=p=>val(um(p,"pPr","pStyle")), copia=e=>e.cloneNode(true);
  const sx=ler(arqs.get("word/styles.xml")), cod=[...sx.getElementsByTagNameNS(W,"style")].find(s=>/^c[oó]digo$/i.test(val(um(s,"name")))), COD=cod?val(cod,"styleId"):"";

  /* texto com **negrito** e `código` -> pedaços do Word, com a letra do modelo */
  const pedacos=s=>{ const o=[]; limpo(s).split(/(\*\*.+?\*\*)/).forEach(x=>{ const b=x.length>4&&/^\*\*.+\*\*$/.test(x); (b?x.slice(2,-2):x).split(/(`[^`]+`)/).forEach(y=>{ if(y){ const c=/^`[^`]+`$/.test(y); o.push({t:c?y.slice(1,-1):y,b,c}); } }); }); return o; };
  function escreve(p,s){
    const velho=de(p,"r")[0], base=velho?copia(velho):novo("<w:r/>"); [...p.childNodes].forEach(x=>{ if(!(x.localName==="pPr")) x.remove(); }); [...base.childNodes].forEach(x=>{ if(x.localName!=="rPr") x.remove(); });
    for(const g of pedacos(String(s||"").trim())){ const r=copia(base); let pr=um(r,"rPr"); if((g.b||g.c)&&!pr){ pr=novo("<w:rPr/>"); r.prepend(pr); }
      if(g.b&&!um(pr,"b")){ const f=um(pr,"rFonts")||um(pr,"rStyle"), b=novo("<w:b/>"); if(f) f.after(b); else pr.prepend(b); }
      if(g.c&&COD){ const e=um(pr,"rStyle"); if(e) e.remove(); pr.prepend(novo(`<w:rStyle w:val="${X(COD)}"/>`)); }
      g.t.split("\n").forEach((l,i)=>{ if(i) r.append(novo("<w:br/>")); if(l) r.append(novo(`<w:t xml:space="preserve">${X(l)}</w:t>`)); }); p.append(r); }
    return p; }
  const par=(sid,s)=>escreve(novo(`<w:p><w:pPr><w:pStyle w:val="${sid}"/></w:pPr></w:p>`),s);

  /* 1. guarda os blocos prontos do modelo e limpa o miolo */
  const B={}; for(const t of de(body,"tbl")){ const c=um(t,"tblPr","tblCaption"); if(c){ const n=val(c).replace("bloco:",""); if(!B[n]) B[n]=copia(t); } }
  const filhos=[...body.children], ini=filhos.findIndex(e=>e.localName==="p"&&estilo(e)==="Heading1"); filhos.slice(ini).forEach(e=>{ if(e.localName!=="sectPr") e.remove(); });
  const sect=de(body,"sectPr").pop(), add=(...x)=>x.forEach(e=>sect.before(e)), ps=c=>de(c,"p"), legenda=(t,n)=>poe(um(t,"tblPr","tblCaption"),"val",n), bloco=(t,n)=>{ legenda(t,n); add(t,par("Espaco","")); };
  const linhas=n=>{ const t=copia(B[n]), L=de(t,"tr"); L.forEach(l=>l.remove()); return [t,L]; };
  const larguras=(t,ws)=>{ const g=um(t,"tblGrid"); g.replaceChildren(...ws.map(w=>novo(`<w:gridCol w:w="${w}"/>`))); }, largura=(c,w)=>poe(um(c,"tcPr","tcW"),"w",w);

  /* 2. um desenho para cada tipo de bloco */
  const NX=ler(arqs.get("word/numbering.xml")); let num=Math.max(...[...NX.getElementsByTagNameNS(W,"num")].map(n=>+val(n,"numId"))), lista=0;
  function tabela(ls,ficha){
    const [t,L]=linhas(ficha?"ficha":"tabela"), n=Math.max(...ls.map(l=>l.length)); ls=ls.map(l=>l.concat(Array(n-l.length).fill(""))); let ws;
    if(ficha){ ls=ls.map(l=>[l[0],l.slice(1).join(" ")]); ws=[2381,LARG-2381]; }
    else { const maior=(j,f)=>Math.max(...ls.map(l=>f(semMarca(l[j])))), peso=ls[0].map((_,j)=>Math.max(14,Math.min(60,maior(j,x=>x.length)))+Math.min(40,maior(j,x=>Math.max(0,...x.split(/\s+/).map(y=>y.length))))), soma=peso.reduce((a,b)=>a+b,0); ws=peso.map(p=>Math.floor(LARG*p/soma)); ws[ws.length-1]+=LARG-ws.reduce((a,b)=>a+b,0); }
    larguras(t,ws);
    ls.forEach((l,i)=>{ const r=copia(L[ficha?i%2:i?1+(i-1)%2:0]), c=de(r,"tc"); c.forEach(x=>x.remove()); l.forEach((s,j)=>{ const x=copia(c[Math.min(j,1)]); largura(x,ws[j]); escreve(ps(x)[0],s); r.append(x); }); t.append(r); });
    bloco(t,ficha?"ficha":"tabela"); }
  function fluxo(ls){
    const [t,L]=linhas("fluxo"), M={inicio:L[0],passo:L[2],decisao:L[4],fim:L[6]};
    ls.forEach((n,i)=>{ const r=copia(M[n.k]||M.passo), [a,,c]=de(r,"tc"), x=ps(a); escreve(x[0],n.x);
      const lado=ps(c)[0], rs=de(lado,"r"), poeR=(e,s)=>{ [...e.childNodes].forEach(y=>{ if(y.localName!=="rPr") y.remove(); }); e.append(novo(`<w:t xml:space="preserve">${X(semMarca(s))}</w:t>`)); };
      if(n.k==="decisao"){ escreve(x[1],semMarca(n.s||"Sim")+" ↓"); poeR(rs[0],(n.r||"")+(n.v?": ":"")); poeR(rs[1],n.v||""); }
      else { if(n.d) escreve(x[1],n.d); else x[1].remove(); if(n.k==="passo"){ if(n.q) poeR(rs[1],String(n.q).replace(/^quem:\s*/i,"")); else rs.forEach(z=>z.remove()); } }
      if(i) t.append(copia(L[1])); t.append(r); });
    bloco(t,"fluxo"); }
  function etapas(ls){
    const n=ls.length<=5?ls.length:4, [t,L]=linhas("etapas"), c=de(L[0],"tc"), v=454, w=Math.floor((LARG-v*(n-1))/n), ws=[]; for(let i=0;i<n;i++){ if(i) ws.push(v); ws.push(w); } larguras(t,ws);
    for(let k=0;k<ls.length;k+=n){ const r=copia(L[0]); de(r,"tc").forEach(x=>x.remove());
      for(let i=0;i<n;i++){ const l=ls[k+i]; if(i){ const s=copia(c[1]); if(!l) escreve(ps(s)[0],""); r.append(s); } const x=copia(c[0]); largura(x,w); escreve(ps(x)[0],l?l[0]:""); escreve(ps(x)[1],l?l.slice(1).join(" "):""); if(!l){ const b=um(x,"tcPr","tcBorders"), f=um(x,"tcPr","shd"); if(b) b.remove(); if(f) f.remove(); } r.append(x); }
      t.append(r); }
    bloco(t,"etapas"); }
  function tela(b){
    const [t,L]=linhas("tela"); escreve(ps(de(L[0],"tc")[0])[0],b.x); t.append(L[0]);
    if(b.abas.length){ const p=ps(de(L[1],"tc")[0])[0], [on,sp,off]=de(p,"r"), diz=(r,s)=>{ um(r,"t").textContent="\u00a0"+limpo(semMarca(s)).replace(/ /g,"\u00a0")+"\u00a0"; return r; }; sp.remove(); off.remove(); diz(on,b.abas[0]); b.abas.slice(1).forEach(a=>p.append(copia(sp),diz(copia(off),a))); t.append(L[1]); }
    for(let i=0;i<b.c.length;i+=2){ const r=copia(L[2]), c=de(r,"tc"), q=b.c.slice(i,i+2); q.forEach((l,j)=>{ escreve(ps(c[j])[0],l[0]); escreve(ps(c[j])[1],l.slice(1).join(" ")); });
      if(q.length===1){ c[1].remove(); largura(c[0],LARG); um(c[0],"tcPr","tcW").after(novo('<w:gridSpan w:val="2"/>')); } t.append(r); }
    legenda(t,"tela"); add(t,par("Legenda","Desenho da tela, para se localizar. Não é uma foto do sistema.")); }
  const RX=ler(arqs.get("word/_rels/document.xml.rels")), fotos={}; let nf=0;
  await Promise.all([...new Set(m.corpo.filter(b=>b.t==="img").map(b=>b.a))].map(async a=>{ const u=m.imagens&&m.imagens[a]; try{ fotos[a]=u?await figura(u):null; }catch(e){ fotos[a]=null; } }));
  function imagem(b){
    const f=fotos[b.a]; if(!f){ gerarWord.faltou++; return; }
    if(!f.rel){ f.rel="rIdMn"+(++nf); const nome=`media/mn${nf}.${f.ext}`; arqs.set("word/"+nome,f.u); const r=RX.createElementNS("http://schemas.openxmlformats.org/package/2006/relationships","Relationship"); r.setAttribute("Id",f.rel); r.setAttribute("Type",R+"/image"); r.setAttribute("Target",nome); RX.documentElement.append(r); }
    const k=Math.min(1,176*MM/(f.w*9525),115*MM/(f.h*9525)), cx=Math.round(f.w*9525*k), cy=Math.round(f.h*9525*k), id=100+(imagem.n=(imagem.n||0)+1);
    /* o nome guarda qual imagem do portal é esta; ao subir de volta, a que não mudou não é enviada de novo */
    add(novo(`<w:p><w:pPr><w:pStyle w:val="Legenda"/>${b.x?"<w:keepNext/>":""}</w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="mn ${b.a} ${f.sinal}" descr="${X(semMarca(b.x))}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="${PIC}"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="mn ${b.a} ${f.sinal}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${f.rel}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:ln w="9525"><a:solidFill><a:srgbClr val="B0CAD6"/></a:solidFill></a:ln></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`));
    if(b.x) add(par("Legenda",b.x)); }
  const caps=[];
  function capitulo(x){ caps.push(semMarca(x)); const n=caps.length, p=par("Heading1",x), pr=um(p,"pPr"); if(n===1) pr.append(novo("<w:pageBreakBefore/>"),novo('<w:spacing w:before="0"/>')); pr.after(novo(`<w:bookmarkStart w:id="${n}" w:name="_Toc9${String(n).padStart(5,"0")}"/>`)); p.append(novo(`<w:bookmarkEnd w:id="${n}"/>`)); add(p); lista=0; }

  /* 3. o corpo */
  gerarWord.faltou=0;
  for(const b of m.corpo) switch(b.t){
    case "cap": capitulo(b.x); break;
    case "sub": add(par("Heading2",b.x)); break; case "int": add(par("Intro",b.x)); break; case "p": add(par("Normal",b.x)); break;
    case "passos": if(!b.c||!lista){ lista=++num; const e=NX.createElementNS(W,"w:num"); e.setAttributeNS(W,"w:numId",String(num)); e.innerHTML=`<w:abstractNumId xmlns:w="${W}" w:val="3"/><w:lvlOverride xmlns:w="${W}" w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride>`; NX.documentElement.append(e); }
      b.i.forEach(x=>{ const p=par("ListNumber",x); um(p,"pPr").append(novo(`<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${lista}"/></w:numPr>`)); add(p); }); break;
    case "lista": b.i.forEach(x=>add(par("ListBullet",x))); break;
    case "cx": { const n={ok:"dica",at:"cuidado",in:"informacao"}[b.k]||"informacao", t=copia(B[n]), q=ps(de(de(t,"tr")[0],"tc")[0]); escreve(q[0],b.x); escreve(q[1],b.d); bloco(t,n); break; }
    case "tab": if(b.c.length) tabela(b.c); break; case "ficha": if(b.c.length) tabela(b.c,true); break;
    case "etapas": if(b.c.length) etapas(b.c); break; case "fluxo": if(b.l.length) fluxo(b.l); break; case "tela": tela(b); break;
    case "faq": b.c.forEach(c=>add(par("Pergunta",c[0]),par("Resposta",c[1]))); break;
    case "img": imagem(b); break; }
  capitulo("Revisões"); add(par("Normal","Este capítulo é preenchido pelo portal. O que for escrito aqui não sobe."));
  tabela([["Revisão","Data","Quem","O que mudou"]].concat(m.revisoes.filter(r=>r.n<=m.numero).map(r=>[String(r.n),new Date(r.em).toLocaleDateString("pt-BR"),r.quem,r.mudou])));

  /* 4. capa, cabeçalho e rodapé */
  const selo=m.reservado?"Uso restrito · Não repassar":"Uso interno · Toda a equipe", mes=new Date(m.em).toLocaleDateString("pt-BR",{month:"long",year:"numeric"}).replace(/^./,c=>c.toUpperCase());
  for(const p of [...body.getElementsByTagNameNS(W,"p")]){ const e=estilo(p);
    if(e==="CapaSetor") escreve(p,semMarca(setor)); else if(e==="CapaTitulo") escreve(p,semMarca(m.titulo)); else if(e==="CapaFrase") escreve(p,semMarca(m.sub));
    else if(e==="CapaRodape"&&p.textContent.includes("[")) escreve(p,`Revisão ${m.numero} · ${mes}`);
    else if(e==="CapaNivel"){ escreve(p,selo); const c=p.parentNode, b=um(c,"tcPr","tcBorders"); if(m.reservado&&b){ [...b.children].forEach(x=>poe(x,"color","FFEFC4")); b.after(novo('<w:shd w:val="clear" w:color="auto" w:fill="FFEFC4"/>')); const r=de(p,"r")[0]; let pr=um(r,"rPr"); if(!pr){ pr=novo("<w:rPr/>"); r.prepend(pr); } const cor=um(pr,"color"); if(cor) poe(cor,"val","6B4600"); else pr.append(novo('<w:color w:val="6B4600"/>')); } } }
  for(const n of ["word/header1.xml","word/footer1.xml"]){ const d=ler(arqs.get(n)); for(const t of d.getElementsByTagNameNS(W,"t")){ if(t.textContent==="[Nome do manual]") t.textContent=limpo(semMarca(m.titulo)); else if(/^Uso /.test(t.textContent)) t.textContent=`${selo} · Revisão ${m.numero}`; } arqs.set(n,escreveXml(d)); }

  /* 5. sumário que leva ao capítulo, sem número de página (o Word não precisa recalcular nada ao abrir) */
  const velho=de(body,"p").filter(p=>estilo(p)==="TOC1"), F=t=>`<w:r><w:fldChar w:fldCharType="${t}"/></w:r>`, T=t=>`<w:r><w:t xml:space="preserve">${X(t)}</w:t></w:r>`;
  caps.forEach((c,i)=>velho[0].before(novo(`<w:p><w:pPr><w:pStyle w:val="TOC1"/></w:pPr>${i?"":F("begin")+'<w:r><w:instrText xml:space="preserve"> TOC \\o "1-1" \\n \\h \\z \\u </w:instrText></w:r>'+F("separate")}<w:hyperlink w:anchor="_Toc9${String(i+1).padStart(5,"0")}" w:history="1">${T(String(i+1))}<w:r><w:tab/></w:r>${T(c)}</w:hyperlink>${i===caps.length-1?F("end"):""}</w:p>`))); velho.forEach(p=>p.remove());

  /* 6. fecha o arquivo; as palavras-chave dizem de qual manual e revisão ele saiu */
  const ct=ler(arqs.get("[Content_Types].xml")); if(![...ct.getElementsByTagName("Default")].some(x=>x.getAttribute("Extension")==="png")){ const e=ct.createElementNS(ct.documentElement.namespaceURI,"Default"); e.setAttribute("Extension","png"); e.setAttribute("ContentType","image/png"); ct.documentElement.prepend(e); }
  arqs.set("[Content_Types].xml",escreveXml(ct)); arqs.set("word/document.xml",escreveXml(D)); arqs.set("word/numbering.xml",escreveXml(NX)); arqs.set("word/_rels/document.xml.rels",escreveXml(RX));
  arqs.set("docProps/core.xml",new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${X("Manual: "+semMarca(m.titulo))}</dc:title><dc:creator>Morais Engenharia e Construção</dc:creator><cp:keywords>portal-manual ${m.id} rev ${m.numero}</cp:keywords></cp:coreProperties>`));
  return fazZip([...arqs]);
}
window.ManuaisWord={gerarWord};
})();
