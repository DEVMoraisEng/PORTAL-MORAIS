"""REGRA TRAVADA PELO DONO (Morais) — mapa de vendas das CASAS DE RUA. Versão de 08/12/2026, com o acréscimo de 15/12/2026 (confirmados por ele).

Se este teste falhar, alguém mexeu na regra. Não "conserte" o teste: a regra só muda com pedido do próprio
Morais (ver REGRAS-TRAVADAS.md). Este mapa NÃO é o do condomínio (Reserva dos Ipês).
"""
import fetch_vendas as F


def test_vendida_e_contrato_compra_e_venda_armazenado():
    assert F.situacao_mapa(True, "", None, "SIM")["vendida"] is True
    assert F.situacao_mapa(True, "", None, "ÁGIO")["vendida"] is True
    assert F.situacao_mapa(True, "", None, "NÃO")["vendida"] is False
    assert F.situacao_mapa(True, "", None, "")["vendida"] is False
    assert F.situacao_mapa(True, "", None, None)["vendida"] is False


def test_com_cliente_sem_contrato_armazenado_fica_reservada_sem_prazo():
    s = F.situacao_mapa(True, "", None, "NÃO")
    assert s == {"vendida": False, "reservada": "SIM", "dataReserva": None,
                 "motivoReserva": "CLIENTE", "reservaAte": None}
    # a reserva manual antiga não põe prazo na reserva por cliente
    s = F.situacao_mapa(True, "SIM", "2026-11-11T12:00:00.000Z", None)
    assert s["reservada"] == "SIM" and s["dataReserva"] is None and s["motivoReserva"] == "CLIENTE"


def test_processo_da_venda_iniciado_reserva_sem_prazo_ate_armazenar():
    """15/12/2026: clicar em CASA VENDIDA reserva a casa, mesmo sem cliente, até o contrato ser armazenado."""
    for p in ("INICIADO", "FINALIZADO"):
        assert F.situacao_mapa(False, "", None, "NÃO", p) == {
            "vendida": False, "reservada": "SIM", "dataReserva": None, "motivoReserva": "CLIENTE", "reservaAte": None}
        assert F.situacao_mapa(True, "", None, "SIM", p)["vendida"] is True
    for p in ("", None, "OUTRO", [], {}):                    # distrato/cancelamento limpam a coluna: volta ao normal
        assert F.situacao_mapa(False, "", None, None, p)["reservada"] == ""


def test_reserva_manual_e_o_sim_de_24h():
    s = F.situacao_mapa(False, "SIM", "2026-11-11T12:00:00.000Z", None)
    assert s == {"vendida": False, "reservada": "SIM", "dataReserva": "2026-11-11T12:00:00.000Z",
                 "motivoReserva": "", "reservaAte": None}
    s = F.situacao_mapa(False, "", None, None)
    assert s["vendida"] is False and s["reservada"] == ""


def test_sem_regua_do_sinal_nem_do_contrato():
    for nome in ("aguardando_sinal", "reserva_contrato", "INICIO_RESERVA_ATE_SINAL", "RESERVA_CONTRATO_HORAS"):
        assert not hasattr(F, nome), nome
