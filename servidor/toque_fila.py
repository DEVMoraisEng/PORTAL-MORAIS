# -*- coding: utf-8 -*-
"""Toque da FILA ROBÔ (16/12/2026, thread "Acelerar a prévia do Mais Controle").

O robô da fila roda a cada minuto pelo Agendador do Windows e, entre uma passada e outra, um pedido do portal esperava
até 1 minuto (mais o tempo das outras tarefas da rodada). Agora, enquanto a rodada está viva, ela escuta o canal
público "robo-fila" do Realtime do Supabase: o banco manda um aviso SEM DADO NENHUM quando entra pedido na FILA ROBÔ
(gatilho da PORTAL-API 0180) e a rodada atende na hora. A fila continua igual: um pedido de cada vez, com a mesma trava.
Se o aviso não chegar (rede, Supabase fora), nada muda: a passada do minuto seguinte pega o pedido, como antes.

Só biblioteca padrão (WebSocket mínimo, protocolo Phoenix do Realtime). O endereço e a chave PÚBLICA vêm do Worker
(GET /api/servico/base/aovivo, com o token de serviço que a fila já usa); nada novo no servidor.
Desligar: criar _central\\SEM_TOQUE.txt (a rodada volta a só passar de minuto em minuto)."""
from __future__ import annotations

import base64
import json
import os
import select
import socket
import ssl
import struct
import threading
import time
import urllib.parse

HEARTBEAT_S = 25


def quadro(texto: str, opcode: int = 1, mascara: bytes | None = None) -> bytes:
    """Quadro WebSocket do cliente (sempre mascarado, RFC 6455)."""
    dados = texto.encode("utf-8") if isinstance(texto, str) else bytes(texto)
    mascara = mascara or os.urandom(4)
    n = len(dados)
    cab = bytes([0x80 | opcode])
    if n < 126:
        cab += bytes([0x80 | n])
    elif n < 65536:
        cab += bytes([0x80 | 126]) + struct.pack(">H", n)
    else:
        cab += bytes([0x80 | 127]) + struct.pack(">Q", n)
    return cab + mascara + bytes(b ^ mascara[i % 4] for i, b in enumerate(dados))


def ler_quadro(ler) -> tuple[int, bytes]:
    """(opcode, dados) de um quadro do servidor. `ler(n)` devolve exatamente n bytes ou levanta erro."""
    b1, b2 = ler(2)
    opcode, n = b1 & 0x0F, b2 & 0x7F
    if n == 126:
        n = struct.unpack(">H", ler(2))[0]
    elif n == 127:
        n = struct.unpack(">Q", ler(8))[0]
    mascara = ler(4) if b2 & 0x80 else None
    dados = ler(n) if n else b""
    if mascara:
        dados = bytes(b ^ mascara[i % 4] for i, b in enumerate(dados))
    return opcode, dados


def mensagem_de_pedido(texto: str, evento: str) -> bool:
    """A mensagem do Realtime é o broadcast do pedido? (qualquer outra coisa, inclusive lixo, é False)"""
    try:
        m = json.loads(texto)
    except ValueError:
        return False
    return (isinstance(m, dict) and m.get("event") == "broadcast"
            and isinstance(m.get("payload"), dict) and m["payload"].get("event") == evento)


class Toque:
    """Escuta o canal numa thread. `esperar(seg)` = True quando chegou aviso de pedido (e zera)."""

    def __init__(self, url: str, anon: str, canal: str = "robo-fila", evento: str = "pedido", log=print, conectar=None):
        u = urllib.parse.urlparse(url)
        if u.scheme != "https" or not u.hostname:
            raise ValueError("endereço do Realtime precisa ser https")
        self.host, self.anon, self.canal, self.evento, self.log = u.hostname, anon, canal, evento, log
        self.conectar = conectar or self._conectar
        self.aviso = threading.Event()
        self.ligado = threading.Event()
        self._parar = threading.Event()
        self._t = None
        self._ref = 0

    # ---- rede
    def _conectar(self):
        caminho = "/realtime/v1/websocket?" + urllib.parse.urlencode({"apikey": self.anon, "vsn": "1.0.0"})
        s = socket.create_connection((self.host, 443), timeout=15)
        s = ssl.create_default_context().wrap_socket(s, server_hostname=self.host)
        chave = base64.b64encode(os.urandom(16)).decode()
        s.sendall(("GET %s HTTP/1.1\r\nHost: %s\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                   "Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\nUser-Agent: robo-fila-morais\r\n\r\n"
                   % (caminho, self.host, chave)).encode())
        resp = b""
        while b"\r\n\r\n" not in resp:
            p = s.recv(4096)
            if not p:
                raise ConnectionError("Realtime fechou no aperto de mão")
            resp += p
            if len(resp) > 65536:
                raise ConnectionError("resposta grande demais no aperto de mão")
        cab, _, sobra = resp.partition(b"\r\n\r\n")
        if b" 101 " not in cab.split(b"\r\n")[0] + b" ":
            raise ConnectionError("Realtime recusou: " + cab.split(b"\r\n")[0].decode("latin-1")[:60])
        return s, sobra

    def _enviar(self, s, evento, topico, payload):
        self._ref += 1
        msg = {"topic": topico, "event": evento, "payload": payload, "ref": str(self._ref)}
        if evento == "phx_join":
            msg["join_ref"] = str(self._ref)
        s.sendall(quadro(json.dumps(msg)))

    def _sessao(self):
        s, sobra = self.conectar()
        buf = bytearray(sobra)

        def ler(n):
            while len(buf) < n:
                p = s.recv(65536)
                if not p:
                    raise ConnectionError("Realtime fechou")
                buf.extend(p)
            out = bytes(buf[:n])
            del buf[:n]
            return out

        try:
            s.settimeout(30)
            self._enviar(s, "phx_join", "realtime:" + self.canal, {
                "config": {"broadcast": {"ack": False, "self": False}, "presence": {"key": ""}, "private": False},
                "access_token": self.anon})
            proximo_hb = time.monotonic() + HEARTBEAT_S
            while not self._parar.is_set():
                pronto = bool(buf) or (hasattr(s, "pending") and s.pending()) or bool(select.select([s], [], [], 1.0)[0])
                if time.monotonic() >= proximo_hb:
                    self._enviar(s, "heartbeat", "phoenix", {})
                    proximo_hb = time.monotonic() + HEARTBEAT_S
                if not pronto:
                    continue
                op, dados = ler_quadro(ler)
                if op == 8:
                    raise ConnectionError("Realtime encerrou a conexão")
                if op == 9:
                    s.sendall(quadro(dados, opcode=10))
                    continue
                if op != 1:
                    continue
                texto = dados.decode("utf-8", "replace")
                if mensagem_de_pedido(texto, self.evento):
                    self.aviso.set()
                    continue
                try:
                    m = json.loads(texto)
                except ValueError:
                    continue
                if m.get("event") == "phx_reply" and m.get("topic") == "realtime:" + self.canal:
                    st = (m.get("payload") or {}).get("status")
                    if st == "ok":
                        self.ligado.set()
                    else:
                        raise ConnectionError("Realtime não aceitou o canal (%s)" % st)
        finally:
            self.ligado.clear()
            try:
                s.close()
            except Exception:  # noqa: BLE001
                pass

    def _rodar(self):
        espera = 2.0
        while not self._parar.is_set():
            try:
                self._sessao()
            except Exception as e:  # noqa: BLE001 — sem o toque, a passada do minuto seguinte pega o pedido
                if self._parar.is_set():
                    return
                self.log("[toque] sem o aviso do portal (%s: %s)" % (type(e).__name__, str(e)[:120]))
                self._parar.wait(espera)
                espera = min(espera * 2, 20.0)

    # ---- uso
    def iniciar(self, esperar_ligar_s: float = 0.0) -> "Toque":
        self._t = threading.Thread(target=self._rodar, name="toque-fila", daemon=True)
        self._t.start()
        if esperar_ligar_s:
            self.ligado.wait(esperar_ligar_s)
        return self

    def esperar(self, segundos: float) -> bool:
        if self.aviso.wait(max(0.0, segundos)):
            self.aviso.clear()
            return True
        return False

    def parar(self) -> None:
        self._parar.set()
