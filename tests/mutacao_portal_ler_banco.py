# -*- coding: utf-8 -*-
"""Controle de mutação do LER DO BANCO do app.js: estraga UMA regra por vez e exige que
tests/test_portal_ler_banco.py e tests/test_portal_ler_banco_telas.py FALHEM POR ASSERÇÃO (FAILED num teste nomeado, nunca ERROR de ambiente).
M0: a cópia SEM mutação tem de passar limpa antes de qualquer veredito.

Rodar (fora da suíte; o nome não começa com test_):
  python tests/mutacao_portal_ler_banco.py <pasta-temporaria>
"""
import pathlib
import re
import subprocess
import sys

RAIZ = pathlib.Path(__file__).resolve().parent.parent
APP = RAIZ / "app.js"
SW = RAIZ / "sw.js"
TESTES = ["tests/test_portal_ler_banco.py", "tests/test_portal_ler_banco_telas.py"]

MUTANTES = [
    ('if(!conv || location.hostname !== HOST_NOVO_PORTAL) return null;', 'if(!conv) return null;',
     "endereço antigo também chama /api"),
    ('if(!m || m.usarNovo !== true) return null;', 'if(!m || !m.usarNovo) return null;',
     "usarNovo aceita qualquer valor verdadeiro"),
    ('if(!m || m.usarNovo !== true) return null;', 'if(!m) return null;',
     "modo antigo lê do banco"),
    ('catch(eb){ j=null; console.warn', 'catch(eb){ throw eb; console.warn',
     "erro do banco não cai no dist/"),
    ('if(!d || d.ok !== true || !Array.isArray(d.vendas)) throw new Error("formato vendas");', '',
     "vendas aceita formato estranho"),
    ('const conv = conversorDist(arquivo);',
     'const conv = conversorDist(arquivo) || { urls: ["/api/base/x"], montar: x => x };',
     "arquivo sem conversor pergunta o modo"),
    ('if(!_modoTela) _modoTela = apiPortal', '_modoTela = apiPortal', "modo perguntado a cada leitura"),
    ('headers: { "X-Sessao": tok }, credentials', 'headers: {}, credentials', "token não vai no cabeçalho"),
    ('n_casas: ouPy(pega(c.ncasas), 1)', 'n_casas: pega(c.ncasas) ?? 1', "n_casas 0 não vira 1"),
    ('cota_empresa: cota !== null ? cota : 1.0', 'cota_empresa: cota || 1.0', "cota 0 vira 1"),
    ('if(obj(v)) return ("start" in v && "end" in v) ? (v.start ?? null) : null;', 'if(obj(v)) return v;',
     "data sai como objeto"),
    ('const cn = nomes.map(n => [n, normPy(n)]).sort((a, b) => porCodigoPy(a[1], b[1]));',
     'const cn = nomes.map(n => [n, normPy(n)]);', "achar sem a ordem do schema"),
    ('if(!ouPy(end, null)) continue;', 'if(end === null) continue;', "linha com endereço vazio entra"),
    ('updated_at: t.toISOString().slice(0, 19) };', 'updated_at: t.toISOString() };', "updated_at com Z e ms"),
    # ---- conversores do dist/ (schema, ligacoes, mapa_vendas, docs, pos_obra) ----
    ('const m = /^pos_obra\\/([0-9a-f]{32})\\.json$/.exec(String(arquivo));',
     'const m = /^pos_obra\\/(.+)\\.json$/.exec(String(arquivo));', "pos_obra/<qualquer coisa>.json vira conversor"),
    ('const respostas = await Promise.all(conv.urls.map(u => apiPortal(u, tok)));',
     'const respostas = await Promise.all(conv.urls.slice(0, 1).map(u => apiPortal(u, tok)));', "só a 1ª base é lida"),
    ('    throw new Error("formato " + nome);\n  return d;', '    0;\n  return d;', "resposta sem a 0010 é aceita"),
    ('if(!menor || t < menor) menor = t;', 'if(!menor || t > menor) menor = t;', "updated_at da cópia mais nova"),
    ('return menor.toISOString().slice(0, 19);', 'return menor.toISOString();', "updated_at com Z e ms (conversores)"),
    ('const t = tit[k]; return t ? t : hifensPy(k); };', 'return hifensPy(k); };', "relation sem o nome da página"),
    ('valorA = valorDoBanco(Object.assign({}, da, { titulos: {} }));', 'valorA = valorDoBanco(da);',
     "pós obra resolve nome de relation (o Python não)"),
    ('if(sensivel && oculta) c.sensivel = true;', '', "escondida sem \"sensivel\""),
    ('poe(n, d.paginas.some(p => ids((p.props || {})[n])) ? "relation" : null, null, false);', '0;', "schema sem as extras"),
    ('const o = d.ocultas.find(x => x.nome === nome);\n  return o ? o.tipo || null : null;', 'return null;', "tipo da escondida perdido"),
    ('porCodigoPy(a[0], b[0]) || a[1] - b[1]).map(x => x[2]);\n}', 'a[1] - b[1]).map(x => x[2]);\n}', "campos fora da ordem do norm"),
    ('item.sens[c.nome] = c.tipo === "files" ? (typeof c.sens === "number" ? c.sens : 0)', 'item.sens[c.nome] = false ? 0',
     "ligações: anexo sem a contagem"),
    ('if(item.obraIds.length || verdadePy(item.obra)) ligacoes.push(item);', 'ligacoes.push(item);', "ligação sem âncora entra"),
    ('item.obraIds = (c.v || []).map(hifensPy);', 'item.obraIds = (c.v || []);', "obraIds sem hífen"),
    ('const comCliente = Object.keys(sens).some(k => normPy(k).startsWith("CLIENTE") && verdadePy(sens[k]));',
     'const comCliente = false;', "mapa: cliente não reserva"),
    ('return REF_PARA_SETOR_PY[prefixo.toUpperCase()] || "";', 'return "";', "mapa: setor pelo REF some"),
    ('if(!setor || !tipo || vistos.has(setor + "\\u0000" + tipo)) continue;', 'if(!setor || !tipo) continue;',
     "tipos de casa duplicados entram"),
    ('o[0].dups = o.slice(1).map(x => x.id);', 'o[0].dups = [];', "docs: duplicadas somem sem rastro"),
    ('if(!(t === "" || t === "NAO" || t === "NO")) continue;', '', "docs: fechada pela coluna da obra aparece"),
    ('if(v.indexOf("🟢") >= 0) return true;', '', "docs: 🟢 não fecha"),
    ('if(setor === "Departamento de Projetos") resp = PROJETOS_PESSOAS_PY.slice();', '', "docs: responsáveis de Projetos"),
    ('if(typeof c.sens === "number"){ if(c.sens > 0) sens[c.nome] = c.sens; }', 'if(typeof c.sens === "number"){ sens[c.nome] = c.sens; }',
     "docs: anexo vazio vira sens 0"),
    ('const aberta = normPy(geral || "") !== FINALIZADO_POS_PY;', 'const aberta = true;', "pós obra: finalizado conta aberto"),
    ('if(c.tipo !== "date" || normPy(c.nome).indexOf("CHAMADO") >= 0) continue;', 'if(c.tipo !== "date") continue;',
     "pós obra: DATA DO CHAMADO vira marcação"),
    ('marcacoes.sort((x, y) => porCodigoPy(String(x.data), String(y.data)) || x.__i - y.__i);',
     'marcacoes.sort((x, y) => x.__i - y.__i);', "pós obra: marcações fora da ordem de data"),
    ('    if(!temCliente) continue;\n', '', "pós obra: obra sem cliente entra"),
    ('if(k.indexOf("INFORMAC") >= 0 && retorno(k)', 'if(k.indexOf("XINFORMAC") >= 0 && retorno(k)', "pós obra: info do retorno errada"),
    ('titulo: endereco + (casa === null || casa === undefined ? "" : " CS " + String(casa)),',
     'titulo: endereco + (casa === null || casa === undefined ? "" : " CS" + String(casa)),', "pós obra: título da casa"),
    ('const editavel = t => EDITAVEIS_POS_PY.indexOf(t) >= 0 && t !== "title";', 'const editavel = t => EDITAVEIS_POS_PY.indexOf(t) >= 0;',
     "pós obra: título editável"),
    ('  if(Array.isArray(v)) return v.length > 0;\n  if(_objPy(v))', '  if(Array.isArray(v)) return true;\n  if(_objPy(v))',
     "lista vazia é verdade"),
    ('  if(/^\\/api\\//.test(url.pathname)) return;', '', "sw.js guarda cópia do banco", SW),
    # portal.json (KPIs do index.html)
    ('    return (lo % 2 === 0 ? lo : lo + 1) / f;', '    return (lo + 1) / f;', "round: empate vai para cima"),
    ('  const anoAtual = new Date(agora).getUTCFullYear();', '  const anoAtual = new Date(agora - 3 * 3600 * 1000).getUTCFullYear();',
     "portal: ano pela hora de Brasília"),
    ('  const mesAtual = new Date(agora - 3 * 3600 * 1000).getUTCMonth() + 1;', '  const mesAtual = new Date(agora).getUTCMonth() + 1;',
     "portal: mês pelo UTC"),
    ('const metaAnterior = metaDe(anoAtual - 1), metaVendas = metaAnterior;', 'const metaAnterior = metaDe(anoAtual - 1), metaVendas = metaDe(anoAtual);',
     "portal: meta de vendas do ano corrente"),
    ('if((oi === "SIM" || oi === "SIM SEM PRAZO") && doAno(di)){', 'if(oi === "SIM" && doAno(di)){',
     "portal: SIM SEM PRAZO não conta"),
    ('inicM += n * c; inicI += n * (1 - c);', 'inicM += n * c; inicI += n;', "portal: investidor sem a cota"),
    ('if(doAno(d.data_aquisicao_lote)){ const c = cotaM(d); if(c > 0) lotesM += 1; if(c < 1) lotesI += 1; }',
     'if(doAno(d.data_aquisicao_lote)){ const c = cotaM(d); if(c > 0) lotesM += 1; else lotesI += 1; }', "portal: lote meio a meio conta um lado só"),
    ('const somaCheios = soma(vet.slice(0, mesesCheios))', 'const somaCheios = soma(vet.slice(0, mesAtual))', "portal: média com o mês em curso"),
    ('const emCurso = fechados === 0 && iniciados > 0,', 'const emCurso = false,', "portal: 1º mês do trimestre sem média"),
    ('    if(ano === null) continue;\n    metas.set(ano, pega(pr, cMeta));', '    metas.set(ano, pega(pr, cMeta));', "portal: ANO inválido entra"),
    ('for(const a of ordenados(metas)) if(verdadePy(metas.get(a))) metasObj', 'for(const a of ordenados(metas)) metasObj', "portal: meta vazia publicada"),
    ('    if(ehNum(vlr)) acumular(sVgv, dv, floatPy(vlr));', '    acumular(sVgv, dv, ehNum(vlr) ? floatPy(vlr) : 0);', "portal: VGV cria série sem valor"),
    ('  vendasDoBanco(vj); baseDoBanco(dm, "metas");', '  vendasDoBanco(vj);', "portal: METAS sem a 0012 aceita"),
]


def rodar(base, nome):
    pathlib.Path(base).mkdir(parents=True, exist_ok=True)   # o pytest não cria o pai do --basetemp
    r = subprocess.run([sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", "--basetemp",
                        str(pathlib.Path(base) / nome), "-rfE", *TESTES],
                       cwd=RAIZ, capture_output=True, text=True, encoding="utf-8", errors="replace")
    saida = r.stdout + r.stderr
    falhas = re.findall(r"^FAILED (\S+)", saida, re.M)
    erros = re.findall(r"^ERROR (\S+)", saida, re.M)
    return r.returncode, falhas, erros, saida


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")   # nomes de mutante com emoji no console do Windows
    base = sys.argv[1] if len(sys.argv) > 1 else None
    if not base:
        raise SystemExit("uso: python tests/mutacao_portal_ler_banco.py <pasta-temporaria>")
    rc, falhas, erros, saida = rodar(base, "m0")
    if rc != 0 or falhas or erros:
        print("M0 FALHOU: sem mutação a suíte não passa limpa — nenhum veredito vale.\n" + saida[-1500:])
        return 2
    print("M0 ok: sem mutação tudo passa (0 failed, 0 errors)\n")
    originais = {APP: APP.read_bytes(), SW: SW.read_bytes()}
    vivos = 0
    try:
        for i, (de, para, nome, *arq) in enumerate(MUTANTES, 1):
            alvo = arq[0] if arq else APP
            texto = originais[alvo].decode("utf-8")
            if texto.count(de) != 1:
                print(f"?? trecho não achado (único): {nome}")
                vivos += 1
                continue
            alvo.write_bytes(texto.replace(de, para).encode("utf-8"))
            rc, falhas, erros, _ = rodar(base, f"m{i}")
            alvo.write_bytes(originais[alvo])
            morto = rc != 0 and falhas and not erros
            if not morto:
                vivos += 1
            estado = "morto " if morto else ("ERRO  " if erros else "VIVO  ")
            print(f"{estado} {nome}" + (f"  <- {len(falhas)} teste(s), ex.: {falhas[0].split('::')[-1]}" if falhas else ""))
    finally:
        for alvo, conteudo in originais.items():
            alvo.write_bytes(conteudo)
    print(f"\n{len(MUTANTES) - vivos}/{len(MUTANTES)} mutantes mortos por asserção")
    return 1 if vivos else 0


if __name__ == "__main__":
    sys.exit(main())
