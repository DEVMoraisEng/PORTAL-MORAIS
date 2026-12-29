# Robô de CORREÇÕES DE PROJETO no servidor (30/11/2026)

A equipe pede no portal (Automações › **Correções de Projeto**) a correção que a prefeitura devolveu: escolhe a obra
(base (EMP) Projeto 2.0), a prefeitura e anexa o despacho (e a escritura, se precisar). Depois das 22h o servidor pega a
fila, corrige no Revit, exporta o PDF de aprovação e devolve o PDF e o relatório **no portal e por e-mail**
(felipebercan@gmail.com e jcmorais.eng@gmail.com). Item que não deu certo vai como PARCIAL, com o PDF para conferir.

Peças:
- `correcoes-projeto.html` — a aba no portal.
- `apps-script/CorrecoesProjeto.gs` (+ gancho no `Melhorias.gs`) — grava o pedido e os anexos no Supabase.
- `supabase/correcoes_projeto.sql` — tabela `correcoes_projeto` e bucket privado `correcoes-projeto`.
- `servidor/robo_correcoes.py` — o robô da noite. `servidor/correcoes_motor.py` (fase 2) — IA + Revit.

## c35 (29/12/2026) — roda NA HORA (vale mais que as seções antigas abaixo)

- Pedido novo **não espera mais as 22h**: a fila do servidor (`robo_fila.py`, de minuto em minuto) vê qualquer pedido
  NA FILA e solta a tarefa do robô — em até 1 min depois do anexo, de dia também. Se o robô estiver no meio de outro
  pedido, o novo espera a vez (trava do robô) e sai na rodada seguinte.
- Para voltar à janela da noite: `"na_hora": false` no bloco "correcoes" do `robos-portal.json` (aí vale de novo
  `inicio`/`fim` e o "Rodar de novo agora" de dia).

## c13 (03/12/2026) — "Rodar de novo agora" e parede fechada no corte

- Botão **Rodar de novo agora** no portal (era "Pedir de novo"): o pedido volta para a fila e, em até 1 min, a fila do
  servidor solta o robô — de dia também (só esses pedidos; os outros continuam esperando as 22h).
- `corte_area_descoberta` agora **fecha a linha da parede** onde a laje/telhado oculto estava unido a ela (linha de
  detalhe na face da parede cortada, na altura do que saiu) — inclusive quando a cobertura já tinha sido ocultada antes.
- `caixa_recarga_volume` mantém o complemento depois da conta (ex.: "(1 CAIXA POR CASA)") e não pede conferência
  quando o memorial já estava com a altura certa.

## c12 (03/12/2026) — rotinas de texto e data + memória do Analista

- Rotinas novas: **`trocar_texto`** (texto errado apontado pela prefeitura: grafia, tipologia, título do carimbo, lei
  antiga nas notas/memorial, nomenclatura — procura nas notas da folha de aprovação e das vistas dela e nos campos de
  texto da folha e das Informações do Projeto; mais de 12 lugares = não troca) e **`data_prancha`** (data de hoje no
  campo de data da folha, no formato que já estava). Item sem o texto errado dito no despacho = CONFERIR.
- **Memória do Analista**: a fila do servidor (a cada 2 min) lê cada pedido novo da aba Correções de Projeto com a IA
  (`servidor/analista_aprende.py`): item já coberto pelo checklist do `analista-projetos.html` ganha +1 na contagem;
  item de projeto que nenhuma regra cobre vira regra nova (C-APR-n / G-APR-n, genérica, sem dado do lote). Fica em
  `_central\analista-regras.json` e é publicado em `dist/analista_regras.json`, que o Analista junta ao checklist
  (vai para a IA dele e aparece na tela com "aprendida em…" / "pedida N×"). Ver à mão:
  `python servidor\analista_aprende.py --ver`.

## c11 (03/12/2026) — como roda HOJE (vale mais que as seções antigas abaixo)

- **Quem chama o robô**: a fila do servidor (`robo_fila.py`, de minuto em minuto) cria sozinha a tarefa
  **"MoraisEng - Correcoes de projeto"** (das 22h às 6h, de 15 em 15 min, só com o usuário conectado — o Revit precisa
  da sessão). Pedido que chega às 23h é atendido na mesma noite. Nada para clicar.
- **Rodar agora (teste, fora da janela)**: criar o arquivo vazio `C:\AUTOMAÇÕES MAIS CONTROLE\_central\CORRECOES_AGORA.txt`.
  Em até 1 min a fila solta a tarefa; o robô apaga o arquivo ao começar (vale para uma rodada).
- **Motor ligado por padrão**, no modo **rotinas**: a IA (uma chamada) só lê o despacho e escolhe a rotina de cada item;
  quem mexe no modelo é `servidor/correcoes_rotinas.py`. Antes de abrir o Revit o robô já tem o plano; se nenhum item tem
  rotina, o Revit nem abre e o pedido volta PARCIAL com a lista do que fazer à mão. Para desligar: `"motor_ligado": false`
  no bloco "correcoes" do `robos-portal.json`.
- **Rotinas prontas**: `caixa_recarga_volume`, `seta_inclinacao_calcada`, `corte_area_descoberta`,
  `area_privativa_fracao` (testadas no Revit do servidor em 01/12) e `quarto_empregada` (03/12, regra do Morais: Quarto 01
  vira QUARTO DE EMPREGADA, os outros quartos sobem um número, sem mexer em parede; etiqueta encostando em anotação = CONFERIR).
- **Pedido preso**: a trava agora é do Windows (`msvcrt.locking`) — robô que morre solta a trava. Ao começar, todo pedido
  RODANDO é de uma rodada que morreu: volta para a fila (ou ERRO depois de 2 tentativas, com "Pedir de novo" no portal).
  O portal avisa "Sem sinal do robô há …" em pedido RODANDO parado há mais de 30 min.
- **Modelo não salvou** = os itens viram FALHOU (antes ficavam FEITO). **PDF não exportou** = item "PDF de aprovação" FALHOU.
- **Caixa de recarga** só regrava o que está diferente (rodar de novo não salva o modelo à toa).
- **Plano da IA**: se a API recusar a ferramenta obrigatória (raciocínio ligado), repete com `tool_choice` automático.
- Escritório de Robôs: `_central\rodando\correcoes.json` mostra a obra e o passo enquanto roda.

## Fase 1 (agora): caminho portal → servidor → e-mail, sem mexer no Revit

O robô baixa os anexos, acha a pasta da obra e o `.rvt` da arquitetura, monta o relatório e manda o e-mail. O pedido
termina como **CONFERIDO**. Nada é gravado no modelo (nem a cópia de segurança é feita).

### 1. (dono) Supabase
SQL Editor do projeto ORÇADO/REALIZADO › colar `supabase/correcoes_projeto.sql` › Run.

### 2. (dono) Apps Script PORTAL-LEITURA
1. Arquivo novo **CorrecoesProjeto** (script) com o conteúdo de `apps-script/CorrecoesProjeto.gs`.
2. `Melhorias.gs`: dentro de `melhoriasRotear_`, depois da linha do `mkRotear_`:
   `if (typeof corrRotear_ === "function") { var rCorr = corrRotear_(action, sess, p); if (rCorr) return rCorr; }`
3. Salvar › Implantar › Gerenciar implantações › lápis › **Nova versão**.
4. Notion, banco LOGINS › coluna ACESSOS: criar a opção **CORREÇÕES DE PROJETO** e marcar em quem vai pedir (ADM e MASTER já veem).
Teste: a página mostra "Apps Script c1" no rodapé do formulário.

### 3. (dono, no servidor) Pasta PROJETO e senha do Gmail
- OneDrive no servidor sincronizando `MORAIS ENGENHARIA\PROJETO` (é dali que o robô abre e salva o `.rvt`).
- Senha de app do Gmail da conta do robô (moraisengdev@gmail.com: Conta Google › Segurança › Senhas de app) colada em
  `C:\AUTOMAÇÕES MAIS CONTROLE\_chaves\gmail-robo.txt`. O Claude não abre esse arquivo.

### 4. (servidor) Configuração — OPCIONAL desde a c2
O robô já nasce com estes valores e acha sozinho a pasta `%OneDrive%\MORAIS ENGENHARIA\PROJETO`. Só crie o bloco
"correcoes" no `C:\AUTOMAÇÕES MAIS CONTROLE\_central\robos-portal.json` para mudar algo (o SUPABASE_URL e o
supabase_key_arquivo vêm do bloco "robos", o mesmo do escritório):
```json
"correcoes": {
  "projetos_raiz": ["C:\\Users\\<usuario>\\OneDrive\\MORAIS ENGENHARIA\\PROJETO"],
  "email_usuario": "moraisengdev@gmail.com",
  "email_senha_arquivo": "C:\\AUTOMAÇÕES MAIS CONTROLE\\_chaves\\gmail-robo.txt",
  "email_para": ["felipebercan@gmail.com", "jcmorais.eng@gmail.com"],
  "inicio": "22:00", "fim": "06:00",
  "motor_ligado": false
}
```

### 5. (servidor) Conferir e provar
```powershell
cd "C:\AUTOMAÇÕES MAIS CONTROLE\_portal"
git pull https://github.com/DEVMoraisEng/PORTAL-MORAIS.git main
python -m pytest -q tests/test_robo_correcoes.py
python servidor\robo_correcoes.py --verificar
```
Esperado: Supabase ok, pasta PROJETO ok, senha de app "arquivo ok", motor desligado.
O dono manda um pedido de teste no portal (ex.: TB 19 QD 50 LT 09 com o despacho 8.145). Depois:
```powershell
python servidor\robo_correcoes.py --agora
```
Esperado: no portal o pedido vira CONFERIDO com o relatório (pasta, `.rvt`, PDF atual); o e-mail chega nos dois endereços.

### 6. (servidor, com o ok do dono) Tarefa das 22h
Mesma conta e "só com o usuário conectado" das outras tarefas (o Revit precisa da sessão aberta):
```powershell
schtasks /Create /TN "MoraisEng - Correcoes de projeto" /SC DAILY /ST 22:00 /F `
  /TR "\"C:\Users\<usuario>\AppData\Local\Programs\Python\Python312\pythonw.exe\" \"C:\AUTOMAÇÕES MAIS CONTROLE\_portal\servidor\robo_correcoes.py\""
```
Log: `_central\logs\correcoes-AAAA-MM-DD.log`. Saúde: `_central\correcoes-saude.json`.

## Fase 2: o motor no Revit (servidor/correcoes_motor.py + servidor/revit/MoraisRobo.extension)

Com o motor ligado, antes de qualquer mudança o robô copia o `.rvt` para `<pasta>\ARQ\_backup\AAAA-MM-DD_HHMM\`. Depois:
1. abre o Revit do servidor (se não estiver aberto) e o modelo, pelas **rotas da extensão MoraisRobo** do pyRevit
   (`http://127.0.0.1:48884/morais-robo/...`, com token em `_chaves\revit-robo.txt`) — sem o MCP e sem a janela de aprovação;
2. a IA (Claude, chave em `_chaves\anthropic-correcoes.txt`) recebe o despacho e a escritura como imagens, as regras
   do Morais (`REGRAS` no motor) e as ferramentas: rodar código no Revit, listar vistas, ver a imagem de uma
   vista/prancha, registrar cada item e concluir;
3. cada item só é FEITO depois de conferido na imagem; o que não der vira FALHOU/CONFERIR com o motivo;
4. o robô salva o modelo, exporta as pranchas de aprovação num PDF e troca o `ARQ APROVAÇÃO - ….pdf` (o antigo vai
   para o `_backup` do dia). Nenhum item feito = não salva e não mexe no PDF.

### Instalar (servidor, uma vez)
```powershell
cd "C:\AUTOMAÇÕES MAIS CONTROLE\_portal"
git pull https://github.com/DEVMoraisEng/PORTAL-MORAIS.git main
pip install pymupdf pillow
pyrevit extensions paths add "C:\AUTOMAÇÕES MAIS CONTROLE\_portal\servidor\revit"
pyrevit configs routes enable
```
Sem o pyRevit no servidor: instalar pelo instalador do pyRevit (github.com/pyrevitlabs/pyRevit/releases) e rodar os
comandos acima. Se `pyrevit configs routes enable` não existir na versão: Revit › aba pyRevit › Settings › **Routes**
› ligar o servidor de rotas (porta 48884) › Save.

### Conferir
```powershell
python servidor\robo_correcoes.py --verificar       # Revit, extensão, pymupdf e pillow "ok"
python servidor\robo_correcoes.py --testar-revit    # abre o Revit, "Rotas MoraisRobo: ok", fecha
```

### Piloto (sem ligar de vez)
Mandar um pedido no portal e rodar só ele com o motor:
```powershell
python servidor\robo_correcoes.py --agora --motor --id <id do pedido>
```
Conferir o PDF, o relatório e o modelo. Estando bom, ligar de vez com `"motor_ligado": true` no bloco "correcoes" do
`robos-portal.json` (aí a tarefa das 22h já corrige).

Limites por pedido (opcionais no bloco "correcoes"): `"ia_modelo": "claude-opus-5-5"` (só Opus: outro modelo é trocado pelo Opus 5.5), `"ia_max_passos": 80`,
`"ia_max_tokens": 3000000`, `"revit_exe"`, `"rotas_porta": 48884`.

## Fase 2b (01/12/2026): ROTINAS PRONTAS — a IA só escolhe, o código fixo corrige

Por que: em 30/11 foram 4 rodadas com a IA escrevendo código livre no Revit (erro de SSL, HTTP 400 de bloco de
raciocínio, resposta cortada) e nenhum item concluído. Em 01/12 a correção do RR 03 QD 03 LT 05 (parecer de Senador
Canedo) foi feita à mão no servidor, pelo mesmo caminho do robô, e cada tipo de item virou rotina em
`servidor/correcoes_rotinas.py`. As 4 rotinas foram rodadas no Revit do servidor numa cópia do modelo de antes da
correção e deram o mesmo resultado da correção à mão.

Como fica um pedido (modo `"rotinas"`, o padrão):
1. abre o Revit (`/nosplash`) e o modelo, acha a folha **ARQUITETÔNICO RESIDENCIAL** (tipo ".FOLHAS - APROVAÇÃO GERAL");
2. **uma** chamada à IA com o despacho: a ferramenta `plano` (obrigatória) devolve cada item como
   `ROTINA` (+ nome e parâmetros), `NAO_E_PROJETO` ou `SEM_ROTINA`. A IA não recebe ferramenta de código;
3. cada rotina roda um código fixo numa Transaction, relê o que mudou (texto, cota, posição, colisão de anotação)
   e exporta a imagem da vista mexida (vai junto no portal);
4. item `SEM_ROTINA` vira **CONFERIR** ("fazer à mão") — o robô não mexe;
5. se alguma rotina mudou o modelo: `/salvar`, os `*.0001.rvt` que o Revit cria vão para o `_backup` do dia, PDF
   só da folha de aprovação no lugar do `ARQ APROVAÇÃO …pdf` (nunca o "- ERRADO.pdf").

| Rotina | Entrada | Faz | Confere |
|---|---|---|---|
| `caixa_recarga_volume` | `diametro` (padrão 0,80), `altura` (só se a equipe informou), `volume_min` (1,00) | cotas da legenda CAIXA DE RECARGA + 4 linhas do memorial | relê cotas e textos; 3,14·r²·H ≥ mínimo. Altura escolhida pelo robô = **CONFERIR** |
| `seta_inclinacao_calcada` | `inclinacao` (padrão: o "I: X%" da nota da calçada) | seta para o meio-fio + "i = X%" em cada REBAIXO MEIO FIO da PLANTA BAIXA | colisão com textos/cotas/anotações/linhas; desloca até 4×; não duplica |
| `corte_area_descoberta` | `corte` ("A"), `ambiente` ("GARAGEM") | oculta na vista (não apaga) linha de detalhe horizontal sobre o ambiente, cotas presas nela e telhado/laje/forro do modelo em cima | relê que não sobrou linha cobrindo o ambiente |
| `area_privativa_fracao` | — (lê a TABELA DE ÁREAS da prancha) | "CASA 0X / Á. PRIVATIVA / Á. CONSTRUÍDA / Á. PERMEÁVEL" em toda planta da prancha (fundo opaco na PLANTA BAIXA) e **move a linha DIVISA das frações** quando a cota presa nela não bate com a fração da tabela (caso da IMPLANTAÇÃO do RR 03: 5,00/7,00 → 6,00/6,00) | relê textos e a cota da divisa |

Configuração (bloco "correcoes", opcional): `"modo": "rotinas"` (padrão) ou `"livre"` (o motor de 30/11);
`"caixa_recarga": {"diametro": 0.80, "volume_min": 1.00}`.

Rotina nova = função de cálculo em Python (testável) + código IronPython em `correcoes_rotinas.py` que termina com
`fim()` (resultado em `##RES## {json}`; usar `js()` — o `json` do IronPython 2.7 quebra com "²"/acento e com Int64)
+ entrada no `CATALOGO` + teste em `tests/test_correcoes_rotinas.py`. Antes do PR, rodar no Revit do servidor numa
cópia do modelo.

### c19 (03/12/2026) — altura da linha do muro oculto
No Corte A-A do RR 03 QD 03 LT 05 a linha saiu a 2,30 m do piso da garagem (+0,15), 15 cm acima do muro da
área permeável. Agora a altura vem do topo do muro VISÍVEL que encosta na ponta do muro oculto (qualquer
categoria, nasce no chão, topo de 1,60 a 2,70 m). Só sem vizinho vale a regra dos 2,30 m. Linha de muro do
próprio robô (estilo "MORAIS - LINHA DE MURO") na mesma faixa em outra altura é apagada e refeita.
Muro feito de pedaços: pedaço oculto curto na mesma profundidade emenda no muro grande (no RR 03 a linha vai de
4,94 até a parede do banho, 5,18).
