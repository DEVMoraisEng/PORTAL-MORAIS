# -*- coding: utf-8 -*-
"""Robô de correções de projeto (servidor/robo_correcoes.py): pasta da obra, .rvt, janela da noite, situação."""
import datetime as dt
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
    assert c["email_usuario"] == "moraisengdev@gmail.com" and c["inicio"] == "22:00" and c["motor_ligado"] is False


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
