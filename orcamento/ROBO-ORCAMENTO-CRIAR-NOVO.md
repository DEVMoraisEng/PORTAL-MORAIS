# Robô `orcamento-mc` — opção CRIAR NOVO ORÇAMENTO (01/12/2026)

Pedido do dono (PDF "Melhorias e ajustes", item 1). O robô do servidor (`C:\AUTOMAÇÕES MAIS CONTROLE\orcamento-mc`)
não está neste repositório: este arquivo é a especificação e o **prompt para colar no chat do servidor**.

## O que o portal já manda

O portal grava o pedido no Supabase, em `orc_previas.envio.itens.orcamento`. A ação é `orcEnviarMC` do MapaObras.gs, versão mo21.
O pedido ganhou o campo `modo`:

| `modo`     | Quando                                 | O que o robô faz                                   |
|------------|----------------------------------------|----------------------------------------------------|
| `"editar"` | padrão (e todo pedido antigo sem modo) | o fluxo de hoje, sem mudança                      |
| `"novo"`   | a pessoa escolheu 🆕 Criar novo         | o fluxo abaixo, e depois o mesmo caminho do editar |

Os contratos (`ct:*`) não têm modo.

## Prompt para o chat do servidor

```
No robô orcamento-mc (C:\AUTOMAÇÕES MAIS CONTROLE\orcamento-mc), crie o modo "Criar novo orçamento".
O pedido vem do Supabase: orc_previas.envio.itens.orcamento.modo = "novo" | "editar" (sem o campo = "editar").
"editar" continua exatamente como está hoje.

Para modo "novo", na obra do pedido (Obras › Orçamentos no Mais Controle):
1. Abra o orçamento que já existe da obra (se não existir, pule direto para o passo 6).
   Guarde a cópia de segurança, como o editar já faz (robo.copia).
2. Na aba ARQUIVOS desse orçamento, abra CADA pasta. Confira se o "Compartilhar esta pasta na rotina de Gestão"
   está marcado e marque quando não estiver. Salve. Registre no log quais pastas foram marcadas.
3. Confira se "Editar Orçamento" está HABILITADO e habilite se não estiver.
4. Clique nos 3 pontinhos (canto superior direito) › Remover. Na confirmação, digite CONFIRMAR e clique em Sim.
   Antes de clicar em Sim, confira que o endereço/nome na tela é o da obra do pedido. Se não for, pare com ERRO,
   sem remover.
5. Volte para a lista de Orçamentos e confira que o orçamento sumiu.
6. Clique em NOVO e procure a obra pelo ENDEREÇO (o mesmo texto que o robô de obras usa: título da obra no portal).
   Selecione a obra. Mais nada precisa ser preenchido.
7. Confira se o CLIENTE apareceu preenchido.
   Se estiver vazio: continue, mas grave robo.msg = "Cliente vazio no orçamento novo — vincule o cliente na obra
   no MC". Mande para os ALERTAS, como os robôs de obras já fazem com "campos pendentes"
   (situação FEITO com pendência, não ERRO).
8. Clique em COMEÇAR e siga o caminho do modo editar (importar / acertar etapas, itens e índices, sincronizar).
9. No fim, grave em envio.itens.orcamento.robo:
   { modo: "novo", removido: <id/descrição do orçamento removido ou null>, pastas_marcadas: [...],
     editar_habilitado: true/false (se precisou habilitar), cliente_ok: true/false, copia, msg }
   Em cada falha, grave o PASSO onde parou (como o passo_do_timeout do robo_mc_obras.py), para o alerta dizer
   onde travou.

Regras:
- Nunca remover sem a cópia de segurança gravada.
- Nunca remover orçamento de outra obra: confirme o endereço antes do "Sim".
- Se houver MAIS DE UM orçamento para a obra, não remova nenhum: ERRO "mais de um orçamento — escolha à mão".
- Teste primeiro na obra MACEIO QD 129 LT 71A (o dono pediu a validação nela).
```

## Validação pedida pelo dono

Fazer o fluxo à mão no MC com a obra **MACEIO QD 129 LT 71A**. Isso fica pendente até alguém entrar no MC no navegador
embutido do app, porque a tela parou no login.
