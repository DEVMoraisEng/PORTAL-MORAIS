# -*- coding: utf-8 -*-
"""
novo_orcamento_mc.py — modo "Criar novo orçamento" do robô do orçamento (pedido do dono, 01/12/2026).

O pedido vem do portal: orc_previas.envio.itens.orcamento.modo = "novo" | "editar" (sem o campo = "editar").
"editar" continua como está. "novo", na obra do pedido (Obras › Orçamentos do Mais Controle):
  1. abre o orçamento que já existe e guarda a cópia de segurança (como o editar: robo.copia)
     — sem orçamento: pula para o passo 6; MAIS DE UM: ERRO "mais de um orçamento — escolha à mão", nada removido
  2. aba Arquivos: toda pasta com "Compartilhar esta pasta na rotina de Gestão" marcado (marca as que faltam)
  3. "Editar Orçamento" habilitado (o MC só deixa remover com a edição habilitada)
  4. ⋮ › Remover › digita CONFIRMAR › confere na tela que o orçamento aberto é DESTA obra › Sim
  5. volta para a lista e confere que o orçamento sumiu
  6. NOVO › obra procurada pelo ENDEREÇO (título da obra no portal)
  7. confere o CLIENTE — vazio: segue, mas fica a pendência (robo.msg + alerta MC ERRO na obra do Notion)
  8. COMEÇAR — depois segue o modo editar (importar a planilha, sincronizar)
Regras: nunca remove sem a cópia gravada; nunca remove orçamento de outra obra; sem a chave do dono
(_central\\ORCAMENTO_APLICAR.txt) só mostra o que faria. Cada falha grava o PASSO onde parou.

Comandos do MC vistos na tela em 01/12/2026:
  pastas: $ctrl.folders do componente de Arquivos; $ctrl.toggleShare(pasta) → folder.toggleShareAmongWork (é um
          VIRA-VIRA: só chama na pasta que está desmarcada) — confere relendo a página
  edição: updatePlanningEditionModeInfo(request:{planningId, editionEnabled}) — a tela chama isso pelo switch
  remover: ⋮ › a[ng-click="$ctrl.deletePlanning()"] → janela "digite confirmar" (compara sem maiúsculas) → removePlanning
  novo:   a[ng-click*="onClickNew"] → modal ($ctrl.planning.work, .work.customer) → button Começar (mesmo do robo_mc_obras)
"""
from __future__ import annotations

import os
import re
import time
import unicodedata

URL_MC = "https://acessar.maiscontroleerp.com.br/"


class ErroPasso(RuntimeError):
    def __init__(self, passo: str, msg: str):
        super().__init__(msg)
        self.passo = passo


def N(s) -> str:
    s = unicodedata.normalize("NFKD", str(s or "")).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"\s+", " ", s).strip().upper()


def mesma_obra(texto: str, endereco: str) -> bool:
    """O endereço aparece inteiro no texto ('LT 7' não casa 'LT 71A')."""
    return bool(endereco) and re.search(r"(^|[^A-Z0-9])" + re.escape(N(endereco)) + r"([^A-Z0-9]|$)", N(texto)) is not None


def cliente_preenchido(txt: str) -> bool:
    t = N(txt)
    return bool(t) and "SELECIONE" not in t


# 02/12 (dono): cliente de cada obra, para o NOVO escolher na lista quando o MC não preenche sozinho.
# Os nomes ficam só no clientes-obras.json do servidor (fora do git: este repositório é público).
ARQ_CLIENTES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "clientes-obras.json")


def clientes_lidos() -> dict:
    import json
    try:
        with open(ARQ_CLIENTES, encoding="utf-8") as f:
            return {str(k): str(v) for k, v in (json.load(f) or {}).items() if v}
    except Exception:
        return {}


def guardar_cliente(obra_id: str, nome: str, log=print) -> None:
    import json
    nome = (nome or "").strip()
    if not cliente_preenchido(nome):
        return
    d = clientes_lidos()
    if d.get(obra_id) == nome:
        return
    d[obra_id] = nome
    try:
        with open(ARQ_CLIENTES, "w", encoding="utf-8") as f:
            json.dump(d, f, ensure_ascii=False, indent=1)
    except Exception as e:
        log("  aviso: não guardei o cliente da obra: %s" % str(e)[:120])


def cliente_do_orcamento(p) -> str:
    """Nome do cliente no orçamento lido do MC (work.customer.name ou customer.name)."""
    for c in ((p.get("work") or {}).get("customer") if isinstance(p.get("work"), dict) else None, p.get("customer")):
        if isinstance(c, dict):
            n = c.get("name") or c.get("corporateName") or c.get("tradeName") or ""
            if cliente_preenchido(n):
                return str(n).strip()
    return ""


# ------------------------------------------------------------------------------------------- tela do MC
class TelaMC:
    def __init__(self, page, log=print):
        self.page, self.log = page, log

    def ir(self, hash_: str, espera_ms: int = 2500) -> None:
        self.page.evaluate("() => { location.hash = '#/home' }")
        self.page.wait_for_timeout(800)
        self.page.evaluate("h => { location.hash = h }", hash_)
        self.page.wait_for_timeout(espera_ms)

    # ---- passo 2: pastas da aba Arquivos
    JS_PASTAS = """() => {
        const el = document.querySelector('[ng-click*="toggleShare"], [ng-click*="openCloseFolder"]');
        if (!el || !window.angular) return null;
        let s = angular.element(el).scope();
        while (s && !(s.$ctrl && Array.isArray(s.$ctrl.folders))) s = s.$parent;
        if (!s) return null;
        return s.$ctrl.folders.map(f => ({id: f.id, nome: f.name || '', marcada: !!f.shareAmongWork, origem: f.origin || ''}));
    }"""

    def pastas(self, pid: str) -> list:
        self.ir("#/estimate/%s/files" % pid, 1500)
        for _ in range(40):
            r = self.page.evaluate(self.JS_PASTAS)
            if r is not None:
                return r
            self.page.wait_for_timeout(500)
        txt = self.page.evaluate("() => document.body.innerText || ''")
        if re.search(r"nenhuma pasta|nenhum arquivo", txt, re.I):
            return []
        raise ErroPasso("2 - pastas de Arquivos", "a aba Arquivos do orçamento não abriu (não achei as pastas)")

    def marcar_pasta(self, pasta_id: str) -> bool:
        return bool(self.page.evaluate("""id => {
            const el = document.querySelector('[ng-click*="toggleShare"], [ng-click*="openCloseFolder"]');
            let s = angular.element(el).scope();
            while (s && !(s.$ctrl && Array.isArray(s.$ctrl.folders))) s = s.$parent;
            const f = s.$ctrl.folders.find(x => x.id === id);
            if (!f || f.shareAmongWork) return false;      // vira-vira: nunca chama na que já está marcada
            s.$ctrl.toggleShare(f); s.$applyAsync(); return true;
        }""", pasta_id))

    # ---- passo 4: remover
    def remover(self, pid: str, endereco: str) -> None:
        self.ir("#/estimate/%s/planning" % pid, 3000)
        # 01/12: o título "133 - MACEIO QD 129 LT 71A" fica nesta div (o span openNewTabTitle é só o ícone)
        cab = self.page.locator(".c-page-details-header__main--pageTitle").first
        try:
            cab.wait_for(state="visible", timeout=25000)
        except Exception:
            raise ErroPasso("4 - remover", "a página do orçamento não abriu para remover")
        titulo = cab.inner_text()
        if pid not in (self.page.url or ""):
            raise ErroPasso("4 - remover", "a tela aberta não é a do orçamento %s — não removi" % pid)
        if not mesma_obra(titulo, endereco):
            raise ErroPasso("4 - remover", "o orçamento aberto na tela é \"%s\", não da obra %s — não removi" % (titulo.strip(), endereco))
        item = self.page.locator("a[ng-click='$ctrl.deletePlanning()']").first
        # ⋮ (ao lado do Gestão) › Remover: o item do menu chama $ctrl.deletePlanning() — clica nele pelo DOM
        try:
            item.wait_for(state="attached", timeout=15000)
            item.evaluate("a => a.click()")
        except Exception as e:
            raise ErroPasso("4 - remover", "não achei ⋮ › Remover na tela do orçamento (%s)" % str(e)[:120])
        modal = self.page.locator(".modal.in, .modal-dialog").last
        campo = modal.locator("input").first
        try:
            campo.wait_for(state="visible", timeout=10000)
        except Exception:
            aviso = self.page.evaluate("() => (document.querySelector('.ng-toast, .toast, [class*=toast]') || {}).innerText || ''")
            raise ErroPasso("4 - remover", "a janela de confirmar a remoção não abriu%s" % (" (MC: %s)" % aviso.strip()[:150] if aviso else ""))
        # confere DE NOVO, com a janela aberta, que a página por trás é a desta obra
        titulo2 = cab.inner_text()
        if not mesma_obra(titulo2, endereco) or pid not in (self.page.url or ""):
            self._cancelar(modal)
            raise ErroPasso("4 - remover", "antes do Sim a tela mostrava \"%s\", não a obra %s — cancelei, nada removido" % (titulo2.strip(), endereco))
        campo.fill("CONFIRMAR")
        campo.dispatch_event("input")
        campo.dispatch_event("change")
        self.page.wait_for_timeout(400)
        sim = modal.locator("button[ng-click*='ok']").first
        if not sim.count():
            sim = modal.locator("button").filter(has_text=re.compile(r"^\s*Sim\s*$", re.I)).first
        for _ in range(10):
            if not sim.is_disabled():
                break
            self.page.wait_for_timeout(300)
        if sim.is_disabled():
            self._cancelar(modal)
            raise ErroPasso("4 - remover", "o botão Sim não liberou depois de digitar CONFIRMAR — cancelei, nada removido")
        self.log("  remover: \"%s\" confere com a obra %s — clicando em Sim" % (titulo2.strip(), endereco))
        sim.click()
        try:
            modal.wait_for(state="hidden", timeout=20000)
        except Exception:
            pass
        self.page.wait_for_timeout(3000)

    def _cancelar(self, modal) -> None:
        try:
            modal.locator("button[ng-click*='cancel'], button:has-text('Não'), button:has-text('Cancelar')").first.click(timeout=5000)
        except Exception:
            try:
                self.page.keyboard.press("Escape")
            except Exception:
                pass

    # ---- passos 6 a 8: novo
    SEL_CLIENTE = "[ng-model='$ctrl.planning.work.customer'] .select-button"

    def _cliente_lido(self, modal) -> str:
        try:
            return modal.locator(self.SEL_CLIENTE).first.inner_text() or ""
        except Exception:
            return ""

    def _escolher_cliente(self, modal, nome: str) -> None:
        """Abre a lista de clientes, digita o nome e clica no item igual — rolando a lista até ele aparecer."""
        modal.locator(self.SEL_CLIENTE).first.click()
        self.page.wait_for_timeout(700)
        busca = self.page.locator("input[ng-model='$parent.searchText']:visible").first
        alvo = None
        for termo in (nome, nome.split()[0] if nome.split() else nome):
            try:
                busca.fill("")
                busca.type(termo, delay=30)
            except Exception:
                pass
            self.page.wait_for_timeout(2000)
            for _ in range(25):                     # rola a lista: o MC carrega/mostra os de baixo ao rolar
                itens = self.page.locator("li.ng-scope:visible")
                for i in range(min(itens.count(), 400)):
                    if N(itens.nth(i).inner_text()) == N(nome):
                        alvo = itens.nth(i)
                        break
                if alvo is not None:
                    break
                mexeu = self.page.evaluate("""() => {
                    const li = [...document.querySelectorAll('li.ng-scope')].filter(e => e.offsetParent).pop();
                    if (!li) return false;
                    li.scrollIntoView({block: 'end'});
                    let p = li.parentElement, mudou = false;
                    while (p && p !== document.body) {
                        if (p.scrollHeight > p.clientHeight + 2) { const a = p.scrollTop; p.scrollTop = p.scrollHeight; if (p.scrollTop !== a) mudou = true; }
                        p = p.parentElement;
                    }
                    return mudou;
                }""")
                self.page.wait_for_timeout(800)
                if not mexeu:
                    itens = self.page.locator("li.ng-scope:visible")
                    for i in range(min(itens.count(), 400)):
                        if N(itens.nth(i).inner_text()) == N(nome):
                            alvo = itens.nth(i)
                            break
                    break
            if alvo is not None:
                break
        if alvo is None:
            raise RuntimeError("o cliente não apareceu na lista do MC")
        alvo.scroll_into_view_if_needed(timeout=5000)
        try:
            alvo.click(timeout=8000)
        except Exception:
            alvo.evaluate("e => e.click()")
        self.log("  novo: cliente escolhido na lista — %s" % nome)

    def criar(self, endereco: str, cliente_nome: str = "") -> dict:
        self.ir("#/estimate", 3000)
        novo = self.page.locator("a[ng-click*='onClickNew']").first
        try:
            novo.wait_for(state="visible", timeout=20000)
            novo.click()
        except Exception as e:
            raise ErroPasso("6 - novo orçamento", "não achei o botão NOVO na lista de orçamentos (%s)" % str(e)[:120])
        modal = self.page.locator(".modal.in, .modal-dialog").last
        cod = modal.locator("input[ng-model='$ctrl.planning.code']").first
        try:
            cod.wait_for(state="visible", timeout=15000)
        except Exception:
            raise ErroPasso("6 - novo orçamento", "a janela do NOVO orçamento não abriu")
        for _ in range(20):                       # o MC preenche o próximo número sozinho
            if (cod.input_value() or "").strip():
                break
            self.page.wait_for_timeout(500)
        modal.locator("[ng-model='$ctrl.planning.work'] .select-button").first.click()
        self.page.wait_for_timeout(600)
        busca = self.page.locator("input[ng-model='$parent.searchText']:visible").first
        busca.type(endereco, delay=30)
        self.page.wait_for_timeout(2500)
        itens = self.page.locator("li.ng-scope:visible")
        alvo, vistos = None, []
        for i in range(min(itens.count(), 30)):
            t = itens.nth(i).inner_text()
            vistos.append(t.strip()[:40])
            if N(t) == N(endereco):
                alvo = itens.nth(i)
                break
        if alvo is None:
            self._cancelar(modal)
            raise ErroPasso("6 - novo orçamento", "a obra %s não apareceu para escolher no NOVO (vi: %s)" % (endereco, "; ".join(vistos[:5]) or "nada"))
        try:
            alvo.click(timeout=8000)
        except Exception:
            alvo.evaluate("e => e.click()")
        self.page.wait_for_timeout(1500)
        # passo 7: cliente — 02/12 (dono): "o cliente existe, basta rolar para baixo". Espera o MC preencher sozinho;
        # se não vier, escolhe na lista pelo nome conhecido (do orçamento antigo ou de clientes-obras.json).
        cli_txt = self._cliente_lido(modal)
        for _ in range(6):
            if cliente_preenchido(cli_txt):
                break
            self.page.wait_for_timeout(500)
            cli_txt = self._cliente_lido(modal)
        if not cliente_preenchido(cli_txt) and cliente_nome:
            try:
                self._escolher_cliente(modal, cliente_nome)
            except Exception as e:
                self.log("  aviso: não consegui escolher o cliente \"%s\": %s" % (cliente_nome, str(e)[:150]))
                try:
                    self.page.keyboard.press("Escape")
                except Exception:
                    pass
            self.page.wait_for_timeout(1000)
            cli_txt = self._cliente_lido(modal)
        cliente_ok = cliente_preenchido(cli_txt)
        codigo = (cod.input_value() or "").strip()
        # passo 8: Começar
        bt = modal.locator("button.c-upsert-planning-modal__footer--confirm, button[title='Começar']").first
        try:
            bt.wait_for(state="attached", timeout=15000)
        except Exception:
            self._cancelar(modal)
            raise ErroPasso("8 - começar", "não achei o botão COMEÇAR")
        for _ in range(10):
            if not bt.is_disabled():
                break
            self.page.wait_for_timeout(500)
        if bt.is_disabled():
            # no teste de 01/12 o "Status da obra" veio sozinho (Em Andamento); se não vier, escolhe como o robo_mc_obras
            try:
                st = modal.locator("select[ng-model='$ctrl.ngModel']").first
                if not (st.input_value() or "").strip() or "SELECIONE" in N(st.evaluate("s => (s.options[s.selectedIndex] || {}).text || ''")):
                    st.select_option(label="Em Andamento")
                    self.log("  novo: Status da obra veio vazio — escolhi Em Andamento")
            except Exception as e:
                self.log("  aviso: status da obra: %s" % str(e)[:100])
            for _ in range(20):
                if not bt.is_disabled():
                    break
                self.page.wait_for_timeout(500)
        if bt.is_disabled():
            self._cancelar(modal)
            raise ErroPasso("8 - começar", "o botão COMEÇAR ficou desabilitado (falta a permissão EDIT_PLANNING do usuário do robô?)")
        self.log("  novo: obra %s escolhida, código %s, cliente %s — clicando em Começar" % (endereco, codigo or "?", cli_txt.strip()[:40] or "VAZIO"))
        bt.evaluate("b => b.click()")
        try:
            modal.wait_for(state="hidden", timeout=30000)
        except Exception:
            pass
        self.page.wait_for_timeout(4000)
        m = re.search(r"#/estimate/([0-9a-f-]{36})", self.page.url or "")
        return {"codigo": codigo, "cliente": cli_txt.strip(), "cliente_ok": cliente_ok, "planning_id": m.group(1) if m else ""}


# ------------------------------------------------------------------------------------------- o modo novo
def modo_novo(mc, reg: dict, lista: list, R, gravar: bool, log=print) -> tuple[str, dict]:
    """mc = robo.Orcamento; R = o módulo do robô (achar_orcamento, guardar_copia, preve_orcamento…).
    Devolve (situação, robo) — robo com modo, removido, pastas_marcadas, editar_habilitado, cliente_ok, copia, msg, passo."""
    endereco, obra_id = str(reg.get("obra") or ""), reg["obra_id"]
    robo = {"modo": "novo", "removido": None, "pastas_marcadas": [], "editar_habilitado": False, "cliente_ok": None, "copia": ""}
    tela = TelaMC(mc.aba._page, log)
    passo = "1 - abrir o orçamento que já existe"
    try:
        if not lista:
            raise ErroPasso(passo, "a lista de orçamentos do MC veio vazia — não dá para saber se a obra já tem orçamento")
        obra, _ = R.achar_orcamento(lista, endereco)
        if len(obra) > 1:
            nomes = "; ".join(str(R.nome_planning(p) or p.get("id")) for p in obra[:5])
            raise ErroPasso(passo, "mais de um orçamento — escolha à mão (%s)" % nomes)
        cliente_nome = clientes_lidos().get(obra_id, "")
        if obra:
            p = obra[0]
            pid = str(p.get("id") or "")
            cliente_nome = cliente_do_orcamento(p) or cliente_nome
            if cliente_nome:
                guardar_cliente(obra_id, cliente_nome, log)
            itens = mc.itens(pid, "WORK")
            robo["copia"] = R.guardar_copia(endereco, obra_id, "orcamento", p, itens)
            robo["removido_nome"] = R.nome_planning(p) or pid
            copia_ok = robo["copia"] and (R.pasta_backup() / robo["copia"]).exists() and (R.pasta_backup() / robo["copia"]).stat().st_size > 0
            if not copia_ok:
                raise ErroPasso(passo, "a cópia de segurança não foi gravada — não removi nada")
            log("  cópia de segurança: %s (%d itens)" % (robo["copia"], len(itens)))

            passo = "2 - pastas de Arquivos"
            pastas = tela.pastas(pid)
            faltam = [x for x in pastas if not x["marcada"]]
            if gravar:
                for x in faltam:
                    tela.marcar_pasta(x["id"])
                    tela.page.wait_for_timeout(1500)
                depois = {x["id"]: x["marcada"] for x in tela.pastas(pid)} if faltam else {}
                nao = [x["nome"] for x in faltam if not depois.get(x["id"])]
                if nao:
                    raise ErroPasso(passo, "não consegui marcar \"Compartilhar na rotina de Gestão\" em: %s" % ", ".join(nao))
            robo["pastas_marcadas"] = [x["nome"] for x in faltam]
            log("  pastas: %d, marcadas agora: %s" % (len(pastas), ", ".join(robo["pastas_marcadas"]) or "nenhuma (já estavam)"))

            passo = "3 - Editar Orçamento"
            ed = (p.get("editionModeInfo") or {}).get("editionEnabled")
            if ed is not True and gravar:
                d = mc.q("mutation($r:PlanningEditionModeInfoRequestInput){updatePlanningEditionModeInfo(request:$r){editionEnabled}}",
                         {"r": {"planningId": pid, "editionEnabled": True}})
                ed = (d.get("updatePlanningEditionModeInfo") or {}).get("editionEnabled")
                if ed is not True:
                    raise ErroPasso(passo, "o MC não habilitou o \"Editar Orçamento\"")
            robo["editar_estava"] = (p.get("editionModeInfo") or {}).get("editionEnabled")
            robo["editar_habilitado"] = robo["editar_estava"] is not True      # precisou habilitar (na simulação: precisaria)

            if not gravar:
                return "PRÉVIA PRONTA", dict(robo, msg=(
                    "modo NOVO (simulado): removeria o orçamento \"%s\" (cópia de segurança %s), marcaria %d pasta(s) para a "
                    "rotina de Gestão%s, %s o Editar Orçamento e criaria um novo pela obra %s. Falta a chave do dono "
                    "(_central\\ORCAMENTO_APLICAR.txt) — nada foi gravado no MC."
                    % (robo["removido_nome"], robo["copia"], len(faltam), (" (" + ", ".join(robo["pastas_marcadas"]) + ")") if faltam else "",
                       "habilitaria" if robo["editar_estava"] is not True else "manteria habilitado", endereco)))

            passo = "4 - remover"
            tela.remover(pid, endereco)

            passo = "5 - conferir que sumiu"
            sumiu = False
            for _ in range(12):
                obra2, _ = R.achar_orcamento(mc.orcamentos(endereco) or [], endereco)
                if not any(str(x.get("id")) == pid for x in obra2):
                    sumiu = True
                    break
                time.sleep(5)
            if not sumiu:
                raise ErroPasso(passo, "cliquei em Sim, mas o orçamento \"%s\" continua na lista do MC" % robo["removido_nome"])
            robo["removido"] = "%s (id %s)" % (robo["removido_nome"], pid)
            log("  removido: %s" % robo["removido"])
        else:
            robo["removido"] = None
            if not gravar:
                return "PRÉVIA PRONTA", dict(robo, msg="modo NOVO (simulado): a obra %s não tem orçamento no MC — criaria um novo. "
                                                       "Falta a chave do dono (_central\\ORCAMENTO_APLICAR.txt)." % endereco)

        passo = "6 - novo orçamento"
        novo = tela.criar(endereco, cliente_nome)
        robo["cliente_ok"] = novo["cliente_ok"]
        robo["cliente"] = novo.get("cliente", "")
        if novo["cliente_ok"]:
            guardar_cliente(obra_id, robo["cliente"], log)
        robo["novo_codigo"] = novo["codigo"]

        passo = "8 - começar"
        lista2 = []
        for _ in range(8):
            lista2 = mc.orcamentos(endereco) or []
            obra3, _ = R.achar_orcamento(lista2, endereco)
            if len(obra3) == 1:
                break
            time.sleep(4)
        obra3, _ = R.achar_orcamento(lista2, endereco)
        if len(obra3) != 1:
            raise ErroPasso(passo, "cliquei em Começar, mas a lista mostra %d orçamento(s) da obra" % len(obra3))
        robo["planning_id_novo"] = str(obra3[0].get("id") or "")
        log("  orçamento novo: %s" % (R.nome_planning(obra3[0]) or robo["planning_id_novo"]))
        if ((obra3[0].get("editionModeInfo") or {}).get("editionEnabled")) is not True:     # o novo também precisa editar para importar
            try:
                mc.q("mutation($r:PlanningEditionModeInfoRequestInput){updatePlanningEditionModeInfo(request:$r){editionEnabled}}",
                     {"r": {"planningId": robo["planning_id_novo"], "editionEnabled": True}})
                lista2 = mc.orcamentos(endereco) or lista2
            except Exception as e:
                log("  aviso: não habilitei a edição do orçamento novo: %s" % str(e)[:150])

        passo = "9 - seguir o modo editar"
        sit, r2 = R.preve_orcamento(mc, lista2, reg)
        copia_novo = r2.pop("copia", "")
        out = dict(r2, **robo)
        out["copia_do_novo"] = copia_novo
        msg = "NOVO: %s%s criado %s pela obra %s. %s" % (
            ("removido \"%s\" (cópia %s); " % (robo["removido_nome"], robo["copia"])) if robo["removido"] else "a obra não tinha orçamento; ",
            ("%d pasta(s) marcadas para a Gestão; " % len(robo["pastas_marcadas"])) if robo["pastas_marcadas"] else "",
            robo["novo_codigo"] or "", endereco, r2.get("msg") or "")
        if not robo["cliente_ok"]:
            out["pendencia"] = ("Cliente vazio no orçamento novo — vincule o cliente na obra no MC"
                                + ((" (tentei escolher \"%s\" na lista e não achei)" % cliente_nome) if cliente_nome else
                                   " (o robô não sabe o cliente desta obra)"))
            msg = out["pendencia"] + ". " + msg
            alertar_cliente_vazio(obra_id, log)
        out["msg"] = msg
        if sit == "ERRO":
            out["passo"] = passo
        return sit, out
    except ErroPasso as e:
        return "ERRO", dict(robo, passo=e.passo, msg="modo NOVO parou no passo %s: %s%s" % (
            e.passo, e, "" if robo["removido"] else " — nada foi removido"))
    except Exception as e:
        return "ERRO", dict(robo, passo=passo, msg="modo NOVO parou no passo %s: %s%s" % (
            passo, str(e)[:300], "" if robo["removido"] else " — nada foi removido"))


def _alerta_pelo_portal(pid: str, corpo: dict) -> bool:
    """22/12: o mesmo interruptor do robô de obras (robo_fila.py do clone). True = gravado no banco; False = Notion."""
    import sys
    clone = os.environ.get("PORTAL_CLONE", "").strip()       # o rodar_orcamento.py põe
    if not clone:
        return False
    for p in (clone, os.path.join(clone, "servidor")):
        if p not in sys.path:
            sys.path.append(p)
    try:
        import notion_portal
        import robo_fila
    except ImportError:
        return False
    env = dict(os.environ)
    if not robo_fila.aplicar_copia(env, "obras", "robo_mc_obras.py"):
        return False
    return notion_portal.Portal(env).atender("PATCH", "/pages/" + pid, corpo, origem="robo_mc_orcamento.py") is not None


def alertar_cliente_vazio(obra_id: str, log=print) -> None:
    """Igual aos robôs de obras: o problema vai para a coluna MC ERRO da obra no Notion (vira alerta na aba Obras)."""
    token = os.environ.get("NOTION_TOKEN", "").strip()
    if not token:
        log("  aviso: sem NOTION_TOKEN — o alerta do cliente vazio ficou só no portal (robo.msg)")
        return
    import datetime as dt
    import json
    import urllib.request
    texto = "Cliente vazio no orçamento novo — vincule o cliente na obra no MC (robô do orçamento, %s)" % (
        dt.datetime.now(dt.timezone(dt.timedelta(hours=-3))).strftime("%d/%m %H:%M"))
    pid = re.sub(r"[^0-9a-f]", "", obra_id.lower())
    pid = "%s-%s-%s-%s-%s" % (pid[:8], pid[8:12], pid[12:16], pid[16:20], pid[20:32])
    props = {"properties": {"MC ERRO": {"rich_text": [{"text": {"content": texto}}]}}}
    try:
        if _alerta_pelo_portal(pid, props):
            log("  alerta MC ERRO gravado na obra (cliente vazio), pelo portal")
            return
    except Exception as e:
        log("  aviso: não gravei o alerta no portal: %s" % str(e)[:150])
        return
    corpo = json.dumps(props).encode("utf-8")
    req = urllib.request.Request("https://api.notion.com/v1/pages/" + pid, data=corpo, method="PATCH")
    req.add_header("Authorization", "Bearer " + token)
    req.add_header("Notion-Version", "2022-06-28")
    req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            r.read()
        log("  alerta MC ERRO gravado na obra (cliente vazio)")
    except Exception as e:
        log("  aviso: não gravei o alerta no Notion: %s" % str(e)[:150])
