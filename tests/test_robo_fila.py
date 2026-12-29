# -*- coding: utf-8 -*-
"""Robô do servidor (servidor/robo_fila.py): pedido da fila -> comando, travas de gravar, pedidos presos."""
import datetime as dt
import json
import sys
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "servidor"))
import robo_fila as R  # noqa: E402

PG = "a" * 32


def test_previa_lancar_e_distrato_como_no_workflow():
    assert R.argumentos("mc-venda", {"pageId": PG, "aplicar": False}, True) == (["-m", "venda.mc.lancar", "--page", PG], {})
    assert R.argumentos("mc-venda", {"pageId": PG, "aplicar": True}, True)[0][-1] == "--aplicar"
    assert R.argumentos("mc-venda", {"pageId": PG, "aplicar": True, "anexar": True}, True)[0][-2:] == ["--aplicar", "--anexar"]
    argv = R.argumentos("mc-venda", {"acao": "distrato", "pageId": PG, "aplicar": False, "recebeu": "sim",
                                     "destino": "devolvido", "valor": "1.000,00", "data": "2026-11-30"}, True)[0]
    assert argv[:2] == ["-m", "venda.mc.distrato"] and "--recebeu" in argv and argv[-1] == "2026-11-30"


def test_sinal_23_11_vai_para_o_robo_do_sinal_com_as_mesmas_travas():
    assert R.argumentos("mc-venda", {"acao": "sinal", "pageId": PG, "aplicar": True}, True) == (
        ["-m", "venda.mc.sinal", "--page", PG, "--aplicar"], {})
    assert R.argumentos("mc-venda", {"acao": "sinal", "pageId": PG, "aplicar": True}, False)[0][-1] == "--bloqueado"
    assert R.argumentos("mc-venda", {"acao": "sinal", "pageId": "x; y", "aplicar": True}, True) is None
    assert R.marcar_erro_argv(["-m", "venda.mc.sinal", "--page", PG, "--aplicar"])[4] == "--marcar-erro"


def test_sem_poder_gravar_vira_bloqueado_e_nunca_aplica():
    argv = R.argumentos("mc-venda", {"pageId": PG, "aplicar": True, "anexar": True}, False)[0]
    assert "--aplicar" not in argv and argv[-1] == "--bloqueado"


def test_pedido_invalido_e_recusado():
    assert R.argumentos("mc-venda", {"pageId": "x; rm -rf"}, True) is None
    assert R.argumentos("robos-mc", {"pageId": PG}, True) is None
    assert R.argumentos("mc-venda", {"pageId": PG, "acao": "outra"}, True) is None
    assert R.argumentos("mc-venda", {"acao": "distrato", "pageId": PG, "recebeu": "talvez"}, True) is None
    assert R.argumentos("mc-venda", {"acao": "distrato", "pageId": PG, "recebeu": "sim", "valor": "1;2"}, True) is None


def test_mc_anexos_03_11_mesmas_duas_chaves_e_sem_marcar_erro_nem_retratos():
    """Pedido mc-anexos (venda/mc/anexos.py): grava só com aplicar E pode_gravar; o robô já escreve o motivo nas
    linhas da situação, então o 'marcar erro' (que trocaria a situação inteira) e os retratos não rodam."""
    assert R.argumentos("mc-anexos", {"pageId": PG, "aplicar": True}, True) == (["-m", "venda.mc.anexos", "--page", PG, "--aplicar"], {})
    assert R.argumentos("mc-anexos", {"pageId": PG, "aplicar": True}, False)[0][-1] == "--bloqueado"
    assert R.argumentos("mc-anexos", {"pageId": PG}, True) == (["-m", "venda.mc.anexos", "--page", PG], {})
    assert R.argumentos("mc-anexos", {"pageId": "x; rm -rf", "aplicar": True}, True) is None
    argv = R.argumentos("mc-anexos", {"pageId": PG, "aplicar": True}, True)[0]
    assert R.marcar_erro_argv(argv) is None
    assert R.apos_gravar(argv) is None


def test_marcar_erro_na_pagina_da_venda():
    assert R.marcar_erro_argv(["-m", "venda.mc.lancar", "--page", PG, "--aplicar"]) == \
        ["-m", "venda.mc.lancar", "--page", PG, "--marcar-erro", "o robô do servidor falhou — veja o log do servidor"]


class NotionFalso:
    def __init__(self, linhas):
        self.linhas, self.chamadas = linhas, []

    def api(self, metodo, caminho, corpo=None):
        self.chamadas.append((metodo, caminho, corpo))
        if caminho.endswith("/query"):
            return {"results": self.linhas}
        return {}


def linha(sit, quando=None, tipo="mc-venda"):
    pr = {"SITUAÇÃO": {"type": "select", "select": {"name": sit}}, "TIPO": {"type": "select", "select": {"name": tipo}},
          "PAYLOAD": {"type": "rich_text", "rich_text": [{"plain_text": json.dumps({"pageId": PG})}]}}
    if quando:
        pr["CONCLUÍDO EM"] = {"type": "date", "date": {"start": quando}}
    return {"id": "l-" + sit, "properties": pr}


def fila(linhas, nome="teste"):
    f = R.Fila.__new__(R.Fila)
    f.nome, f.db, f.notion, f.token, f.vars, f.pode_gravar = nome, "f" * 32, NotionFalso(linhas), "tok", {}, False
    return f


class NotionErro400:
    def __init__(self, mensagem):
        self.mensagem = mensagem

    def api(self, metodo, caminho, corpo=None):
        import io
        import urllib.error
        corpo = json.dumps({"object": "error", "status": 400, "message": self.mensagem}).encode()
        raise urllib.error.HTTPError("https://api.notion.com" + caminho, 400, "Bad Request", {}, io.BytesIO(corpo))


def test_16_11_sem_opcao_boleto_segurar_e_nenhum_pedido_e_outro_erro_continua_travando():
    """Fila que nunca teve Segurar não tem a opção no select: o Notion responde 400 e os boletos pararam de 11 a 16/11."""
    import urllib.error
    import pytest
    f = fila([])
    f.notion = NotionErro400('select option "boleto-segurar" not found for property "TIPO". '
                             'Available options: "mc-venda", "SINAL".')
    assert f.pendentes_de_segurar() == []
    f.notion = NotionErro400('Could not find property with name or id: TIPO')
    with pytest.raises(urllib.error.HTTPError):
        f.pendentes_de_segurar()


def test_pego_recente_espera_e_pego_velho_volta():
    agora = dt.datetime.now(dt.timezone.utc)
    recente = (agora - dt.timedelta(minutes=2)).isoformat()
    velho = (agora - dt.timedelta(minutes=20)).isoformat()
    f = fila([linha("PENDENTE"), linha("PEGO", recente), {**linha("PEGO", velho), "id": "velho"}])
    assert [l["id"] for l in f.pendentes()] == ["l-PENDENTE", "velho"]


def test_env_do_robo_nunca_leva_senha_e_liga_o_porteiro(monkeypatch):
    monkeypatch.setenv("MC_ROBO_SENHA", "nao-pode")
    e = fila([]).env()
    assert e["MC_VIA"] == "porteiro" and e["NOTION_TOKEN"] == "tok" and "MC_ROBO_SENHA" not in e


def test_fila_teste_nunca_pode_gravar(tmp_path, monkeypatch):
    tok = tmp_path / "t.txt"
    tok.write_text("tok", encoding="utf-8")
    monkeypatch.setattr(R, "APLICAR", tmp_path / "VENDA_APLICAR.txt")
    (tmp_path / "VENDA_APLICAR.txt").write_text("", encoding="utf-8")
    cfg = {"db_fila": "f" * 32, "notion_token_arquivo": str(tok), "pode_gravar": True}
    assert R.Fila(dict(cfg, nome="teste")).pode_gravar is False
    assert R.Fila(dict(cfg, nome="producao")).pode_gravar is True
    (tmp_path / "VENDA_APLICAR.txt").unlink()
    assert R.Fila(dict(cfg, nome="producao")).pode_gravar is False, "sem o arquivo do dono, não grava"


def test_fila_teste_grava_so_com_a_chave_explicita_separada(tmp_path, monkeypatch):
    """05/11/2026: _central\\TESTE_PODE_GRAVAR.txt deixa a fila "teste" gravar — e só junto das outras duas chaves
    ("pode_gravar": true da fila e VENDA_APLICAR.txt). Não muda nada na produção."""
    tok = tmp_path / "t.txt"
    tok.write_text("tok", encoding="utf-8")
    monkeypatch.setattr(R, "APLICAR", tmp_path / "VENDA_APLICAR.txt")
    monkeypatch.setattr(R, "TESTE_PODE_GRAVAR", tmp_path / "TESTE_PODE_GRAVAR.txt")
    cfg = {"db_fila": "f" * 32, "notion_token_arquivo": str(tok), "pode_gravar": True}
    (tmp_path / "VENDA_APLICAR.txt").write_text("", encoding="utf-8")
    assert R.Fila(dict(cfg, nome="teste")).pode_gravar is False, "sem a chave do teste, nada muda"
    (tmp_path / "TESTE_PODE_GRAVAR.txt").write_text("", encoding="utf-8")
    assert R.Fila(dict(cfg, nome="teste")).pode_gravar is True
    assert R.Fila(dict(cfg, nome="teste", pode_gravar=False)).pode_gravar is False, "a fila ainda precisa pode_gravar"
    (tmp_path / "VENDA_APLICAR.txt").unlink()
    assert R.Fila(dict(cfg, nome="teste")).pode_gravar is False, "nunca sozinha: sem VENDA_APLICAR não grava"
    (tmp_path / "VENDA_APLICAR.txt").write_text("", encoding="utf-8")
    assert R.Fila(dict(cfg, nome="producao")).pode_gravar is True
    (tmp_path / "TESTE_PODE_GRAVAR.txt").unlink()
    assert R.Fila(dict(cfg, nome="producao")).pode_gravar is True, "a produção não depende da chave do teste"
    # o "Rodar de novo" continua recusado na fila de teste, com ou sem a chave
    assert R.tarefa_para_rodar({"tarefa": "MoraisEng - Contas"}, "teste")[0] is None


# ---- 30/10/2026: robôs que rodavam no GitHub, agora no servidor pela aba do porteiro ----
def _cfg_robos(tmp_path, monkeypatch, **extra):
    tok = tmp_path / "notion.txt"
    tok.write_text("tok-ficticio", encoding="utf-8")
    cfg = {"robos": dict({"notion_token_arquivo": str(tok), "vars": {"CONTAS_DB_ID": "c" * 32}}, **extra)}
    (tmp_path / "robos-portal.json").write_text(json.dumps(cfg), encoding="utf-8")
    monkeypatch.setattr(R, "CENTRAL", tmp_path)
    monkeypatch.setattr(R, "CONFIG", tmp_path / "robos-portal.json")
    monkeypatch.setattr(R, "SAUDE", tmp_path / "saude.json")
    monkeypatch.setattr(R, "LOGS", tmp_path / "logs")
    return cfg["robos"]


def test_env_dos_robos_sem_senha_pelo_porteiro_e_aplicar_so_com_arquivo(tmp_path, monkeypatch):
    cfg = _cfg_robos(tmp_path, monkeypatch)
    monkeypatch.setenv("MC_SENHA", "nao-pode")
    monkeypatch.setenv("MC_ROBO_SENHA", "nao-pode")
    e = R.env_robos(cfg)
    assert e["MC_VIA"] == "porteiro" and e["NOTION_TOKEN"] == "tok-ficticio" and e["CONTAS_DB_ID"] == "c" * 32
    assert "MC_SENHA" not in e and "MC_ROBO_SENHA" not in e
    assert e["APLICAR"] == ""
    (tmp_path / "ROBOS_APLICAR.txt").write_text("", encoding="utf-8")
    assert R.env_robos(cfg)["APLICAR"] == "1"


def test_robo_antigo_roda_os_scripts_do_workflow_em_ordem_e_guarda_a_saude(tmp_path, monkeypatch):
    _cfg_robos(tmp_path, monkeypatch)
    rodou = []

    class Res:
        returncode, stdout, stderr = 0, "ok\n", ""

    monkeypatch.setattr(R, "rodar_com_prazo", lambda argv, prazo, **k: rodou.append(argv[1]) or Res())
    assert R.robo_antigo("contas") == 0
    assert rodou == ["robo_mc_contas.py", "robo_mc_clientes.py", "robo_mc_obras.py", "robo_mc_distratos.py"]
    assert json.loads((tmp_path / "saude.json").read_text(encoding="utf-8"))["robos"]["contas"]["codigo"] == 0
    assert R.robo_antigo("nao-existe") == 2


def test_medicoes_sem_token_do_github_nao_publica(tmp_path, monkeypatch):
    cfg = _cfg_robos(tmp_path, monkeypatch)
    monkeypatch.setattr(R, "RAIZ", tmp_path)
    (tmp_path / "dist" / "mc_medicoes").mkdir(parents=True)
    (tmp_path / R.ARQ_MEDICOES).write_text("{}", encoding="utf-8")
    monkeypatch.setattr(R.subprocess, "run", lambda *a, **k: None)
    assert "não publiquei" in R.publicar_medicoes(cfg)


def test_mc_retrato_vira_robo_sem_aplicar():
    assert R.argumentos("mc-retrato", {"pageId": PG, "aplicar": True}, True) == (["-m", "venda.mc.retrato", "--page", PG], {})


def test_mc_retrato_pagina_invalida():
    assert R.argumentos("mc-retrato", {"pageId": "x"}, True) is None


def test_retrato_nao_tem_marcar_erro():
    assert R.marcar_erro_argv(["-m", "venda.mc.retrato", "--page", PG]) is None
    assert R.marcar_erro_argv(["-m", "venda.mc.lancar", "--page", PG])[-2] == "--marcar-erro"


# ---- 31/10/2026: depois de gravar uma venda pela fila, lê o retrato de TODAS as vendas ----
def test_apos_gravar_so_depois_de_gravar_de_verdade():
    todas = ["-m", "venda.mc.retrato", "--todas"]
    assert R.apos_gravar(["-m", "venda.mc.lancar", "--page", PG, "--aplicar"]) == todas
    assert R.apos_gravar(["-m", "venda.mc.lancar", "--page", PG, "--aplicar", "--anexar"]) == todas
    assert R.apos_gravar(["-m", "venda.mc.distrato", "--page", PG, "--recebeu", "sim", "--aplicar"]) == todas
    assert R.apos_gravar(["-m", "venda.mc.lancar", "--page", PG]) is None             # prévia
    assert R.apos_gravar(["-m", "venda.mc.lancar", "--page", PG, "--bloqueado"]) is None
    assert R.apos_gravar(["-m", "venda.mc.retrato", "--page", PG]) is None
    assert R.apos_gravar(["-m", "venda.mc.retrato", "--todas", "--aplicar"]) is None


def _atender_lancar_aplicando(tmp_path, monkeypatch, codigos):
    """Roda Fila.atender de um lançar --aplicar com rodar_com_prazo trocado; codigos = código de cada chamada."""
    monkeypatch.setattr(R, "LOGS", tmp_path / "logs")
    chamadas, marcas = [], []

    class Res:
        def __init__(self, c):
            self.returncode, self.stdout, self.stderr = c, '{"situacao": "ok"}\n', ""

    def falso(argv, prazo, **k):
        chamadas.append((argv, dict(k, timeout=prazo)))
        c = codigos[min(len(chamadas) - 1, len(codigos) - 1)]
        if c == "excecao":
            raise OSError("quebrou")
        if c == "prazo":
            raise R.subprocess.TimeoutExpired(argv, 1)
        return Res(c)

    monkeypatch.setattr(R, "rodar_com_prazo", falso)
    f = fila([], nome="producao")
    f.pode_gravar, f.vars = True, {"DB_VENDAS_COND": "d" * 32}
    monkeypatch.setattr(f, "marcar", lambda pid, sit, res="": marcas.append(sit))
    ln = linha("PENDENTE")
    ln["properties"]["PAYLOAD"]["rich_text"][0]["plain_text"] = json.dumps({"pageId": PG, "aplicar": True})
    return f.atender(ln), chamadas, marcas


def test_atender_gravou_com_sucesso_roda_o_retrato_de_todas_com_o_mesmo_env(tmp_path, monkeypatch):
    res, chamadas, marcas = _atender_lancar_aplicando(tmp_path, monkeypatch, [0, 0])
    assert res == "FEITO" and marcas == ["PEGO", "FEITO"]
    assert len(chamadas) == 2
    (a1, k1), (a2, k2) = chamadas
    assert a1[1:3] == ["-m", "venda.mc.lancar"] and "--aplicar" in a1
    assert a2[1:] == ["-m", "venda.mc.retrato", "--todas"]
    assert k2["env"] == k1["env"] and k2["env"]["DB_VENDAS_COND"] == "d" * 32
    assert k2["cwd"] == R.RAIZ and k2["timeout"] == R.PRAZO_ROBO_S


def test_atender_com_erro_nao_roda_o_retrato(tmp_path, monkeypatch):
    res, chamadas, marcas = _atender_lancar_aplicando(tmp_path, monkeypatch, [1, 0])
    assert res == "ERRO" and marcas == ["PEGO", "ERRO"]
    assert all("--todas" not in a for a, _ in chamadas)


def test_atender_previa_nao_roda_o_retrato(tmp_path, monkeypatch):
    monkeypatch.setattr(R, "LOGS", tmp_path / "logs")
    chamadas = []

    class Res:
        returncode, stdout, stderr = 0, "ok\n", ""

    monkeypatch.setattr(R, "rodar_com_prazo", lambda argv, prazo, **k: chamadas.append(argv) or Res())
    f = fila([], nome="producao")
    monkeypatch.setattr(f, "marcar", lambda *a, **k: None)
    assert f.atender(linha("PENDENTE")) == "FEITO"      # payload só com pageId: prévia
    assert len(chamadas) == 1


def test_atender_retrato_que_falha_nao_muda_o_feito(tmp_path, monkeypatch):
    for falha in (2, "excecao", "prazo"):
        res, chamadas, marcas = _atender_lancar_aplicando(tmp_path, monkeypatch, [0, falha])
        assert res == "FEITO" and marcas == ["PEGO", "FEITO"], falha
        assert len(chamadas) == 2, falha
        log_do_dia = next((tmp_path / "logs").glob("*.log")).read_text(encoding="utf-8")
        assert "retratos depois de gravar" in log_do_dia, falha


# ------------------------------------------------- 04/11: a vez no Mais Controle
def _central(tmp_path, monkeypatch):
    monkeypatch.setattr(R, "CENTRAL", tmp_path)
    monkeypatch.setattr(R, "TRAVA_MC", tmp_path / "vez.trava")
    monkeypatch.setattr(R, "RODANDO", tmp_path / "rodando")
    monkeypatch.setattr(R, "LOGS", tmp_path / "logs")


def test_na_vez_marca_trabalhando_e_apaga_no_fim(tmp_path, monkeypatch):
    _central(tmp_path, monkeypatch)
    visto = {}
    def robo():
        visto.update(json.loads((tmp_path / "rodando" / "anexos.json").read_text(encoding="utf-8")))
        return 0
    assert R.na_vez("anexos", robo) == 0
    assert visto["fase"] == "trabalhando" and visto["robo"] == "anexos"
    assert not (tmp_path / "rodando" / "anexos.json").exists()


def test_na_vez_espera_quem_esta_no_mc_e_desiste_no_prazo(tmp_path, monkeypatch):
    _central(tmp_path, monkeypatch)
    import fcntl
    outro = open(tmp_path / "vez.trava", "a+")
    fcntl.flock(outro.fileno(), fcntl.LOCK_EX)
    R.marcar_rodando("medicoes", "trabalhando")
    t = [0.0]
    cod = R.na_vez("indices", lambda: 0, espera_s=60, dormir=lambda s: t.__setitem__(0, t[0] + s), relogio=lambda: t[0])
    assert cod == 1
    log = "".join(p.read_text(encoding="utf-8") for p in (tmp_path / "logs").glob("*.log"))
    assert "[vez] indices esperando a vez no Mais Controle (usando agora: medicoes)" in log
    assert "[indices] FALHOU: esperei 1 min" in log
    assert not (tmp_path / "rodando" / "indices.json").exists()
    fcntl.flock(outro.fileno(), fcntl.LOCK_UN)
    outro.close()
    assert R.na_vez("indices", lambda: 7) == 7          # solta a trava: entra na hora


def test_publicar_arquivo_novo_apaga_a_copia_do_clone(tmp_path, monkeypatch):
    """04/11: arquivo NOVO largado no clone faria o próximo git pull parar ("untracked working tree file")."""
    monkeypatch.setattr(R, "RAIZ", tmp_path)
    (tmp_path / "dist").mkdir()
    (tmp_path / "dist" / "novo.json").write_text("{}", encoding="utf-8")

    class Res:
        def __init__(self, c):
            self.returncode = c
    monkeypatch.setattr(R.subprocess, "run", lambda cmd, **k: Res(1 if "ls-files" in cmd else 0))
    assert "não publiquei" in R.publicar_arquivo({}, "dist/novo.json", "x")
    assert not (tmp_path / "dist" / "novo.json").exists()


def test_atualizar_codigo_so_com_clone_limpo_e_sem_robo(tmp_path, monkeypatch):
    _central(tmp_path, monkeypatch)
    monkeypatch.setattr(R, "MARCA_PULL", tmp_path / "pull.txt")
    chamadas = []

    class Res:
        def __init__(self, out="", code=0):
            self.stdout, self.stderr, self.returncode = out, "", code
    heads = iter(["aaa", "bbb"])
    def rodar(cmd, **k):
        chamadas.append(cmd[1])
        return Res(next(heads)) if cmd[1] == "rev-parse" else Res()
    assert R.atualizar_codigo(rodar=rodar) == "atualizado" and "pull" in chamadas
    assert R.atualizar_codigo(rodar=rodar) is None                       # dentro dos 15 min: nem tenta
    (tmp_path / "pull.txt").unlink()
    R.marcar_rodando("anexos", "trabalhando")
    assert R.atualizar_codigo(rodar=lambda *a, **k: (_ for _ in ()).throw(AssertionError("não podia rodar git"))).startswith("robô começando")
    assert not (tmp_path / "pull.txt").exists()                           # não gasta os 15 min: tenta no minuto seguinte
    import os as _os, time as _time
    velho = _time.time() - 600
    _os.utime(tmp_path / "rodando" / "anexos.json", (velho, velho))     # rodando há 10 min: já carregou o código
    heads2 = iter(["ccc", "ccc"])
    assert R.atualizar_codigo(rodar=lambda cmd, **k: Res(next(heads2)) if cmd[1] == "rev-parse" else Res()) == "em dia"
    R.marcar_rodando("anexos", None)
    (tmp_path / "pull.txt").unlink()
    assert R.atualizar_codigo(rodar=lambda cmd, **k: Res(" M x.py") if cmd[1] == "status" else Res()) == "clone sujo"


# ---- 26/12/2026: git pull com a chave do servidor (repositório do portal privado) ----
def _pull(tmp_path, monkeypatch, com_chave, codigos, git_velho=False):
    _central(tmp_path, monkeypatch)
    monkeypatch.setattr(R, "MARCA_PULL", tmp_path / "pull.txt")
    monkeypatch.setattr(R, "CONFIG", tmp_path / "robos-portal.json")
    tok = tmp_path / "gh.txt"
    tok.write_text("SEGREDO-DE-TESTE\n", encoding="utf-8")
    R.CONFIG.write_text(json.dumps({"robos": {"github_token_arquivo": str(tok)} if com_chave else {}}), encoding="utf-8")
    pulls, heads, cods = [], iter(["aaa", "bbb"]), iter(codigos)

    class Res:
        def __init__(self, out="", code=0):
            self.stdout, self.stderr, self.returncode = out, "fatal: recusado" if code else "", code

    def rodar(cmd, **k):
        if cmd[1] == "pull":
            pulls.append((cmd, k["env"]))
            return Res(code=next(cods))
        if cmd[1] == "config":
            return Res(code=1 if git_velho else 0)
        return Res(next(heads)) if cmd[1] == "rev-parse" else Res()
    res = R.atualizar_codigo(rodar=rodar)
    log = "".join(p.read_text(encoding="utf-8") for p in (tmp_path / "logs").glob("*.log"))
    return res, pulls, log


def test_git_pull_usa_a_chave_sem_mostrar(tmp_path, monkeypatch):
    import base64
    res, pulls, log = _pull(tmp_path, monkeypatch, True, [0])
    assert res == "atualizado" and len(pulls) == 1 and "(com chave)" in log
    cmd, env = pulls[0]
    b64 = base64.b64encode(b"x-access-token:SEGREDO-DE-TESTE").decode()
    assert env["GIT_CONFIG_VALUE_0"] == "AUTHORIZATION: basic " + b64 and env["GIT_TERMINAL_PROMPT"] == "0"
    assert env["GIT_CONFIG_KEY_0"] == "http.https://github.com/.extraheader"          # só para o github.com
    for texto in (" ".join(cmd), log):
        assert "SEGREDO" not in texto and b64 not in texto


def test_git_pull_git_antigo_nao_finge_que_usou_a_chave(tmp_path, monkeypatch):
    res, pulls, log = _pull(tmp_path, monkeypatch, True, [0], git_velho=True)
    assert res == "atualizado" and len(pulls) == 1 and "SEM CHAVE" in log and "(com chave)" not in log


def test_git_pull_chave_recusada_cai_para_sem_chave(tmp_path, monkeypatch):
    res, pulls, log = _pull(tmp_path, monkeypatch, True, [1, 0])
    assert res == "atualizado" and len(pulls) == 2 and "GIT_CONFIG_VALUE_0" not in pulls[1][1]
    assert "com a chave FALHOU" in log and "(sem chave)" in log


def test_git_pull_sem_chave_na_configuracao_segue_como_antes(tmp_path, monkeypatch):
    res, pulls, _ = _pull(tmp_path, monkeypatch, False, [0])
    assert res == "atualizado" and len(pulls) == 1 and "GIT_CONFIG_VALUE_0" not in pulls[0][1]


def test_git_pull_privado_e_sem_chave_avisa(tmp_path, monkeypatch):
    res, _, log = _pull(tmp_path, monkeypatch, False, [1])
    assert res == "falhou" and "git pull FALHOU" in log


# ---- 05/11/2026: recebimentos da casa de rua (venda/mc/recebimentos.py) ----
def test_mc_recebimento_trava_propria_e_marcar_erro_sem_retratos():
    assert R.argumentos("mc-recebimento", {"pageId": PG, "aplicar": True}, True) == \
        (["-m", "venda.mc.recebimentos", "--page", PG, "--aplicar"], {})
    assert R.argumentos("mc-recebimento", {"pageId": PG, "aplicar": True}, False)[0][-1] == "--bloqueado"
    assert R.argumentos("mc-recebimento", {"pageId": PG}, True) == (["-m", "venda.mc.recebimentos", "--page", PG], {})
    assert R.argumentos("mc-recebimento", {"pageId": "x; rm -rf", "aplicar": True}, True) is None
    argv = R.argumentos("mc-recebimento", {"pageId": PG, "aplicar": True}, True)[0]
    assert R.marcar_erro_argv(argv)[-2] == "--marcar-erro"
    assert R.apos_gravar(argv) is None


def test_recebimento_grava_so_com_a_chave_da_fila_e_o_arquivo_do_dono_mesmo_na_fila_teste(tmp_path, monkeypatch):
    tok = tmp_path / "t.txt"
    tok.write_text("tok", encoding="utf-8")
    monkeypatch.setattr(R, "APLICAR", tmp_path / "VENDA_APLICAR.txt")
    monkeypatch.setattr(R, "APLICAR_RECEBIMENTO", tmp_path / "RECEBIMENTO_APLICAR.txt")
    cfg = {"db_fila": "f" * 32, "notion_token_arquivo": str(tok), "pode_gravar": True}
    assert R.Fila(dict(cfg, nome="teste", pode_gravar_recebimento=True)).pode_gravar_recebimento is False, "sem o arquivo"
    (tmp_path / "RECEBIMENTO_APLICAR.txt").write_text("", encoding="utf-8")
    f = R.Fila(dict(cfg, nome="teste", pode_gravar_recebimento=True))
    assert f.pode_gravar_recebimento is True and f.pode_gravar is False, "a fila teste continua sem gravar venda"
    assert R.Fila(dict(cfg, nome="producao")).pode_gravar_recebimento is False, "sem a chave na fila"


def test_atender_recebimento_usa_a_trava_dos_recebimentos(tmp_path, monkeypatch):
    monkeypatch.setattr(R, "LOGS", tmp_path / "logs")
    chamadas = []

    class Res:
        returncode, stdout, stderr = 0, '{"situacao": "OK"}\n', ""

    monkeypatch.setattr(R, "rodar_com_prazo", lambda argv, prazo, **k: chamadas.append(argv) or Res())
    f = fila([], nome="teste")
    f.pode_gravar, f.pode_gravar_recebimento = False, True
    monkeypatch.setattr(f, "marcar", lambda *a, **k: None)
    ln = linha("PENDENTE", tipo="mc-recebimento")
    ln["properties"]["PAYLOAD"]["rich_text"][0]["plain_text"] = json.dumps({"pageId": PG, "aplicar": True})
    assert f.atender(ln) == "FEITO"
    assert chamadas[0][1:] == ["-m", "venda.mc.recebimentos", "--page", PG, "--aplicar"] and len(chamadas) == 1


def test_boletos_na_fila_com_emitir_e_robo_antigo_aceita_texto_ou_lista(tmp_path, monkeypatch):
    """06/11: item de ROBOS pode ser texto (script sem argumentos) ou [script, arg...]; o env continua sem senha."""
    assert "boletos" in R.ROBOS and R.ROBOS["boletos"] == [["robo_mc_boletos.py", "--emitir"]]
    _cfg_robos(tmp_path, monkeypatch)
    monkeypatch.setenv("MC_SENHA", "nao-pode")
    chamadas = []

    class Res:
        returncode, stdout, stderr = 0, "ok\n", ""

    def falso(argv, prazo, **k):
        chamadas.append((argv[1:], k["env"]))
        return Res()

    monkeypatch.setattr(R, "rodar_com_prazo", falso)
    assert R.robo_antigo("boletos") == 0
    assert chamadas[0][0] == ["robo_mc_boletos.py", "--emitir"]
    assert "MC_SENHA" not in chamadas[0][1] and "MC_ROBO_SENHA" not in chamadas[0][1]
    chamadas.clear()
    assert R.robo_antigo("bases") == 0
    assert chamadas[0][0] == ["robo_mc_bases.py"]


def test_main_robo_boletos_passa_pela_vez_no_mc(monkeypatch):
    vistos = []
    monkeypatch.setattr(R, "na_vez", lambda nome, f: vistos.append(nome) or 0)
    assert R.main(["--robo", "boletos"]) == 0
    assert vistos == ["boletos"]


class FilaDeMentira(R.Fila):
    def __init__(self, nome="producao"):
        self.nome, self.marcas = nome, []

    def marcar(self, pid, situacao, resultado=""):
        self.marcas.append((situacao, resultado))


def _pedido(payload):
    return {"id": "pg", "properties": {R.COL["tipo"]: {"type": "select", "select": {"name": "boleto-segurar"}},
                                       R.COL["payload"]: {"type": "rich_text", "rich_text": [{"plain_text": json.dumps(payload)}]}}}


def test_segurar_entra_pela_mesma_porta_da_fila_e_nao_pede_a_vez_09_11(tmp_path, monkeypatch):
    import boletos_portal as BP
    _central(tmp_path, monkeypatch)
    chamadas = []
    monkeypatch.setattr(BP, "pedir", lambda a, p, q: chamadas.append((a, p, q)) or (True, "segurada"))
    monkeypatch.setattr(BP, "publicar", lambda log: chamadas.append("publicou"))
    monkeypatch.setattr(R, "na_vez", lambda *a, **k: (_ for _ in ()).throw(AssertionError("não pode pedir a vez")))
    f = FilaDeMentira()
    assert f.atender(_pedido({"acao": "segurar", "parcela": "a" * 32, "quem": "ADM"})) == "FEITO"
    assert chamadas == [("segurar", "a" * 32, "ADM"), "publicou"] and f.marcas == [("FEITO", "segurada")]


def test_fila_de_teste_nunca_segura_09_11(monkeypatch):
    import boletos_portal as BP
    monkeypatch.setattr(BP, "pedir", lambda *a: (_ for _ in ()).throw(AssertionError("não pode chegar aqui")))
    f = FilaDeMentira("teste")
    assert f.atender(_pedido({"acao": "segurar", "parcela": "a" * 32, "quem": "ADM"})) == "ERRO"


def test_parcela_invalida_nao_chega_ao_arquivo_09_11(monkeypatch):
    import boletos_portal as BP
    monkeypatch.setattr(BP, "pedir", lambda *a: (_ for _ in ()).throw(AssertionError("não pode chegar aqui")))
    f = FilaDeMentira()
    assert f.atender(_pedido({"acao": "segurar", "parcela": "../../x", "quem": "ADM"})) == "ERRO"


def test_erro_ao_gravar_marca_erro_e_nao_derruba_a_fila_09_11(tmp_path, monkeypatch):
    import boletos_portal as BP
    _central(tmp_path, monkeypatch)
    monkeypatch.setattr(BP, "registrar_recusa", lambda p, m: None)
    monkeypatch.setattr(BP, "publicar", lambda log: None)

    def cai(*a):
        raise OSError("disco")
    monkeypatch.setattr(BP, "pedir", cai)
    f = FilaDeMentira()
    assert f.atender(_pedido({"acao": "soltar", "parcela": "a" * 32, "quem": "ADM"})) == "ERRO"
    assert f.marcas[0][0] == "ERRO" and "disco" not in f.marcas[0][1]


def test_segurar_recusado_tambem_publica_para_a_tela_avisar_09_11(tmp_path, monkeypatch):
    import boletos_portal as BP
    _central(tmp_path, monkeypatch)
    feitos = []
    monkeypatch.setattr(BP, "pedir", lambda a, p, q: (False, "parcela fora da lista"))
    monkeypatch.setattr(BP, "registrar_recusa", lambda p, m: feitos.append((p[:4], m)))
    monkeypatch.setattr(BP, "publicar", lambda log: feitos.append("publicou"))
    f = FilaDeMentira()
    assert f.atender(_pedido({"acao": "segurar", "parcela": "a" * 32, "quem": "ADM"})) == "ERRO"
    assert feitos == [("aaaa", "parcela fora da lista"), "publicou"]


def test_rodada_da_fila_atende_segurar_antes_dos_outros_09_11(tmp_path, monkeypatch):
    _central(tmp_path, monkeypatch)
    monkeypatch.setattr(R, "SAUDE", tmp_path / "saude.json")
    monkeypatch.setattr(R, "passo_coordenador", lambda: None)
    ordem = []

    class F:
        nome = "producao"

        def sinal(self):
            pass

        def pendentes(self):
            return [_pedido_tipo("mc-venda"), _pedido_tipo("boleto-segurar")]

        def atender(self, linha):
            ordem.append(R.texto(linha["properties"][R.COL["tipo"]]))
            return "FEITO"
    monkeypatch.setattr(R, "carregar", lambda: [F()])
    R.rodada()
    assert ordem == ["boleto-segurar", "mc-venda"]


def _pedido_tipo(tipo):
    return {"id": "pg", "properties": {R.COL["tipo"]: {"type": "select", "select": {"name": tipo}}}}


def test_antes_da_rodada_de_boletos_atende_os_pedidos_de_segurar_09_11(tmp_path, monkeypatch):
    _cfg_robos(tmp_path, monkeypatch)
    ordem = []
    monkeypatch.setattr(R, "atender_seguradas_pendentes", lambda: ordem.append("seguradas"))

    class Res:
        returncode, stdout, stderr = 0, "ok\n", ""
    monkeypatch.setattr(R, "rodar_com_prazo", lambda *a, **k: ordem.append("robo") or Res())
    import boletos_portal as BP
    monkeypatch.setattr(BP, "publicar", lambda log: None)
    assert R.robo_antigo("boletos") == 0
    assert ordem == ["seguradas", "robo"]


def test_sem_conseguir_ler_os_pedidos_de_segurar_nao_emite_09_11(tmp_path, monkeypatch):
    _cfg_robos(tmp_path, monkeypatch)

    def cai():
        raise RuntimeError("Notion fora")
    monkeypatch.setattr(R, "atender_seguradas_pendentes", cai)
    monkeypatch.setattr(R, "rodar_com_prazo", lambda *a, **k: (_ for _ in ()).throw(AssertionError("não pode rodar o robô")))
    assert R.robo_antigo("boletos") == 1


def test_fila_de_teste_fica_fora_dos_pedidos_antes_da_rodada_09_11(monkeypatch):
    atendidos = []

    class F:
        def __init__(self, nome):
            self.nome = nome

        def pendentes_de_segurar(self):
            return [_pedido({"acao": "segurar", "parcela": "a" * 32, "quem": "ADM"})]

        def segurar_boleto(self, linha, payload):
            atendidos.append((self.nome, payload["acao"]))
            return "FEITO"
    monkeypatch.setattr(R, "carregar", lambda: [F("teste"), F("producao")])
    R.atender_seguradas_pendentes()
    assert atendidos == [("producao", "segurar")]


def test_import_quebrado_nao_trava_a_fila_09_11(tmp_path, monkeypatch):
    _central(tmp_path, monkeypatch)
    monkeypatch.setitem(sys.modules, "boletos_portal", None)
    f = FilaDeMentira()
    assert f.atender(_pedido({"acao": "segurar", "parcela": "a" * 32, "quem": "ADM"})) == "ERRO"



def test_quem_esta_com_a_vez_tem_prazo_e_marca_de_robo_morto_some_18_11(tmp_path, monkeypatch):
    """18/11: o --esquema do orçamento segurou a vez a noite inteira. Com a vez há prazo; marca de pid morto some."""
    import json as _j
    monkeypatch.setattr(R, "CENTRAL", tmp_path)
    monkeypatch.setattr(R, "TRAVA_MC", tmp_path / "vez.trava")
    monkeypatch.setattr(R, "RODANDO", tmp_path / "rodando")
    monkeypatch.setattr(R, "LOGS", tmp_path / "logs")
    (tmp_path / "rodando").mkdir()
    (tmp_path / "rodando" / "orcamento.json").write_text(_j.dumps({"robo": "orcamento", "pid": 999999}), encoding="utf-8")
    assert R.quem_esta_rodando("ocs", vivo=lambda pid: False) == []
    assert not (tmp_path / "rodando" / "orcamento.json").exists()
    import threading
    encerrou = threading.Event()
    lento = threading.Event()

    def robo():
        lento.wait(2)          # "preso" até o relógio da vez disparar
        return 0
    cod = R.na_vez("ocs", robo, limite_s=0.2, encerrar=lambda nome, lim: (encerrou.set(), lento.set()))
    assert cod == 0 and encerrou.is_set()
    encerrou.clear()
    assert R.na_vez("ocs", lambda: 5, limite_s=5, encerrar=lambda n, l: encerrou.set()) == 5
    assert not encerrou.is_set()                       # terminou no prazo: o relógio é desligado


def test_rodar_com_prazo_derruba_e_guarda_a_saida_18_11():
    import sys as _s
    import pytest as _p
    r = R.rodar_com_prazo([_s.executable, "-c", "print('oi')"], 30)
    assert r.returncode == 0 and r.stdout.strip() == "oi"
    with _p.raises(R.subprocess.TimeoutExpired) as e:
        R.rodar_com_prazo([_s.executable, "-c", "import time,sys; print('comecei', flush=True); time.sleep(30)"], 1)
    assert "comecei" in (e.value.output or "")


# ---- 18/11 (tarde): rodada aberta à mão às 14:01 ficou com a trava da fila até as 17h
def test_trava_presa_so_derruba_quem_passou_do_prazo_e_continua_vivo(monkeypatch, tmp_path):
    monkeypatch.setattr(R, "DONO_TRAVA", tmp_path / "dono.json")
    monkeypatch.setattr(R, "LOGS", tmp_path / "logs")
    mortos, agora = [], lambda: 100000.0
    assert R._trava_presa(agora=agora, vivo=lambda p: True, matar=mortos.append) is None      # sem anotação
    R.DONO_TRAVA.write_text(json.dumps({"pid": 4242, "desde": agora() - 10 * 60}), encoding="utf-8")
    assert R._trava_presa(agora=agora, vivo=lambda p: True, matar=mortos.append) is None      # dentro do prazo
    R.DONO_TRAVA.write_text(json.dumps({"pid": 4242, "desde": agora() - 40 * 60}), encoding="utf-8")
    assert R._trava_presa(agora=agora, vivo=lambda p: False, matar=mortos.append) is None     # dono já morreu
    assert mortos == []
    msg = R._trava_presa(agora=agora, vivo=lambda p: True, matar=mortos.append)
    assert mortos == [4242] and "presa há 40 min" in msg
    assert R._trava_presa(agora=agora, vivo=lambda p: True, matar=mortos.append) is None      # não repete em 10 min
    assert mortos == [4242]
    assert "processo 4242" in next((tmp_path / "logs").glob("*.log")).read_text(encoding="utf-8")


def test_log_sem_tela_nao_escreve_na_tela(monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(R, "LOGS", tmp_path)
    R.log("aviso de encerramento", tela=False)
    assert capsys.readouterr().out == ""
    assert "aviso de encerramento" in next(tmp_path.glob("*.log")).read_text(encoding="utf-8")


def test_encerrar_por_prazo_nao_depende_da_tela(monkeypatch, tmp_path):
    """O print parado numa janela pausada impediu o encerramento das 14:31: o aviso tem de ir só para o arquivo."""
    monkeypatch.setattr(R, "LOGS", tmp_path)
    monkeypatch.setattr(R, "RODANDO", tmp_path / "rodando")
    monkeypatch.setattr("builtins.print", lambda *a, **k: (_ for _ in ()).throw(AssertionError("escreveu na tela")))
    monkeypatch.setattr(R.os, "name", "posix")
    saiu = []
    monkeypatch.setattr(R.os, "_exit", saiu.append)
    R._encerrar_por_prazo("fila", 30 * 60)
    assert saiu == [1]


def test_comissao_monta_argv_e_recusa_lixo():
    ok = {"pageId": PG, "acao": "comissao", "parcelas": "8750.00@2026-11-24;8750.00@2026-12-24",
          "favorecido": "0f0f0f0f-0000-4000-8000-000000000000", "aplicar": True}
    argv, env = R.argumentos("mc-venda", ok, True)
    assert argv == ["-m", "venda.mc.comissao", "--page", PG, "--parcelas", ok["parcelas"],
                    "--favorecido", ok["favorecido"], "--aplicar"] and env == {}
    assert R.argumentos("mc-venda", dict(ok, aplicar=True), False)[0][-1] == "--bloqueado"
    previa = R.argumentos("mc-venda", dict(ok, aplicar=False, favorecido=""), True)[0]
    assert previa == ["-m", "venda.mc.comissao", "--page", PG, "--parcelas", ok["parcelas"]]
    seis = ";".join(["1@2026-11-24"] * 6)
    assert R.argumentos("mc-venda", dict(ok, parcelas=seis), True) is not None
    for ruim in ({"parcelas": "1@2026-11-24 && rm"}, {"parcelas": ""}, {"favorecido": "x;y"},
                 {"parcelas": "1@2026-11-24\n"}, {"parcelas": ";".join(["1@2026-11-24"] * 7)}, {"parcelas": "-5@2026-11-24"}):
        assert R.argumentos("mc-venda", dict(ok, **ruim), True) is None
    argv = R.argumentos("mc-venda", ok, True)[0]
    assert R.apos_gravar(argv) is None
    assert R.marcar_erro_argv(argv)[:5] == ["-m", "venda.mc.comissao", "--page", PG, "--marcar-erro"]


# ---------------------------------------------------------------- 03/12: robô de correções de projeto
def test_tarefa_das_correcoes_do_jeito_da_pasta():
    import pathlib as _p
    s = R.script_tarefa_correcoes(r"C:\Py\python.exe", _p.PureWindowsPath(r"C:\AUTOMAÇÕES MAIS CONTROLE\_portal"))
    assert "'MoraisEng - Correcoes de projeto'" in s and "-LogonType Interactive" in s and "IgnoreNew" in s
    assert "-At 22:00" in s and "-Minutes 15" in s and "-Hours 8" in s
    assert r'"C:\AUTOMAÇÕES MAIS CONTROLE\_portal\servidor\robo_correcoes.py"' in s


def test_rodar_agora_das_correcoes_solta_a_tarefa(tmp_path, monkeypatch):
    monkeypatch.setattr(R, "CORRECOES_AGORA", tmp_path / "CORRECOES_AGORA.txt")
    monkeypatch.setattr(R, "garantir_tarefa_correcoes", lambda rodar=None: "existe")
    monkeypatch.setattr(R, "alimentar_analista", lambda: None)
    monkeypatch.setattr(R, "log", lambda *a, **k: None)
    soltas = []
    soltar = lambda nome: (soltas.append(nome) or True, "")
    assert R.cuidar_correcoes(soltar=soltar, para_agora=lambda: 0) == "existe" and soltas == []
    R.CORRECOES_AGORA.write_text("x")
    assert R.cuidar_correcoes(soltar=soltar, para_agora=lambda: 0) == "solta" and soltas == ["MoraisEng - Correcoes de projeto"]
    R.CORRECOES_AGORA.unlink()
    assert R.cuidar_correcoes(soltar=soltar, para_agora=lambda: 1) == "solta" and R.CORRECOES_AGORA.exists()


def test_pedir_de_novo_no_portal_roda_na_hora_por_30_min():
    agora = dt.datetime(2026, 12, 3, 15, 0, tzinfo=dt.timezone.utc)
    h = lambda acao, minutos: [{"acao": "enviou"}, {"acao": acao, "por": "felipe",
                                                    "em": (agora - dt.timedelta(minutes=minutos)).isoformat()}]
    assert R.pedido_de_agora(h("pediu de novo", 2), agora)
    assert not R.pedido_de_agora(h("pediu de novo", 45), agora)
    assert not R.pedido_de_agora(h("cancelou", 2), agora) and not R.pedido_de_agora([], agora)
    assert R.pedido_de_agora([{"acao": "pediu de novo", "em": "2026-12-03T14:59:00.000Z"}], agora)


def test_tarefa_das_correcoes_criada_uma_vez(tmp_path, monkeypatch):
    import subprocess as sp
    monkeypatch.setattr(R, "MARCA_TAREFA_CORRECOES", tmp_path / "ok.txt")
    monkeypatch.setattr(R, "MARCA_TAREFA_CORRECOES_FALHOU", tmp_path / "falhou.txt")
    monkeypatch.setattr(R, "log", lambda *a, **k: None)
    monkeypatch.setattr(R.os, "name", "nt")
    chamadas = []

    def rodar(argv, **kw):
        chamadas.append(argv[0])
        return sp.CompletedProcess(argv, 1 if argv[0] == "schtasks" else 0, "", "")
    assert R.garantir_tarefa_correcoes(rodar) == "criada" and chamadas == ["schtasks", "powershell"]
    assert R.garantir_tarefa_correcoes(rodar) is None and len(chamadas) == 2       # marca recente: não confere de novo


def test_29_12_tarefa_das_baixas_e_criada_e_solta_uma_vez(tmp_path, monkeypatch):
    import pathlib as _p
    import subprocess as sp
    assert R.ROBOS["baixas"] == ["robo_mc_indice_docs.py", "robo_mc_baixas.py"] and R.ROBOS["documentos"] == ["robo_mc_documentos.py"]
    s = R.script_tarefa_robo(r"C:\Py\python.exe", _p.PureWindowsPath(r"C:\AUTOMAÇÕES MAIS CONTROLE\_portal"), "baixas", R.TAREFA_BAIXAS, "05:50")
    assert "-Daily -At 05:50" in s and "IgnoreNew" in s and "-Force" not in s and "'MoraisEng - Baixas automaticas'" in s
    assert r'"C:\AUTOMAÇÕES MAIS CONTROLE\_portal\servidor\robo_fila.py" --robo baixas' in s
    monkeypatch.setattr(R, "MARCA_TAREFA_BAIXAS", tmp_path / "ok.txt")
    monkeypatch.setattr(R, "MARCA_TAREFA_BAIXAS_FALHOU", tmp_path / "falhou.txt")
    monkeypatch.setattr(R, "log", lambda *a, **k: None)
    monkeypatch.setattr(R.os, "name", "nt")
    chamadas, soltas, cod = [], [], {"schtasks": 1, "powershell": 1}
    soltar = lambda nome: (soltas.append(nome) or True, "")

    def rodar(argv, **kw):
        chamadas.append(argv[0])
        return sp.CompletedProcess(argv, cod[argv[0]], "", "")
    assert R.garantir_tarefa_baixas(rodar, soltar) == "falhou" and not soltas
    assert R.garantir_tarefa_baixas(rodar, soltar) is None and len(chamadas) == 2      # falhou: só tenta de novo em 1 h
    R.MARCA_TAREFA_BAIXAS_FALHOU.unlink()
    cod["powershell"] = 0
    assert R.garantir_tarefa_baixas(rodar, soltar) == "criada" and soltas == ["MoraisEng - Baixas automaticas"]
    assert R.garantir_tarefa_baixas(rodar, soltar) is None and len(soltas) == 1
    R.MARCA_TAREFA_BAIXAS.unlink()
    cod["schtasks"] = 0
    assert R.garantir_tarefa_baixas(rodar, soltar) == "existe" and len(soltas) == 1     # já existe: não solta de novo
    monkeypatch.setattr(R, "MARCA_TAREFA_DOCUMENTOS", tmp_path / "ok2.txt")
    monkeypatch.setattr(R, "MARCA_TAREFA_DOCUMENTOS_FALHOU", tmp_path / "falhou2.txt")
    cod["schtasks"] = 1
    assert R.garantir_tarefa_documentos(rodar, soltar) == "criada" and len(soltas) == 1  # espera o horário dela
    assert "-At 04:30" in R.script_tarefa_robo("python", _p.PureWindowsPath("C:/x"), "documentos", R.TAREFA_DOCUMENTOS, "04:30")


def test_13_12_resultado_vai_ao_log_antes_e_marcar_recusado_nao_derruba(tmp_path, monkeypatch):
    """Caso real do sinal (13/12): o portal recusou a marcação final (422) e a última linha do robô se perdia."""
    monkeypatch.setattr(R, "LOGS", tmp_path / "logs")
    linhas_log = []
    monkeypatch.setattr(R, "log", lambda t: linhas_log.append(t))

    class Res:
        returncode, stdout = 1, '{"situacao": "ERRO", "codigo": "X"}\n'
        stderr = ('Traceback (most recent call last):\n  File "C:\\\\x\\\\venda\\\\mc\\\\sinal.py", line 321, in processar\n'
                  '    raise ErpErro(nome)\nvenda.mc.erp.ErpErro: CPF 000.000.000-00 de FULANO\n')
    monkeypatch.setattr(R, "rodar_com_prazo", lambda argv, prazo, **k: Res())
    f = fila([], nome="producao")
    f.pode_gravar = True
    marcas = []

    def marcar(pid, sit, res=""):
        marcas.append(sit)
        if sit != "PEGO":
            raise RuntimeError("portal 422 RECUSADO em 408c5ab5")
    monkeypatch.setattr(f, "marcar", marcar)
    ln = linha("PENDENTE")
    ln["properties"]["PAYLOAD"]["rich_text"][0]["plain_text"] = json.dumps({"pageId": PG, "aplicar": True, "acao": "sinal"})
    assert f.atender(ln) == "ERRO" and marcas == ["PEGO", "ERRO"]
    tudo = "\n".join(linhas_log)
    assert '"codigo": "X"' in tudo                                   # a última linha do robô ficou no log
    assert "sinal.py:321 processar · venda.mc.erp.ErpErro" in tudo   # onde e o tipo do erro
    assert "FULANO" not in tudo and "000.000" not in tudo            # a mensagem (dado pessoal) não
    assert "não consegui marcar a fila (RuntimeError" in tudo
    i_res = next(i for i, t in enumerate(linhas_log) if '"codigo": "X"' in t)
    i_marca = next(i for i, t in enumerate(linhas_log) if "não consegui marcar" in t)
    assert i_res < i_marca


def test_onde_quebrou_sem_traceback_e_vazio():
    assert R.onde_quebrou("") == "" and R.onde_quebrou("só um aviso qualquer") == ""


def test_onde_quebrou_aponta_o_nosso_codigo_e_a_biblioteca():
    err = ('Traceback (most recent call last):\n'
           '  File "C:\\\\a\\\\_portal\\\\venda\\\\mc\\\\sinal.py", line 230, in processar\n'
           '  File "C:\\\\a\\\\_portal\\\\venda\\\\mc\\\\erp.py", line 255, in recebimentos\n'
           '  File "C:\\\\Py\\\\Lib\\\\site-packages\\\\playwright\\\\_impl\\\\_connection.py", line 528, in wrap_api_call\n'
           'playwright._impl._errors.Error: Page.evaluate: Target closed FULANO\n')
    assert R.onde_quebrou(err) == "erp.py:255 recebimentos → _connection.py:528 wrap_api_call · playwright._impl._errors.Error"


def test_onde_quebrou_mostra_qual_leitura_do_porteiro_falhou():
    err = ('Traceback (most recent call last):\n'
           '  File "C:\\\\x\\\\_portal\\\\venda\\\\mc\\\\porteiro.py", line 150, in fetch\n'
           '    raise PorteiroErro(...)\n'
           'venda.mc.porteiro.PorteiroErro: fetch GET /receipt-installments falhou na aba (Error): TypeError: Failed to fetch 1234567\n')
    r = R.onde_quebrou(err)
    assert "porteiro.py:150 fetch" in r and "PorteiroErro" in r
    assert "GET /receipt-installments" in r and "1234567" not in r


def test_onde_quebrou_nao_mostra_mensagem_de_outros_erros():
    err = ('Traceback (most recent call last):\n'
           '  File "C:\\\\x\\\\venda\\\\mc\\\\sinal.py", line 9, in processar\n'
           'ValueError: Fulano de Tal 123\n')
    assert "Fulano" not in R.onde_quebrou(err)


def test_distrato_direto_16_12_so_com_aplicar_e_poder_gravar():
    base = {"acao": "distrato", "pageId": PG, "recebeu": "nao", "destino": "", "direto": True}
    assert R.argumentos("mc-venda", {**base, "aplicar": True}, True)[0][-2:] == ["--aplicar", "--direto"]
    assert "--direto" not in R.argumentos("mc-venda", {**base, "aplicar": True}, False)[0]   # bloqueado
    assert "--direto" not in R.argumentos("mc-venda", {**base, "aplicar": False}, True)[0]   # prévia
    assert "--direto" not in R.argumentos("mc-venda", {**base, "aplicar": True, "direto": "true"}, True)[0]


# ---------------------------------------------------------------- 22/12: novo fluxo do aditivo assinado
def test_reprogramar_monta_argv_e_recusa_lixo():
    ok = {"pageId": PG, "acao": "reprogramar", "plano": "0b6f6f7e", "h": "08876b46", "aplicar": True,
          "l": [["pre", 1500, 12, "2027-01-10", 1, 0], ["balao", 12000, 1, "2027-12-10", 1, 0]]}
    argv, env = R.argumentos("mc-venda", ok, True)
    assert argv[:9] == ["-m", "venda.mc.reprogramar", "--page", PG, "--plano", "0b6f6f7e", "--hash", "08876b46", "--linhas"]
    assert json.loads(argv[9]) == ok["l"] and argv[-1] == "--aplicar" and env == {}
    assert R.argumentos("mc-venda", ok, False)[0][-1] == "--bloqueado"
    for ruim in ({"plano": "x"}, {"h": "zz"}, {"l": []}, {"l": "pre"}, {"l": [["pre;rm", 1, 1, "2027-01-10", 1, 0]]},
                 {"l": [["pre", 1, 1, "2027-01-10", 1, 0]] * 13}):
        assert R.argumentos("mc-venda", dict(ok, **ruim), True) is None
    assert R.marcar_erro_argv(argv)[:5] == ["-m", "venda.mc.reprogramar", "--page", PG, "--marcar-erro"]
    assert R.apos_gravar(argv) is None
    com_corte = R.argumentos("mc-venda", dict(ok, c="2026-12-22"), True)[0]
    assert com_corte[-3:] == ["--corte", "2026-12-22", "--aplicar"]
    assert R.argumentos("mc-venda", dict(ok, c="22/12/2026"), True) is None


def test_correcoes_na_hora_conta_todo_pedido_na_fila(monkeypatch):
    """29/12/2026 (c35): com "na_hora" (padrão) a fila solta o robô por qualquer pedido NA FILA, não só "pediu de novo"."""
    import sys as _s, pathlib as _pl
    _s.path.insert(0, str(_pl.Path(R.__file__).resolve().parent))
    import robo_correcoes as C
    linhas = [{"id": "a", "historico": [{"acao": "pediu", "em": "2026-12-29T15:00:00Z"}]}, {"id": "b", "historico": []}]

    class S:
        def __init__(self, *a): pass
        def rest(self, *a, **k): return linhas
    monkeypatch.setattr(C, "Supa", S)
    monkeypatch.setattr(C, "ler_config", lambda: dict(C.PADRAO, _supa_url="u", _supa_key="k"))
    assert R.correcoes_para_agora() == 2
    monkeypatch.setattr(C, "ler_config", lambda: dict(C.PADRAO, _supa_url="u", _supa_key="k", na_hora=False))
    assert R.correcoes_para_agora() == 0
