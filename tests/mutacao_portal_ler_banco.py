# -*- coding: utf-8 -*-
"""Controle de mutação do LER DO BANCO do app.js: estraga UMA regra por vez e exige que
tests/test_portal_ler_banco.py FALHE POR ASSERÇÃO (FAILED num teste nomeado, nunca ERROR de ambiente).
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
TESTE = "tests/test_portal_ler_banco.py"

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
    ('const conv = Object.prototype.hasOwnProperty.call(BANCO_DIST, arquivo) ? BANCO_DIST[arquivo] : null;',
     'const conv = BANCO_DIST[arquivo] || { url: "/api/base/x", montar: x => x };',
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
    ('  if(/^\\/api\\/(portal|vendas|base)\\//.test(url.pathname)) return;', '', "sw.js guarda cópia do banco", SW),
]


def rodar(base, nome):
    pathlib.Path(base).mkdir(parents=True, exist_ok=True)   # o pytest não cria o pai do --basetemp
    r = subprocess.run([sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", "--basetemp",
                        str(pathlib.Path(base) / nome), "-rfE", TESTE],
                       cwd=RAIZ, capture_output=True, text=True, encoding="utf-8", errors="replace")
    saida = r.stdout + r.stderr
    falhas = re.findall(r"^FAILED (\S+)", saida, re.M)
    erros = re.findall(r"^ERROR (\S+)", saida, re.M)
    return r.returncode, falhas, erros, saida


def main():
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
