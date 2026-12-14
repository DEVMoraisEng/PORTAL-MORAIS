"use strict";
/* 11/12/26 — atalho CONFIGURAÇÕES › Ajustes no painel principal. Só no endereço novo, e só para quem o servidor diz
   que tem papel (diretor ou gerente comercial) com a tela ligada: GET /api/ajustes/eu -> { ligado, papel }; ou motor:true
   (13/12: Ajustes › Motor, diretor ou ADM/MASTER, só com a reserva na AWS instalada).
   Fica fora do SISTEMAS do index.html de propósito: o papel não está no LOGINS, está no banco do portal novo.
   Se o painel for redesenhado (renderCards), o observador põe o botão de volta. */
(function(){
  if(location.hostname !== "portal.moraisengenhariaeconstrucao.com") return;
  const s = (typeof sessao === "function") ? sessao() : null;
  if(!s || !s.token) return;
  fetch("/api/ajustes/eu", { headers:{ "X-Sessao": s.token }, cache:"no-store", credentials:"same-origin", redirect:"manual" })
    .then(r => r.ok ? r.json() : null)
    .then(j => {
      /* motor:true = Ajustes › Motor (onde rodam as ações pesadas), para diretor ou ADM/MASTER, mesmo com a tela desligada */
      /* usuarios:true (14/12) = Ajustes › Usuários e acessos, ADM/MASTER com a tela ligada */
      if(!j || !((j.ligado === true && j.papel) || j.motor === true || j.usuarios === true)) return;
      const box = document.getElementById("cards"); if(!box) return;
      const por = () => {
        if(box.querySelector('a[href="ajustes.html"]')) return;
        const a = document.createElement("a"); a.className = "nav-btn"; a.href = "ajustes.html"; a.textContent = "Ajustes";
        const grupos = Array.from(box.querySelectorAll(".nav-grupo"));
        const cfg = grupos.find(g => g.textContent.trim() === "CONFIGURAÇÕES");
        if(cfg){
          let fim = cfg; while(fim.nextElementSibling && !fim.nextElementSibling.classList.contains("nav-grupo")) fim = fim.nextElementSibling;
          fim.after(a);
        } else {
          const g = document.createElement("div"); g.className = "nav-grupo"; g.textContent = "CONFIGURAÇÕES";
          box.appendChild(g); box.appendChild(a);
        }
      };
      por(); new MutationObserver(por).observe(box, { childList:true });
    }).catch(() => {});
})();
