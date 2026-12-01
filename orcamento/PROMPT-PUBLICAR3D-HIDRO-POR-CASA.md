# Prompt para o chat do plugin pyRevit (MORAIS › Geral › Publicar 3D) — 🏠 Hidro por casa

Pedido do dono, 01/12/2026 (PDF "Melhorias e ajustes", item 5). Copie o bloco abaixo e cole no chat do plugin.

```
No botão MORAIS › Geral › Publicar 3D, crie a opção "🏠 Hidro por casa: cada casa aponta para a obra do hidro dela".

Para que serve: em obra com mais de uma casa e hidro diferente em cada casa, o HID de cada casa está publicado em
OUTRA obra (outra página da (EMP) Projeto 2.0). Hoje isso só se escolhe no portal (Obras › 3D e Orçamento › 🏠 Hidro
por casa). Com a opção no plugin, quem publica já deixa definido.

Na janela do Publicar 3D:
- Um checkbox "🏠 Hidro por casa". Só fica ativo quando a obra escolhida tem 2 casas ou mais
  (nº de casas da obra; se não souber, deixe a pessoa digitar o número).
- Ao marcar, aparece uma linha por casa: "Casa 1 — HID de: [lista das obras]".
  É a mesma lista completa das obras do Notion que o botão já usa para escolher a obra, com busca.
  A primeira opção é "esta obra" (o HID publicado nesta obra).
- Pelo menos uma casa tem que apontar para outra obra. Senão, avise e não grave a opção.

O que gravar: no modelo3d.json desta obra (o mesmo arquivo de quantitativos que o botão já anexa na coluna
MODELO 3D), no nível de cima, o campo:

  "hid_casas": [
    {"casa": 1, "obra_id": "<id da página da obra do HID da casa 1, ou \"\" para esta obra>", "titulo": "<endereço>"},
    {"casa": 2, "obra_id": "<id da página da obra do HID da casa 2>", "titulo": "<endereço>"}
  ]

- obra_id é o id da página do Notion (com ou sem traços, tanto faz).
- Com a opção desmarcada, NÃO grave o campo (nem lista vazia).
- O resto do arquivo não muda. Se a pessoa publicar só o "hid_casas" sem nenhuma disciplina, o arquivo vai do
  mesmo jeito, com "disciplinas" das outras como já está.
- Mostre no resumo final: "Hidro por casa: casa 1 → <obra>, casa 2 → <obra>".

O portal já lê esse campo (js/obra-orcamento.js, 01/12/2026). Quando a planilha da obra ainda não tem o Hidro por
casa escolhido no portal, ele usa o do modelo3d.json. As linhas do HID viram a soma das casas e o multiplicador do
HID vira 1. Se alguém escolher no portal, vale a escolha do portal.
```
