# Robô do orçamento (orcamento-mc) — arquivos para instalar no servidor

Estes arquivos são uma CÓPIA para instalar em `C:\AUTOMAÇÕES MAIS CONTROLE\orcamento-mc`.
O robô não roda daqui. Quem roda é a tarefa do servidor (a cada 2 min), que chama `rodar_orcamento.py`.

| arquivo | o que é |
|---|---|
| `robo_mc_orcamento.py` | robô principal. Junta o que já estava instalado em 30/11 14:12 (busca da obra, importação da planilha em orçamento vazio) com estas novidades: plano de edição só mostrado, sincronização portal ⇄ MC (`main_sincronizar`, `--ligar <obra_id>`), `pasta_backup()` e o **modo "novo"** (`envio.itens.orcamento.modo`) |
| `novo_orcamento_mc.py` | **NOVO**. Modo "Criar novo orçamento": cópia, pastas na rotina de Gestão, Editar Orçamento, ⋮ › Remover › CONFIRMAR (confere o título antes do Sim), NOVO › obra pelo endereço, cliente, Começar, e depois o caminho do editar |
| `sincronizar_orcamento_mc.py` | **NOVO**. Sincronização portal ⇄ MC: updateItem, addItem e removeTask pelo código, e a última mudança vence |
| `rodar_orcamento.py` | o que a tarefa chama. 01/12: sem pedido na fila, chama o robô também quando há obra sincronizada para conferir (planilha salva depois da última passada, MC sem reler há 10 min ou "⚡ Ler o MC agora") |
| `planilha_importacao_mc.py` | já instalado em 30/11 (sem mudança) |
| `importar_orcamento_mc.py` | já instalado em 30/11 (sem mudança) |

Nada grava no MC sem `C:\AUTOMAÇÕES MAIS CONTROLE\_central\ORCAMENTO_APLICAR.txt`. Sem ele, o robô só simula e diz o que faria.

O alerta de "cliente vazio" vai para a coluna MC ERRO da obra pelo portal (banco), quando o robô de obras já está no banco; senão, para o Notion. Nos dois casos só com `NOTION_TOKEN` no ambiente da tarefa.

## 01/12/2026 — modos do envio do orçamento

| modo (`envio.itens.orcamento.modo`) | o que o robô faz |
|---|---|
| `editar` | MC vazio: importa a planilha. MC com itens: deixa igual ao portal pelo código — muda quantidades, inclui (na etapa da linha ou na etapa-mãe mais próxima) e exclui; itens do MC sem código não são tocados. Liga a sincronização |
| `novo` | remove o orçamento do MC (com cópia) e cria outro; depois o caminho do editar |
| `ligar` | não apaga nem importa por cima. MC com itens: lê tudo e relaciona pelo código — nos dois, fica a quantidade do MC; só no MC, entra no portal ("incluído no MC"); só no portal, FICA, destacado (`mc: "só no portal"`) e vai ao MC quando a linha for mudada. MC vazio: a planilha é a base (importa). Liga a sincronização |

Sincronização (obras com `envio.sync.ligado`): o que for salvo no portal vai ao MC na próxima rodada; o MC é relido a cada
10 min (ou na hora, pelo botão "⚡ Ler o MC agora", que zera `envio.sync.mc_lido_em`); mudou nos dois, vale a última.

`rodar_orcamento.py --obra <id>` é sempre só leitura (mesmo com a chave do dono).
