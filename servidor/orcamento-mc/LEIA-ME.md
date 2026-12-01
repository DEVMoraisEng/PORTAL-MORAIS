# Robô do orçamento (orcamento-mc) — arquivos para instalar no servidor

Estes arquivos são uma CÓPIA para instalar em `C:\AUTOMAÇÕES MAIS CONTROLE\orcamento-mc`.
O robô não roda daqui. Quem roda é a tarefa do servidor, que chama `rodar_orcamento.py` (ele não muda).

| arquivo | o que é |
|---|---|
| `robo_mc_orcamento.py` | robô principal. Junta o que já estava instalado em 30/11 14:12 (busca da obra, importação da planilha em orçamento vazio) com estas novidades: plano de edição só mostrado, sincronização portal ⇄ MC (`main_sincronizar`, `--ligar <obra_id>`), `pasta_backup()` e o **modo "novo"** (`envio.itens.orcamento.modo`) |
| `novo_orcamento_mc.py` | **NOVO**. Modo "Criar novo orçamento": cópia, pastas na rotina de Gestão, Editar Orçamento, ⋮ › Remover › CONFIRMAR (confere o título antes do Sim), NOVO › obra pelo endereço, cliente, Começar, e depois o caminho do editar |
| `sincronizar_orcamento_mc.py` | **NOVO**. Sincronização portal ⇄ MC: updateItem, addItem e removeTask pelo código, e a última mudança vence |
| `planilha_importacao_mc.py` | já instalado em 30/11 (sem mudança) |
| `importar_orcamento_mc.py` | já instalado em 30/11 (sem mudança) |

Nada grava no MC sem `C:\AUTOMAÇÕES MAIS CONTROLE\_central\ORCAMENTO_APLICAR.txt`. Sem ele, o robô só simula e diz o que faria.

O alerta de "cliente vazio" vai para a coluna MC ERRO da obra no Notion, e só se o ambiente da tarefa tiver `NOTION_TOKEN`.
