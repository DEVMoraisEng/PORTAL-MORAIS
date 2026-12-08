# Base de corretores e imobiliárias — plano de execução

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A base CORRETORES – CONTRATO passa a separar corretor de imobiliária (TIPO), dizer se o corretor é de imobiliária ou "Mercado" (SITUAÇÃO) e qual a imobiliária atual dele (IMOBILIÁRIA ATUAL); a tela do contrato da casa de rua deixa escolher/cadastrar a imobiliária na hora, gravando na venda (vale para sempre) e no corretor (vale para as próximas).

**Architecture:** Sem base nova: 3 colunas na base que o portal já lê em 25 pontos. Backend no Apps Script PORTAL-VENDA (`venda/GerarContrato.gs`, roteador `venda/PortalVenda.gs`), tela em `venda-dossie.js`. A venda continua guardando CORRETOR/IMOBILIÁRIA (lista) — nenhuma leitura deduz a imobiliária de venda antiga pela IMOBILIÁRIA ATUAL. Arrumação inicial por um script Python que só mostra (padrão) ou grava (`--gravar`), com relatório HTML antes/depois.

**Tech Stack:** Google Apps Script (`.gs`, ES5), Notion API 2022-06-28, JS de navegador ES5 (`venda-dossie.js`), testes `node --test` com o Notion falso (`venda/testes/fakes.mjs`, `contrato-cenario.mjs`), Python 3.14 + pytest para o script.

**Spec:** `docs/superpowers/specs/2026-12-08-base-corretores-design.html`

## Global Constraints

- Repositório PÚBLICO: testes e exemplos só com dados inventados (nada de nome, CPF, CNPJ ou CRECI reais).
- Colunas novas, nomes exatos: `TIPO` (select: `CORRETOR`, `IMOBILIÁRIA`), `SITUAÇÃO` (select: `IMOBILIÁRIA`, `MERCADO`), `IMOBILIÁRIA ATUAL` (relation com a própria base, `single_property`).
- Valor "Mercado" na venda: `IMOBILIÁRIA = MERCADO` (opção que já existe).
- Casa de rua apenas; condomínio não muda.
- Pré-contrato nunca trava por dado do corretor/imobiliária (regra de 03/12); o final pede o que falta na própria tela.
- Documento de 14 dígitos = CNPJ ("CNPJ nº"); 11 = CPF.
- Toda mudança de backend sobe `VERSAO_VENDA` (hoje `venda-v64` → `venda-v65`) e o teste de ping em `venda/testes/portal-venda.test.mjs`; toda mudança de tela sobe `venda-dossie.js?v=` em `vendas.html` e `simulacoes.html` (hoje 110 → 111) e o `CACHE` do `sw.js` (hoje `portal-morais-v489` → `v490`). Conferir os números na `origin/main` na hora de commitar — outra sessão pode ter subido.
- Tela pronta só conferida em 360x800, 375x812, 414x896, 1366x768 e 1920x1080: `scrollWidth <= innerWidth`, toque ≥ 44 px, input ≥ 16 px, print em 375x812.
- Suíte: `node --test venda/testes/*.test.mjs` (não aceita diretório). Falhas que já existem na main e não são desta entrega: "a página está ligada…" e "ligação: o clique chama… cache offline subiu".
- Produção (Apps Script, Pages e dados da base) só com o "sobe" do Gustavo; dados de produção só depois de ele aprovar o relatório antes/depois.

## Review Focus

1. Venda antiga cujo corretor mudou de imobiliária: o estado/contrato dessa venda continua com a IMOBILIÁRIA da própria venda — nunca a atual do corretor.
2. Corretor sem linha no cadastro (só existe na lista da venda): escolher a imobiliária cria a linha dele (TIPO CORRETOR) em vez de falhar.
3. Corretor com cadastro duplicado (dois títulos/apelidos casam): a escolha grava só na venda e avisa "cadastro duplicado", sem gravar em linha errada.
4. Base sem as colunas novas (produção antes da arrumação): tudo continua funcionando como hoje — lista de imobiliárias vem pelo CNPJ, e a gravação no corretor é pulada com aviso, não erro.
5. Venda marcada MERCADO com CORRETOR_MODO = IMOBILIARIA gravado de antes: o contrato sai só com o corretor.

---

### Task 1: Script de arrumação da base (só mostra / grava)

**Files:**
- Create: `venda/ferramentas/base_corretores_tipo.py`
- Test: `tests/test_base_corretores_tipo.py`

**Interfaces:**
- Produces: `chave(s)`, `tipo_por_documento(doc) -> "CORRETOR"|"IMOBILIÁRIA"|""`, `plano_colunas(props_db, db_id) -> dict`, `plano_linhas(linhas, vendas) -> dict`, `relatorio_html(plano) -> str`. Linha = `{"id","titulo","apelidos":[...],"doc","tipo","situacao","atual_id"}`; venda = `{"corretor","imobiliaria","data"}` (data ISO).

- [ ] **Step 1: Write the failing test**

```python
# tests/test_base_corretores_tipo.py — dados inventados
import importlib.util, pathlib
spec = importlib.util.spec_from_file_location("bct", pathlib.Path(__file__).parents[1] / "venda/ferramentas/base_corretores_tipo.py")
bct = importlib.util.module_from_spec(spec); spec.loader.exec_module(bct)

def L(i, titulo, doc="", apelidos=(), tipo="", situacao="", atual_id=""):
    return {"id": f"l{i}", "titulo": titulo, "apelidos": list(apelidos), "doc": doc, "tipo": tipo, "situacao": situacao, "atual_id": atual_id}

def test_tipo_por_documento():
    assert bct.tipo_por_documento("11.222.333/0001-81") == "IMOBILIÁRIA"
    assert bct.tipo_por_documento("123.456.789-09") == "CORRETOR"
    assert bct.tipo_por_documento("") == ""

def test_plano_colunas_cria_as_tres_e_nao_troca_tipo_errado():
    p = bct.plano_colunas({"NOME": {"type": "title"}, "TIPO": {"type": "rich_text"}}, "db-x")
    assert p["tipo_errado"] == [("TIPO", "rich_text")]
    assert set(p["criar"]) == {"SITUAÇÃO", "IMOBILIÁRIA ATUAL"}
    assert p["criar"]["IMOBILIÁRIA ATUAL"] == {"relation": {"database_id": "db-x", "type": "single_property", "single_property": {}}}

def test_plano_linhas_venda_mais_recente_decide():
    linhas = [L(1, "FULANO TESTE", "123.456.789-09", ["FULANO"]), L(2, "EXEMPLO IMOVEIS LTDA", "11.222.333/0001-81", ["EXEMPLO"]),
              L(3, "BELTRANO TESTE", "987.654.321-00"), L(4, "SEM DOC")]
    vendas = [{"corretor": "FULANO", "imobiliaria": "MERCADO", "data": "2026-01-10"},
              {"corretor": "FULANO", "imobiliaria": "EXEMPLO", "data": "2026-11-02"},
              {"corretor": "BELTRANO TESTE", "imobiliaria": "NOVA IMOB", "data": "2026-10-01"}]
    p = bct.plano_linhas(linhas, vendas)
    assert p["tipo"] == {"l1": "CORRETOR", "l2": "IMOBILIÁRIA", "l3": "CORRETOR"}
    assert p["sem_documento"] == ["SEM DOC"]
    assert p["corretor"]["l1"] == {"situacao": "IMOBILIÁRIA", "atual": "l2"}
    assert p["imobiliarias_novas"] == ["NOVA IMOB"]
    assert p["corretor"]["l3"] == {"situacao": "IMOBILIÁRIA", "atual": "NOVA IMOB"}   # liga depois de criar

def test_mercado_e_nao_sobrescreve_o_que_ja_tem():
    linhas = [L(1, "FULANO TESTE", "123.456.789-09", tipo="CORRETOR", situacao="IMOBILIÁRIA", atual_id="l9"), L(2, "CICLANO", "111.222.333-44")]
    vendas = [{"corretor": "FULANO TESTE", "imobiliaria": "MERCADO", "data": "2026-11-01"},
              {"corretor": "CICLANO", "imobiliaria": "MERCADO", "data": "2026-11-01"}]
    p = bct.plano_linhas(linhas, vendas)
    assert "l1" not in p["tipo"] and "l1" not in p["corretor"]          # já preenchido: não mexe
    assert p["corretor"]["l2"] == {"situacao": "MERCADO", "atual": ""}

def test_relatorio_html_tem_contagens_sem_documento_e_escapa():
    p = {"tipo": {"l1": "CORRETOR"}, "sem_documento": ["<X>"], "corretor": {}, "imobiliarias_novas": [], "titulos": {"l1": "A"}}
    h = bct.relatorio_html(p)
    assert "1 linha" in h and "&lt;X&gt;" in h
```

- [ ] **Step 2: Run test to verify it fails**

Run: `py -3.14 -m pytest tests/test_base_corretores_tipo.py -q`
Expected: FAIL (arquivo do script não existe).

- [ ] **Step 3: Write minimal implementation**

```python
# -*- coding: utf-8 -*-
"""Arrumação da base CORRETORES – CONTRATO (Gustavo, 08/12/2026): colunas TIPO, SITUAÇÃO e IMOBILIÁRIA ATUAL.

Uso (teste primeiro, depois produção — produção só com o relatório aprovado pelo Gustavo):
    py -3.14 venda/ferramentas/base_corretores_tipo.py <id CORRETORES> <id VENDAS> <arquivo do token> --relatorio saida.html
        -> só MOSTRA (padrão): o que criaria e preencheria, e grava o relatório HTML
    ... --gravar
        -> cria as colunas que faltam, as imobiliárias que só existem na lista da VENDAS e preenche o que está vazio
Nunca sobrescreve campo já preenchido. Coluna com o nome certo e tipo errado: avisa e para.
O token fica fora do repositório e nunca é impresso. Repositório público: nenhum dado real aqui.
"""
import argparse, html, json, pathlib, sys, unicodedata, urllib.request

NOTION, VERSAO = "https://api.notion.com/v1", "2022-06-28"
COLUNAS = {"TIPO": ("select", ["CORRETOR", "IMOBILIÁRIA"]), "SITUAÇÃO": ("select", ["IMOBILIÁRIA", "MERCADO"]),
           "IMOBILIÁRIA ATUAL": ("relation", None)}


def chave(s):
    t = unicodedata.normalize("NFD", str(s or ""))
    t = "".join(c for c in t if unicodedata.category(c) != "Mn")
    return " ".join(t.upper().split())


def tipo_por_documento(doc):
    n = len("".join(c for c in str(doc or "") if c.isdigit()))
    return "IMOBILIÁRIA" if n == 14 else "CORRETOR" if n == 11 else ""


def plano_colunas(props_db, db_id):
    por = {chave(n): (n, (p or {}).get("type")) for n, p in (props_db or {}).items()}
    criar, errado = {}, []
    for nome, (tipo, opcoes) in COLUNAS.items():
        achou = por.get(chave(nome))
        if achou and achou[1] != tipo:
            errado.append((achou[0], achou[1]))
        elif not achou:
            criar[nome] = ({"select": {"options": [{"name": o} for o in opcoes]}} if tipo == "select" else
                           {"relation": {"database_id": db_id, "type": "single_property", "single_property": {}}})
    return {"criar": criar, "tipo_errado": errado}


def _achar(linhas, nome):
    """Como o portal (ctrAcharCorretor_): título igual primeiro, depois APELIDO; 2 ou mais = None."""
    k = chave(nome)
    if not k:
        return None
    for campo in ("titulo", "apelidos"):
        ach = [l for l in linhas if (chave(l["titulo"]) == k if campo == "titulo" else k in [chave(a) for a in l["apelidos"]])]
        if len(ach) == 1:
            return ach[0]
        if len(ach) > 1:
            return None
    return None


def plano_linhas(linhas, vendas):
    tipo, sem_doc = {}, []
    for l in linhas:
        t = l["tipo"] or tipo_por_documento(l["doc"])
        if not t:
            sem_doc.append(l["titulo"])
        elif not l["tipo"]:
            tipo[l["id"]] = t
    tipo_final = {l["id"]: (l["tipo"] or tipo.get(l["id"], "")) for l in linhas}
    ultima = {}
    for v in sorted(vendas, key=lambda v: v.get("data") or ""):
        if v.get("corretor"):
            ultima[chave(v["corretor"])] = v
    corretor, novas = {}, []
    for k, v in ultima.items():
        lc = _achar(linhas, k)
        if not lc or tipo_final.get(lc["id"]) != "CORRETOR" or lc["situacao"]:
            continue
        imob = (v.get("imobiliaria") or "").strip()
        if not imob:
            continue
        if chave(imob) == "MERCADO":
            corretor[lc["id"]] = {"situacao": "MERCADO", "atual": ""}
            continue
        li = _achar(linhas, imob)
        if li is None and chave(imob) not in [chave(n) for n in novas]:
            novas.append(imob)
        corretor[lc["id"]] = {"situacao": "IMOBILIÁRIA", "atual": li["id"] if li else imob}
    return {"tipo": tipo, "sem_documento": sem_doc, "corretor": corretor, "imobiliarias_novas": novas,
            "titulos": {l["id"]: l["titulo"] for l in linhas}}


def relatorio_html(p):
    e, tit = html.escape, p.get("titulos", {})
    n = len(p["tipo"])
    corpo = [f"<h1>Base de corretores — o que a arrumação faz</h1>",
             f"<p>TIPO preenchido em {n} linha{'s' if n != 1 else ''}; {len(p['corretor'])} corretor(es) com situação; "
             f"{len(p['imobiliarias_novas'])} imobiliária(s) nova(s).</p>",
             "<h2>Sem documento (a Juliana diz o tipo)</h2><ul>" + "".join(f"<li>{e(t)}</li>" for t in p["sem_documento"]) + "</ul>",
             "<h2>Imobiliárias novas (sem CNPJ)</h2><ul>" + "".join(f"<li>{e(t)}</li>" for t in p["imobiliarias_novas"]) + "</ul>",
             "<h2>Corretores</h2><table border=1><tr><th>Corretor</th><th>Situação</th><th>Imobiliária atual</th></tr>" +
             "".join(f"<tr><td>{e(tit.get(i, i))}</td><td>{e(c['situacao'])}</td><td>{e(tit.get(c['atual'], c['atual']))}</td></tr>"
                     for i, c in p["corretor"].items()) + "</table>"]
    return "<!DOCTYPE html><meta charset=utf-8><title>Arrumação da base de corretores</title>" + "".join(corpo)
```

Acrescentar no mesmo arquivo a parte de rede (sem teste automático; conferida no TESTE na Task 6): `_pedir(metodo, caminho, token, corpo)` igual ao de `criar_colunas_corretor_pagamento.py`; `_ler_base(db, token)` paginando `/databases/{id}/query` e convertendo cada página em linha (`titulo` = title; `apelidos` = APELIDO separado por `,`/`;`; `doc` = CPF/CNPJ; `tipo`/`situacao` = select; `atual_id` = 1º id da relação); `_ler_vendas(db, token)` → `{"corretor","imobiliaria","data"}` com `data` = `DATA DA VENDA` ou, sem ela, `created_time`; `main()` com argparse (`--relatorio`, `--gravar`): sempre escreve o relatório; com `--gravar` faz `PATCH /databases/{id}` com `plano_colunas()["criar"]` (para se houver `tipo_errado`), cria as imobiliárias novas (`POST /pages`, título + `TIPO=IMOBILIÁRIA` + `APELIDO` = nome da lista), e `PATCH /pages/{id}` só com os campos vazios (TIPO, SITUAÇÃO, IMOBILIÁRIA ATUAL — resolvendo os nomes de imobiliária nova pelos ids recém-criados). Imprime só contagens.

- [ ] **Step 4: Run test to verify it passes**

Run: `py -3.14 -m pytest tests/test_base_corretores_tipo.py -q`
Expected: 5 passed.

- [ ] **Step 5: Commit**

```bash
git add venda/ferramentas/base_corretores_tipo.py tests/test_base_corretores_tipo.py
git commit -m "Base de corretores: script de arrumação (TIPO, SITUAÇÃO, IMOBILIÁRIA ATUAL) com relatório"
```

---

### Task 2: Backend — tipo, lista de imobiliárias e Mercado no estado do contrato

**Files:**
- Modify: `venda/GerarContrato.gs` (`ctrIntermediador_` ~1309, `ctrIntermediadorEstado_` ~1333, `escolherCorretorContrato_` ~1339, `ctrValorCadastro_` ~1362, `CTR_TIPOS_GRAVAVEIS`)
- Test: `venda/testes/base-corretores.test.mjs` (novo)

**Interfaces:**
- Produces (GerarContrato.gs):
  - `ctrTipoLinha_(c) -> "CORRETOR"|"IMOBILIARIA"|""` (`c` = `ctrPorChave_(props)`; TIPO da linha, senão pelo CPF/CNPJ).
  - `ctrImobiliariasDaBase_(linhas) -> [{id, nome}]` (linhas tipo IMOBILIARIA, ordenadas por nome).
  - `ctrEhMercado_(imob) -> boolean` (`RegrasVenda.chave(imob) === "MERCADO"`).
  - `ctrIntermediadorEstado_` passa a devolver também `{ mercado, situacao, imobiliariaAtual: {id,nome}|null, imobiliarias: [{id,nome}], sugerida: {id,nome}|null, duplicado }`.
  - `ctrValorCadastro_("relation", id)` → `{ relation: [{ id }] }`; `CTR_TIPOS_GRAVAVEIS.relation = 1`.

- [ ] **Step 1: Write the failing test**

```js
/* 08/12/2026 (Gustavo): base de corretores — TIPO, SITUAÇÃO (IMOBILIÁRIA/MERCADO), IMOBILIÁRIA ATUAL. Só dados inventados. */
import test from "node:test";
import assert from "node:assert/strict";
import { tokenDe, PAGE, cenario, tit, sel, rt, rel, CORRETOR, mescla, colunasVenda } from "./contrato-cenario.mjs";

const ESQ = { NOME: "title", CRECI: "rich_text", "CPF/CNPJ": "rich_text", APELIDO: "rich_text", "E-MAIL": "email",
  "CRECI - DOCUMENTO": "files", TIPO: "select", "SITUAÇÃO": "select", "IMOBILIÁRIA ATUAL": "relation" };
const IMOB_A = { NOME: tit("EXEMPLO IMOVEIS LTDA"), "CPF/CNPJ": rt("11.222.333/0001-81"), APELIDO: rt("EXEMPLO"), TIPO: sel("IMOBILIÁRIA") };
const IMOB_B = { NOME: tit("OUTRA IMOB LTDA"), "CPF/CNPJ": rt("22.333.444/0001-90"), APELIDO: rt("OUTRA") };   /* sem TIPO: vale o CNPJ */
const PESSOA = (extra = {}) => mescla(CORRETOR, Object.assign({ NOME: tit("FULANO DE TAL"), APELIDO: rt("Corretor Teste"), TIPO: sel("CORRETOR") }, extra));
const chamar = (c, x) => c.g.chamar(Object.assign({ token: tokenDe(), pageId: PAGE }, x));

function cen(venda, linhas, esq = ESQ) {
  const colunas = Object.assign(colunasVenda(), { "IMOBILIÁRIA": { tipo: "select", opcoes: ["EXEMPLO", "OUTRA", "MERCADO"] } });
  return cenario({ colunas, venda: Object.assign({ CORRETOR: sel("Corretor Teste") }, venda),
    bases: { "db-corr": structuredClone(linhas) }, esquemas: { "db-corr": esq } });
}
const interm = (c) => c.acao("contratoEstado").intermediador;

test("estado traz as imobiliárias da base (TIPO ou CNPJ), sem corretores", () => {
  const c = cen({}, [PESSOA(), IMOB_A, IMOB_B]);
  assert.deepEqual(interm(c).imobiliarias.map((x) => x.nome), ["EXEMPLO IMOVEIS LTDA", "OUTRA IMOB LTDA"]);
});

test("venda sem imobiliária: sugere a IMOBILIÁRIA ATUAL do corretor (não grava sozinho)", () => {
  const c = cen({}, [PESSOA({ "SITUAÇÃO": sel("IMOBILIÁRIA"), "IMOBILIÁRIA ATUAL": rel("db-corr-linha-1") }), IMOB_A]);
  const im = interm(c);
  assert.equal(im.imobiliaria, "");
  assert.deepEqual(im.sugerida, { id: "db-corr-linha-1", nome: "EXEMPLO IMOVEIS LTDA" });
  assert.equal(c.n.patches.length, 0);
});

test("venda antiga com outra imobiliária: vale a da venda, mesmo o corretor tendo mudado", () => {
  const c = cen({ "IMOBILIÁRIA": sel("OUTRA") }, [PESSOA({ "SITUAÇÃO": sel("IMOBILIÁRIA"), "IMOBILIÁRIA ATUAL": rel("db-corr-linha-1") }), IMOB_A, IMOB_B]);
  const im = interm(c);
  assert.equal(im.imobiliaria, "OUTRA");
  assert.equal(im.sugerida, null);
});

test("MERCADO na venda: modo forçado a CORRETOR mesmo com CORRETOR_MODO antigo", () => {
  const c = cen({ "IMOBILIÁRIA": sel("MERCADO") }, [PESSOA()]);
  c.g.props["CORRETOR_MODO_" + PAGE.replace(/-/g, "")] = "IMOBILIARIA";
  const im = interm(c);
  assert.equal(im.mercado, true); assert.equal(im.modo, "CORRETOR");
  const r = chamar(c, { action: "escolherCorretorContrato", modo: "AMBOS" });
  assert.equal(r.ok, false); assert.match(r.erros[0], /Mercado/);
});

test("base sem as colunas novas: lista pelo CNPJ e nada quebra", () => {
  const velho = { NOME: "title", CRECI: "rich_text", "CPF/CNPJ": "rich_text", APELIDO: "rich_text", "E-MAIL": "email" };
  const sem = (l) => { const x = structuredClone(l); delete x.TIPO; return x; };
  const c = cen({}, [sem(PESSOA()), sem(IMOB_A)], velho);
  assert.deepEqual(interm(c).imobiliarias.map((x) => x.nome), ["EXEMPLO IMOVEIS LTDA"]);
  assert.equal(interm(c).sugerida, null);
});
```

Observação para o executor: conferir em `contrato-cenario.mjs`/`fakes.mjs` como o teste lê e grava as Propriedades do script (`c.g.props` acima é o nome provável; usar o que o cenário expõe — em `corretor-nome-e-docs.test.mjs` o modo é gravado pela ação `escolherCorretorContrato`, então, se não houver acesso direto, gravar o modo IMOBILIARIA **antes** de trocar a venda para MERCADO com `c.n.pagina.properties["IMOBILIÁRIA"]`). Conferir também se `CORRETOR` do cenário é `db-corr-linha-0` (a linha 0 é a PESSOA nos testes acima).

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test venda/testes/base-corretores.test.mjs`
Expected: FAIL (`imobiliarias` undefined).

- [ ] **Step 3: Write minimal implementation**

Em `venda/GerarContrato.gs`, logo depois de `ctrNomeImobiliaria_`:

```js
/* 08/12/2026 (Gustavo): base de corretores — TIPO (CORRETOR/IMOBILIÁRIA), SITUAÇÃO (IMOBILIÁRIA/MERCADO) e
 * IMOBILIÁRIA ATUAL (relação com a própria base). Sem histórico de datas: a venda guarda a IMOBILIÁRIA que valeu nela
 * e NUNCA é deduzida da IMOBILIÁRIA ATUAL do corretor (que só sugere, para venda ainda sem imobiliária). */
function ctrEhMercado_(imob) { return RegrasVenda.chave(imob) === "MERCADO"; }
function ctrTipoLinha_(c) {
  var t = RegrasVenda.chave(ctrTxt_(ctrCampo_(c, "TIPO")));
  if (t === "IMOBILIARIA" || t === "CORRETOR") return t;
  var n = ctrTxt_(ctrCampo_(c, "CPF/CNPJ")).replace(/\D/g, "").length;
  return n === 14 ? "IMOBILIARIA" : n === 11 ? "CORRETOR" : "";
}
function ctrImobiliariasDaBase_(linhas) {
  return linhas.filter(function (l) { return ctrTipoLinha_(ctrPorChave_(l)) === "IMOBILIARIA"; })
    .map(function (l) { return { id: String(l.__id || ""), nome: ctrTitulo_(l) }; })
    .sort(function (a, b) { return a.nome < b.nome ? -1 : a.nome > b.nome ? 1 : 0; });
}
function ctrRelacaoId_(c, col) {
  var v = ctrCampo_(c, col);
  var lista = v && v.relation ? v.relation : Array.isArray(v) ? v : [];
  return lista.length ? String(lista[0].id || "") : "";
}
```

`ctrIntermediador_`: trocar `if ((modo !== "IMOBILIARIA" && modo !== "AMBOS") || !imob) modo = "CORRETOR";` por
`if ((modo !== "IMOBILIARIA" && modo !== "AMBOS") || !imob || ctrEhMercado_(imob)) modo = "CORRETOR";`

`ctrIntermediadorEstado_` (substituir o corpo):

```js
function ctrIntermediadorEstado_(pageId, pg) {
  var x = ctrIntermediador_(pageId, ctrPorChave_(pg.properties));
  var gravado = String(prop_(CTR_CORRETOR_MODO + ctrIdLimpo_(pageId)) || "");
  var r = { modo: x.modo, escolhido: gravado || "CORRETOR", corretor: x.corretor, imobiliaria: x.imobiliaria, nome: x.nome, pessoa: x.pessoa,
            mercado: ctrEhMercado_(x.imobiliaria), situacao: "", imobiliariaAtual: null, imobiliarias: [], sugerida: null, duplicado: false };
  if (!prop_("DB_CORRETORES")) return r;
  try {
    var linhas = ctrLinhasBase_(prop_("DB_CORRETORES"));
    r.imobiliarias = ctrImobiliariasDaBase_(linhas);
    var lc = ctrAcharCorretor_(linhas, x.corretor);
    if (lc && lc.duplicado) { r.duplicado = true; return r; }
    if (!lc) return r;
    r.situacao = RegrasVenda.chave(ctrTxt_(ctrCampo_(lc.c, "SITUAÇÃO")));
    var idAtual = ctrRelacaoId_(lc.c, "IMOBILIÁRIA ATUAL");
    var atual = r.imobiliarias.filter(function (i) { return i.id === idAtual; })[0] || null;
    r.imobiliariaAtual = atual;
    if (!x.imobiliaria) r.sugerida = r.situacao === "MERCADO" ? { id: "MERCADO", nome: "Mercado" } : atual;
  } catch (e) { ctrErro_("contrato: imobiliarias da base", e); }
  return r;
}
```

Conferir como `ctrCampo_` devolve uma coluna `relation` no código real e no falso (pode vir o objeto `{relation:[…]}` ou o array) — `ctrRelacaoId_` aceita os dois.

`escolherCorretorContrato_`: depois do teste de IMOBILIÁRIA vazia, acrescentar:

```js
  if (modo !== "CORRETOR" && ctrEhMercado_(ctrTxt_(ctrCampo_(ctrPorChave_(pg.properties), "IMOBILIÁRIA"))))
    return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["Corretor de Mercado (sem imobiliária): no contrato vai só o corretor"] };
```

`ctrValorCadastro_`: acrescentar `case "relation": return s ? { relation: [{ id: s }] } : { relation: [] };` e `relation: 1` em `CTR_TIPOS_GRAVAVEIS`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test venda/testes/base-corretores.test.mjs` → 5 pass. Depois `node --test venda/testes/*.test.mjs` → só as 2 falhas antigas.

- [ ] **Step 5: Commit**

```bash
git add venda/GerarContrato.gs venda/testes/base-corretores.test.mjs
git commit -m "Base de corretores: imobiliárias da base, sugerida pela atual e Mercado só com corretor"
```

---

### Task 3: Backend — ação `escolherImobiliariaVenda` (grava venda + corretor; cria imobiliária nova)

**Files:**
- Modify: `venda/GerarContrato.gs` (nova função depois de `escolherCorretorContrato_`; TIPO ao criar linha em `salvarCamposContrato_` grupos `corretor`/`corretorPessoa`)
- Modify: `venda/PortalVenda.gs` (lista de ações ~linha 40, `switch` ~linha 82, `VERSAO_VENDA` → `venda-v65`)
- Modify: `venda/testes/portal-venda.test.mjs` (ping `venda-v65`)
- Test: `venda/testes/base-corretores.test.mjs`

**Interfaces:**
- Consumes: `ctrImobiliariasDaBase_`, `ctrEhMercado_`, `ctrIntermediadorEstado_`, `ctrValorCadastro_("relation")` (Task 2).
- Produces: ação `escolherImobiliariaVenda` com `p.imobiliaria`: `{ id }` | `"MERCADO"` | `{ nova: { NOME, "CPF/CNPJ", CRECI, "E-MAIL" } }`. Resposta: `{ ok, intermediador, comissaoCorretor, desatualizado?, avisos: [string] }`.

- [ ] **Step 1: Write the failing test** (acrescentar em `base-corretores.test.mjs`)

```js
const escolher = (c, imobiliaria) => chamar(c, { action: "escolherImobiliariaVenda", imobiliaria });
const escritaCorretor = (c) => c.n.escritas.filter((e) => e.base === "db-corr" && e.linha === 0).at(-1);

test("escolher imobiliária da base: grava na venda (apelido) e no corretor (situação + atual)", () => {
  const c = cen({}, [PESSOA(), IMOB_A]);
  const r = escolher(c, { id: "db-corr-linha-1" });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(c.n.patches.at(-1)["IMOBILIÁRIA"].select.name, "EXEMPLO");
  const p = escritaCorretor(c).props;
  assert.equal(p["SITUAÇÃO"].select.name, "IMOBILIÁRIA");
  assert.deepEqual(p["IMOBILIÁRIA ATUAL"].relation, [{ id: "db-corr-linha-1" }]);
  assert.equal(r.intermediador.imobiliaria, "EXEMPLO");
});

test("Mercado: venda = MERCADO, corretor SITUAÇÃO MERCADO e atual vazia, modo volta a CORRETOR", () => {
  const c = cen({ "IMOBILIÁRIA": sel("EXEMPLO") }, [PESSOA({ "IMOBILIÁRIA ATUAL": rel("db-corr-linha-1") }), IMOB_A]);
  chamar(c, { action: "escolherCorretorContrato", modo: "IMOBILIARIA" });
  const r = escolher(c, "MERCADO");
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(c.n.patches.at(-1)["IMOBILIÁRIA"].select.name, "MERCADO");
  const p = escritaCorretor(c).props;
  assert.equal(p["SITUAÇÃO"].select.name, "MERCADO");
  assert.deepEqual(p["IMOBILIÁRIA ATUAL"].relation, []);
  assert.equal(r.intermediador.modo, "CORRETOR");
});

test("imobiliária nova: cria linha TIPO IMOBILIÁRIA com o nome e liga o corretor nela", () => {
  const c = cen({}, [PESSOA()]);
  const r = escolher(c, { nova: { NOME: "Imob Nova Ltda", "CPF/CNPJ": "33.444.555/0001-00", "E-MAIL": "a@exemplo.com" } });
  assert.equal(r.ok, true, JSON.stringify(r));
  const nova = c.n.escritas.find((e) => e.metodo === "POST").props;
  assert.equal(nova.NOME.title[0].text.content, "IMOB NOVA LTDA");
  assert.equal(nova.TIPO.select.name, "IMOBILIÁRIA");
  assert.equal(c.n.patches.at(-1)["IMOBILIÁRIA"].select.name, "IMOB NOVA LTDA");
});

test("corretor sem cadastro: cria a linha dele (TIPO CORRETOR) ao escolher", () => {
  const c = cen({ CORRETOR: sel("Sem Cadastro") }, [IMOB_A]);
  const r = escolher(c, { id: "db-corr-linha-0" });
  assert.equal(r.ok, true, JSON.stringify(r));
  const criada = c.n.escritas.find((e) => e.metodo === "POST").props;
  assert.equal(criada.NOME.title[0].text.content, "Sem Cadastro");
  assert.equal(criada.TIPO.select.name, "CORRETOR");
  assert.deepEqual(criada["IMOBILIÁRIA ATUAL"].relation, [{ id: "db-corr-linha-0" }]);
});

test("corretor duplicado: grava só a venda e avisa", () => {
  const c = cen({}, [PESSOA(), PESSOA({ NOME: tit("OUTRO FULANO") }), IMOB_A]);
  const r = escolher(c, { id: "db-corr-linha-2" });
  assert.equal(r.ok, true);
  assert.equal(c.n.patches.at(-1)["IMOBILIÁRIA"].select.name, "EXEMPLO");
  assert.equal(c.n.escritas.length, 0);
  assert.match(r.avisos[0], /duplicado/);
});

test("base sem as colunas novas: grava a venda e avisa que faltam colunas", () => {
  const velho = { NOME: "title", CRECI: "rich_text", "CPF/CNPJ": "rich_text", APELIDO: "rich_text", "E-MAIL": "email" };
  const c = cen({}, [PESSOA(), IMOB_A], velho);
  const r = escolher(c, { id: "db-corr-linha-1" });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.match(r.avisos.join(" "), /SITUAÇÃO|IMOBILIÁRIA ATUAL/);
});

test("id que não é imobiliária da base é recusado", () => {
  const c = cen({}, [PESSOA(), IMOB_A]);
  assert.equal(escolher(c, { id: "db-corr-linha-0" }).ok, false);
});
```

E em `portal-venda.test.mjs` trocar `venda-v64` por `venda-v65`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test venda/testes/base-corretores.test.mjs`
Expected: FAIL (ação desconhecida).

- [ ] **Step 3: Write minimal implementation**

```js
/* Ação "escolherImobiliariaVenda" (08/12/2026, Gustavo): p.imobiliaria = { id } | "MERCADO" | { nova: {NOME, "CPF/CNPJ", CRECI, "E-MAIL"} }.
 * Grava na VENDA (IMOBILIÁRIA: 1º apelido da linha, senão o título — vale para sempre nesta venda) e no CORRETOR
 * (SITUAÇÃO e IMOBILIÁRIA ATUAL — vale para as próximas). Corretor sem linha: cria (TIPO CORRETOR). Duplicado ou base
 * sem as colunas novas: grava só a venda e devolve avisos. Só casa de rua. */
function escolherImobiliariaVenda_(col, sess, p) {
  var info = {}, pg = ctrLerPaginaVenda_(p.pageId, info);
  if (info.base === "CONDOMINIO") return { ok: false, erro: "SO_CASA_DE_RUA" };
  if (!prop_("DB_CORRETORES")) return { ok: false, erro: "CADASTRO_NAO_CONFIGURADO" };
  var esc = p.imobiliaria, avisos = [], dbc = String(prop_("DB_CORRETORES")).split(",")[0].trim();
  var bc = ctrTiposDaBase_(dbc), tipos = bc.tipos, linhas = ctrLinhasBase_(prop_("DB_CORRETORES"));
  var mercado = esc === "MERCADO", alvo = null, nomeVenda = "";
  if (mercado) nomeVenda = "MERCADO";
  else if (esc && typeof esc === "object" && esc.id) {
    alvo = ctrImobiliariasDaBase_(linhas).filter(function (i) { return i.id === String(esc.id); })[0];
    if (!alvo) return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["Imobiliária: escolha uma da lista"] };
    var lAlvo = linhas.filter(function (l) { return String(l.__id) === alvo.id; })[0];
    var ap = ContratoVenda.apelidos(ctrTxt_(ctrCampo_(ctrPorChave_(lAlvo), "APELIDO")));
    nomeVenda = ap.length ? ctrTxt_(ctrCampo_(ctrPorChave_(lAlvo), "APELIDO")).split(/[;,]/)[0].trim() : alvo.nome;
  } else if (esc && typeof esc === "object" && esc.nova && typeof esc.nova === "object") {
    var nome = String(esc.nova.NOME || "").trim().toUpperCase();
    if (!nome) return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["Imobiliária nova: nome"] };
    if (ctrAcharCorretor_(linhas, nome)) return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["Imobiliária nova: já existe no cadastro — escolha na lista"] };
    var val = ContratoVenda.validarCampos({ corretor: { "CPF/CNPJ": esc.nova["CPF/CNPJ"] || "", CRECI: esc.nova.CRECI || "", "E-MAIL": esc.nova["E-MAIL"] || "" } });
    if (!val.ok) return { ok: false, erro: "CAMPOS_INVALIDOS", erros: val.erros };
    var pn = {}; pn[bc.titulo] = ctrValorCadastro_("title", nome);
    if (tipos[RegrasVenda.chave("TIPO")]) pn[tipos[RegrasVenda.chave("TIPO")].nome] = ctrValorCadastro_("select", "IMOBILIÁRIA");
    ["CPF/CNPJ", "CRECI", "E-MAIL"].forEach(function (k) {
      var v = String(esc.nova[k] || "").trim(), t = tipos[RegrasVenda.chave(k)];
      if (v && t) { var x = ctrValorCadastro_(t.tipo, v); if (x) pn[t.nome] = x; }
    });
    var criada = notion_("POST", "/pages", { parent: { database_id: dbc }, properties: pn });
    alvo = { id: String(criada.id || ""), nome: nome }; nomeVenda = nome;
  } else return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["Imobiliária: escolha uma opção"] };

  /* 1) a venda */
  var colImob = null; for (var n in pg.properties) if (RegrasVenda.chave(n) === RegrasVenda.chave("IMOBILIÁRIA")) colImob = n;
  if (!colImob) return { ok: false, erro: "COLUNA_FALTANDO", coluna: "IMOBILIÁRIA" };
  var pv = {}; pv[colImob] = { select: { name: nomeVenda.slice(0, 100) } };
  notion_("PATCH", "/pages/" + p.pageId, { properties: pv });
  if (mercado) PropertiesService.getScriptProperties().deleteProperty(CTR_CORRETOR_MODO + ctrIdLimpo_(p.pageId));

  /* 2) o corretor */
  var corretor = ctrTxt_(ctrCampo_(ctrPorChave_(pg.properties), "CORRETOR")).trim(), lc = ctrAcharCorretor_(linhas, corretor);
  var tSit = tipos[RegrasVenda.chave("SITUAÇÃO")], tAtual = tipos[RegrasVenda.chave("IMOBILIÁRIA ATUAL")];
  if (!tSit || !tAtual) avisos.push("O cadastro de corretores não tem as colunas SITUAÇÃO / IMOBILIÁRIA ATUAL: a imobiliária ficou só na venda.");
  else if (lc && lc.duplicado) avisos.push("Corretor com cadastro duplicado em CORRETORES – CONTRATO: a imobiliária ficou só na venda.");
  else if (corretor) {
    var pc = {};
    pc[tSit.nome] = ctrValorCadastro_("select", mercado ? "MERCADO" : "IMOBILIÁRIA");
    pc[tAtual.nome] = ctrValorCadastro_("relation", mercado ? "" : alvo.id);
    if (lc) notion_("PATCH", "/pages/" + lc.id, { properties: pc });
    else {
      pc[bc.titulo] = ctrValorCadastro_("title", corretor);
      if (tipos[RegrasVenda.chave("TIPO")]) pc[tipos[RegrasVenda.chave("TIPO")].nome] = ctrValorCadastro_("select", "CORRETOR");
      notion_("POST", "/pages", { parent: { database_id: dbc }, properties: pc });
    }
  }
  ctrLog_("escolherImobiliariaVenda " + String(p.pageId).slice(0, 8) + " " + (mercado ? "MERCADO" : "ok"));
  pg = ctrLerPaginaVenda_(p.pageId, {});
  var r = { ok: true, avisos: avisos, intermediador: ctrIntermediadorEstado_(p.pageId, pg) };
  try { r.comissaoCorretor = ctrComissaoCorretorEstado_(pg); } catch (e) { ctrErro_("escolherImobiliariaVenda comissao", e); }
  var pre = ctrLerPre_(p.pageId);
  if (pre && !pre.conferidoEm) r.desatualizado = ctrPreDesatualizado_(col, p, pre);
  return r;
}
```

Conferir o formato real de `ctrTiposDaBase_` (o código atual usa `bc.tipos[chave]` e `bc.titulo`; ver como `salvarCamposContrato_` ~1792 resolve nome e tipo da coluna e usar exatamente o mesmo acesso — se `tipos[chave]` for só a string do tipo, guardar o nome real pela varredura de `ctrTiposDaBase_`). Em `salvarCamposContrato_`, onde cria a linha do grupo `corretor` (modo IMOBILIARIA/AMBOS → `TIPO = IMOBILIÁRIA`; modo CORRETOR → `CORRETOR`) e do `corretorPessoa` (`CORRETOR`), acrescentar o TIPO quando a coluna existir.

`PortalVenda.gs`: incluir `"escolherImobiliariaVenda" /* 08/12 */` na lista de ações e `case "escolherImobiliariaVenda": return escolherImobiliariaVenda_(col, sess, p);`; `VERSAO_VENDA = "venda-v65"` com o comentário "v65: casa de rua — imobiliária escolhida/cadastrada na tela do contrato, grava na venda e no corretor (SITUAÇÃO, IMOBILIÁRIA ATUAL), Mercado só com corretor (08/12/2026); " na frente do v64.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test venda/testes/base-corretores.test.mjs venda/testes/portal-venda.test.mjs` → tudo passa. Suíte inteira → só as 2 falhas antigas.

- [ ] **Step 5: Commit**

```bash
git add venda/GerarContrato.gs venda/PortalVenda.gs venda/testes/base-corretores.test.mjs venda/testes/portal-venda.test.mjs
git commit -m "Base de corretores: escolherImobiliariaVenda grava venda e corretor, cria imobiliária nova"
```

---

### Task 4: Tela — bloco "Imobiliária" no contrato

**Files:**
- Modify: `venda-dossie.js` (`intermediadorDoEstado` ~728, `htmlIntermediador` ~733, handlers perto de `aoEscolherIntermediador` ~5143, ligação de eventos `data-interm`)
- Modify: `vendas.html`, `simulacoes.html` (`venda-dossie.js?v=111`), `sw.js` (`CACHE = "portal-morais-v490"`)
- Test: `venda/testes/base-corretores-ui.test.mjs` (novo)

**Interfaces:**
- Consumes: estado `intermediador` da Task 2; ação `escolherImobiliariaVenda` da Task 3.
- Produces: `D.htmlIntermediador(im, u, dis)` exportado (hoje não é — exportar junto de `entradasMexidas`), `data-imob` no `<select>`, valores `id` | `"MERCADO"` | `"__NOVA__"`; caixas `imobNova|NOME`, `imobNova|CPF/CNPJ`, `imobNova|CRECI`, `imobNova|E-MAIL`; botões `data-acao="c-imob-confirmar"` e `data-acao="c-imob-nova-salvar"`.

- [ ] **Step 1: Write the failing test**

```js
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const D = createRequire(import.meta.url)("../../venda-dossie.js");
const base = { modo: "CORRETOR", corretor: "Corretor Teste", imobiliaria: "", nome: "Corretor Teste", pessoa: "", mercado: false,
  situacao: "", imobiliariaAtual: null, sugerida: null, duplicado: false,
  imobiliarias: [{ id: "i1", nome: "EXEMPLO IMOVEIS LTDA" }, { id: "i2", nome: "OUTRA IMOB LTDA" }] };
const h = (x, u = {}) => D.htmlIntermediador(Object.assign({}, base, x), u, "");

test("sem imobiliária na venda o bloco aparece com a lista, Mercado e nova", () => {
  const s = h({});
  assert.match(s, /data-imob/); assert.match(s, /EXEMPLO IMOVEIS LTDA/); assert.match(s, /value="MERCADO"/); assert.match(s, /value="__NOVA__"/);
  assert.doesNotMatch(s, /data-interm/, "sem imobiliária não há escolha de quem vai no contrato");
});
test("sugerida vem marcada com botão Confirmar", () => {
  const s = h({ sugerida: { id: "i2", nome: "OUTRA IMOB LTDA" } });
  assert.match(s, /<option value="i2" selected/); assert.match(s, /data-acao="c-imob-confirmar"/); assert.match(s, /sugerida/i);
});
test("Mercado esconde as opções de imobiliária no contrato", () => {
  const s = h({ imobiliaria: "MERCADO", mercado: true });
  assert.match(s, /<option value="MERCADO" selected/); assert.doesNotMatch(s, /data-interm/); assert.match(s, /só o corretor/i);
});
test("venda com imobiliária mostra quem vai no contrato com os 3 modos", () => {
  const s = h({ imobiliaria: "EXEMPLO", modo: "IMOBILIARIA" });
  assert.match(s, /data-interm/); assert.match(s, /value="AMBOS"/);
});
test("nova imobiliária abre as 4 caixas com 16px e botão de 44px", () => {
  const s = h({}, { imobNova: true });
  ["NOME", "CPF/CNPJ", "CRECI", "E-MAIL"].forEach((k) => assert.match(s, new RegExp('data-campo="imobNova\\|' + k.replace("/", "\\/") + '"')));
  assert.match(s, /data-acao="c-imob-nova-salvar"[^>]*min-height:44px/);
});
test("nome com < é escapado", () => {
  assert.doesNotMatch(h({ imobiliarias: [{ id: "x", nome: "<b>X" }] }), /<b>X/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test venda/testes/base-corretores-ui.test.mjs` → FAIL (`htmlIntermediador` não exportado).

- [ ] **Step 3: Write minimal implementation**

`intermediadorDoEstado` passa a copiar os campos novos:

```js
  function intermediadorDoEstado(x) {
    if (!x || typeof x !== "object") return null;
    var io = function (i) { return i && typeof i === "object" && i.id ? { id: String(i.id), nome: String(i.nome || "") } : null; };
    return { modo: ["IMOBILIARIA", "AMBOS"].indexOf(x.modo) >= 0 ? x.modo : "CORRETOR", corretor: String(x.corretor || ""),
             imobiliaria: String(x.imobiliaria || ""), nome: String(x.nome || ""), pessoa: String(x.pessoa || ""),
             mercado: x.mercado === true, situacao: String(x.situacao || ""), duplicado: x.duplicado === true,
             imobiliariaAtual: io(x.imobiliariaAtual), sugerida: io(x.sugerida),
             imobiliarias: (Array.isArray(x.imobiliarias) ? x.imobiliarias : []).map(io).filter(Boolean) };
  }
```

`htmlIntermediador` (substituir):

```js
  /* 08/12/2026 (Gustavo): base de corretores — a imobiliária se escolhe (ou cadastra) aqui; grava na venda e no corretor.
     Mercado = sem imobiliária: no contrato vai só o corretor. */
  function htmlIntermediador(im, u, dis) {
    if (!im || (!im.corretor && !im.imobiliaria)) return "";
    u = u || {};
    var ocupado = u.ocupadoContrato === "intermediador" || u.ocupadoContrato === "imobiliaria";
    var d = dis || (ocupado ? " disabled" : "");
    var chaveVenda = String(im.imobiliaria || "").toUpperCase();
    var marcado = im.mercado ? "MERCADO" : (im.sugerida && !im.imobiliaria ? im.sugerida.id : "");
    var lista = (im.imobiliarias || []).slice();
    var achadaNaLista = false;
    var ops = lista.map(function (i) {
      var sel = i.id === marcado || (!marcado && chaveVenda && i.nome.toUpperCase().indexOf(chaveVenda) === 0);
      if (sel) achadaNaLista = true;
      return '<option value="' + esc(i.id) + '"' + (sel ? " selected" : "") + ">" + esc(i.nome) + "</option>";
    });
    var h = '<div class="dz-linha"><label class="dz-rot" for="dz-imob">Imobiliária</label><select id="dz-imob" data-imob style="font-size:16px;min-height:44px"' + d + ">";
    if (im.imobiliaria && !im.mercado && !achadaNaLista) h += '<option value="" selected>' + esc(im.imobiliaria) + " (como está na venda)</option>";
    else if (!im.imobiliaria && !marcado) h += '<option value="" selected>— escolha —</option>';
    h += ops.join("") + '<option value="MERCADO"' + (marcado === "MERCADO" ? " selected" : "") + ">Mercado (sem imobiliária)</option>" +
      '<option value="__NOVA__"' + (u.imobNova ? " selected" : "") + ">+ Imobiliária nova…</option></select></div>";
    if (im.sugerida && !im.imobiliaria)
      h += '<div class="dz-linha dz-nota">Sugerida pela imobiliária atual do corretor. <button type="button" class="bt bt-mini" data-acao="c-imob-confirmar" style="min-height:44px"' + d + ">Confirmar</button></div>";
    if (u.imobNova) {
      h += [["NOME", "Nome (razão social)"], ["CPF/CNPJ", "CNPJ"], ["CRECI", "CRECI PJ"], ["E-MAIL", "E-mail"]].map(function (c) {
        return '<div class="dz-linha"><label class="dz-rot">' + esc(c[1]) + '</label><input data-campo="imobNova|' + c[0] + '" style="font-size:16px;min-height:44px;width:100%;box-sizing:border-box"' + d + "></div>";
      }).join("") + '<div class="dz-linha"><button type="button" class="bt bt-mini" data-acao="c-imob-nova-salvar" style="min-height:44px"' + d + ">Cadastrar imobiliária</button></div>";
    }
    if (ocupado) h += '<div class="dz-linha"><b>salvando…</b></div>';
    if (im.mercado) return h + '<div class="dz-msg dz-nota">Corretor de Mercado: no contrato vai só o corretor.</div>';
    if (!im.imobiliaria) return h;
    var modos = [["CORRETOR", "Só o corretor" + (im.corretor ? " (" + im.corretor + ")" : "")], ["IMOBILIARIA", "Só a imobiliária (" + im.imobiliaria + ")"], ["AMBOS", "A imobiliária e o corretor"]];
    h += '<div class="dz-linha"><label class="dz-rot" for="dz-interm">Quem vai no contrato</label><select id="dz-interm" data-interm style="font-size:16px;min-height:44px"' + d + ">" +
      modos.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === im.modo ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("") + "</select></div>";
    if (im.modo !== "CORRETOR")
      h += '<div class="dz-msg dz-nota">No contrato: ' + esc(im.nome) + (im.pessoa ? ", representada por seu corretor " + esc(im.pessoa) : "") +
        ". Os dados (CRECI, CNPJ, e-mail) vêm do cadastro de " + esc(im.nome) + " em CORRETORES – CONTRATO.</div>";
    return h;
  }
```

Handlers (junto de `aoEscolherIntermediador`), no mesmo padrão de `seqC`/`vivo()`/limpeza do rascunho `corretor(Pessoa)?|`:

```js
    /* 08/12/2026: imobiliária da venda — grava na venda e no corretor (escolherImobiliariaVenda) */
    async function aoEscolherImobiliaria(valor, nova) {
      if (!raiz || uiC.ocupadoContrato || !vivo()) return;
      if (valor === "__NOVA__" && !nova) { uiC.imobNova = true; pintar(); return; }
      if (!valor && !nova) return;
      uiC.ocupadoContrato = "imobiliaria"; uiC.msg = ""; uiC.msgCorretor = ""; pintar();
      Object.keys(uiC.rascunho).forEach(function (k) { if (/^corretor(Pessoa)?\|/.test(k)) delete uiC.rascunho[k]; });
      var seq = ++seqC;
      var r = await chamarVenda({ action: "escolherImobiliariaVenda", pageId: pageId, imobiliaria: nova ? { nova: nova } : (valor === "MERCADO" ? "MERCADO" : { id: valor }) });
      if (seq !== seqC || !vivo()) return;
      uiC.ocupadoContrato = null;
      if (r.ok) {
        uiC.imobNova = false;
        if (estadoC) {
          var im = intermediadorDoEstado(r.intermediador); if (im) estadoC.intermediador = im;
          var cc = comissaoDoEstado(r.comissaoCorretor); if (cc) estadoC.comissaoCorretor = cc;
          if (r.desatualizado && estadoC.pre && etapaContrato(estadoC) === "PRE") estadoC.pre.desatualizado = true;
        }
        uiC.msg = "Imobiliária salva na venda" + ((r.avisos || []).length ? ". " + r.avisos.join(" ") : " e no cadastro do corretor.") + " Gere a prévia do contrato de novo.";
      } else uiC.msg = mensagemContrato(r);
      pintar();
    }
```

Ligação: no `change` que já trata `[data-interm]`, acrescentar `[data-imob]` → `aoEscolherImobiliaria(el.value)`; no `click` de `data-acao`: `c-imob-confirmar` → `aoEscolherImobiliaria(raiz.querySelector("[data-imob]").value)`; `c-imob-nova-salvar` → ler os 4 `[data-campo^="imobNova|"]` em `{NOME, "CPF/CNPJ", CRECI, "E-MAIL"}` e chamar `aoEscolherImobiliaria("", obj)`. Garantir que `imobNova|` NÃO entra em `entradasCampos` (filtrar o prefixo lá, senão vai para `salvarCamposContrato` como grupo desconhecido). Exportar `htmlIntermediador` no objeto exportado (onde está `entradasMexidas`). Subir `?v=111` nos 2 HTML e `CACHE` `v490`.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test venda/testes/base-corretores-ui.test.mjs` → 6 pass; suíte inteira → só as 2 antigas. Conferir que os testes antigos de `htmlIntermediador` (grep `data-interm` em `venda/testes`) continuam passando; se algum esperava o rótulo "Vai como corretor no contrato", atualizar para "Quem vai no contrato".

- [ ] **Step 5: Commit**

```bash
git add venda-dossie.js vendas.html simulacoes.html sw.js venda/testes/base-corretores-ui.test.mjs
git commit -m "Base de corretores: bloco Imobiliária no contrato (escolher, Mercado, nova, sugerida)"
```

---

### Task 5: Contrato só com a imobiliária sai com CNPJ; dado que falta se preenche na tela

**Files:**
- Test: `venda/testes/base-corretores.test.mjs`
- Modify (só se o teste falhar): `venda/GerarContrato.gs` (`TRECHO_CPF_CORRETOR` ~673) / `venda/ContratoVenda.js` (`docRotulo`, `TRECHO_CPF_CORRETOR` ~2025)

**Interfaces:**
- Consumes: cenário com modelo `MODELO_CORRETOR` (como em `corretor-nome-e-docs.test.mjs`), `escolherCorretorContrato`.

- [ ] **Step 1: Write the test**

```js
import { MODELO_OBRA } from "./contrato-cenario.mjs";
const MODELO_CNPJ = [...MODELO_OBRA, "c) Corretor: {{CORRETOR_NOME}}, CRECI nº {{CORRETOR_CRECI}}, CPF nº {{CORRETOR_DOC}}", "Assina: {{CORRETOR_NOME}} CPF nº {{CORRETOR_DOC}}"];
test("só a imobiliária no contrato: nenhum 'CPF nº' com o CNPJ dela", () => {
  const colunas = Object.assign(colunasVenda(), { "IMOBILIÁRIA": { tipo: "select", opcoes: ["EXEMPLO"] } });
  const c = cenario({ colunas, drive: { modelos: { "modelo-obra": MODELO_CNPJ, "modelo-pronto": ["MODELO PRONTO", ...MODELO_CNPJ] } },
    venda: { CORRETOR: sel("Corretor Teste"), "IMOBILIÁRIA": sel("EXEMPLO") },
    bases: { "db-corr": structuredClone([PESSOA(), mescla(IMOB_A, { CRECI: rt("CRECI-J 1"), "E-MAIL": { email: "i@exemplo.com" } })]) }, esquemas: { "db-corr": ESQ } });
  assert.equal(chamar(c, { action: "escolherCorretorContrato", modo: "IMOBILIARIA" }).ok, true);
  assert.equal(c.acao("gerarPreContrato").ok, true);
  const t = c.d.estado.salvos[c.d.estado.copias.at(-1).id].pars.join("\n");
  assert.match(t, /CNPJ nº 11\.222\.333\/0001-81/);
  assert.doesNotMatch(t, /CPF nº 11\.222\.333/);
});

test("contrato final: o que falta da imobiliária aparece em caixa na tela (não manda para o Notion)", () => {
  const c = cen({ "IMOBILIÁRIA": sel("EXEMPLO") }, [PESSOA(), IMOB_A]);   /* IMOB_A sem CRECI e sem e-mail */
  chamar(c, { action: "escolherCorretorContrato", modo: "IMOBILIARIA" });
  const cc = c.acao("contratoEstado").comissaoCorretor;
  assert.equal(cc.dados.CRECI, ""); assert.equal(cc.dados["E-MAIL"], "");
  assert.ok(cc.faltaDados.length >= 2, JSON.stringify(cc.faltaDados));
});
```

- [ ] **Step 2: Run** `node --test venda/testes/base-corretores.test.mjs`. Se o 1º passar, não há código a mudar (a troca de 27/11 cobre o caso — anotar no PR). Se falhar na linha "Assina", estender a troca: em `GerarContrato.gs` o laço do `TRECHO_CPF_CORRETOR` já percorre o documento todo; o motivo provável é o `split(",")[0]` do AMBOS — corrigir para olhar o documento da parte (imobiliária) no modo IMOBILIARIA. O 2º confirma que a tela (`htmlDadosCorretor`, do #388) já abre as caixas no final; se falhar, ligar `faltaDados` também na etapa FINAL.

- [ ] **Step 3: Commit**

```bash
git add venda/testes/base-corretores.test.mjs venda/GerarContrato.gs venda/ContratoVenda.js
git commit -m "Base de corretores: contrato só da imobiliária com CNPJ e faltas preenchidas na tela (testes)"
```

---

### Task 6: TESTE de ponta a ponta e telas no celular

**Files:** nenhum código novo (correções que surgirem voltam para a task dona, com teste).

- [ ] **Step 1:** Rodar o script no TESTE só mostrando: `py -3.14 venda/ferramentas/base_corretores_tipo.py <id CORRETORES TESTE> <id VENDAS TESTE> C:/AUTOMAÇÕES MAIS CONTROLE/_chaves/notion-teste.txt --relatorio %TEMP%/arrumacao-teste.html`; abrir o HTML e conferir contagens. Depois `--gravar` no TESTE e rodar de novo (tem que mostrar 0 a fazer — idempotente).
- [ ] **Step 2:** Publicar o Apps Script de teste: `PORTAL_REPO=<worktree> python apps-script-teste/publicar.py PORTAL-VENDA-TESTE --enviar`; ping = `venda-v65`.
- [ ] **Step 3:** No portal de TESTE (branch publicada no fork `teste`), numa venda de casa de rua de teste: escolher imobiliária da lista; Mercado; imobiliária nova; Confirmar sugerida; nos 3 modos gerar pré-contrato e conferir o PDF (só imobiliária = "CNPJ nº"). Nenhuma ação de ERP.
- [ ] **Step 4:** Telas em 360x800, 375x812, 414x896, 1366x768, 1920x1080: `document.documentElement.scrollWidth <= window.innerWidth`, botões ≥ 44 px, inputs 16 px; print 375x812 do bloco com lista, com Mercado e com "Imobiliária nova".
- [ ] **Step 5:** Abrir o PR em `DEVMoraisEng/PORTAL-MORAIS` (`--head MoraisEng-Teste:venda/base-corretores`) com prints e números; anotar em "00 - Início/Pendências e perguntas.md" (PRs abertos) com data para decidir.

### Task 7: Produção (só com o "sobe" do Gustavo)

- [ ] **Step 1:** Rodar o script na produção SÓ MOSTRANDO e mandar o relatório HTML ao Gustavo; aguardar aprovação dos casos ambíguos e das 12 linhas sem documento.
- [ ] **Step 2:** Com o "sobe": merge; `clasp pull` da versão viva, conferir que é igual à base do PR (CR fora) e guardar backup; copiar GerarContrato/PortalVenda; `clasp push -f`; `clasp deploy -i AKfycbxmdaPwqDXkfkuUbIU1MW8Ga5-J7mQRxbF_Xju-C1Zsa5kvuFgctg-dbx214f8qHfDWQA`; pull da versão nova + diff 0; ping `venda-v65`; Pages com `?v=111`.
- [ ] **Step 3:** Só então `--gravar` na base de produção (as colunas novas precisam existir antes de a Juliana usar o bloco; antes disso o código cai no caminho "sem colunas" e só grava a venda).
- [ ] **Step 4:** Apagar worktree e branches; Pendências → RESOLVIDO; Diário; memória.
