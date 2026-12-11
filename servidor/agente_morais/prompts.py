# -*- coding: utf-8 -*-
"""PROMPTS da análise: os mesmos da página (ctxProjeto, promptRecortes, promptLaudo de analista-projetos.html),
mais o que só o servidor tem — pedir ampliação da prancha (ver_prancha) e fazer as contas (calcular).
Mudou um prompt na página? Mude aqui também."""
from __future__ import annotations

import json

NUMEROS = {
    "EXE": {"area_lote": None, "banheiros_total": None, "banheiros_com_bancada_cotada": None, "banheiros_com_bacia_cotada": None,
            "banheiros_com_box_cotado": None, "fossas_desenhadas": None, "fossas_cotadas": None, "sumidouros_desenhados": None,
            "sumidouros_cotados": None},
    "GYN": {"area_lote": None, "area_construida": None, "parcelas_grama_m2": [], "parcelas_concregrama_m2": [], "permeavel_no_carimbo": None,
            "concregrama_no_carimbo": None, "permeavel_no_quadro": None, "indice_paisagistico_memorial": None,
            "area_impermeabilizada_memorial": None, "volume_caixa_necessario_memorial": None, "area_base_caixa": None,
            "altura_caixa": None, "volume_unitario_caixa": None, "n_caixas": None, "volume_caixa_utilizado": None,
            "caixas_locadas_em_planta": None, "rebaixos_m": [], "fracoes_m2": [], "acessos_faixas_m": [], "vagas_comp_m": [],
            "recuo_frontal_m": None, "altura_na_divisa_m": None, "nivel_calcada_lote": None, "nivel_calcada_sarjeta": None,
            "largura_calcada_m": None, "unidades_desenhadas": None, "unidades_no_carimbo": None},
    "SC": {"area_lote": None, "area_lote_no_carimbo": None, "area_construida": None, "parcelas_permeavel_m2": [], "permeavel_no_quadro": None,
           "permeavel_exigido_pct": None, "volume_caixa_total": None, "n_caixas": None, "volume_por_caixa": None,
           "altura_caixa_detalhe": None, "altura_caixa_memorial": None, "faixa_servico_m": None, "faixa_livre_m": None,
           "vaga_larg_m": None, "vaga_comp_m": None, "menor_dim_dormitorio_m": None, "soma_cotas_frente_m": None,
           "frente_terreno_m": None, "altura_muro_frontal_m": None, "espessura_parede_divisa_cm": None,
           "ambientes": [{"nome": "", "tipo": "sala|dormitorio|escritorio|cozinha|banheiro|outro", "area_piso": None, "area_aberturas": None}]},
}

DEFS = {
    "EXE": """- banheiros_total: quantos banheiros/lavabos aparecem na planta, somando todas as casas. banheiros_com_*: em quantos deles a cota daquele item aparece.
- fossas_desenhadas / sumidouros_desenhados: quantos aparecem em planta. *_cotados: quantos têm dimensão E distância às divisas cotadas.
- Conte como cotado o item cuja cota a leitura viu, mesmo ilegível. Se nenhuma leitura falou das cotas daquele item (nem que existem, nem que faltam), deixe o campo *_cotad* como null.""",
    "GYN": """- parcelas_grama_m2: CADA área de grama cotada na planta de locação, uma por uma, de todas as casas (ex.: [10.27,3.46,1.73,10.27,...]). NÃO use o total do quadro nem do carimbo aqui.
- parcelas_concregrama_m2: cada área de concregrama cotada em planta, uma por uma.
- permeavel_no_carimbo / concregrama_no_carimbo / permeavel_no_quadro: o valor escrito em cada peça.
- indice_paisagistico_memorial, area_impermeabilizada_memorial, volume_caixa_necessario_memorial, area_base_caixa, altura_caixa, volume_unitario_caixa, n_caixas, volume_caixa_utilizado (= volume total): as linhas do memorial, como escritas.
- caixas_locadas_em_planta: quantas caixas de recarga aparecem desenhadas na locação.
- rebaixos_m: a cota de cada rebaixo de meio-fio, na ordem. fracoes_m2: a fração de cada casa.
- acessos_faixas_m: UMA lista por casa com as três larguras do acesso de veículos, na ordem [rolagem, grama, rolagem], em metros (ex.: cotas 60 · 60 · 60 → [0.6,0.6,0.6]). Use as cotas pequenas em sequência no pé do acesso; NÃO use a largura da vaga tracejada (ex.: 2,50). Casa sem acesso em faixas (piso inteiro) → não entra.
- vagas_comp_m: comprimento cotado da vaga de cada casa (a cota ao longo do carro, ex.: 4,82 ou 5,00).
- recuo_frontal_m: distância cotada do alinhamento da frente (limite do lote com a calçada) até a edificação; é a cota vertical na lateral da frente da planta de locação (ex.: 6,49). Não confunda com cotas internas da casa (ex.: 5,99). altura_na_divisa_m: altura final cotada no corte.
- nivel_calcada_lote / nivel_calcada_sarjeta: níveis cotados na calçada (null se não houver cota de nível NA CALÇADA).
- unidades_desenhadas: número de casas desenhadas. unidades_no_carimbo: número de unidades escrito no carimbo.""",
    "SC": """- parcelas_permeavel_m2: CADA área permeável cotada na implantação, uma por uma, de todas as casas. NÃO use o total do quadro.
- permeavel_no_quadro: valor do quadro de áreas. permeavel_exigido_pct: percentual mínimo do uso do solo, se informado.
- area_lote: área do terreno na situação/quadro. area_lote_no_carimbo: a que está no carimbo.
- volume_por_caixa: volume de UMA caixa de recarga. altura_caixa_detalhe / altura_caixa_memorial: a altura em cada peça.
- menor_dim_dormitorio_m: a menor cota interna entre todos os dormitórios (inclui Quarto 01 de todas as casas).
- soma_cotas_frente_m: soma das cotas internas ao longo da frente. frente_terreno_m: a cota total da frente do terreno.
- altura_muro_frontal_m: altura do muro na fachada frontal. espessura_parede_divisa_cm: espessura cotada da parede na divisa.
- ambientes: para cada compartimento com área e esquadrias legíveis, área do piso e soma das áreas das aberturas (largura x altura do quadro de aberturas).""",
}


def contexto(p: str, pref: dict, regras: list[dict], tipo: str, obs: str, hoje: str) -> str:
    lista = "\n".join("%s: %s" % (r["id"], r["texto"]) for r in regras)
    extra = "Tipologia informada: %s. Data de hoje: %s. Informações extras do projetista: %s." % (
        tipo or "não informada", hoje, (obs or "").strip() or "nenhuma")
    if p == "EXE":
        return ("Você é o coordenador de projetos da construtora Morais Engenharia, rigoroso, conferindo um PROJETO EXECUTIVO "
                "arquitetônico residencial antes de ele ir para a obra. Não é análise de prefeitura: é conferência interna de "
                "detalhamento.\n%s\n\nCHECKLIST DO EXECUTIVO:\n%s" % (extra, lista))
    return ("Você é analista de aprovação de projetos da prefeitura de %s (GO), rigoroso, conferindo um projeto arquitetônico "
            "residencial da construtora Morais Engenharia ANTES do protocolo. Legislação: %s.\n%s\n\nCHECKLIST (cada regra saiu "
            "de correções reais já devolvidas pela prefeitura):\n%s" % (pref.get("nome") or p, pref.get("leis") or "", extra, lista))


def recortes(p: str, lote: list[dict]) -> str:
    rots = "\n".join("Imagem %d: %s" % (i + 1, x["rot"]) for i, x in enumerate(lote))
    if p == "EXE":
        foco = ('Procure de propósito e registre em "valores": em CADA banheiro/lavabo (diga a casa), as cotas que estão dentro dele — '
                'bancada (comprimento e profundidade), eixo da bacia até a parede, largura e profundidade do box —; em cada fossa e '
                'sumidouro, o diâmetro ou os lados e as cotas até as divisas e até a casa; em cada cômodo, a cota transversal e a '
                'longitudinal; a cota total da frente do lote em cada peça. As cotas de banheiro e de fossa são pequenas: amplie a '
                'atenção nelas antes de dizer que não existem. Se a cota existe mas o número está ilegível no recorte, registre '
                '"cota presente, ilegível" — isso NÃO é falta de cota.')
    else:
        foco = ('Procure de propósito e registre em "valores": a cota do recuo frontal (do alinhamento da frente até a edificação), '
                'cada afastamento lateral e de fundo, cada rebaixo de meio-fio, as cotas pequenas em sequência no acesso de veículos '
                'de cada casa (larguras das faixas: rolagem · grama · rolagem), a largura e o comprimento cotados da vaga, cada área '
                'de grama e de concregrama, e cada texto de abertura (POSSUI/NÃO POSSUI ABERTURA) com a parede a que se refere.')
    return ("TAREFA: as imagens são partes da prancha do projeto, nesta ordem:\n%s\n"
            "Leia cada imagem com atenção de analista: textos, cotas, níveis, quadros, carimbo, hachuras, símbolos. %s Registre tudo "
            "o que serve para julgar o checklist. Transcreva números exatamente como estão. Não invente: se não dá para ler, diga que "
            "está ilegível.\n\nResponda SOMENTE com JSON:\n"
            '{"pecas":["peças gráficas vistas, ex.: planta de locação, corte AA, carimbo"],\n'
            ' "achados":[{"regra":"ID do checklist ou EXTRA","situacao":"problema|ok|duvida","onde":"P1 linha 2 coluna 3 · planta de locação","evidencia":"o que está escrito/desenhado, com os valores lidos"}],\n'
            ' "valores":[{"nome":"ex.: área do lote, área permeável casa 01, rebaixo casa 02, nível calçada na sarjeta","valor":"como está na prancha","onde":"peça"}],\n'
            ' "textos":["notas, títulos e legendas relevantes transcritos literalmente"]}' % (rots, foco))


def laudo(p: str, leituras: list, texto: str, anterior: str, grades: dict, max_zoom: int) -> str:
    folhas = "; ".join("página %d: %d colunas x %d linhas" % (n, c, l) for n, (c, l) in sorted(grades.items()))
    ant = ""
    if p != "EXE" and (anterior or "").strip():
        ant = ("\nCORREÇÕES JÁ PEDIDAS PELA PREFEITURA NESTE PROCESSO (texto colado pelo projetista):\n%s\nPara CADA item desse parecer "
               'que trate do projeto, diga em "anteriores" se a prancha atual atende. Item de documento (certidão, ART, declaração) vai '
               'como "conferir".' % anterior.strip()[:12000])
    return """LEITURA DOS RECORTES DA PRANCHA (feita imagem a imagem):
%s

TEXTO EXTRAÍDO DO PDF (camada de texto; pode estar fora de ordem ou vazio se o PDF for imagem):
%s

FERRAMENTAS (só este laudo tem; use antes de responder):
- ver_prancha: amplia qualquer pedaço da prancha em alta resolução. Grade dos recortes: %s. O recorte "linha l de L, coluna c de C" cobre x de (c-1)/C a c/C e y de (l-1)/L a l/L da folha. Use quando uma leitura disse "ilegível", quando duas leituras se contradizem, ou antes de marcar "corrigir" por FALTA de cota ou texto pequeno. No máximo %d ampliações: escolha as que decidem itens.
- calcular: rode com os números que você vai pôr em "numeros". A conta é do código; use o veredito dela nos itens das regras citadas (não refaça a conta de cabeça).

TAREFA: emita o laudo. Julgue TODAS as regras do checklist, uma a uma, cruzando as informações entre as peças (planta × quadro × carimbo × memorial × cortes). Critério:
- "corrigir": há evidência de erro ou de falta (na aprovação: a prefeitura devolveria). Diga exatamente o que mudar e onde.
- "ok": há evidência de que atende.
- "conferir": não foi possível ler ou a peça não apareceu. Diga o que olhar.
  Use "conferir" o mínimo possível. NÃO use "conferir" porque um documento de fora da prancha (ART/RRT, matrícula, uso do solo) não foi fornecido: julgue pelo que está na prancha. Se a regra pede uma cota e você leu uma cota que a atende em alguma peça, é "ok". Se varreu a peça certa e a informação não está lá, é "corrigir", não "conferir".
  Não use "conferir" só porque não dá para associar com 100%% de certeza cada cota a cada elemento: decida pela leitura mais provável e explique em "evidencia".
  Antes de marcar "corrigir" por FALTA de cota, procure em todas as leituras da região (os recortes se sobrepõem) e, se ainda houver dúvida, amplie com ver_prancha: cota pequena, girada ou encostada na peça conta. Se uma leitura diz que a cota existe mas está ilegível, amplie; se continuar ilegível, é "ok" (a cota está lá). Em todo "corrigir" por falta, diga exatamente qual cota falta e onde (ex.: cota longitudinal do Quarto 02 da Casa 1).
  Uma falta vai numa regra só: não repita o mesmo problema em duas regras.
  Redação diferente da do checklist com o mesmo sentido NÃO é erro; ordem diferente de linhas de quadro NÃO é erro.
- "na": a regra não se aplica a este projeto.
Depois liste em "extras" qualquer outro erro que um analista apontaria (grafia, cota faltando, incoerência entre peças) mesmo fora do checklist.
Em "numeros" preencha só o que foi LIDO na prancha, em número com ponto decimal; mantenha null (ou lista vazia) no que não foi lido. Nunca calcule nem copie de outra peça: a página refaz as contas. Significado de cada campo:
%s
%s

Quando terminar, responda SOMENTE com JSON (sem texto antes ou depois):
{"resumo":"2 a 3 frases: o projeto passa? o que mais pesa?",
 "tipologia":"detectada no projeto",
 "itens":[{"regra":"ID","status":"corrigir|ok|conferir|na","onde":"peça/local","evidencia":"o que foi visto, com valores","correcao":"o que fazer (vazio se ok)"}],
 "extras":[{"titulo":"","onde":"","evidencia":"","correcao":""}],
 "anteriores":[{"pedido":"item do parecer anterior","status":"atendido|pendente|conferir","evidencia":"o que a prancha atual mostra"}],
 "numeros":%s}""" % (json.dumps(leituras, ensure_ascii=False)[:150000], (texto or "")[:60000] or "(sem camada de texto)",
                     folhas, max_zoom, DEFS[p], ant, json.dumps(NUMEROS[p], ensure_ascii=False))


MUNICIPIO = ('As imagens são a visão geral e os recortes inferiores de uma prancha de projeto arquitetônico residencial em Goiás. '
             'Leia o carimbo, as notas e a planta de situação e diga em qual município o projeto será aprovado. Responda SOMENTE '
             'com JSON: {"municipio":"GOIANIA|SENADOR CANEDO|INDEFINIDO","evidencia":"texto lido que comprova"}')
