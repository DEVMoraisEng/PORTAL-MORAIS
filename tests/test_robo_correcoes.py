# -*- coding: utf-8 -*-
"""Robô de correções de projeto (servidor/robo_correcoes.py): pasta da obra, .rvt, janela da noite, situação."""
import datetime as dt
import json
import os
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "servidor"))
import robo_correcoes as C  # noqa: E402


def _arvore(tmp, *caminhos):
    for c in caminhos:
        p = tmp / c
        if c.endswith("/"):
            p.mkdir(parents=True, exist_ok=True)
        else:
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(b"x")
    return tmp


def test_nz_ignora_acento_zero_e_separador():
    assert C.nz("TB 19 QD 50 LT 09 (DIREITA) - JOÃO") == "TB 19 QD 50 LT 9 DIREITA JOAO"
    assert C.nz("tb 19 - qd 50 - lt 9") == "TB 19 QD 50 LT 9"


def test_acha_a_pasta_pelo_titulo_sem_confundir_lote_vizinho(tmp_path):
    _arvore(tmp_path, ".RES TERRA BELLA/TB 19 QD 50 LT 09 (DIREITA) - JOÃO MARCOS/ARQ/",
            ".RES TERRA BELLA/TB 19 QD 50 LT 090/", ".RES TERRA BELLA/TB 19 QD 50 LT 19/",
            "OUTROS/RR 03 QD 03 LT 08/")
    achou = C.achar_pastas([str(tmp_path)], "TB 19 QD 50 LT 09")
    assert [p.name for p in achou] == ["TB 19 QD 50 LT 09 (DIREITA) - JOÃO MARCOS"]
    assert C.achar_pastas([str(tmp_path)], "TB 19 QD 50 LT 1") == []


def test_dois_lados_do_mesmo_lote_viram_ambiguidade(tmp_path):
    _arvore(tmp_path, "X/TB 01 QD 02 LT 03 (DIREITA)/", "X/TB 01 QD 02 LT 03 (ESQUERDA)/")
    assert len(C.achar_pastas([str(tmp_path)], "TB 01 QD 02 LT 03")) == 2


def test_pasta_informada_so_vale_dentro_da_raiz(tmp_path):
    _arvore(tmp_path, "PROJETO/A/LOTE 1/")
    raiz = str(tmp_path / "PROJETO")
    assert C.pasta_informada([raiz], "A\\LOTE 1".replace("\\", os.sep)) == (tmp_path / "PROJETO/A/LOTE 1").resolve()
    assert C.pasta_informada([raiz], str(tmp_path)) is None              # fora da raiz
    assert C.pasta_informada([raiz], "../") is None
    assert C.pasta_informada([raiz], "") is None


def test_rvt_da_arquitetura_ignora_copias_automaticas(tmp_path):
    _arvore(tmp_path, "L/ARQ/ARQ - TB 19 QD 50 LT 09.rvt", "L/ARQ/ARQ - TB 19 QD 50 LT 09.0003.rvt",
            "L/HID/HID - TB 19.rvt", "L/ARQ/ARQ APROVAÇÃO - TB 19 QD 50 LT 09.pdf")
    rvt, avisos = C.achar_rvt(tmp_path / "L")
    assert rvt.name == "ARQ - TB 19 QD 50 LT 09.rvt" and avisos == []
    assert C.achar_pdf_aprovacao(rvt).name == "ARQ APROVAÇÃO - TB 19 QD 50 LT 09.pdf"


def test_sem_pasta_arq_procura_na_propria_pasta(tmp_path):
    _arvore(tmp_path, "L/ARQ - X.rvt")
    assert C.achar_rvt(tmp_path / "L")[0].name == "ARQ - X.rvt"
    assert C.achar_rvt(tmp_path / "vazia")[0] is None


def test_backup_copia_o_rvt_inteiro(tmp_path):
    rvt = tmp_path / "ARQ" / "ARQ - X.rvt"
    rvt.parent.mkdir()
    rvt.write_bytes(b"modelo" * 100)
    bk = C.fazer_backup(rvt, dt.datetime(2026, 11, 30, 22, 5))
    assert bk == tmp_path / "ARQ" / "_backup" / "2026-11-30_2205" / "ARQ - X.rvt" and bk.read_bytes() == rvt.read_bytes()


def test_janela_da_noite_vira_o_dia():
    d = lambda h, m=0: dt.datetime(2026, 11, 30, h, m)
    assert C.dentro_da_janela(d(22)) and C.dentro_da_janela(d(23, 59)) and C.dentro_da_janela(d(3))
    assert not C.dentro_da_janela(d(6)) and not C.dentro_da_janela(d(12)) and not C.dentro_da_janela(d(21, 59))
    assert C.dentro_da_janela(d(13), "12:00", "14:00") and not C.dentro_da_janela(d(15), "12:00", "14:00")


def test_situacao_final():
    f = lambda *s: [{"status": x} for x in s]
    assert C.situacao_final(f("FEITO", "FEITO", "NAO_E_PROJETO"), True) == "FEITO"
    assert C.situacao_final(f("FEITO", "FALHOU"), True) == "PARCIAL"
    assert C.situacao_final(f("FALHOU", "CONFERIR"), True) == "ERRO"
    assert C.situacao_final(f(), True) == "ERRO"
    assert C.situacao_final(f("PENDENTE"), False) == "CONFERIDO"
    # 03/12: nada falhou, só ficou item para a equipe (sem rotina / documento) = PARCIAL, não ERRO
    assert C.situacao_final(f("CONFERIR", "NAO_E_PROJETO"), True) == "PARCIAL"
    assert C.situacao_final(f("NAO_E_PROJETO"), True) == "PARCIAL"   # só documento: nada para o Revit


def test_relatorio_escapa_o_texto_do_despacho():
    h = C.relatorio_html({"obra": "TB 19 QD 50 LT 09", "prefeitura": "SC", "pedido_por": "felipe", "pedido_em": "2026-11-30T15:00"},
                         {"resumo": "ok", "itens": [{"pedido": "<script>x</script>", "status": "FEITO", "feito": "renomeado"}]},
                         "FEITO")
    assert "<script>x" not in h and "&lt;script&gt;" in h and "Senador Canedo" in h and "Feito" in h


def test_email_sem_configuracao_nao_quebra(tmp_path):
    assert "não configurado" in C.mandar_email({}, "a", "<p>b</p>", [])


class FakeSupa:
    def __init__(self):
        self.patches, self.subidos = [], {}

    def baixar(self, caminho):
        return b"%PDF-1.4 despacho"

    def subir(self, caminho, dados, tipo):
        self.subidos[caminho] = (len(dados), tipo)

    def rest(self, metodo, caminho, corpo=None, prefer=""):
        self.patches.append((metodo, caminho, corpo))
        return None


def test_pedido_inteiro_na_fase_1_termina_conferido(tmp_path, monkeypatch):
    monkeypatch.setattr(C, "TRABALHO", tmp_path / "trab")
    monkeypatch.setattr(C, "LOGS", tmp_path / "logs")
    _arvore(tmp_path, "PROJETO/.RES TERRA BELLA/TB 19 QD 50 LT 09 (DIREITA)/ARQ/ARQ - TB 19 QD 50 LT 09.rvt")
    s = FakeSupa()
    ped = {"id": "1" * 8 + "-1111-1111-1111-" + "1" * 12, "obra": "TB 19 QD 50 LT 09", "prefeitura": "SC",
           "pedido_por": "felipe", "pedido_em": "2026-11-30T15:00", "pasta": "",
           "anexos": [{"nome": "despacho.pdf", "caminho": "x/entrada/1-despacho.pdf", "tipo": "application/pdf"}]}
    sit = C.atender(s, {"projetos_raiz": [str(tmp_path / "PROJETO")]}, ped)
    assert sit == "CONFERIDO"
    metodo, caminho, corpo = s.patches[-1]
    assert metodo == "PATCH" and corpo["situacao"] == "CONFERIDO"
    assert any("ARQ - TB 19 QD 50 LT 09.rvt" in p for p in corpo["resultado"]["passos"])
    assert any(c.endswith(".html") for c in s.subidos)                       # relatório no portal
    assert any("e-mail não configurado" in a for a in corpo["resultado"]["avisos"])
    assert not (tmp_path / "PROJETO/.RES TERRA BELLA/TB 19 QD 50 LT 09 (DIREITA)/ARQ/_backup").exists()   # fase 1 não mexe


def test_duas_pastas_com_o_nome_da_obra_usa_a_que_tem_o_modelo(tmp_path, monkeypatch):
    """15/12: PROJETO em dois lugares do OneDrive; a cópia que não baixou tem a pasta da obra vazia."""
    monkeypatch.setattr(C, "TRABALHO", tmp_path / "trab")
    monkeypatch.setattr(C, "LOGS", tmp_path / "logs")
    _arvore(tmp_path, "PROJETO/.RES TERRA BELLA/TB 17 QD 49 LT 11 (DIREITA)/ARQ/ARQ - TB 17 QD 49 LT 11.rvt")
    (tmp_path / "ME/PROJETO/.RES TERRA BELLA/TB 17 QD 49 LT 11 (DIREITA)/ARQ").mkdir(parents=True)
    raizes = [str(tmp_path / "ME/PROJETO"), str(tmp_path / "PROJETO")]
    ped = {"id": "3" * 8 + "-3333-3333-3333-" + "3" * 12, "obra": "TB 17 QD 49 LT 11", "prefeitura": "SC",
           "pedido_por": "felipe", "pedido_em": "2026-12-15T09:16", "pasta": "",
           "anexos": [{"nome": "despacho.pdf", "caminho": "x/entrada/1-despacho.pdf", "tipo": "application/pdf"}]}
    s = FakeSupa()
    assert C.atender(s, {"projetos_raiz": raizes}, ped) == "CONFERIDO"
    passos = s.patches[-1][2]["resultado"]["passos"]
    assert any("usei a única que tem o modelo" in p for p in passos)
    assert any("ARQ - TB 17 QD 49 LT 11.rvt" in p for p in passos)
    # as duas com modelo: continua pedindo a pasta
    _arvore(tmp_path, "ME/PROJETO/.RES TERRA BELLA/TB 17 QD 49 LT 11 (DIREITA)/ARQ/ARQ - TB 17 QD 49 LT 11.rvt")
    s = FakeSupa()
    assert C.atender(s, {"projetos_raiz": raizes}, ped) == "ERRO"
    assert any("Achei 2 pastas" in a for a in s.patches[-1][2]["resultado"]["avisos"])


def test_pedido_sem_pasta_vira_erro_com_motivo(tmp_path, monkeypatch):
    monkeypatch.setattr(C, "TRABALHO", tmp_path / "trab")
    monkeypatch.setattr(C, "LOGS", tmp_path / "logs")
    (tmp_path / "PROJETO").mkdir()
    s = FakeSupa()
    ped = {"id": "2" * 8 + "-2222-2222-2222-" + "2" * 12, "obra": "SV 24 QD 01 LT 01", "prefeitura": "GYN", "anexos": []}
    assert C.atender(s, {"projetos_raiz": [str(tmp_path / "PROJETO")]}, ped) == "ERRO"
    assert any("Não achei a pasta" in a for a in s.patches[-1][2]["resultado"]["avisos"])


def test_config_sem_bloco_usa_o_padrao_e_acha_o_onedrive(tmp_path, monkeypatch):
    proj = tmp_path / "OD" / "MORAIS ENGENHARIA" / "PROJETO"
    proj.mkdir(parents=True)
    assert C.achar_raiz_projeto({"OneDrive": str(tmp_path / "OD")}, tmp_path / "casa") == [str(proj)]
    assert C.achar_raiz_projeto({}, tmp_path / "casa") == []
    cfg = tmp_path / "robos-portal.json"
    cfg.write_text('\ufeff{"robos": {"vars": {"SUPABASE_URL": "https://x.supabase.co"}}}', encoding="utf-8")
    monkeypatch.setattr(C, "CONFIG", cfg)
    monkeypatch.setenv("OneDrive", str(tmp_path / "OD"))
    c = C.ler_config()
    assert c["projetos_raiz"] == [str(proj)] and c["email_para"] == ["felipebercan@gmail.com", "jcmorais.eng@gmail.com"]
    assert c["email_usuario"] == "moraisengdev@gmail.com" and c["inicio"] == "22:00" and c["motor_ligado"] is True   # 03/12: rotinas prontas, ligado


def test_onedrive_da_empresa_com_outro_nome(tmp_path):
    casa = tmp_path / "casa"
    proj = casa / "OneDrive - Morais Engenharia" / "MORAIS ENGENHARIA" / "PROJETO"
    proj.mkdir(parents=True)
    assert C.achar_raiz_projeto({}, casa) == [str(proj)]
    outro = tmp_path / "casa2" / "OneDrive" / "Morais Engenharia e Construção" / "PROJETO"
    outro.mkdir(parents=True)
    assert C.achar_raiz_projeto({}, tmp_path / "casa2") == [str(outro)]


def test_erro_com_caractere_quebrado_nao_prende_o_pedido(tmp_path, monkeypatch):
    """30/11: um erro do Revit com caractere quebrado derrubou o robô e o pedido ficou RODANDO."""
    monkeypatch.setattr(C, "TRABALHO", tmp_path / "trab")
    monkeypatch.setattr(C, "LOGS", tmp_path / "logs")
    _arvore(tmp_path, "PROJETO/L/TB 01 QD 01 LT 01/ARQ/ARQ - X.rvt")
    import types
    motor = types.ModuleType("correcoes_motor")

    def rodar(**kw):
        raise RuntimeError("o Revit não abriu o modelo: AUTOMA\udcc7\udcd5ES")
    motor.rodar = rodar
    monkeypatch.setitem(sys.modules, "correcoes_motor", motor)
    s = FakeSupa()
    ped = {"id": "3" * 8 + "-3333-3333-3333-" + "3" * 12, "obra": "TB 01 QD 01 LT 01", "prefeitura": "SC", "anexos": []}
    assert C.atender(s, {"projetos_raiz": [str(tmp_path / "PROJETO")], "motor_ligado": True}, ped) == "ERRO"
    corpo = s.patches[-1][2]
    assert corpo["situacao"] == "ERRO" and any("não abriu o modelo" in a for a in corpo["resultado"]["avisos"])
    assert (tmp_path / "trab" / ped["id"] / "erro.txt").exists()


class SupaFila(FakeSupa):
    """Tabela em memória: GET devolve as linhas pela situação; PATCH aplica."""

    def __init__(self, linhas):
        super().__init__()
        self.linhas = linhas

    def rest(self, metodo, caminho, corpo=None, prefer=""):
        self.patches.append((metodo, caminho, corpo))
        import re as _re
        sit = _re.search(r"situacao=eq\.([^&]+)", caminho)
        sit = sit and sit.group(1).replace("%20", " ")
        pid = _re.search(r"id=eq\.([^&]+)", caminho)
        pid = pid and pid.group(1)
        alvo = [l for l in self.linhas if (not sit or l["situacao"] == sit) and (not pid or l["id"] == pid)]
        if metodo == "GET":
            return [dict(l) for l in alvo]
        for l in alvo:
            l.update(corpo or {})
        return [dict(l) for l in alvo] if "representation" in prefer else None


def test_pedido_rodando_de_rodada_que_morreu_e_solto_na_hora():
    """03/12: RR 03 QD 03 LT 05 ficou RODANDO de 30/11 até 03/12. Com a trava na mão, todo RODANDO é órfão."""
    s = SupaFila([{"id": "a", "situacao": "RODANDO", "tentativas": 1, "resultado": None},
                  {"id": "b", "situacao": "RODANDO", "tentativas": 7, "resultado": {"resumo": "Trabalhando: x"}},
                  {"id": "c", "situacao": "NA FILA", "tentativas": 0}])
    assert C.soltar_presos(s) == 2
    sit = {l["id"]: l["situacao"] for l in s.linhas}
    assert sit == {"a": "NA FILA", "b": "ERRO", "c": "NA FILA"}
    b = [l for l in s.linhas if l["id"] == "b"][0]
    assert "Rodar de novo agora" in " ".join(b["resultado"]["avisos"]) and "parou no meio" in b["resultado"]["resumo"]


def test_trava_do_sistema_um_robo_por_vez(tmp_path):
    arq = tmp_path / "correcoes.trava"
    with C.Trava(arq) as t1:
        assert t1.ok and C.esta_rodando(arq)
        with C.Trava(arq) as t2:
            assert not t2.ok
    assert not C.esta_rodando(arq)            # processo saiu = trava solta (mesmo com o arquivo lá)
    assert arq.exists()


def test_rodar_agora_do_dono_vale_fora_da_janela_e_uma_vez(tmp_path, monkeypatch):
    monkeypatch.setattr(C, "TRAVA", tmp_path / "correcoes.trava")
    monkeypatch.setattr(C, "AGORA", tmp_path / "CORRECOES_AGORA.txt")
    monkeypatch.setattr(C, "SAUDE", tmp_path / "saude.json")
    monkeypatch.setattr(C, "LOGS", tmp_path / "logs")
    monkeypatch.setattr(C, "RODANDO", tmp_path / "rodando")
    monkeypatch.setattr(C, "ler_config", lambda: {"_supa_url": "u", "_supa_key": "k", "inicio": "22:00", "fim": "06:00",
                                                    "na_hora": False})
    s = SupaFila([{"id": "p1", "situacao": "NA FILA", "tentativas": 0, "obra": "X"}])
    monkeypatch.setattr(C, "Supa", lambda url, chave: s)
    atendidos = []
    monkeypatch.setattr(C, "atender", lambda supa, cfg, ped: atendidos.append(ped["id"]) or "FEITO")
    import argparse
    meio_dia = lambda: argparse.Namespace(agora=False, id=None, motor=False)
    monkeypatch.setattr(C, "dentro_da_janela", lambda *a: False)
    assert C.rodar(meio_dia()) == 0 and atendidos == []                 # fora da janela, sem pedido do dono
    C.AGORA.write_text("x")
    assert C.rodar(meio_dia()) == 0 and atendidos == ["p1"]
    assert not C.AGORA.exists() and not (tmp_path / "rodando" / "correcoes.json").exists()
    assert json.loads((tmp_path / "saude.json").read_text(encoding="utf-8"))["pedidos"] == [{"id": "p1", "situacao": "FEITO"}]


# ---- 11/12/2026 (c21): OneDrive "só online" — baixar na hora de editar, reiniciar o OneDrive travado, devolver no fim
def _nuvem_falsa(monkeypatch, nuvem: set):
    monkeypatch.setattr(C, "_atributos", lambda a: (0x400000 | 0x1000 | 0x20) if pathlib.Path(a).name in nuvem else 0x20)


def _erro_362():
    return OSError(22, "O provedor do arquivo de nuvem não está em execução", None, 362)


def test_so_na_nuvem_le_o_bit_do_espaco_reservado(tmp_path, monkeypatch):
    a, b = _arvore(tmp_path, "a.rvt", "b.rvt") / "a.rvt", tmp_path / "b.rvt"
    _nuvem_falsa(monkeypatch, {"a.rvt"})
    assert C.so_na_nuvem(a) is True
    assert C.so_na_nuvem(b) is False          # vizinho: arquivo já baixado não é tocado
    assert C.so_na_nuvem(None) is False


def test_arquivo_local_de_verdade_nao_esta_na_nuvem(tmp_path):
    a = _arvore(tmp_path, "local.rvt") / "local.rvt"
    assert C.so_na_nuvem(a) is False          # o stat real (sem dublê) de um arquivo comum


def test_baixa_so_o_que_esta_na_nuvem(tmp_path, monkeypatch):
    _arvore(tmp_path, "m.rvt", "p.pdf")
    _nuvem_falsa(monkeypatch, {"m.rvt"})
    lidos = []
    monkeypatch.setattr(C, "_ler_inteiro", lambda a: lidos.append(a.name))
    out = C.baixar_da_nuvem([tmp_path / "m.rvt", tmp_path / "p.pdf", None], reiniciar=lambda: 1 / 0)
    assert [a.name for a in out] == ["m.rvt"] and lidos == ["m.rvt"]


def test_onedrive_travado_reinicia_uma_vez_e_tenta_de_novo(tmp_path, monkeypatch):
    _arvore(tmp_path, "m.rvt")
    _nuvem_falsa(monkeypatch, {"m.rvt"})
    chamadas, reinicios = [], []

    def ler(a):
        chamadas.append(a.name)
        if len(chamadas) == 1:
            raise _erro_362()
    monkeypatch.setattr(C, "_ler_inteiro", ler)
    out = C.baixar_da_nuvem([tmp_path / "m.rvt"], reiniciar=lambda: reinicios.append(1))
    assert reinicios == [1] and chamadas == ["m.rvt", "m.rvt"] and [a.name for a in out] == ["m.rvt"]


def test_onedrive_parado_na_leitura_direta_tambem_reinicia(tmp_path, monkeypatch):
    """A forma real medida no servidor em 11/12 (open + read de espaço reservado com o OneDrive parado)."""
    _arvore(tmp_path, "m.rvt")
    _nuvem_falsa(monkeypatch, {"m.rvt"})
    chamadas, reinicios = [], []

    def ler(a):
        chamadas.append(a.name)
        if len(chamadas) == 1:
            raise OSError(22, "Invalid argument")
    monkeypatch.setattr(C, "_ler_inteiro", ler)
    C.baixar_da_nuvem([tmp_path / "m.rvt"], reiniciar=lambda: reinicios.append(1))
    assert reinicios == [1] and chamadas == ["m.rvt", "m.rvt"]


def test_onedrive_que_continua_travado_vira_erro_claro(tmp_path, monkeypatch):
    _arvore(tmp_path, "m.rvt")
    _nuvem_falsa(monkeypatch, {"m.rvt"})

    def ler(a):
        raise _erro_362()
    monkeypatch.setattr(C, "_ler_inteiro", ler)
    reinicios = []
    try:
        C.baixar_da_nuvem([tmp_path / "m.rvt"], reiniciar=lambda: reinicios.append(1))
        assert False, "devia dar erro"
    except RuntimeError as e:
        assert "OneDrive" in str(e) and "m.rvt" in str(e)
    assert reinicios == [1]                   # reinicia uma vez só, não fica em laço


def test_outro_erro_de_leitura_nao_reinicia_o_onedrive(tmp_path, monkeypatch):
    _arvore(tmp_path, "m.rvt")
    _nuvem_falsa(monkeypatch, {"m.rvt"})

    def ler(a):
        raise PermissionError(13, "negado")
    monkeypatch.setattr(C, "_ler_inteiro", ler)
    reinicios = []
    try:
        C.baixar_da_nuvem([tmp_path / "m.rvt"], reiniciar=lambda: reinicios.append(1))
        assert False
    except RuntimeError:
        pass
    assert reinicios == []


def _pedido_motor(tmp_path, monkeypatch, nuvem, ler):
    monkeypatch.setattr(C, "TRABALHO", tmp_path / "trab")
    monkeypatch.setattr(C, "LOGS", tmp_path / "logs")
    monkeypatch.setattr(C, "marcar_rodando", lambda fase: None)
    monkeypatch.setattr(C, "registrar_agente", lambda *a, **k: None)
    monkeypatch.setattr(C, "reiniciar_onedrive", lambda: None)
    base = "PROJETO/.RES TERRA BELLA/TB 17 QD 49 LT 14 (DIREITA)/ARQ/"
    _arvore(tmp_path, base + "ARQ - TB 17 QD 49 LT 14.rvt", base + "ARQ APROVAÇÃO - TB 17 QD 49 LT 14.pdf")
    _nuvem_falsa(monkeypatch, nuvem)
    monkeypatch.setattr(C, "_ler_inteiro", ler)
    attribs = []
    monkeypatch.setattr(C, "_attrib", lambda *a: attribs.append(a))
    s = FakeSupa()
    ped = {"id": "3" * 8 + "-3333-3333-3333-" + "3" * 12, "obra": "TB 17 QD 49 LT 14", "prefeitura": "SC", "anexos": []}
    sit = C.atender(s, {"projetos_raiz": [str(tmp_path / "PROJETO")], "motor_ligado": True}, ped)
    return sit, s, attribs, tmp_path / base


def test_pedido_com_onedrive_travado_vira_erro_sem_mexer_no_modelo(tmp_path, monkeypatch):
    def ler(a):
        raise _erro_362()
    sit, s, attribs, arq = _pedido_motor(tmp_path, monkeypatch, {"ARQ - TB 17 QD 49 LT 14.rvt"}, ler)
    assert sit == "ERRO"
    assert any("OneDrive deste servidor" in a for a in s.patches[-1][2]["resultado"]["avisos"])
    assert not (arq / "_backup").exists()      # parou antes da cópia de segurança
    assert attribs == []                       # nada foi baixado, nada a devolver


def test_pedido_baixa_o_modelo_e_devolve_tudo_a_nuvem_no_fim(tmp_path, monkeypatch):
    import types
    monkeypatch.setitem(sys.modules, "correcoes_motor", types.SimpleNamespace(
        rodar=lambda **k: {"itens": [{"pedido": "x", "status": "FEITO"}], "avisos": [], "passos": [], "pdf": None}))
    lidos = []
    sit, s, attribs, arq = _pedido_motor(
        tmp_path, monkeypatch, {"ARQ - TB 17 QD 49 LT 14.rvt", "ARQ APROVAÇÃO - TB 17 QD 49 LT 14.pdf"},
        lambda a: lidos.append(a.name))
    assert sorted(lidos) == ["ARQ - TB 17 QD 49 LT 14.rvt", "ARQ APROVAÇÃO - TB 17 QD 49 LT 14.pdf"]
    devolvidos = sorted(pathlib.Path(a[-1]).name for a in attribs)
    assert all(a[:2] == ("-P", "+U") for a in attribs)
    # o modelo, o PDF e a cópia de segurança nova (mesmo nome do modelo, dentro do _backup)
    assert devolvidos == ["ARQ - TB 17 QD 49 LT 14.rvt", "ARQ - TB 17 QD 49 LT 14.rvt", "ARQ APROVAÇÃO - TB 17 QD 49 LT 14.pdf"]
    assert any("_backup" in a[-1] for a in attribs)
    assert any("Baixei do OneDrive" in p for p in s.patches[-1][2]["resultado"]["passos"])


def test_modelo_ja_baixado_nao_e_mandado_para_a_nuvem(tmp_path, monkeypatch):
    import types
    monkeypatch.setitem(sys.modules, "correcoes_motor", types.SimpleNamespace(
        rodar=lambda **k: {"itens": [{"pedido": "x", "status": "FEITO"}], "avisos": [], "passos": [], "pdf": None}))
    sit, s, attribs, arq = _pedido_motor(tmp_path, monkeypatch, set(), lambda a: 1 / 0)
    assert [pathlib.Path(a[-1]).parent.parent.name for a in attribs] == ["_backup"]   # só a cópia de segurança


def test_resumo_conta_item_que_mexeu_no_modelo_e_saiu_conferir(tmp_path):
    """20/12 (LT 15): 3 itens mexeram no Revit (CONFERIR) e o e-mail dizia 'nenhum item tinha rotina pronta'."""
    class S:
        def subir(self, *a):
            pass
        def rest(self, *a, **k):
            return None
    pdf = tmp_path / "ARQ APROVACAO.pdf"
    pdf.write_bytes(b"%PDF")
    res = {"itens": [{"pedido": "recuo", "status": "CONFERIR", "mudou": True},
                     {"pedido": "terreno", "status": "CONFERIR", "mudou": False},
                     {"pedido": "ART", "status": "NAO_E_PROJETO"}], "avisos": [], "passos": [], "arquivos": []}
    C._entregar(S(), {}, {"id": "x", "obra": "TB 19 QD 50 LT 15", "prefeitura": "SC"}, res, "PARCIAL", tmp_path, pdf)
    assert "1 item(ns) corrigido(s) no Revit para você conferir" in res["resumo"]
    assert "PDF novo anexado" in res["resumo"] and "rotina pronta" not in res["resumo"]


# ---- 29/12/2026 (c35): pedido novo roda NA HORA, de dia também (pedido do Morais)
def test_na_hora_atende_de_dia_sem_pedido_do_dono(tmp_path, monkeypatch):
    for nome, arq in (("TRAVA", "correcoes.trava"), ("AGORA", "CORRECOES_AGORA.txt"), ("SAUDE", "saude.json"),
                      ("LOGS", "logs"), ("RODANDO", "rodando")):
        monkeypatch.setattr(C, nome, tmp_path / arq)
    monkeypatch.setattr(C, "ler_config", lambda: dict(C.PADRAO, _supa_url="u", _supa_key="k"))
    s = SupaFila([{"id": "p1", "situacao": "NA FILA", "tentativas": 0, "obra": "X",
                   "historico": [{"acao": "pediu", "em": "2026-12-29T15:00:00Z"}]}])
    monkeypatch.setattr(C, "Supa", lambda url, chave: s)
    atendidos = []
    monkeypatch.setattr(C, "atender", lambda supa, cfg, ped: atendidos.append(ped["id"]) or "FEITO")
    monkeypatch.setattr(C, "dentro_da_janela", lambda *a: False)       # meio-dia
    import argparse
    assert C.rodar(argparse.Namespace(agora=False, id=None, motor=False)) == 0 and atendidos == ["p1"]


def test_na_hora_e_o_padrao_e_pode_desligar():
    assert C.a_qualquer_hora(C.PADRAO) is True and C.a_qualquer_hora({}) is True
    assert C.a_qualquer_hora({"na_hora": False}) is False
