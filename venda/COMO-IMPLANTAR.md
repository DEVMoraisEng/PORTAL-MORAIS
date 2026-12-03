# PORTAL-VENDA — como implantar

## Regras

- Vale sempre o último documento enviado: um valor lido não vazio substitui
  o valor atual do campo (não só preenche campo vazio). Trocar remove os
  arquivos anteriores do espaço antes de ler o novo.

## Teste (uma vez)

1. script.google.com → Novo projeto → nome **PORTAL-VENDA-TESTE**.
2. Crie quatro arquivos (botão + › Script) e cole o conteúdo de:
   `venda/RegrasVenda.js` → arquivo **RegrasVenda**; `venda/ClaudeLeitor.js` →
   **ClaudeLeitor**; `venda/OpenAILeitor.js` → **OpenAILeitor**;
   `venda/PortalVenda.gs` → **PortalVenda** (apague o `Código.gs` vazio).
3. Configurações do projeto › Propriedades do script:
   `NOTION_TOKEN` = token da conexão "Portal TESTE"; `SESSION_SECRET` = a MESMA
   frase do PORTAL-TESTE; `DB_VENDAS` = `f53c5ab532d38325aa4a0193011aad24`;
   `PROVEDOR_IA` = `openai`; `OPENAI_API_KEY` = a chave da OpenAI;
   `MODELO_IA` (opcional — vazio usa o padrão `gpt-6-luna`).
   Documentos de comprador vão para a OpenAI (decisão do dono em 28/09/2026).
4. Implantar › Nova implantação › App da Web › Executar como **Eu** › Quem pode
   acessar **Qualquer pessoa** › Implantar › autorizar (Avançado › Acessar).
5. Teste: abrir `<URL>/exec?action=ping` → `{"ok":true,"versao":"venda-v7","papel":"VENDA"}`.
6. Mande a URL `/exec` no chat (não é segredo).

Mudou o código? Implantar › Gerenciar implantações › lápis › Nova versão › Implantar.

O isolamento do teste depende de dois lados:

- **Segredos do fork:** só `NOTION_TOKEN` de teste nas propriedades do
  projeto; nenhum `SUPABASE_*`, `ERP_*`, `MC_*` (esses são do portal
  principal, não do PORTAL-VENDA-TESTE).
- **Propriedades do PORTAL-TESTE:** nenhum `GITHUB_TOKEN` de produção; se
  um dia houver um `GITHUB_TOKEN` ali, tem que ser só do fork
  (MoraisEng-Teste/PORTAL-MORAIS).

### Checklist do teste de ponta a ponta

Nesta ordem:

1. Enviar **dois** arquivos no mesmo espaço (frente e verso) e conferir no
   Notion que os dois ficaram. Se o 2º falhar com `UPLOAD_FALHOU`, **parar
   e avisar** — a API do Notion pode recusar um segundo `{type:"file"}` no
   mesmo upload.
2. Trocar de casa no meio de uma leitura (o painel não pode confundir a
   resposta com a casa nova).
3. Duplo clique em "Enviar e ler" (não pode disparar duas leituras).
4. Cancelar o seletor de arquivo (não pode travar o botão como "lendo…").
5. Foto tirada no celular (Android, Google Fotos) — o arquivo escolhido da
   nuvem não pode ser descartado pelo fallback de foco.

Depois, os itens do Step 4 da Task 7 do plano: tipo de casa, identidade,
comprovante, aprovação, ler de novo, devolver/conferir, JSON público sem
CPF/nome, log só com tokens.

## Produção (quando o dono disser "sobe")

Roteiro completo, por quem faz e por sistema: `PRODUCAO - 2026-10-07 venda checklist.md` (fora do repositório).

1. **Projeto PORTAL-VENDA de produção — já criado (07/10)** pelo clasp, com o código desta versão e o arquivo
   `ConfigProducao` (só existe lá). No editor: selecionar `configurarProducao` › Executar › autorizar. Ela preenche as
   Propriedades que não são segredo (bases, Clicksign de produção, repositório) e cria a pasta privada dos
   pré-contratos; o registro lista o que falta colar.
2. Segredos, colados à mão: `NOTION_TOKEN`, `SESSION_SECRET` e `GITHUB_TOKEN` **copiados do PORTAL-ESCRITA**
   (o `GITHUB_TOKEN` dele já é do PORTAL-MORAIS com Contents R/W); `OPENAI_API_KEY` do PORTAL-VENDA-TESTE (o portal
   real não tem); `CLICKSIGN_TOKEN` de produção. Modelos (`MODELO_*_ID`): os mesmos Google Docs do teste.
   Colar o `GITHUB_TOKEN` por último: é ele que liga o botão do Mais Controle.
3. Desenvolvedor: bases e colunas do Notion (checklist, seção 5) e o bloco do distrato no Code.gs do
   PORTAL-ESCRITA (entrega 8). A prévia/estado do distrato saem pela ESCRITA (`app.js`).
4. GitHub de produção: variável `MC_VENDA_APLICAR` **vazia** no começo (o botão só faz a prévia); segredo
   `MC_ROBO_APARELHO` se o login do robô pedir código. Os workflows aceitam `MC_ROBO_USUARIO` como e-mail do robô.
   Apagar `MC_INDICES` no fork de teste antes de ligar na produção.
5. Versão do site: branch `producao/venda` (sem `teste/`, `URL_PORTAL_VENDA` de produção, cache novo do `sw.js`),
   revisada pelo desenvolvedor antes de entrar na `main`. Conferir numa casa: Ctrl+F5 se o bloco não aparecer.

**Desfazer:** tirar a linha do `venda-dossie.js` do `vendas.html`. As colunas podem ficar.

## Contrato (entrega 2)

Gera o contrato de compra e venda no fim do painel da casa (PDF em
`CONTRATO GERADO`). Vale para o teste e, depois do "sobe", para a produção.

1. **Arquivos novos** no projeto PORTAL-VENDA (botão + › Script), depois de
   `RegrasVenda` e antes/junto de `PortalVenda`: `venda/ContratoVenda.js` →
   arquivo **ContratoVenda**; `venda/GerarContrato.gs` → arquivo **GerarContrato**.
   O `PortalVenda.gs` também mudou (2 ações novas): colar de novo.
2. **Serviço avançado Drive API:** Serviços (+ ao lado de Serviços) › **Drive API**
   › versão v3 › Adicionar. **É obrigatória:** ela apaga a cópia provisória
   (que tem dado pessoal) de vez, sem passar pela lixeira. Sem ela o botão
   "Gerar contrato" recusa antes de criar qualquer cópia e a tela mostra
   "Ative o serviço Drive API no PORTAL-VENDA" (`DRIVE_API_DESLIGADA`).
3. **Propriedades do script** (Configurações do projeto):
   `DB_VENDEDORES`, `DB_LOTEAMENTOS`, `DB_CORRETORES` = IDs das 3 bases de
   cadastro (VENDEDORES – CONTRATO, LOTEAMENTOS – CONTRATO, CORRETORES – CONTRATO;
   lista no arquivo 12 da DOCUMENTACAO); `MODELO_PRONTO_ID` e
   `MODELO_CONSTRUCAO_ID` = IDs dos dois modelos (Google Docs);
   `PASTA_PROVISORIA_ID` = ID de uma pasta do Drive só para as cópias
   provisórias; `CIDADE_ASSINATURA` (opcional; vazio = `Goiânia`);
   `DB_DOCUMENTOS` = ID da BASE DE DADOS DOCUMENTOS (a obra da casa é achada
   pela relação OBRA-AUTO quando ela aponta para essa base e, senão, pelo
   **endereço**: título da linha em DOCUMENTOS = título da casa, sem
   distinção de acento/caixa/espaço). Teste: `a74c5ab532d38374a4170155196788f9`;
   produção: `32fc5ab532d380a0900dd7f4bfc619bd`.
4. **Modelos no Drive:** os modelos prontos (com `{{MARCADORES}}`) ficam em
   `CONTRATOS DE VENDA/modelos-portal/` — **nunca no repositório**. Ao subir
   para o Drive, escolher **converter para Google Docs** (ou abrir o `.docx`
   pelo Google Docs e **Arquivo › Salvar como Google Docs**). O ID é o trecho
   da URL entre `/d/` e `/edit`
   (`https://docs.google.com/document/d/`**ID**`/edit`). As linhas de bloco
   (`{{#SE_VENDEDOR_PJ}}`, `{{/SE_VENDEDOR_PJ}}` etc.) e os marcadores têm que
   ficar no **corpo** do documento, nunca no cabeçalho ou no rodapé (o código
   só lê o corpo).
5. **Nova autorização:** como entraram DocumentApp, DriveApp e Drive API, a
   implantação pede autorização de novo. Implantar › Gerenciar implantações ›
   lápis › Nova versão › Implantar, e autorizar (Avançado › Acessar).
6. **Colunas e cadastros:** na VENDAS as 20 colunas `CONTRATO - …` e as 3 bases
   de cadastro (nomes e tipos exatos no arquivo 12). No teste o script
   `ferramentas/contrato/criar_estrutura_teste.py` faz tudo (fora do repo).

Teste: abrir a casa de teste, preencher/conferir os campos, **Gerar contrato**;
faltando dado, o botão lista o que falta e não gera nada.

## Assinatura (entrega 3)

Botão "Enviar para assinatura" no painel da casa: manda o ÚLTIMO PDF de
`CONTRATO GERADO` para a Clicksign (API v3) e, com "Atualizar situação",
colhe o PDF assinado em `CONTRATO ASSINADO`. Rotas e corpos usados, com o
link de cada página da documentação e as dúvidas em aberto:
`venda/CLICKSIGN-API.md`. **Testar primeiro no sandbox** (é o padrão).

1. **Arquivos novos** no projeto PORTAL-VENDA (botão + › Script):
   `venda/ClicksignVenda.js` → arquivo **ClicksignVenda**;
   `venda/AssinaturaVenda.gs` → arquivo **AssinaturaVenda**. Mudaram e têm de
   ser colados de novo: `PortalVenda.gs` (2 ações; as duas barradas para o
   perfil TESTES, porque "Atualizar situação" também grava na casa),
   `GerarContrato.gs` (carimbo no nome do PDF) e `ContratoVenda.js` (passam a
   levar os e-mails). Depois: Implantar › Gerenciar implantações › lápis ›
   Nova versão › Implantar.
   **Contrato gerado antes desta versão não é enviado:** o nome do PDF agora
   leva um carimbo dos dados (`… [#abcd1234].pdf`) e o envio recusa PDF sem
   carimbo ou com carimbo de dados antigos ("Os dados mudaram depois de gerar o
   contrato — gere de novo"). Basta clicar **Gerar contrato** de novo.
2. **Colunas novas no Notion:**
   - VENDAS: `ASSINATURA - ENVELOPE ID` (texto), `ASSINATURA - SITUAÇÃO`
     (texto: o portal grava RASCUNHO, ENVIADO, ASSINADO, RECUSADO, CANCELADO
     ou EXPIRADO — não editar à mão), `CONTRATO ASSINADO` (arquivos e mídia) e
     `Email` (já existe na produção: é o e-mail do comprador 1).
   - VENDEDORES – CONTRATO: `E-MAIL` (vendedor pessoa física) e
     `REPRESENTANTE E-MAIL` (quem assina pela empresa).
   - CORRETORES – CONTRATO: `E-MAIL` já existe (só é usado se o corretor
     assinar).
3. **Propriedades do script** (Configurações do projeto):
   - `CLICKSIGN_TOKEN` — obrigatória. Sem ela o botão responde "a
     assinatura ainda não foi ligada" e não chama nada.
   - `CLICKSIGN_URL` — opcional; padrão `https://sandbox.clicksign.com`.
     Na produção, depois do teste: `https://app.clicksign.com` (e o token
     da conta de produção — o do sandbox não vale lá).
   - `ASSINATURA_TESTEMUNHAS_SPE` e `ASSINATURA_TESTEMUNHAS_PF` — as duas
     testemunhas de cada caso, em JSON:
     `[{"nome":"Nome Sobrenome","email":"a@empresa.com","cpf":"000.000.000-00"},{...}]`.
     Vendedor PJ (SPE) usa o par SPE; vendedor PF usa o par PF.
   - `ASSINATURA_REPRESENTANTE` — opcional, JSON `{"nome":…,"email":…,"cpf":…}`:
     só completa o e-mail de quem assina pela empresa quando o cadastro do
     vendedor traz `REPRESENTANTE NOME` sem `REPRESENTANTE E-MAIL` **e o nome
     é o mesmo** (acento, caixa e espaço não contam). Nome diferente ou vazio
     no cadastro: o envio lista "Vendedor: falta REPRESENTANTE E-MAIL no
     cadastro" — o portal nunca troca a pessoa que assina.
   - `ASSINATURA_INCLUIR_CORRETOR` — `SIM` para o corretor também assinar
     (padrão: não assina).
   - `ASSINATURA_PAPEIS_<envelope>` — o próprio script cria uma por envio
     (qual signatário é comprador, testemunha…; sem dado pessoal) e apaga
     sozinho quando a situação fica final (ASSINADO, CANCELADO, EXPIRADO,
     RECUSADO) ou o envio falha. Não apagar à mão enquanto estiver em andamento.
   - `ASSINATURA_PENDENTE_<página>` — só aparece se a Clicksign ativou o
     envelope e o Notion não gravou nem na 3ª tentativa. Barra novo envio da
     casa; o "Atualizar situação" grava e apaga a chave. Não apagar à mão.
4. **Token da Clicksign:** só o **administrador da conta Clicksign** gera.
   Sandbox: criar a conta em `https://sandbox.clicksign.com/signup`; nas duas
   contas o caminho é Configurações › API › Gerar Access Token › descrição ›
   Gerar, e na mesma tela associar o e-mail à API (Salvar e-mail). Quem gerar
   **cola direto nas Propriedades do script** — nunca no chat, em e-mail, em
   planilha ou no repositório. O token vai no cabeçalho sem "Bearer".
   **Conferir antes do primeiro envio:** no editor, escolher a função
   `conferirAssinatura` na lista ao lado de "Executar" › Executar › olhar o
   "Registro de execução". Ela diz o ambiente (sandbox/produção), se a
   Clicksign aceitou o token (só o código HTTP) e o que falta no JSON das
   testemunhas — sem mostrar token, nome, e-mail ou CPF, e sem gravar nada.
   Termina em "PRONTO" ou "AINDA NÃO".
5. **Teste no sandbox:** casa de teste com contrato gerado, e-mails de teste
   que a equipe consiga abrir. Enviar para assinatura › conferir os e-mails ›
   assinar com todos › Atualizar situação › o PDF assinado aparece em
   `CONTRATO ASSINADO` e a situação vira ASSINADO. Testar também: recusar
   (situação RECUSADO e o botão volta a enviar) e cancelar o envelope na
   Clicksign (CANCELADO). Forçar uma falha antes de ativar (ex.: e-mail de
   testemunha inválido na Propriedade só no sandbox): o rascunho tem de sumir
   da Clicksign e a casa voltar a "Enviar". As dúvidas do `CLICKSIGN-API.md`
   se resolvem neste teste — o código para com erro visível em cada uma
   delas, nunca chuta.

Quem assina, na ordem: comprador 1, comprador 2 (se houver), vendedor PF ou
o representante da empresa, as duas testemunhas e, se ligado, o corretor.
Faltando e-mail, nome com sobrenome ou testemunha configurada, o botão lista
o que falta e não manda nada. Envelope em andamento, assinado ou em
RASCUNHO barra novo envio; cancelado, recusado ou expirado deixam enviar de
novo. Um envio por vez no projeto todo: se outra pessoa estiver enviando, o
botão responde "Há outro envio para assinatura em andamento". Se o envio
falhar antes de ativar, o portal apaga o rascunho na Clicksign e a casa volta
a "Enviar"; se não conseguir apagar, a situação fica "Rascunho na Clicksign" —
apagar o rascunho lá e clicar **Atualizar situação** libera a casa.

## Mais Controle (entrega 4)

Botão **Ver prévia / Lançar no Mais Controle** no fim do painel, abaixo do
Contrato. O Apps Script não fala com o ERP (o WAF exige user-agent de navegador
e o UrlFetchApp não deixa trocar): ele pede ao GitHub que rode o workflow
`mc-venda.yml`, que roda `python -m venda.mc.lancar` e escreve o resultado nas
colunas da venda. O que o robô faz:

1. lê a venda; recusa se faltar CPF válido, data da venda, casa ou valores, ou se a soma das
   parcelas (Sinal, Entrada, Intermediária, FGTS, Financiamento = financiado + subsídio)
   não bater com o que a SPE recebe;
2. acha a **obra** pelo nome (= ENDEREÇO) e usa a **conta da obra**;
3. procura **venda da mesma casa já lançada** (em qualquer grafia antiga) — se achar, **não cria** e anota o id;
4. acha o **cliente pelo CPF** (cria só se não existir);
5. na prévia, só escreve o resumo em `MC - SITUAÇÃO`; no lançamento, cria cliente (se faltar) e a venda
   (`VENDA CASA 0N - NOME`, Parcelado, juros compostos) e grava `MC - VENDA ID`.

Implantar:

1. **Colunas na VENDAS** (texto): `MC - SITUAÇÃO`, `MC - VENDA ID`. No teste o script
   `ferramentas/contrato/criar_colunas_mc_teste.py` cria (fora do repo).
2. **PORTAL-VENDA:** arquivo novo **MaisControleVenda** (`venda/MaisControleVenda.gs`) e o
   `PortalVenda` atualizado. Propriedades: `GITHUB_TOKEN` (token fine-grained do repositório,
   permissão *Contents: Read and write*) e `GH_REPO_MC` (teste: `MoraisEng-Teste/PORTAL-MORAIS`;
   produção: `DEVMoraisEng/PORTAL-MORAIS`). Nova versão.
3. **GitHub do repositório** › Settings › Secrets and variables › Actions:
   segredos `MC_ROBO_EMAIL` e `MC_ROBO_SENHA` (o usuário robô do Mais Controle — os mesmos dos
   Robôs MC) e `NOTION_TOKEN` (já existe). **Variável** `MC_VENDA_APLICAR`: deixe **vazia** enquanto
   testa (tudo vira prévia, e o pedido de lançar aparece como "BLOQUEADO"); `1` libera gravar.
4. Primeiro lançamento real: uma casa escolhida pelo dono, com ele acompanhando no ERP.

**Atenção — só existe UM Mais Controle.** O fork de TESTE fala com o mesmo ERP da
produção. No fork, `MC_VENDA_APLICAR` **nunca** é `1`: lá o botão serve só para a prévia
(que só lê). Gravar de verdade é sempre pelo repositório de produção.

Travas do robô: só grava o que foi visto na prévia (assinatura `[#…]` dos valores e
do CPF; mudou algo, recusa e pede nova prévia); não cria se já existe venda da mesma
casa (e não preenche o id, que pode ser de venda antiga); recusa se houver venda da
obra sem a casa na descrição; uma situação PROCESSANDO com mais de 15 minutos libera
pedir de novo; qualquer falha do workflow escreve ERRO na situação.

O log do Actions é público: o robô só imprime situação e motivos, nunca CPF, nome ou valores
por pessoa.

## Gerar venda do condomínio (entrega 5)

Botão **Gerar venda** em cada linha da tela do condomínio (a que lista a
BANCO DE DADOS VENDAS CONDOMÍNIO, a "pasta do cliente" do corretor). Ele cria
a casa na VENDAS com os dados e os documentos da pasta e abre a tela de venda
nessa casa (`vendas.html?abrir=<id>`). Clicar de novo não duplica: devolve a
mesma casa. O ping passa a responder `"versao":"venda-v2"`.

O que vai para onde (regra completa no topo de `venda/CondominioVenda.js`):

- `ENDEREÇO` = `CONDOMÍNIO <nome do condomínio>`; `CASA` = número da `UNIDADE`.
- Comprador 1 = `PROPONENTE` (CPF, RG, profissão, nacionalidade, estado civil,
  `Email`, `Nº Whatsapp`); endereço em texto = bloco `ENDERECO/NUMERO/SETOR/
  CIDADE/CEP COMPRADOR 1`.
- Comprador 2 = `COMPRADOR 1` do condomínio **só quando é outra pessoa** (nome
  preenchido e diferente do proponente). Se o `COMPRADOR 1` estiver vazio ou for
  o próprio proponente, o bloco "… COMPRADOR 1" completa o que faltar do
  proponente e a casa fica com um comprador só.
- Arquivos: `DOC. PROPONENTE` → identidade do comprador 1; `COMPROVANTE DE
  ENDEREÇO` → comprovante do comprador 1; `DOC. COMPRADOR 1` e `COMP. END.
  COMPRADOR 1` → comprador 2 (ou reserva do comprador 1, quando não há segundo
  comprador); e as colunas de arquivo de mesmo nome nas duas bases
  (`COMPROVANTE CARTÓRIO`, protocolos, vistoria). O arquivo é baixado e
  reenviado (não é link). Arquivo que falhar não derruba a venda: a tela lista
  quais faltaram, para anexar pelo Dossiê do comprador. Chamada com
  `atualizar: true` (opção do botão) regrava os dados a partir do condomínio e
  tenta de novo só as colunas de arquivo ainda vazias na casa.
- Valores: `VALOR DE VENDA` → `VALOR DE COMPRA E VENDA NO CONTRATO (VENDIDA)`,
  `VALOR DO CRÉDITO` → `VALOR FINANCIADO`, `SUBISÍDIO` → `VALOR DO SUBSÍDIO`,
  e todas as colunas de mesmo nome e mesmo tipo (datas, comissão, CONTRATO - …).
  `CORRETOR` e `IMOBILIÁRIA` (texto no condomínio) viram a opção de mesmo nome
  do select da VENDAS — ou uma opção nova, se não existir.
- `COMPRADOR 2` e `CONJUGE` do condomínio não têm lugar na VENDAS (dois
  compradores no máximo): não são copiados e a tela avisa.
- Nunca copia `MC - …`, `ASSINATURA - …`, `DOSSIÊ…`, `SITUAÇÃO`, fórmulas.

Implantar:

1. **Coluna nova na VENDAS** (teste e produção): `CONDOMÍNIO - VENDA ID`,
   tipo **texto**. Guarda o id da linha do condomínio (32 caracteres, sem
   hífen); é por ela que o clique repetido acha a casa e que o robô do Mais
   Controle lê o fluxo de parcelas do condomínio. Não editar à mão.
2. **PORTAL-VENDA:** arquivos novos `venda/CondominioVenda.js` → arquivo
   **CondominioVenda** e `venda/GerarVendaCondominio.gs` → arquivo
   **GerarVendaCondominio**; colar de novo o `PortalVenda`. Propriedade nova
   `DB_VENDAS_COND` = id da BANCO DE DADOS VENDAS CONDOMÍNIO (teste:
   `3f1c5ab532d381d38ba0d495b1bc8123`). A conexão do Notion (`NOTION_TOKEN`)
   tem de estar compartilhada com essa base. Nova versão e conferir o ping.
3. **Tela do condomínio** (não está neste repositório): copiar
   `venda/gerar-venda-condominio.js` para o lado da página, carregar depois do
   `app.js` e criar o botão em cada linha. O desenvolvedor cola, no ponto em que
   a linha é desenhada (`linha` = o elemento da linha; `v.id` = id da página do
   Notion daquela linha):

   ```html
   <script src="gerar-venda-condominio.js?v=1"></script>
   <script>
     const URL_PORTAL_VENDA = "https://script.google.com/macros/s/…/exec"; // a mesma do venda-dossie.js
     const URL_VENDAS = "https://<endereço do portal>/vendas.html";        // tela de venda do portal
     function botaoGerarVenda(v) {
       return GerarVendaCondominio.botao({ pageId: v.id, urlPortalVenda: URL_PORTAL_VENDA, urlVendas: URL_VENDAS });
     }
     // ao montar cada linha:  linha.appendChild(botaoGerarVenda(v));
   </script>
   ```

   O token é o da sessão do portal (`sessao()` do `app.js` ou a chave
   `morais_sessao`); o login precisa de acesso a Vendas e o perfil TESTES não
   gera. Se a tela não tiver `app.js`, passe `token:` nas opções do botão.
   `avisar: (texto, ok) => …` troca o `alert` pela mensagem da própria tela.
4. Teste: numa pasta de teste com dois compradores e documentos, **Gerar
   venda** → a tela de venda abre na casa nova; conferir dados e arquivos; clicar
   de novo → "já tinha sido gerada", sem casa duplicada.

**Tempo:** a cópia dos arquivos roda no próprio clique; pasta com muitos
documentos grandes pode passar do limite de 6 minutos do Apps Script. Nesse
caso a casa já existe: clicar de novo só abre a casa; o que faltou se anexa
pelo Dossiê do comprador (ou com um botão configurado com `atualizar: true`).

## Contrato do condomínio (entrega 6)

O botão **Gerar contrato** da casa reconhece a venda do condomínio pela coluna
`CONDOMÍNIO - VENDA ID` (preenchida pelo **Gerar venda**). Nessa casa ele lê
também a linha da BANCO DE DADOS VENDAS CONDOMÍNIO e usa um **modelo próprio**
(`MODELO_CONDOMINIO_ID`), com: art. 35-A da Lei 4.591/64 no quadro-resumo,
item 1-A dos fiadores, item 3 com unidade/área privativa/fração ideal, item 6.1
montado a partir do fluxo de pagamento (sinal, pré-chaves, balões, recursos de
terceiros, pós-chaves), 6.1-A a 6.1-D, 7.1 com INCC-M até as chaves e IPCA + 1%
a.m. depois, Cláusula Nona-A da fiança e assinatura dos fiadores. O ping passa a
responder `"versao":"venda-v3"`.

De onde vem cada coisa:

- Fluxo, fiadores, unidade, área privativa, fração ideal, matrícula, CRI,
  alvará, prazo de conclusão e corretor (`CORRETOR`, `CRECI`, `CPF CORRETOR`,
  `EMAIL CORRETOR`): da **linha do condomínio** (vale sobre o que estiver na casa).
- Compradores: da casa (como nas outras).
- Vendedor: como nas outras casas — obra em DOCUMENTOS pelo `ENDEREÇO` da casa
  (`CONDOMÍNIO <nome>`) → `PROPRIETARIO DOCUMENTO` → VENDEDORES – CONTRATO.
- Empreendimento (município/UF, matrícula, cartório): linha de **LOTEAMENTOS –
  CONTRATO cujo título é o `ENDEREÇO` da casa** (`CONDOMÍNIO <nome>`), não o SETOR.
- Comissão: paga pela incorporadora (vendedor); não entra no preço do comprador.

O que trava (lista "Faltam dados"): data de assinatura, dia de pagamento, data da
entrega, valor de venda, fluxo que não soma o VALOR DE VENDA (tolerância de
R$ 0,05), data/nº de parcelas de uma série preenchida, comprador sem nome ou com
CPF inválido, fiador com nome sem CPF válido/RG/endereço, vendedor/empreendimento/
corretor sem cadastro. O que **não** trava (decisão do dono): dados do imóvel em
branco (saem `____` no contrato) e fiador com CPF repetido — a tela mostra
"Contrato gerado. Atenção: …" com a lista.

Implantar:

1. **Modelo:** `CONTRATOS DE VENDA/modelos-portal/MODELO CONDOMINIO - portal.docx`
   (fora do repositório) → subir na **mesma pasta dos outros modelos** do Drive
   convertendo para Google Docs. O `{{FORMA_PAGAMENTO_CONDOMINIO}}` e o
   `{{FIADORES_QUALIFICACAO}}` têm de ficar **sozinhos no parágrafo** (o gerador
   troca esse parágrafo por um parágrafo por linha).
2. **Propriedade** `MODELO_CONDOMINIO_ID` = ID desse Google Doc. `DB_VENDAS_COND`
   já existe (entrega 5).
3. **PORTAL-VENDA:** colar de novo `ContratoVenda`, `GerarContrato`,
   `AssinaturaVenda` e `PortalVenda`; nova versão; conferir o ping (`venda-v3`).
4. **Cadastros:** linha em LOTEAMENTOS – CONTRATO com título `CONDOMÍNIO <nome>`;
   linha em DOCUMENTOS com o mesmo título e `PROPRIETARIO DOCUMENTO` = nome do
   vendedor exatamente como em VENDEDORES – CONTRATO; coluna `CPF CORRETOR`
   (texto) na BANCO DE DADOS VENDAS CONDOMÍNIO.
5. Teste: casa gerada pelo **Gerar venda** → **Gerar contrato** → conferir o
   6.1 contra a linha do condomínio e os fiadores.

**Ainda não faz:** os fiadores não entram como signatários na Clicksign (o
envio para assinatura manda só compradores, vendedor, testemunhas e corretor).

## Tela de venda do condomínio (entrega 7)

Decisão do dono (07/10/2026): no condomínio, o **cartão da unidade** na "Planilha
Casas Condomínio" (vendas.html, `condAbrir`) passa a ser a tela de venda. Depois do
"ANDAMENTO DO PROCESSO" aparece o quadro **TELA DE VENDA** com os mesmos blocos da
casa de rua — **Contrato** (Gerar contrato / Visualizar / Gerar de novo),
**Assinatura** (Enviar para assinatura / Atualizar situação) e **Mais Controle**
(Ver prévia / Lançar / Atualizar) — para a **própria linha** da BANCO DE DADOS
VENDAS CONDOMÍNIO. O **Gerar venda** (cópia para a VENDAS) deixa de ser usado no
cartão. O ping passa a responder `"versao":"venda-v4"`.

Como funciona: o PORTAL-VENDA aceita, nas ações `contratoEstado`, `gerarContrato`,
`assinaturaEnviar`, `assinaturaEstado`, `mcEstado` e `mcLancar`, uma página da base
`DB_VENDAS_COND` além da VENDAS. Ele monta uma "página de venda virtual"
(`CondominioVenda.paginaVirtual`: endereço `CONDOMÍNIO <nome>`, casa = UNIDADE,
compradores, valores, corretor, comissão paga pelo vendedor) e trata a própria
linha como `CONDOMÍNIO - VENDA ID` — o contrato sai do modelo único
`MODELO_CONDOMINIO_ID` com o fluxo e os fiadores dela, como na entrega 6. O que a
ação devolve é gravado em colunas da linha (lista e tipos em
[`COLUNAS-CONDOMINIO.md`](COLUNAS-CONDOMINIO.md)). Página de outra base continua
recusada (`PAGINA_DE_OUTRA_BASE`). O robô do Mais Controle (`venda/mc`) lê a linha
direto (comprador = PROPONENTE, total = VALOR DE VENDA, financiado = VALOR DO
CRÉDITO, FGTS, SUBISÍDIO, corretor, imobiliária, data da venda, fluxo) e grava
`MC - SITUAÇÃO` / `MC - VENDA ID` nela; a casa da VENDAS com `CONDOMÍNIO - VENDA ID`
continua funcionando como antes.

Desempenho: ao abrir o cartão, os três estados (contrato, assinatura, Mais
Controle) são pedidos **em paralelo e uma vez só**; o cartão se redesenha a cada
gravação do andamento e os blocos reaproveitam o que já foi lido.

Implantar:

1. **Notion:** criar na BANCO DE DADOS VENDAS CONDOMÍNIO as 6 colunas de
   [`COLUNAS-CONDOMINIO.md`](COLUNAS-CONDOMINIO.md) (`CONTRATO GERADO` e
   `CONTRATO ASSINADO` = Arquivos e mídia; `ASSINATURA - ENVELOPE ID`,
   `ASSINATURA - SITUAÇÃO`, `MC - SITUAÇÃO`, `MC - VENDA ID` = Texto). A
   integração do Notion do PORTAL-VENDA já tem acesso à base (entrega 5).
2. **PORTAL-VENDA:** colar de novo `CondominioVenda` (de `venda/CondominioVenda.js`),
   `GerarContrato`, `MaisControleVenda` e `PortalVenda`; nova versão; conferir o
   ping (`venda-v4`). Propriedades: nada novo (`DB_VENDAS_COND` e
   `MODELO_CONDOMINIO_ID` já existem).
3. **Robô do Mais Controle:** nada a configurar — o workflow `mc-venda` já recebe
   `DB_VENDAS_COND` (variável do repositório); vale o código da `main`.
4. **Portal (site):** publicar `venda-dossie.js` com a `URL_PORTAL_VENDA` deste
   ambiente preenchida (como nas entregas anteriores). Ele passa a expor
   `window.VendaBlocos` (`montar(elemento, pageId)` e `soltar()`) e carrega o
   `venda/assinatura-ui.js` mesmo sem o painel da casa.
5. **vendas.html** (quem mantém a produção cola estas 4 mudanças pequenas):
   - trocar `<script src="venda-dossie.js?v=1"></script>` por `?v=2`;
   - em `condFechar()`, logo depois de `COND_ABERTA=null;`:
     `if(window.VendaBlocos) VendaBlocos.soltar();`
   - em `condAbrir(id)`, na montagem do cartão, entre `condAndamentoHtml(l)+` e
     `condLinkVendaHtml(l)+`: `condTelaVendaHtml()+`
   - no fim de `condAbrir(id)`, depois de `document.getElementById("cd-card").style.display="block";`:
     `if(window.VendaBlocos) VendaBlocos.montar(document.getElementById("cd-venda"),id);`
     e, logo depois da função, a nova função:
     ```js
     function condTelaVendaHtml(){
       if(!window.VendaBlocos) return "";
       return '<div class="cd-and"><h4>TELA DE VENDA <span style="font-weight:400;color:var(--text3)">· contrato, assinatura e Mais Controle desta unidade</span></h4><div id="cd-venda"></div></div>';
     }
     ```
   - trocar o número do cache do `sw.js` como de costume (vendas.html mudou).
6. **Teste** (no ambiente de teste): abrir uma unidade com o fluxo completo →
   Gerar contrato → conferir o PDF em `CONTRATO GERADO` da linha → Enviar para
   assinatura (sandbox) → Ver prévia do Mais Controle (com `MC_VENDA_APLICAR` desligado).

Cuidado: uma unidade que **já** virou casa na VENDAS pelo Gerar venda pode ser
tocada pelos dois caminhos. O Mais Controle se protege (o robô recusa venda
repetida da mesma unidade — "JÁ EXISTE"), mas contrato e envelope da Clicksign
seriam dois. Para essas unidades, terminar pela casa da VENDAS; as novas, pelo
cartão.

## Distrato (entrega 8)

Pedido do dono (07/10/2026): o botão **DISTRATO** da tela de venda passa a
(a) ARQUIVAR a venda numa base própria antes de limpar e (b) acertar a venda
no Mais Controle — única exceção à regra "a automação nunca altera/exclui
venda do ERP", e só por aqui, com prévia e senha.

**Regra no Mais Controle:** houve recebimento (retido ou devolvido) → na
venda ficam só as parcelas recebidas e a descrição ganha ` (Distrato)`;
DEVOLVIDO → também lança a CONTA A PAGAR da devolução (valor e data da tela;
padrão: o recebido, hoje + 30); nada recebido → a venda é EXCLUÍDA. Rotas e
o que é certo/suposição: `venda/mc/DISTRATO-ERP.md`.

**Onde está o código:**
- backend: Code.gs do portal (projeto PORTAL-TESTE primeiro) — ações
  `distratoPrevia`, `distratoEstado` e a `distrato` reescrita (bloco
  "DISTRATO — ARQUIVO E MAIS CONTROLE"). O Code.gs não mora neste
  repositório: a versão de teste está na pasta local do dono (`portal-gs-vivo/teste/code.gs.txt`);
- tela: `vendas.html` (modal do distrato) — mudança mínima neste branch, para
  o desenvolvedor incorporar;
- robô: `venda/mc/distrato.py`, acionado pelo mesmo workflow `mc-venda.yml`
  com `acao=distrato`, `recebeu=sim|nao`, `destino=retido|devolvido`,
  `valor`, `data`.

### O diálogo novo da tela

1. Pergunta **"Houve sinal/pagamento recebido?"** (Sim/Não).
2. Se Sim: **"O valor recebido será RETIDO ou DEVOLVIDO?"**. Se DEVOLVIDO:
   **valor a devolver** (vazio = todo o recebido) e **data prevista** (vazio = hoje + 30).
3. **Motivo** (obrigatório).
4. Botão **"Ver o que acontece no Mais Controle"**: o portal aciona o robô
   em PRÉVIA (nada é gravado) e a tela mostra, em 1–3 minutos, o texto que
   ele escreveu na coluna `MC - DISTRATO` da venda: parcelas mantidas e
   removidas, a descrição nova, a conta a pagar da devolução — ou "EXCLUIR a
   venda" — ou a RECUSA com o motivo. Venda sem `MC - VENDA ID`: a tela diz
   que nada será feito no ERP.
5. Só com a prévia OK o botão **Confirmar distrato** libera; pede a **senha**.
   Mudou qualquer resposta depois da prévia → precisa de prévia nova.
6. Ao confirmar, o Apps Script: confere a senha e que a prévia é destas
   respostas → ARQUIVA na base DISTRATOS (copiando os arquivos) → aciona o
   robô em APLICAR a partir do arquivo → limpa a venda e apaga as atividades
   (como antes). Falhou o arquivo ou o acionamento → **nada é limpo**.
7. O resultado do ERP aparece na base DISTRATOS, coluna `MC - DISTRATO`.

### O que o dono cria / cola / configura (teste primeiro)

1. Notion: base **DISTRATOS** com as colunas de `venda/DISTRATOS-ESQUEMA.md`;
   coluna **`MC - DISTRATO`** (Texto) na base VENDAS (de teste e, depois, de
   produção). Dar acesso às integrações (portal e robô) à base nova.
2. Apps Script (PORTAL-TESTE): colar o `code.gs.txt` de teste atualizado;
   Propriedade **`DB_DISTRATOS`** = id da base DISTRATOS de teste. O
   `GITHUB_TOKEN` já existe (o do aviso de build) e precisa poder disparar
   `repository_dispatch` no repositório onde mora o `mc-venda.yml`
   (Contents: Read and write). Opcional: `GH_REPO_MC` (sem ela vale o
   `GH_REPO` do arquivo). Nova versão da implantação.
3. GitHub (fork de teste) → Settings → Variables: **`DB_DISTRATOS`** (id da
   base, obrigatória para o APLICAR), **`NATUREZA_DEVOLUCAO_ID`** (id da
   categoria do título a pagar da devolução no Mais Controle; sem ela a
   devolução só é avisada) e, opcional, **`FORMA_PAGAMENTO_DEVOLUCAO_ID`**.
   `MC_VENDA_APLICAR` continua NUNCA 1 no fork de teste (o aplicar volta "BLOQUEADO").
4. Teste: venda de teste com `MC - VENDA ID` → prévia (Não / Sim-Retido /
   Sim-Devolvido) → confirmar → conferir a linha na base DISTRATOS (dados,
   arquivos copiados, `MC - DISTRATO` = BLOQUEADO com a prévia) e a venda
   limpa. Também: sem `DB_DISTRATOS` o distrato recusa e não limpa.
5. Produção (quando o dono disser "sobe"): o desenvolvedor leva o bloco para
   o Code.gs de produção e o modal para o `vendas.html`; Propriedade
   `DB_DISTRATOS` de produção; variáveis no repositório de produção;
   `MC_VENDA_APLICAR=1` lá já existe.

**Riscos conhecidos:** rotas de exclusão/alteração e o favorecido-cliente na
conta a pagar não foram provados ao vivo (ver DISTRATO-ERP.md); a devolução
é lançada só como conta a pagar (não paga nada); se o robô falhar DEPOIS da
limpeza, a venda do portal já está limpa e o resultado/erro fica na base
DISTRATOS para alguém resolver no ERP à mão; a cópia de arquivos aumenta o
tempo do distrato (arquivo acima de 20 MB recusa).

## Pré-contrato (entrega 9)

Pedido do dono (07/10/2026): antes do contrato de verdade sai um **pré-contrato**
para conferir. É o mesmo documento do contrato, mas com **tudo o que o app
preencheu grifado em amarelo** (`#FFF59D`) — cada valor que trocou um marcador
`{{X}}` (corpo, cabeçalho e rodapé, vários no mesmo parágrafo inclusive) e cada
linha gerada (o 6.1 do condomínio e a qualificação dos fiadores). Campo que saiu
em branco (`____`) fica grifado em **vermelho claro** (`#FFCDD2`). O ping passa a
responder `"versao":"venda-v5"`.

Fluxo na tela (casa de rua e cartão do condomínio, o mesmo código):

1. **Sem pré-contrato** → botão **Gerar pré-contrato**.
2. **Pré-contrato gerado** → link **Visualizar pré-contrato** (abre o PDF em nova
   aba), botão **Conferi, está tudo certo — gerar contrato** e **Gerar
   pré-contrato de novo**. Se os dados mudaram depois do pré-contrato, aparece o
   aviso e o "Conferi" fica travado até gerar de novo.
3. **Contrato final gerado** → como antes: **Visualizar** / **Gerar de novo** — o
   "Gerar de novo" volta ao passo 2 (sai um pré-contrato novo; o contrato atual
   só é trocado quando alguém conferir).

A **Assinatura** só libera com o contrato FINAL (no passo 2 o "Enviar para
assinatura" fica travado).

Como funciona (PORTAL-VENDA):

- `gerarPreContrato`: monta os dados como o contrato, copia o modelo, preenche
  com grifo, exporta o PDF `PRÉ-CONTRATO - … [#carimbo].pdf` para a **pasta
  provisória** (`PASTA_PROVISORIA_ID`) e **não** grava em `CONTRATO GERADO`. A
  cópia de trabalho do Docs é apagada como sempre; o PDF do pré-contrato
  anterior da mesma página é apagado. Guarda na Propriedade
  `PRECONTRATO_<pageId>` o carimbo dos dados, o link do PDF, a data e quem gerou.
- `aprovarPreContrato` (o "Conferi"): só gera o contrato FINAL (sem grifo, em
  `CONTRATO GERADO`, mesmo carimbo no nome) se existe pré-contrato e os dados de
  agora dão o **mesmo carimbo**. Senão: `PRECONTRATO_DESATUALIZADO` (os dados
  mudaram — gere o pré-contrato de novo) ou `PRECONTRATO_FALTANDO`. Registra na
  mesma Propriedade quem conferiu e quando (nada disso vai para o log).
- A ação antiga `gerarContrato` agora faz o mesmo que `aprovarPreContrato` — não
  existe mais gerar o contrato final direto.
- `contratoEstado` devolve também `etapa` (`NENHUM` / `PRE` / `FINAL`) e `pre`
  (`nome`, `url`, `em`, `conferido` e, na etapa PRE, `desatualizado`). Na etapa PRE
  ele recalcula o carimbo (lê os cadastros), por isso demora um pouco mais.
- No contrato final o fundo de cada valor é **apagado** — o realce amarelo que o
  modelo antigo tinha nos marcadores some.

Implantar:

1. **PORTAL-VENDA:** colar de novo `ContratoVenda` (de `venda/ContratoVenda.js`),
   `GerarContrato` e `PortalVenda`; nova versão; conferir o ping (`venda-v5`).
   Propriedades: nada novo (as `PRECONTRATO_<pageId>` são criadas sozinhas).
2. **Portal (site):** publicar `venda-dossie.js` com a `URL_PORTAL_VENDA` deste
   ambiente preenchida.
3. **Pasta provisória:** não compartilhe. O "Visualizar pré-contrato" entrega o
   PDF pelo próprio portal (`verPreContrato`) a quem está logado; a pasta fica
   privada da conta dona e o PDF nunca tem link público.
4. **Teste:** numa casa de teste, Gerar pré-contrato → abrir o PDF e ver os grifos
   (amarelo e, no condomínio com campo vazio, vermelho) → mudar um valor no Notion
   → o "Conferi" trava → Gerar pré-contrato de novo → Conferi → o contrato em
   `CONTRATO GERADO` sai sem grifo nenhum → Enviar para assinatura libera.

**Ainda não faz:** o carimbo cobre os dados, não o texto do modelo — trocar o
modelo do Docs depois do pré-contrato não trava o "Conferi". O último PDF de
pré-contrato de cada casa fica na pasta provisória (só o anterior é apagado).

## Documentos do imóvel (entrega 11)

No painel da casa, abaixo do dossiê do comprador, a seção **Documentos do
imóvel** tem três espaços: **Matrícula** (certidão de matrícula / inteiro teor
do cartório), **Alvará de construção** e **Habite-se**. Mesmo fluxo do dossiê do
comprador: Enviar e ler / Ler de novo / Trocar → a IA (OpenAI padrão, Claude
plano B — as mesmas Propriedades) lê → preenche as colunas do contrato da casa →
**DOSSIÊ IMÓVEL** fica `LIDO PELA IA – CONFERIR` → alguém confere (Marcar
conferido / Devolver, que aqui mexem só no dossiê do imóvel). Vale "o último
documento enviado vale": valor lido substitui o atual; Trocar remove os arquivos
anteriores do espaço. O ping passa a responder `"versao":"venda-v6"`.

O que a IA lê de cada documento:

| Documento | Campos lidos | Onde grava |
|---|---|---|
| Matrícula | nº da matrícula individual, cartório (CRI), área total (m², número), confrontações | `CONTRATO - MATRÍCULA INDIVIDUAL`, `CONTRATO - CRI DA MATRÍCULA`, `CONTRATO - ÁREA DO LOTE (M²)`, `CONTRATO - CONFRONTAÇÕES` |
| Matrícula | loteamento (denominação, matrícula do loteamento, cartório), se a certidão citar | **não grava na casa**: aparece na tela e na observação como "dados do loteamento encontrados — preencher uma vez no cadastro do setor (LOTEAMENTOS – CONTRATO)" |
| Alvará | número e data | `CONTRATO - ALVARÁ Nº`, `CONTRATO - ALVARÁ DATA` |
| Habite-se | número e data | `CONTRATO - HABITE-SE Nº`; a **data não grava**: o contrato usa a `DATA HABITE-SE` da obra (DOCUMENTOS) — a data lida vai para a observação para conferir |

Validação: datas viram ISO e só se existirem no calendário (31/02 não grava e
avisa); a área tem de ser número > 0 (`360,50 m²` → 360,5); textos sem espaços
sobrando. Documento trocado de lugar (alvará no espaço do habite-se, outra coisa
qualquer) não preenche nada e avisa. O estado fica `FALTA DOCUMENTO` até ter
matrícula **e** alvará; o habite-se não segura (só existe com a obra pronta, e o
contrato só o exige nesse caso). Os logs continuam só com espaço e tokens.

**Casa de condomínio:** a seção só avisa que os dados do imóvel vêm da linha do
condomínio (VENDAS CONDOMÍNIO). O cartão do condomínio (`.cd-cardbox`) não tem
dossiê, então lá não muda nada.

**Colunas são opcionais para o resto do app:** se faltarem na VENDAS, o dossiê
do comprador, contrato, assinatura e Mais Controle seguem; só a seção do imóvel
mostra "A base não tem a coluna … — avise o desenvolvedor".

### O que criar na VENDAS de produção (nomes exatos)

| Coluna | Tipo |
|---|---|
| `IMÓVEL - MATRÍCULA` | Arquivos e mídia (files) |
| `IMÓVEL - ALVARÁ` | Arquivos e mídia (files) |
| `IMÓVEL - HABITE-SE` | Arquivos e mídia (files) |
| `DOSSIÊ IMÓVEL` | Seleção (select) com `FALTA DOCUMENTO`, `LIDO PELA IA – CONFERIR`, `CONFERIDO`, `DEVOLVIDO` (o travessão é o mesmo do DOSSIÊ) |
| `DOSSIÊ IMÓVEL - OBSERVAÇÃO` | Texto (rich_text) |

As sete `CONTRATO - *` do imóvel são as da entrega 2 (mesmos nomes e tipos;
`CONTRATO - ÁREA DO LOTE (M²)` número, `CONTRATO - ALVARÁ DATA` data, as outras
texto) — na produção elas já estão na lista de colunas a criar do contrato
(`ferramentas/contrato/previa-producao.json`, junto com as 5 novas). Nenhuma
Propriedade nova no Apps Script.

Implantar:

1. **Notion (produção):** criar as 5 colunas acima (já criadas na base de TESTE).
2. **PORTAL-VENDA:** colar de novo `RegrasVenda`, `OpenAILeitor`, `ClaudeLeitor` e
   `PortalVenda`; nova versão; ping `venda-v6`.
3. **Portal (site):** publicar `venda-dossie.js` com a `URL_PORTAL_VENDA` do
   ambiente.
4. **Code.gs do portal (ESCRITA):** o `DISTRATO_MANTIDOS` passa a manter
   `TIPO DE CASA`, as sete `CONTRATO - *` do imóvel, as três `IMÓVEL - *`,
   `DOSSIÊ IMÓVEL` e `DOSSIÊ IMÓVEL - OBSERVAÇÃO` (são dados da casa, não do
   comprador: sobrevivem ao distrato).
5. **Teste:** numa casa de rua de teste, enviar uma matrícula (PDF) → conferir os
   4 campos e o aviso do loteamento → enviar o alvará → estado `LIDO PELA IA –
   CONFERIR` → Marcar conferido → gerar o pré-contrato e ver matrícula, CRI, área,
   confrontações e alvará grifados.

**Ainda não faz:** não grava o loteamento no cadastro do setor (só mostra); não
confere se a matrícula é da mesma quadra/lote do endereço; certidão com mais de
4 arquivos no espaço só tem os 4 últimos lidos.

## Entrega 12 — campos abertos na tela do contrato

Quando falta dado do **vendedor**, do **corretor** ou do **loteamento**, o bloco
Contrato deixa de mostrar só a lista: mostra um formulário com exatamente os
campos que faltam, por grupo (Vendedor — com o representante quando é PJ —,
Corretor, Loteamento/Condomínio), e o botão **Salvar dados e gerar
pré-contrato**. As outras faltas (comprador, imóvel, negociação) continuam em
lista. A tela só recebe o NOME dos campos — nunca CPF, e-mail ou outro dado
de ninguém.

O que é digitado vai para a linha do cadastro:

| Grupo | Linha | Se não existe |
|---|---|---|
| Vendedor | a de `DB_VENDEDORES` do PROPRIETARIO DOCUMENTO da obra | **cria** (título = PROPRIETARIO DOCUMENTO da obra) — regra nova de 05/11/2026, ver "Vendedor automático" abaixo; antes não criava |
| Corretor | a de `DB_CORRETORES` com o nome do CORRETOR da venda | cria (título = nome do corretor da venda) |
| Loteamento | a de `DB_LOTEAMENTOS` do SETOR da casa (condomínio: a do nome do condomínio) | cria na **1ª** base de `DB_LOTEAMENTOS`; o SETOR vai na coluna `SETOR` se a base tiver, senão no título |

- Grava **só** as colunas enviadas (preencher ou trocar), e só colunas que
  existem na linha/base, nos tipos texto, número, e-mail, seleção ou telefone.
  Coluna que a base não tem volta como erro, sem gravar nada.
- Lista branca (`ContratoVenda.CAMPOS_CADASTRO`) = os nomes exatos que o
  contrato lê. Vendedor: `CPF/CNPJ`, `TIPO`, `ENDEREÇO / SEDE`,
  `REPRESENTANTE NOME|CPF|RG|NACIONALIDADE|ESTADO CIVIL|E-MAIL`,
  `NACIONALIDADE`, `ESTADO CIVIL`, `PROFISSÃO`, `RG`, `E-MAIL`. Corretor:
  `CRECI`, `CPF/CNPJ`, `NACIONALIDADE`, `ENDEREÇO PROFISSIONAL`, `E-MAIL`.
  Loteamento: `DENOMINAÇÃO`, `MUNICÍPIO/UF`, `MATRÍCULA DO LOTEAMENTO`,
  `CARTÓRIO`, `PRAZO POSSE (DIAS)`, `PRAZO CHAVES (DIAS ÚTEIS)`. Os dados
  bancários do vendedor ficam **fora** de propósito: a conta vai pela "Conta
  de recebimento" (abaixo), por venda.
- Confere CPF e CNPJ pelo dígito, e-mail, prazos (número inteiro de dias) e
  PJ/PF; tira `{{ }}`; recusa nome de campo fora da lista.
- Depois de gravar, gera o pré-contrato como o botão de sempre (o que foi
  digitado sai grifado em amarelo como todo campo preenchido pelo app). Se
  ainda faltar algo, o formulário volta só com o que falta.
- Perfil TESTES não grava.

### Vendedor automático (casa de rua, 05/11/2026)

Regra do dono (05/11/2026): "o cadastro do vendedor SEMPRE tem que vir
preenchido automático, o único dado manual é os dados bancários (nas PJ
geralmente já tem que vir preenchido, só as PF que pode variar)". Muda a regra
antiga "nunca cria vendedor".

Na geração do contrato da **casa de rua** (o condomínio não muda), o vendedor
é montado campo a campo por `ContratoVenda.comporVendedor` — vale o primeiro
preenchido, nesta ordem:

1. a linha do cadastro (`DB_VENDEDORES`; na produção PROPRIETARIOS_PAI) cujo
   título = PROPRIETARIO DOCUMENTO da obra;
2. a qualificação do proprietário **atual** lida pela IA na matrícula da casa
   (último registro de transmissão), gravada nas colunas da VENDAS
   `VENDEDOR - NOME`, `VENDEDOR - CPF/CNPJ`, `VENDEDOR - NACIONALIDADE`,
   `VENDEDOR - ESTADO CIVIL`, `VENDEDOR - PROFISSÃO`, `VENDEDOR - RG`,
   `VENDEDOR - ENDEREÇO` (texto; opcionais uma a uma — sem elas a leitura da
   matrícula avisa uma vez só na observação e segue);
3. a obra em DOCUMENTOS (`PROPRIETARIO DOCUMENTO`, `CPF/CNPJ`);
4. o cliente da obra no Mais Controle, copiado pelo robô diário do servidor
   (`robo_mc_documentos.py`) nas colunas `VENDEDOR MC - NOME`,
   `VENDEDOR MC - CPF/CNPJ`, `VENDEDOR MC - ENDEREÇO`, `VENDEDOR MC - E-MAIL`
   (texto, opcionais);
5. só PJ sem representante (ou com o mesmo representante faltando campo): a
   Propriedade **`REPRESENTANTE_PJ_PADRAO`** = JSON
   `{"nome": "...", "cpf": "...", "rg": "...", "nacionalidade": "...", "estadoCivil": "...", "email": "..."}`
   (as SPEs têm o mesmo representante). O valor real o dono põe nas
   Propriedades do PORTAL-VENDA — nunca no repositório.

- Matrícula e MC só entram se forem da **mesma pessoa** da obra: CPF/CNPJ igual
  (sem documento dos dois lados, o nome). Matrícula de dono antigo é descartada
  (log "matricula de outra pessoa"), e o campo continua faltando.
- Tipo: `TIPO` do cadastro ou, sem ele, pelos dígitos (14 = PJ, 11 = PF).
- O banco não sai daqui: conta escolhida/digitada → conta da obra → cadastro.
  Por isso, numa PF sem conta na obra, o formulário mostra só a **Conta de
  recebimento**.
- **Grava no cadastro para as próximas vezes**, ao gerar o pré-contrato: o que
  veio da matrícula, da obra ou do MC e a linha não tem — **só campo vazio,
  nunca sobrescreve**; sem linha, cria uma com título = PROPRIETARIO DOCUMENTO.
  Só colunas que a base tem (a PROPRIETARIOS_PAI não tem `TIPO`: fica de fora).
  O representante padrão **não** vai para a linha (trocar a Propriedade
  continua valendo para todas). Log só com contagens.
- O formulário do vendedor cria a linha quando ela não existe (antes:
  `VENDEDOR_SEM_CADASTRO`, que agora só aparece se a obra não tem
  PROPRIETARIO DOCUMENTO).
- A instrução da IA da matrícula pede os campos `proprietario_nome`,
  `proprietario_cpf_cnpj`, `nacionalidade`, `estado_civil`, `profissao`, `rg`,
  `endereco` (OpenAI e Claude iguais). CPF/CNPJ que não fecha o dígito não é
  gravado (aviso na observação).

**Implantar:** colunas novas na VENDAS (teste e produção, todas texto):
as 7 `VENDEDOR - …` e as 4 `VENDEDOR MC - …`; Propriedade
`REPRESENTANTE_PJ_PADRAO` no PORTAL-VENDA (e no TESTE, com dados inventados);
colar `RegrasVenda`, `ContratoVenda`, `OpenAILeitor`, `ClaudeLeitor`,
`GerarContrato`, `PortalVenda`. Matrícula já lida antes disso: clicar em
**Ler de novo** no espaço da matrícula para preencher as colunas novas.

### Conta de recebimento (por venda)

No bloco Contrato, o campo **Conta de recebimento** lista as contas da CONTAS
BANCÁRIAS (só o título), já na conta da obra quando a obra tem uma, e tem a
opção **Digitar outra conta** (Banco, Agência, Conta, Chave PIX opcional).

- A escolha vale **só para esta venda**: Propriedade do script
  `CONTA_RECEB_<pageId>` = `{"contaId": "…"}` ou
  `{"banco","agencia","conta","pix"}`. A conta digitada **não** é gravada no
  Notion (decisão: é coisa daquela venda; cadastro de conta continua no
  Notion/robô de contas).
- Ordem: conta escolhida/digitada → conta da obra → conta do cadastro do
  vendedor. Conta escolhida que sumiu da base vira falta ("escolha de novo"),
  nunca troca sozinha por outra.
- O contrato sempre leva banco, agência e conta; o PIX só quando existe.
- **Só a chave Pix (23/11/2026, dono):** vendedor pessoa física tem a conta preenchida na hora do contrato;
  se for por Pix, basta a chave — banco, agência e conta ficam todos em branco. O 6.3 sai
  "PIX: <chave> - Titularidade…" (`ContratoVenda.TRECHO_SO_PIX` tira "Banco: – Agência: – Operação: – Conta – ").
  Conta pela metade (ex.: banco sem agência) continua pedindo o que falta. Implantar: colar `ContratoVenda` e
  `GerarContrato` no PORTAL-VENDA, nova versão; o site publica `venda-dossie.js?v=97` sozinho.
- A conta entra no carimbo: trocar a conta depois do pré-contrato deixa o
  pré-contrato **desatualizado** (gere de novo antes do "Conferi").

### Implantar

1. **Notion TESTE:** a base `CONTAS BANCÁRIAS` do teste já existia (criada
   pelo robô de contas em 06/10, sem linhas); ganhou a coluna `CHAVE PIX`
   (texto) e 2 contas inventadas (CONTA TESTE ALFA e BETA). Id:
   `3f1c5ab532d3812caaedf6c9a383aace`. **Produção:** nenhuma coluna nova
   (`DB_CONTAS_BANCARIAS` já existe).
2. **PORTAL-VENDA:** colar de novo `ContratoVenda`, `GerarContrato` e
   `PortalVenda`; nova versão; ping `venda-v7`. No **PORTAL-VENDA-TESTE**,
   Propriedade nova `DB_CONTAS_BANCARIAS` = `3f1c5ab532d3812caaedf6c9a383aace`
   (sem ela a lista fica vazia e só aparece "Digitar outra conta").
3. **Portal (site):** publicar `venda-dossie.js` e `vendas.html` (o
   `venda-dossie.js?v=3` força o navegador a pegar o arquivo novo).
4. **Teste:** numa casa de teste com o corretor sem cadastro → Gerar
   pré-contrato → o formulário pede CRECI e CPF/CNPJ do corretor → preencher →
   Salvar dados e gerar pré-contrato → conferir a linha nova em CORRETORES e o
   pré-contrato. Trocar a Conta de recebimento → aviso de pré-contrato
   desatualizado → gerar de novo e ver banco/agência/conta no texto.

## Entrega 14 — tela da casa, Clicksign e recebimentos

Pedido do dono depois do primeiro teste real na produção (08/10).

### Painel da casa (`vendas.html` + `venda/painel-casa.js`)

- **Saem da lista de campos** (continuam no Notion; aparecem nos blocos):
  `ASSINATURA - ENVELOPE ID`, `ASSINATURA - SITUAÇÃO`, `CONDOMÍNIO - VENDA ID`,
  `MC - DISTRATO`, `MC - SITUAÇÃO`, `MC - VENDA ID`, `DOSSIÊ IMÓVEL - OBSERVAÇÃO`,
  `CONTRATO GERADO`, `CONTRATO ASSINADO`, `CONTRATO - COMISSÃO VENCIMENTO` e todas
  as `RECEBIMENTO - *`. A lista fica em `venda/painel-casa.js` (`OCULTOS`).
- **Ordem**: Comprador 1 (documento, nacionalidade, estado civil, profissão,
  e-mail, endereço — nome, CPF, WhatsApp e e-mail principal ficam no resumo
  "Dados da Venda"), Comprador 2 (nome, CPF, documento, nacionalidade, estado
  civil, profissão, e-mail, telefone, endereço), Contrato — pagamento e comissão
  (sinal valor/data, entrada valor/vencimento, intermediária valor/vencimento,
  forma de pagamento, comissão forma/paga por), Contrato — imóvel (matrícula
  individual, CRI, área, confrontações, alvará nº/data, habite-se nº/data,
  matrícula/cartório/denominação do loteamento, condições especiais). Cada grupo
  tem título; o resto vem depois, em "Preenchimento", na ordem de sempre. Os
  arquivos começam pela identidade e comprovante do comprador 1 e do 2. O setor
  com painel enxuto (Gestor de Vendas) continua com a lista dele.
- **Recarrega os campos** sem fechar o painel quando chega o evento
  `venda:dados-gravados` (`window`, `detail.pageId` = a casa aberta): busca a casa
  inteira no Apps Script (sem cache) e redesenha mantendo a rolagem. O
  `venda-dossie.js` dispara o evento depois de confirmar um recebimento; a
  leitura dos documentos pela IA (a outra frente desta entrega) usa o mesmo evento.

### Contrato

- **Data da comissão** (`CONTRATO - COMISSÃO VENCIMENTO`) não é mais exigida nem
  aparece na tela (a coluna pode ficar ou sair do Notion). Vazia, a linha
  `c) Vencimento: {{COMISSAO_VENCIMENTO}}` do modelo sai inteira e as seguintes
  sobem uma letra (`d) Corretor` → `c) Corretor`, `e) Responsável pelo
  pagamento` → `d) …`) — `ContratoVenda.PARAGRAFOS_SE_VAZIO`. Preenchida (casas
  antigas), fica como antes.
- **Estado civil e profissão do comprador** são opcionais: vazios, saem da
  qualificação sem deixar `, ,` (ex.: "Fulano de Teste, brasileiro, RG nº
  1234567 SSP/GO, CPF nº 000.000.001-91, residente e domiciliado à …").
- **Habite-se e loteamento da casa**: `CONTRATO - HABITE-SE DATA` (data) vale
  antes da `DATA HABITE-SE` da obra, e `CONTRATO - DENOMINAÇÃO DO LOTEAMENTO`
  (texto) antes da `DENOMINAÇÃO` do cadastro do setor. Lidas com tolerância: sem
  a coluna na base, vale o de antes.
- **TIPO DE CASA escolhe o modelo** (casa de rua): `CASA PRONTA` → modelo
  PRONTO; `CASA EM CONSTRUÇÃO` → modelo CONSTRUÇÃO; vazio ou o antigo
  `CASA DE RUA` → pelo `OBRA FINALIZADA?` da obra (DOCUMENTOS), como antes;
  condomínio continua com o modelo próprio. Se o tipo escolhido divergir do
  `OBRA FINALIZADA?`, **não trava**: o pré-contrato/contrato sai e avisa
  ("…a obra está marcada como (não) finalizada na DOCUMENTOS"). A escolha entra no
  carimbo (mudar o tipo deixa o pré-contrato desatualizado); casas com o tipo
  vazio ou `CASA DE RUA` mantêm o carimbo de antes. As opções novas do select
  são criadas pela outra frente (botões do dossiê).
- **Conta digitada** ganhou **Operação (opcional)**: preenchida, sai
  "Banco: 104 – Agência: 5555 – Operação: 013 – Conta 55555-5 - Titularidade…";
  vazia, o "– Operação:" some. Fica na mesma Propriedade `CONTA_RECEB_<pageId>`
  (campo `operacao`, só quando digitado).

### Clicksign

- Envelope e documento com o nome padrão **"OBRA - COMPRADOR"**: OBRA = ENDEREÇO
  da casa + "CASA n" (quando a casa tem número e o endereço ainda não o diz);
  COMPRADOR = nome do comprador 1. Ex.: "RESIDENCIAL TESTE QD 07 LT 12 CASA 3 -
  Fulano de Teste" (o documento: o mesmo + ".pdf").
- O bloco passa a se chamar **Enviar contrato via Clicksign**.
- Com todos assinados (situação ASSINADO) e o PDF em `CONTRATO ASSINADO`, aparece
  **Ver contrato assinado**: o PDF vem pelo próprio PORTAL-VENDA (ação
  `verContratoAssinado`, sessão de quem está logado no portal), como o
  "Visualizar pré-contrato" — a tela nunca recebe o link do arquivo do Notion
  (link do S3 que vale 1 hora para qualquer um que o tenha). Só leitura (o perfil
  TESTES também vê).

### Recebimentos (bloco novo, só na casa da VENDAS)

Três itens: **Sinal**, **Entrada** e **Financiamento**. Cada um mostra o valor
esperado (só leitura: `CONTRATO - SINAL VALOR`, `CONTRATO - ENTRADA VALOR`,
`VALOR FINANCIADO`), **Data do recebimento**, **Comprovante** (foto ou PDF, pelo
File Upload do Notion, como os documentos do dossiê) e **Confirmar
recebimento**. O comprovante é obrigatório na 1ª confirmação; "Confirmar de novo
(corrigir)" troca a data (e junta outro comprovante, se escolhido). Data no
futuro é recusada. Perfil TESTES só consulta.

Depois de gravar, manda um e-mail (MailApp, da conta dona do PORTAL-VENDA) para
a Propriedade `RECEBIMENTO_EMAILS`: assunto "Recebido: SINAL — <OBRA> — <COMPRADOR>",
corpo com item, obra, comprador, valor esperado, data, quem confirmou e o link da
página no Notion — **sem CPF**. Sem a Propriedade, grava e avisa "e-mail não
configurado"; e-mail que falha não desfaz o recebimento (avisa).

**Colunas novas na VENDAS (nomes exatos)** — já criadas na base de TESTE e
listadas em `ferramentas/contrato/previa-producao-final.json` (faltam):

| Coluna | Tipo |
|---|---|
| `RECEBIMENTO - SINAL DATA` | Data (date) |
| `RECEBIMENTO - SINAL COMPROVANTE` | Arquivos e mídia (files) |
| `RECEBIMENTO - SINAL POR` | Texto (rich_text) — login de quem confirmou |
| `RECEBIMENTO - ENTRADA DATA` | Data (date) |
| `RECEBIMENTO - ENTRADA COMPROVANTE` | Arquivos e mídia (files) |
| `RECEBIMENTO - ENTRADA POR` | Texto (rich_text) |
| `RECEBIMENTO - FINANCIAMENTO DATA` | Data (date) |
| `RECEBIMENTO - FINANCIAMENTO COMPROVANTE` | Arquivos e mídia (files) |
| `RECEBIMENTO - FINANCIAMENTO POR` | Texto (rich_text) |

Sem elas, só o bloco Recebimentos mostra "A base não tem a coluna … — avise o
desenvolvedor"; o resto segue.

### Implantar

1. **Notion (produção):** criar as 9 colunas acima.
2. **PORTAL-VENDA (teste e produção):** arquivo novo `venda/RecebimentoVenda.gs` →
   **RecebimentoVenda** (no `publicar.py`, entra na lista de fontes do
   PORTAL-VENDA); colar de novo `ContratoVenda`, `GerarContrato`,
   `ClicksignVenda`, `AssinaturaVenda` e `PortalVenda`; nova versão.
3. **Autorizar o e-mail (uma vez em cada projeto):** no editor, selecionar
   `autorizarEmailRecebimento` › Executar › aceitar a permissão "Enviar e-mail
   como você". Sem isso o envio falha (o recebimento grava e avisa). Ela não
   envia nada: mostra a cota do dia e quantos destinatários há.
4. **Propriedade** `RECEBIMENTO_EMAILS` = os e-mails separados por vírgula (o
   dono preenche na produção; nunca no repositório).
5. **Portal (site):** publicar `vendas.html`, `venda/painel-casa.js` (novo),
   `venda-dossie.js` (`?v=4`) e `venda/assinatura-ui.js` (`?v=3`).
6. **Teste:** numa casa de teste — conferir que as colunas técnicas sumiram e a
   ordem dos compradores/contrato; confirmar o Sinal com data e um PDF → linha
   "✓ Recebido em …", e-mail chegando; enviar para assinatura no sandbox e ver o
   nome "OBRA - COMPRADOR"; depois de assinado, Atualizar situação → Ver
   contrato assinado abre o PDF.

`VERSAO_VENDA` ficou como estava (a outra frente desta entrega sobe para
`venda-v8`).

## Entrega 13 — leitura em lote e certidão mãe

O que muda no painel da casa (dossiê do comprador + documentos do imóvel). O ping
passa a responder `"versao":"venda-v8"`.

**Anexar sem ler, ler uma vez só.** Cada espaço tem **Anexar** (soma arquivos —
frente e verso de uma vez, aceita vários), **Trocar** (o primeiro arquivo
substitui os do espaço) e **Ler de novo** (lê só aquele espaço, como antes).
Anexar e Trocar só guardam: o espaço fica marcado **novo, não lido**. O botão
**Ler documentos (N novos)** — no topo do dossiê e de novo no fim dos documentos
do imóvel; os dois fazem a mesma coisa — lê numa chamada só todos os espaços
novos da casa (comprador e imóvel) e mostra o resultado de cada um. Um espaço
que falha (IA ocupada, arquivo ilegível) continua novo; os outros são gravados.

**Como a leitura em lote é paralela:** o servidor lê a página uma vez, baixa os
arquivos de todos os espaços num `UrlFetchApp.fetchAll` e manda os pedidos à IA
(OpenAI ou Claude, pela `PROVEDOR_IA`, com as mesmas instruções de cada espaço)
num segundo `fetchAll` — o tempo total é o do documento mais lento, não a soma.
Se o `fetchAll` inteiro lançar (rede, tempo), pede um a um, para um pedido ruim
não derrubar os outros. As leituras são aplicadas em ordem fixa (identidade do
comprador 1 antes da do 2; matrícula antes da certidão mãe) e tudo vai numa
**escrita só** no Notion (campos + DOSSIÊ + DOSSIÊ IMÓVEL + observações).

**Quem é "novo":** Propriedade do script `venda_pend_<pageId>` =
`{"ESPAÇO": "trocar"|"atualizar"}`, marcada ao anexar pelo portal e apagada por
espaço quando a leitura dele grava no Notion. Só existe enquanto há anexo sem
leitura, então não acumula na cota das Propriedades. Arquivo posto direto no
Notion não vira "novo" — para ele, Ler de novo. Trocar pendente faz a leitura
limpar os campos que o documento novo não traz (como o Trocar antigo).

**Soltar todos os documentos.** Área no topo do dossiê ("Soltar todos os
documentos aqui" — arrastar ou "Escolher vários arquivos"):

1. cada arquivo vai ao servidor (3 de cada vez) e a IA só **classifica**
   (pedido curto: tipo + nome/CPF): identidade, comprovante, aprovação da
   Caixa, matrícula, certidão mãe, alvará, habite-se ou não reconhecido;
2. documento do imóvel e aprovação da Caixa vão direto para o espaço (ficam
   novos);
3. **documento de pessoa (RG/CNH, comprovante) nunca é gravado sozinho**: a tela
   mostra "Encontrei documentos de: …" com um seletor por pessoa — Comprador 1 /
   Comprador 2 / Não é comprador — pré-selecionado pelo CPF e pelo nome
   (`CPF`, `CLIENTES`, `COMPRADOR 2 - NOME`); comprovante de quem não é nenhum
   dos dois (parente) vem sem sugestão. Duas pessoas com identidade no mesmo
   comprador não deixam confirmar;
4. não reconhecido: seletor "isto é: …" (qualquer espaço ou Ignorar);
5. **Confirmar compradores e ler** guarda cada arquivo no espaço escolhido e faz
   o mesmo Ler documentos; a lista mostra arquivo → tipo → espaço → o que
   preencheu. Sem nada a perguntar, a leitura sai sozinha.

Por que classificar antes e ler depois (e não tudo numa chamada por arquivo):
a classificação é curta e roda enquanto os arquivos sobem; a leitura usa as
instruções próprias de cada espaço e junta os arquivos do mesmo espaço (frente e
verso do RG) — mais certa que uma leitura genérica por arquivo. O nome lido só
volta para a tela de quem enviou; nada de nome/CPF em log nem nas Propriedades.
Os arquivos que esperam a confirmação ficam só na memória da tela (fechar a casa
descarta).

**Comprador 2 com o mesmo endereço.** No comprovante do comprador 2, **Usar o
mesmo do comprador 1** copia o `COMPRADOR 1 - ENDEREÇO` para o `COMPRADOR 2 -
ENDEREÇO` e os arquivos do comprovante do 1 para o espaço do 2 (baixa e sobe de
novo — o Notion não aceita o mesmo arquivo em duas colunas), sem nova leitura, e
anota na observação. Precisa do comprovante do 1 já lido. A identidade **não**
tem essa opção: é pessoal de cada comprador.

**Certidão mãe** (novo espaço nos documentos do imóvel; opcional — o estado
continua exigindo matrícula + alvará). A IA recebe o ENDEREÇO e a CASA da venda
para achar a descrição DESTA unidade na certidão. Grava:

| Lido | Coluna |
|---|---|
| denominação do condomínio/loteamento | `CONTRATO - DENOMINAÇÃO DO LOTEAMENTO` (nova; o contrato prefere este valor ao do cadastro do setor) |
| nº da matrícula-mãe | `CONTRATO - MATRÍCULA DO LOTEAMENTO` |
| cartório | `CONTRATO - CARTÓRIO DO LOTEAMENTO` |
| confrontações da unidade | `CONTRATO - CONFRONTAÇÕES` — só se a certidão descreve a unidade; senão avisa e não mexe |
| área privativa/total da unidade | só na observação; a área total preenche `CONTRATO - ÁREA DO LOTE (M²)` apenas se estiver vazia (a da matrícula individual vale) |

Regra das confrontações (dono: "vêm da certidão mãe"): com arquivo no espaço da
certidão mãe, a leitura da matrícula individual **não troca** confrontações já
gravadas (só avisa se forem diferentes); sem certidão mãe vale o de sempre, o
último documento lido. Num mesmo lote a certidão mãe é aplicada depois da
matrícula, então ela vence.

**Habite-se:** a data lida vai para `CONTRATO - HABITE-SE DATA` (nova, data) e
continua na observação. O contrato passa a preferir esta data à `DATA HABITE-SE`
da obra (feito na outra frente, GerarContrato).

**Tipo de casa: CASA PRONTA / CASA EM CONSTRUÇÃO.** Na casa de rua os botões
viraram **CASA PRONTA** e **CASA EM CONSTRUÇÃO** (mesma coluna `TIPO DE CASA`,
opções novas). Sem tipo, ou com o antigo `CASA DE RUA`, ao abrir a casa o portal
grava o tipo pela obra (DOCUMENTOS `OBRA FINALIZADA?` = SIM → CASA PRONTA; senão
CASA EM CONSTRUÇÃO; obra achada pela OBRA-AUTO ou pelo ENDEREÇO, como no
contrato; 10 min de cache) e mostra "(pela obra — pode trocar)". O perfil
TESTES não grava. `CASA DE CONDOMÍNIO` continua só nas páginas virtuais do
condomínio; `CASA DE RUA` ainda é aceito (libera os documentos, mostra "escolha
pronta ou em construção"). Para os documentos exigidos, qualquer tipo vale igual.
O contrato usa o tipo para escolher o modelo (outra frente).

**Atualização do painel:** depois de qualquer gravação (anexar, ler, ler em
lote, soltar, copiar comprovante, tipo, conferir, devolver) a tela dispara
`window.dispatchEvent(new CustomEvent("venda:dados-gravados", {detail: {pageId,
gravados}}))` — `gravados` = `{coluna: valor}` quando a resposta traz. O
vendas.html recarrega os campos da casa com esse evento (outra frente). As
respostas de `lerDocumento`, `lerDocumentos` e `copiarComprovante` trazem
`pageId` e `gravados`.

**Colunas novas são opcionais**, uma a uma: sem `IMÓVEL - CERTIDÃO MÃE` o espaço
some da tela; sem `CONTRATO - HABITE-SE DATA` a data fica só na observação; sem
`CONTRATO - DENOMINAÇÃO DO LOTEAMENTO` a denominação fica só na tela e na
observação ("a coluna … não existe na base"). O resto segue.

Ações novas no PORTAL-VENDA (todas bloqueadas para TESTES): `anexarDocumento`,
`soltarDocumento`, `lerDocumentos`, `copiarComprovante`. `lerDocumento` (Enviar
e ler / Ler de novo) continua igual por fora.

### O que criar na VENDAS de produção (nomes exatos)

| Coluna | Tipo |
|---|---|
| `IMÓVEL - CERTIDÃO MÃE` | Arquivos e mídia (files) |
| `CONTRATO - HABITE-SE DATA` | Data (date) |
| `CONTRATO - DENOMINAÇÃO DO LOTEAMENTO` | Texto (rich_text) |
| `TIPO DE CASA` | Seleção com `CASA PRONTA`, `CASA EM CONSTRUÇÃO`, `CASA DE RUA`, `CASA DE CONDOMÍNIO` |

Já criadas na base de TESTE e anotadas em
`ferramentas/contrato/previa-producao-final.json` (colunas → BANCO DE DADOS
VENDAS → faltam; `TIPO DE CASA` com as 4 opções).

Implantar:

1. **Notion (produção):** criar as colunas acima (rodada da prévia).
2. **PORTAL-VENDA:** colar de novo `RegrasVenda`, `OpenAILeitor`, `ClaudeLeitor` e
   `PortalVenda`; nova versão; ping `venda-v8`. Nenhuma Propriedade nova.
3. **Portal (site):** publicar `venda-dossie.js`.
4. **Code.gs do portal (ESCRITA):** se o `DISTRATO_MANTIDOS` for estendido com
   os dados do imóvel (passo 4 da entrega 11), incluir também `IMÓVEL - CERTIDÃO
   MÃE`, `CONTRATO - HABITE-SE DATA` e `CONTRATO - DENOMINAÇÃO DO LOTEAMENTO`.
5. **Teste:** numa casa de teste, soltar juntos dois RGs (um de cada comprador),
   um comprovante, a matrícula, a certidão mãe e o alvará → confirmar os
   compradores → conferir o resultado por arquivo, os campos da casa (sem
   reabrir) e o estado `LIDO PELA IA – CONFERIR`.

**Não verificado sem a IA de verdade:** a qualidade da classificação (tipo/nome)
e se a certidão mãe acha a unidade pela CASA/ENDEREÇO; o tempo real do lote
(limite do Apps Script: 6 min por chamada; a tela espera até 5,5 min).

## Plano B — Anthropic

A leitura por padrão é pela OpenAI (decisão do dono em 28/09/2026); a
integração com a Anthropic (Claude) fica guardada e pode ser religada a
qualquer momento, sem trocar código: nas propriedades do script, ponha
`PROVEDOR_IA` = `anthropic` e `ANTHROPIC_API_KEY` = a chave da Anthropic
(`OPENAI_API_KEY`/`MODELO_IA` ficam sem efeito nesse modo). A versão do
código anterior a esta troca de provedor também está marcada na tag git
`anthropic-plano-b`.

## Rubricas do comprador, memorial e projeto aprovado (30/10/2026)

No contrato do **condomínio**, o comprador (e o comprador 2) assina cada quadro "CIÊNCIA EXPRESSA …
ASSINATURA: ____" e dá um visto na coluna cinza do quadro-resumo, na altura do 4.2.1. As posições saem do
PDF final: ao clicar "Enviar para assinatura", a tela pede o PDF (ação nova `assinaturaPdf`), lê com o
pdf.js (cdnjs, `venda/RubricasVenda.js`) e manda as posições; o servidor confere (mesmo PDF, valores de
0 a 1) e cria os requisitos `rubricate` (ver `CLICKSIGN-API.md`). Casa de rua não muda nada.
Memorial descritivo e projeto aprovado entram no MESMO envelope, só para o comprador, quando as
Propriedades existem (vazias = desligados).

1. **Drive:** subir `MODELO MEMORIAL DESCRITIVO - portal.docx` como Google Doc (marcadores
   `{{ASSINATURA_COMPRADORES_NOMES}}` e `{{ASSINATURA_COMPRADORES_CPFS}}`, nenhum outro) e o PDF do
   projeto aprovado; a conta que roda o PORTAL-VENDA precisa abrir os dois.
2. **Propriedades do PORTAL-VENDA:** `MODELO_MEMORIAL_ID` (id do Google Doc) e `PROJETO_APROVADO_ID`
   (id do PDF). Opcionais: `RUBRICAS_AJUSTE`, `MEMORIAL_POSICAO` (`{"position":[0.53,0.70]}`, página = a
   última), `PROJETO_POSICOES` (lista `[{"page":"1","position":[x,y]}, …]`), `ASSINATURA_SEM_RUBRICAS`
   = `SIM` (desliga as rubricas em emergência; o envio volta a ser como antes).
3. **Código:** colar `ClicksignVenda`, `AssinaturaVenda` e `PortalVenda`; nova versão. Site: publicar
   `venda/RubricasVenda.js` (novo), `venda/assinatura-ui.js` (v11), `venda-dossie.js` (v18) e `vendas.html`.
4. **Teste no sandbox:** enviar um contrato do condomínio e abrir o envelope na Clicksign — conferir se a
   caixa da assinatura cai em cima da linha "ASSINATURA: ____", o visto na coluna cinza, a assinatura na
   linha do comprador na última página do memorial e o visto debaixo da data do carimbo DEFERIMENTO nas
   páginas 1–11 do projeto. Fora do lugar: ajustar pelas Propriedades do passo 2, sem mexer no código.

## Contrato assinado: só visualizar (01/11/2026, plano 23 A)

Quando a casa fica com `ASSINATURA - SITUAÇÃO` = `ASSINADO` (todos assinaram), o cartão mostra só o bloco
"Documentos assinados" (Ver e Baixar "… - ASSINADO.pdf" de cada documento do envelope: contrato, termos de confissão,
memorial, projeto) e Atualizar situação. O mesmo vale para o termo de pré-reserva (`PRÉ-RESERVA - SITUAÇÃO`).

- **Trava no servidor** (vale mesmo para uma tela antiga aberta): com o contrato ASSINADO, gerar/aprovar pré-contrato,
  testemunhas, campos e conta do contrato, condições especiais, fiadores/cônjuge e Enviar/Reenviar/Cancelar respondem
  `CONTRATO_ASSINADO`; conta, cônjuge e geração do termo de pré-reserva também. Com o termo ASSINADO, as ações do termo
  respondem `TERMO_ASSINADO`. O pagamento da pré-reserva (`salvarPagamentoPreReserva`) e o Alterar fluxo (que já tem a
  trava própria, "exige aditivo") ficam de fora. O "Atualizar situação" continua.
- **Ações novas, só leitura:** `documentosAssinados` (lista do envelope, via Clicksign) e `verDocumentoAssinado`
  (`docId`; o PDF assinado em base64, nunca o link). Exigem a situação ASSINADO gravada.
- **Destravar à mão** (distrato, aditivo, situação gravada errada): no Notion, apagar o texto da coluna
  `ASSINATURA - SITUAÇÃO` da venda (ou `PRÉ-RESERVA - SITUAÇÃO`, para o termo). O cartão volta a mostrar as opções; o
  "Atualizar situação" regrava ASSINADO se o envelope continuar assinado na Clicksign — então, para refazer o contrato,
  apague também `ASSINATURA - ENVELOPE ID`. O PDF em `CONTRATO ASSINADO` fica guardado.
- Código: `ClicksignVenda`, `AssinaturaVenda`, `GerarContrato`, `PortalVenda`, `Confissao`, `PreReserva`.

## Assinatura em cima da linha de cada pessoa (01/11/2026, plano 23 B)

Ao "Enviar para assinatura" do contrato do condomínio, a tela também acha no PDF final (e nos PDFs dos termos de
confissão, que a ação `assinaturaPdf` passa a entregar) cada linha de assinatura `______` dos blocos — quadro-resumo,
final do contrato e página de assinaturas dos termos — com o texto logo abaixo (nome, CPF, papel). O servidor casa a
linha com a pessoa (pelo nome; sem nome, pelo papel: VENDEDORA, TESTEMUNHA 1/2, CORRETOR, FIADOR 1/2, COMPRADOR quando
só uma pessoa assina como compradora) e pede a assinatura posicionada (`rubricate` `manuscript`) um pouco ACIMA da linha.
Linha com duas pessoas ("Nome: A / B", como no modelo de hoje) não vai para ninguém: essas pessoas continuam assinando
só na página da Clicksign até o modelo ter uma linha por pessoa.

- **Desligado por padrão.** Liga só com a Propriedade `ASSINATURA_LINHAS` = `1` (exatamente). Desligado, o
  `assinaturaPdf` responde `linhas: false`, a tela não procura as linhas e o servidor ignora o que vier delas.
- Só contam traços nas páginas de assinatura: a do título ASSINATURAS (e a seguinte) e a do quadro-resumo (rótulos
  VENDEDORA e COMPRADOR). Linha de CÔNJUGE só vai para alguém pelo nome exato.
- Opcional: `RUBRICAS_AJUSTE` ganha a chave `linha` (padrão `{"dx":0,"dy":-0.03}`, sobe 3% da página).
- Código: `ClicksignVenda`, `AssinaturaVenda`. Site: `venda/RubricasVenda.js` (v2), `venda/assinatura-ui.js` (v18),
  `venda-dossie.js` (v49), `vendas.html`, `simulacoes.html`, `sw.js`.
- Sandbox: conferir no envelope se a caixa cai em cima de cada linha (vendedora, corretor, testemunhas; fiadores nos
  termos). Fora do lugar: `RUBRICAS_AJUSTE.linha`.

## Uma linha de assinatura por pessoa nos modelos (01/11/2026, plano 23 B — troca dos blocos)

O dono autorizou mexer nos BLOCOS de assinatura dos modelos (não no texto jurídico): "essas alterações estéticas pode
fazer". Os dois blocos do contrato (quadro-resumo e ASSINATURAS no fim) e o dos termos continuam; cada um passa a ser
um parágrafo só com um marcador, e o código escreve uma linha por pessoa: traço, `Nome:`, `CPF:` (CNPJ de empresa) e o
papel em negrito, na ordem vendedora, comprador 1, cônjuge do comprador 1, comprador 2, fiador 1, cônjuge do fiador 1,
fiador 2, cônjuge do fiador 2, corretor e testemunhas 1 e 2 (com nome e CPF).

- Só aparece quem assina aquele documento: no contrato, sem fiadores (eles assinam só os termos) e com o corretor só
  quando há comissão; nos termos de confissão, com fiadores e cônjuges deles e sem corretor; na pré-reserva, vendedora,
  pré-reservante e testemunhas, e o cônjuge só com a caixa "Incluir o cônjuge na pré-reserva" ligada.
- Marcadores: `{{ASSINATURAS_QUADRO}}` e `{{ASSINATURAS_FINAL}}` (contrato do condomínio, casa pronta e em construção) e
  `{{ASSINATURAS_TERMO}}` (confissão PRÉ e PÓS e termo de pré-reserva).
- **Modelo não migrado continua saindo como hoje.** Nada muda até rodar a migração abaixo.
- As testemunhas saem com o nome escolhido na hora de gerar. Se trocar as testemunhas (ou a caixa do cônjuge da
  pré-reserva) depois de gerar, gere o contrato/termo de novo antes de enviar.
- Com `ASSINATURA_LINHAS` = `1`, cada pessoa ganha a assinatura em cima da própria linha (cônjuge e comprador 2
  também). O bloco do quadro-resumo que vira a página continua sendo lido na página seguinte.

**Atenção: o PORTAL-VENDA-TESTE e a produção usam os MESMOS modelos** (as mesmas Propriedades `MODELO_..._ID`). Por
isso a migração NUNCA mexe no modelo original: ela faz uma CÓPIA de cada modelo, já com os blocos novos, e cada projeto
passa a usar a cópia quando o dono troca a Propriedade dele. O código antigo da produção recusaria o modelo migrado
(`MODELO_COM_MARCADOR_SOBRANDO`); por isso a produção só troca a Propriedade depois de ter o código novo.

- Com o modelo migrado, as testemunhas escolhidas (e, na pré-reserva, a caixa do cônjuge) entram no carimbo do PDF:
  trocar depois de gerar deixa o contrato/termo desatualizado e o envio pede para gerar de novo. Com o modelo antigo
  o carimbo é o de hoje.
- Contrato do condomínio com o modelo migrado: se o CNPJ do vendedor no cadastro não estiver escrito no texto do
  modelo, o contrato não sai (`MODELO_CNPJ_VENDEDOR_DIFERENTE`) — o bloco novo escreve o vendedor pelo cadastro e a
  qualificação do modelo tem de ser a mesma empresa.

**Passo a passo do dono (uma vez):**
1. Colar o código novo nos DOIS projetos, `PORTAL-VENDA-TESTE` e `PORTAL-VENDA`: `ClicksignVenda`, `ContratoVenda`,
   `GerarContrato`, `AssinaturaVenda`, `AssinaturaVigia`, `Confissao`, `PreReserva` e o novo `MigrarModelos`; e
   subir o site (`venda/RubricasVenda.js` v8, `venda/assinatura-ui.js` v23, `venda-dossie.js` v56, `vendas.html`,
   `simulacoes.html`, `sw.js` v258). Com os modelos de hoje nada muda.
2. No projeto onde vai rodar a migração (o TESTE), ligar o serviço avançado **Google Docs API**: editor do Apps Script ›
   Serviços (+) › Google Docs API › Adicionar (identificador `Docs`). Os modelos de contrato têm quebras de seção perto dos
   blocos (a de próxima página antes do quadro-resumo e a de 2 colunas que põe vendedora | comprador lado a lado); o
   DocumentApp as chama de "UNSUPPORTED" e só o serviço Docs confirma que são quebras. Sem ele, os três contratos saem
   "NÃO MEXI" (os termos não têm quebras e migram mesmo assim).
   As quebras FICAM onde estão: sai só o texto e as tabelas de assinatura, e o marcador entra depois da última quebra do
   bloco (fora da seção de 2 colunas — o bloco novo é uma pessoa por linha, numa coluna só). Fica uma linha vazia antes de
   cada quebra de seção. Elemento desconhecido que não seja quebra de seção ou de página continua barrando o modelo.
   Depois, escolher a função `migrarModelosAssinaturasPrevia` e clicar em Executar. Ela só lê:
   o Registro de execução diz, para cada modelo (`MODELO_CONDOMINIO_ID`, `MODELO_PRONTO_ID`, `MODELO_CONSTRUCAO_ID`,
   `MODELO_CONFISSAO_PRE_ID`, `MODELO_CONFISSAO_POS_ID`, `MODELO_PRE_RESERVA_ID` e `MODELO_MEMORIAL_ID`), quantos blocos trocaria, o vendedor
   escrito no bloco antigo e CADA linha que sairia. Esperado: 2 blocos nos contratos e 1 nos termos. "NÃO MEXI — …" =
   aquele modelo fica como está (o motivo vem escrito).
3. Conferida a prévia, executar `migrarModelosAssinaturasAplicar`. Para cada modelo ele cria, na mesma pasta, a cópia
   "<nome> - assinaturas 01-11", confere que ela saiu igual ao original e troca os blocos SÓ NA CÓPIA. O registro diz
   "Propriedade X: trocar <id antigo> por <id novo>". Os originais não mudam. "ERRO NA CÓPIA <id> — apague a cópia":
   apagar aquela cópia no Drive e avisar. Rodar de novo não cria outra cópia (repete qual Propriedade trocar).
4. Abrir as cópias no Google Docs: no lugar de cada bloco, uma linha `{{ASSINATURAS_...}}` centralizada.
5. No `PORTAL-VENDA-TESTE` (Configurações do projeto → Propriedades do script), trocar cada `MODELO_..._ID` pelo id
   novo do registro.
6. Testar no TESTE: pré-contrato e contrato do condomínio (com cônjuge e fiadores) e de uma casa de rua, os termos de
   confissão e um termo de pré-reserva. Conferir as linhas, nomes, CPFs e o papel em negrito.
7. Tudo certo: trocar as mesmas Propriedades no `PORTAL-VENDA` de produção (que já tem o código novo do passo 1).

**Voltar atrás:** pôr de novo na Propriedade o id antigo (o original não foi mexido). As cópias podem ficar ou ser
apagadas.

**Ajustes do teste no sandbox (01/11):** valem também com os modelos de hoje.
- As duas testemunhas lado a lado viram duas linhas (antes a TESTEMUNHA 2 ficava sem a assinatura posicionada).
- Quadro-resumo que vira a página (vendedora no pé de uma página, comprador e o resto na seguinte): as duas páginas são
  lidas; o papel escrito à direita, na altura do nome, conta.
- Logo depois da última assinatura a Clicksign leva ~1 minuto para gerar o arquivo assinado. Nesse tempo o Atualizar
  situação mostra "Assinado por todos — o arquivo assinado fica pronto em instantes, clique em Atualizar situação" (antes
  era erro). A vigia relê só esses contratos (Propriedade `ASS_AGUARDANDO_<pageId>`, apagada quando o PDF entra) por
  até 24 h; depois desiste e registra. Contratos ASSINADO antigos nunca são relidos.
- Quando o PDF assinado do contrato do condomínio entra — pelo Atualizar situação ou pela vigia — acontece uma vez só o
  que antes só a vigia fazia: Andamento "ASSINOU E ARMAZENOU CONTRATO" = SIM e, com `MC_LANCAR_AO_ASSINAR` = SIM e a
  prévia OK, o lançamento no Mais Controle.
- Decisão do dono (01/11): o corretor assina SÓ o contrato — não entra nos termos de confissão (nem na pré-reserva).
- Linha de assinatura cujo texto mostra dois papéis (blocos lado a lado lidos juntos), ou papel VENDEDORA com o nome
  de um comprador, não vai para ninguém: melhor a pessoa assinar só na página da Clicksign do que na linha errada.

**Calibração e decisões do dono (01/11/2026):**
- (Substituído pela calibração da unidade 22, abaixo: o ponto da assinatura passou de 46 para 27 pt acima da linha.)
  O ajuste padrão de `campo` e `linha` passou a 0; um `RUBRICAS_AJUSTE` gravado antes com `dy` negativo agora sobe a
  assinatura demais — apague a chave `linha`/`campo` dele.
- Quem divide o mesmo ponto (campos de ciência, vistos dos valores, memorial) fica lado a lado, 105 pt um do outro; sem
  espaço até a margem, nova fileira 52 pt — subindo, ou descendo quando subir passaria do topo. Nada é cortado na borda:
  quem não cabe (passaria da margem de baixo) fica sem posição naquela página, assina só pela Clicksign, e o registro de
  execução diz o papel e a página.
- Projeto: as outras pessoas ficam à ESQUERDA do ponto medido, na mesma altura (nunca acima — ali está o carimbo
  DEFERIMENTO da prefeitura); só sem espaço à esquerda, uma fileira abaixo.
- Memorial: o modelo já tem a linha da Vendedora (à esquerda, com o nome e o CNPJ da SPE escritos no modelo) e a dos
  compradores (à direita). O vendedor assina na linha dele (x 0,116, medido no modelo; a Propriedade `MEMORIAL_POSICAO`
  aceita `"vendedor": [x, y]`); compradores e cônjuge, lado a lado na linha "Comprador(es)".
- Tamanho das páginas: lido do próprio PDF no servidor (contrato, memorial e projeto, pelo MediaBox). Quando o PDF não
  deixa ler (objetos comprimidos), vale o padrão: contrato A4, memorial Carta (o modelo é Carta), projeto págs. 1–2 A1
  deitado e as demais A2 deitado.
- Dono: "o comprador 1 e o 2/3 (quando tiver) têm que assinar os mesmos documentos, exatamente os mesmos, tem que ter a
  assinatura dos 2 ou 3 nos mesmos (junto com vendedor tb)" — compradores e vendedor assinam contrato, termos, memorial e
  projeto (o vendedor ao lado dos compradores no memorial e no projeto).
- Dono: "cônjuge (geralmente vai como comprador 2) tem que assinar tudo que o comprador 1 assina" — o cônjuge assina os
  mesmos documentos e campos do comprador 1, e entra no bloco de assinatura do memorial. Exceção: termo de pré-reserva
  (só com a caixa "Incluir o cônjuge na pré-reserva").
- Sem mudança: fiadores só os termos; testemunhas contrato e termos; corretor só o contrato.

**Envelope da unidade 22 (sandbox, 01/11):**
- Nome contido no outro ("JOSE SILVA" × "MARIA JOSE SILVA"): a linha vai para o nome mais longo que aparece nela.
- Traço no pé da página com o "Nome:" no topo da seguinte: o texto vem da página seguinte (a assinatura fica no traço).
- Os vistos ("initials" — coluna de valores do contrato e projeto) não apareceram em nenhum PDF assinado, embora a
  Clicksign tenha aceitado os pedidos (um pedido recusado para o envio inteiro). No próximo envio, o registro de execução
  mostra para cada rubrica: "… rubrica initials <documento>: N posições pedidas → guardada kind=…, M posições". Se a
  Clicksign guardar o visto sem as posições ou com outro tipo, o envio volta com o aviso RUBRICA_DIVERGENTE (a tela
  mostra em "Atenção:"). Para mandar os vistos como assinatura (o tipo que aparece), ponha a Propriedade
  `RUBRICAS_VISTO_COMO_ASSINATURA` = `1`.
- Se a tela não achar o item 4.2.1 do quadro-resumo, não há visto nos valores — agora isso volta como aviso
  "tela: item 4.2.1 do quadro-resumo não achado" no envio e no registro.

**Calibração pelos PDFs assinados da unidade 22 (01/11/2026) e regras do dono:**
Medido com pymupdf nos PDFs assinados (tinta de cada marca: página renderizada com e sem a camada da Clicksign, e o
alfa de cada imagem), comparando com o ponto que o código mandou (recalculado do texto do próprio PDF):
- Assinatura ("manuscript"): a Clicksign põe uma imagem 100×50 pt com o canto de cima à esquerda no ponto pedido; a
  tinta fica de +18 a +29 pt abaixo do ponto e de +2 a +99 pt à direita (nome comprido: só ~5 pt de altura, no meio).
  Por isso o ponto agora é **27 pt acima da linha de base** do traço: a tinta fica em cima da linha (com os 46 de antes
  ela flutuava ~20 pt acima, sobre o texto).
- Visto ("initials"): a Clicksign escreve as iniciais (fonte OvertheRainbow 22 pt) começando no x pedido; a tinta fica
  de **+9 a +27 pt** abaixo do ponto e tem **22–27 pt** de largura (2 letras).
- Campos de ciência ("ASSINATURA: ____") e coluna de valores do 4.2.1: só **vistos** dos compradores (comprador 1,
  cônjuge, comprador 2/3), um requisito de visto por pessoa por documento, numa fila **compacta: passo 32 pt**, na
  mesma altura; o que não cabe vai para a fila **de baixo (+22 pt)**, nunca para cima. Ciência: começa no início dos
  traços, ponto 25 pt acima da base (o pé do visto na linha). 4.2.1: na coluna cinza (até 110 pt do começo), ponto
  22 pt acima da base (no meio da linha). A assinatura (manuscript) ficou só na linha de cada pessoa.
- Projeto: o quadro DEFERIMENTO tem o mesmo tamanho nas folhas A0 (págs. 1–2, 3370×2384) e A1 (págs. 3–11,
  2384×1684): de (largura−496, altura−241) a (largura−28, altura−29) pt. Os vistos ficam dentro dele: do ponto medido
  para a esquerda (passo 32 pt), depois a fila de baixo; ponto fora do quadro (o da pág. 10 estava) é trazido para
  dentro. O tamanho padrão das páginas do projeto passou a A0/A1 (era A1/A2: por isso o passo saiu 148 pt na pág. 1).
- **Atenção — a confirmar no próximo envelope:** no projeto da unidade 22 cada pessoa tinha UM requisito de visto com
  11 posições (págs. 1–11), e a Clicksign desenhou só a da pág. 1 (as págs. 2–11 ficaram sem nenhum visto, das quatro
  pessoas). O visto do 4.2.1 (uma posição) apareceu. Se no próximo envelope os vistos da ciência também saírem só na
  primeira página, a Clicksign desenha só a primeira posição de cada visto — aí é preciso decidir: um requisito por
  página (se a Clicksign aceitar) ou `RUBRICAS_VISTO_COMO_ASSINATURA` = `1`.

**Memorial com uma linha por pessoa (dono, 01/11/2026):** a migração também troca o bloco de duas colunas do memorial
(linha dos traços, nomes `{{ASSINATURA_COMPRADORES_NOMES}}`, CPFs e "Vendedora / Comprador(es)") por
`{{ASSINATURAS_MEMORIAL}}`: a vendedora e cada pessoa que compra (cônjuge incluído) com a própria linha (traço, Nome,
CPF/CNPJ, papel), uma embaixo da outra — os nomes não invadem mais a coluna da vendedora. Com `ASSINATURA_LINHAS` = `1`,
o "Enviar para assinatura" gera o memorial também para a tela, que acha as linhas (como nos termos), e cada pessoa
assina na dela. Memorial migrado sem as linhas lidas: assinam só pela página da Clicksign (o ponto fixo antigo não
serve mais). Memorial não migrado: como antes.

**Prévia das assinaturas (dono, 01/11/2026: "não dá para ver o documento antes de mandar assinar?"):**
- Botão **"Prévia das assinaturas"** na aba Contrato (contrato gerado): lê o PDF como o envio, pede ao servidor a ação
  `assinaturaPrevia` — a MESMA conta do envio, sem chamar a Clicksign e sem gravar nada, só com o papel de cada pessoa
  (nada de nome ou e-mail) — e abre uma janela com as páginas do contrato, dos termos e do memorial, com uma caixa onde a
  **tinta** de cada marca vai cair (azul: assinatura; laranja: visto, com a sigla C1, Cj, C2, V…). O projeto (PDF grande)
  não abre na tela: use o script abaixo. O perfil TESTES também vê.
- Script local `venda/ferramentas/previa_assinaturas.py` (pymupdf): recebe o JSON da `assinaturaPrevia` e os PDFs e grava
  um PNG de cada página com marca — para mostrar ao dono antes de qualquer envelope:
  `py -3.14 venda/ferramentas/previa_assinaturas.py --marcas previa.json --pdf contrato=C.pdf --pdf projeto=P.pdf --saida pasta`.
  PDFs e imagens têm dado pessoal: ficam fora do repositório.
- O começo dos traços de "ASSINATURA: ____" agora sai da largura típica de cada letra (antes a largura do trecho era
  repartida igual e o ponto caía ~14 pt antes, em cima do "ASSINATURA:"); na unidade 22 ficou 1–5 pt depois do
  começo verdadeiro, já sobre os traços.

## Selfie com documento para comprador, cônjuge e fiadores (01/11/2026, plano 23 C)

Desligada até o dono ligar: só com a Propriedade `CLICKSIGN_SELFIE` = `1` (exatamente). Ligada, vale a regra do dono
(01/11/2026): **selfie quando o vendedor é empresa** (venda PJ → PF) — no condomínio (SPE) sempre; na casa de rua só com
vendedor de CNPJ. Vendedor pessoa física (PF → PF): sem selfie.
- Quem faz: comprador 1 e 2, cônjuge do comprador, fiadores e cônjuges dos fiadores, em cada documento que assinam.
  Vendedor, corretor e testemunhas: só o token por e-mail.
- O que é: um requisito `provide_evidence` com `auth: "selfie"` além do token por e-mail. No contrato assinado que o dono
  mostrou, a Clicksign registra isso como UMA autenticação "Foto de face & documento" (selfie com o documento na mão) —
  por isso o requisito `official_document` separado saiu.
- Sem a Propriedade (ou com `0`), nada muda.

## Permuta: dados do bem ao salvar o fluxo (03/11/2026)

Pedido do dono: "quando tiver permuta, hora que salvar, pede para quem tiver preenchendo colocar as informações da
permuta". No Alterar fluxo, o botão Salvar fluxo abre no próprio cartão o formulário "Dados do bem da permuta" de cada
linha de permuta sem os dados completos; só salva depois de "Confirmar dados do bem". A linha também tem o botão
"Dados do bem" para preencher antes.

- **Veículo:** marca, modelo, ano de fabricação e do modelo, cor, placa (ABC1234 ou ABC1D23), RENAVAM (11 dígitos, dígito
  conferido), chassi (17, sem I/O/Q), proprietário (nome + CPF/CNPJ conferidos), quitado ou alienado
  (credor, saldo devedor estimado e quem quita — padrão "o COMPRADOR, antes da entrega"), observações opcionais.
  **Imóvel:** endereço, matrícula, cartório (CRI), proprietário, ônus (em branco = "nenhum"). **Outro:** descrição com
  20 letras ou mais. A data de entrega do bem é a 1ª data da própria linha.
- **Gravação:** na linha do JSON de `FLUXO PERSONALIZADO`, campo `b`; a descrição `x` vira o resumo do bem
  ("Hyundai HB20 2019/2020 placa ABC1D23"), que é o que o robô do Mais Controle põe no comentário "Permuta - …".
- **Servidor:** `salvarFluxo` recusa permuta nova sem o bem completo (`CAMPOS_INVALIDOS`). Fluxo antigo, com a permuta só
  na descrição e já gravado, continua salvando enquanto aquela linha não mudar.
- **Contrato:** o inciso VI do 6.1 traz a identificação inteira do bem e um parágrafo com as obrigações da permuta
  (livre de ônus, multas e tributos até a entrega, evicção e vícios ocultos, ATPV-e/CRV ou escritura, quitação do
  gravame pelo COMPRADOR, valor definitivo sem correção) — redação a validar com o advogado. Os termos de confissão
  continuam sem a permuta.
- Nada a configurar: sobe com o site (FluxoLivre v9, venda-dossie v58) e o Apps Script (`FluxoLivre.js`,
  `FluxoVenda.gs`, `ContratoVenda.js`).

## Permuta: CRLV lido pela IA no formulário do bem (03/11/2026)

Pedido do dono: "podia ser mais esperto e já adicionar campo para colocar o CRLV". No formulário "Dados do bem da
permuta" (tipo Veículo) há o botão **CRLV (foto ou PDF)** — no celular abre a câmera ou a galeria. A IA lê o CRLV
(impresso ou CRLV-e) e a tela preenche **só os campos vazios**: o que a pessoa já digitou nunca é trocado; se o CRLV
disser diferente, a mensagem avisa ("O CRLV diz diferente em: placa — não troquei…"). Os campos vindos do CRLV ficam
com fundo amarelo claro e o título "do CRLV — confira" (o rótulo fica numa linha só, para a grade não desalinhar).
CPF/CNPJ do proprietário entra formatado (000.000.000-00 ou 00.000.000/0000-00). **Situação** (regra do dono, 03/11): se
OBSERVAÇÕES DO VEÍCULO for só "SEM RESERVA DE DOMINIO" (sem olhar acento, caixa e espaço), marca Quitado; qualquer outra
coisa (alienação fiduciária, restrição, gravame, credor) não mexe — a pessoa escolhe; alienado, credor e saldo nunca vêm
do CRLV. RENAVAM, CPF/CNPJ, placa, chassi e anos são texto do começo ao fim (zero à esquerda não se perde; se a IA
devolver número, o zero só volta quando o dígito verificador confere). Nada é gravado no fluxo pela leitura: a pessoa confere, "Confirmar dados do bem" e salva como sempre.

- **Servidor:** ação nova `lerCrlv` (`FluxoVenda.gs`; `pageId`, `linha`, `arquivo` {nome, mime, base64}). Mesmos limites
  do upload do dossiê (JPG/PNG/WEBP até 5 MB, PDF até 10 MB; a tela converte foto em JPG de até 1600 px), mesmas travas do
  Salvar fluxo (venda lançada no Mais Controle, envelope aberto, contrato assinado → `FLUXO_*`), login TESTES recusado.
  **Uma** chamada à IA por clique, pelo provedor de `PROVEDOR_IA` (esquema `crlv` em `OpenAILeitor.js`/`ClaudeLeitor.js`).
  Valor lido que não passa na conferência (placa, RENAVAM, chassi, CPF/CNPJ, ano) volta vazio para a pessoa digitar.
  Log só com o começo do id da página e o resultado (nada de placa, RENAVAM, nome ou CPF). O histórico do contrato ganha
  "guardou o CRLV da permuta (linha N)".
- **Onde o arquivo fica:** na linha da BANCO DE DADOS VENDAS CONDOMÍNIO, coluna de arquivos `PERMUTA - CRLV`, com o nome
  "CRLV permuta linha N.jpg/pdf" (acrescenta, não apaga um CRLV anterior). **Sem a coluna o portal lê e preenche do mesmo
  jeito** e avisa "O arquivo não foi guardado: a venda ainda não tem a coluna PERMUTA - CRLV". Nenhuma coluna existente
  serve: as de documentos do comprador (DOC. PROPONENTE, CERTIDÕES…) são lidas pela conferência dos documentos.
- **Contagem de UrlFetch:** o PORTAL-VENDA não tem contador de cota de UrlFetch; cada clique faz 1 chamada à IA + 5 ao
  Notion (ler a linha; criar o upload, enviar, reler e gravar a coluna) + 2 do histórico do contrato.

### O que o dono faz (teste primeiro, depois produção)

1. No Notion, na base **BANCO DE DADOS VENDAS CONDOMÍNIO**, criar a coluna `PERMUTA - CRLV` do tipo **Arquivos e
   mídia** (files). Nome exato (maiúsculas, espaço-hífen-espaço). Opcional: sem ela só não guarda o arquivo.
2. No projeto PORTAL-VENDA, colar de novo `FluxoLivre.gs` (de `venda/FluxoLivre.js`), `FluxoVenda.gs`, `PortalVenda.gs`,
   `OpenAILeitor.gs`, `ClaudeLeitor.gs` e `LogContratoVenda.gs` (de `venda/LogContratoVenda.js`) e **Implantar › Gerenciar
   implantações › Editar › Nova versão** (o `ping` responde `venda-v18`).
3. Nenhuma Propriedade nova: usa `PROVEDOR_IA` e a chave que já estão lá.
4. O site sobe com o merge (FluxoLivre v11, venda-dossie v60, cache v263).

## Permuta conta no sinal (03/11/2026)

Regra do dono: "nesse caso o carro entra como sinal/entrada". No Alterar fluxo de venda com pré-reserva, o mínimo do
sinal da proposta passa a contar sinal + pré-reserva + **permuta** (`FluxoLivre.validar`). A mensagem virou "O sinal (com
a pré-reserva e a permuta) não pode ficar abaixo do da proposta: R$ X". Prazos e número de parcelas do sinal continuam
valendo só para as linhas de sinal; a permuta continua no inciso VI do contrato. Nada a configurar (FluxoLivre v11).

## Contrato enviado: só leitura até cancelar o envelope (03/11/2026)

Pedido do dono: "depois de enviado, trava toda essa parte de contrato igual quando assinado, deixando mexer só se
cancelar o envelope". E o incidente do dia: uma venda foi enviada com a tela dizendo "Fluxo alterado depois do
contrato: gere o contrato de novo".

- **Trava no servidor** (`assTravaAssinado_`, AssinaturaVenda.gs — um lugar só, vale para tela antiga aberta): com o
  envelope do CONTRATO aberto (`RASCUNHO`, `ENVIADO`, situação vazia com envelope, ou envio pendente
  `ASSINATURA_PENDENTE_<página>`), estas ações respondem `{ erro: "ENVELOPE_ABERTO", mensagem: "O contrato já foi enviado
  para assinatura. Para mudar, cancele o envelope primeiro." }` sem gravar nada: `gerarPreContrato`,
  `aprovarPreContrato`, `gerarContrato`, `escolherTestemunhas`, `salvarCamposContrato`, `escolherContaRecebimento`,
  `salvarCondicoesEspeciais`, `redigirCondicoesEspeciais`, `salvarFiadores`, `conjugeEhFiador2`, `salvarFluxo`,
  `lerCrlv` e `corrigirConferencia` (Corrigir aqui da conferência, que grava dado do comprador que vai no contrato).
  Seguem liberados: `assinaturaEstado` (Atualizar situação), `assinaturaReenviar`, `assinaturaCancelar`,
  `assinaturaPrevia`, `assinaturaPdf`, `contratoEstado`, `fluxoEditar` (Ver fluxo), visualizar contrato/termos/
  pré-contrato, `documentosAssinados`. Cancelado, recusado ou expirado destrava tudo.
- **Termo de pré-reserva:** com o envelope do TERMO aberto, `gerarTermoPreReserva` e `salvarContaPreReserva` respondem
  `ENVELOPE_ABERTO` ("O termo já foi enviado para assinatura. Para mudar, cancele o envelope do termo primeiro.");
  `salvarConjugePreReserva` mantém a mensagem de antes ("…Para mudar quem assina…"). O envelope de um não trava o outro.
  O pagamento da pré-reserva (`salvarPagamentoPreReserva`) continua aberto, como no ASSINADO.
- **Contrato desatualizado:** `assinaturaEnviar` (contrato) recusa `{ erro: "CONTRATO_DESATUALIZADO", mensagem: "O fluxo
  ou as condições especiais mudaram depois do contrato. Gere o contrato de novo antes de enviar." }` quando a hora da
  última gravação do fluxo (`FLUXO_HIST_<página>`, inclusive "voltar ao fluxo da proposta") ou das condições especiais
  (`CONDESP_<página>`) é DEPOIS da hora em que o contrato final saiu (`PRECONTRATO_<página>.conferidoEm`, o "Conferi").
  Com gravação e sem essa hora (contrato antigo ou pré-contrato novo não conferido), também recusa. O `contratoEstado`
  manda `envioDesatualizado` (true/false) e a tela trava o "Enviar para assinatura" com o mesmo texto. Saída: Gerar de
  novo → conferir → enviar.
- **Tela:** com o envelope do contrato aberto, a aba Contrato mostra a faixa "Contrato enviado para assinatura — só
  leitura. Para mudar algo, cancele o envelope.", Visualizar (contrato e termos de confissão), Ver fluxo e, em texto,
  conta, testemunhas, condições especiais e fiadores; some Gerar de novo, Alterar fluxo, Redigir com IA, Salvar… e as
  listas. O bloco da Clicksign fica igual (situação, signatários, Atualizar, Reenviar, Cancelar envelope, Prévia).
  Ao enviar ou cancelar, a aba troca na hora.
- **Implantar:** no projeto PORTAL-VENDA, colar `AssinaturaVenda.gs`, `GerarContrato.gs` e `PortalVenda.gs`
  (`venda-v19`) e publicar a MESMA implantação (Gerenciar implantações → editar → Nova versão). O site vai com
  `venda-dossie.js?v=61`, `venda/assinatura-ui.js?v=24` e o cache `portal-morais-v264`. Nada a configurar.
- **Conferir:** abrir uma venda de teste com envelope ENVIADO → aba Contrato só leitura; Cancelar envelope → volta a
  editar. Alterar o fluxo depois do contrato final → "Enviar para assinatura" desabilitado com o aviso.

## Contrato e ZIP dos assinados no Mais Controle (03/11/2026)

Dois pedidos do dono. (1) A venda da unidade 31 foi criada no Mais Controle antes de o PDF assinado chegar no
Notion ("Contrato: não anexado (coluna CONTRATO ASSINADO vazia)") e nada tentava de novo. (2) Um ZIP com TODOS os
documentos assinados da venda em Obras > Orçamento > "CONDOMÍNIO RESERVA DOS IPÊS" > Arquivos > pasta "Contratos Venda".

- **Quando todos assinam** (`assinaturaEstado_` → `mcAnexosPosAssinatura_`, `AnexosMC.gs`; vale para o botão
  Atualizar situação e para a vigia): se o contrato acabou de entrar e a venda JÁ tem `MC - VENDA ID`, pede o anexo
  (`TIPO = mc-anexos` na fila). Se a linha tem a coluna `CONTRATOS ASSINADOS (ZIP)` vazia, só marca a Propriedade
  `MC_ZIP_PENDENTE_<página>` — nada é baixado no Atualizar. A **vigia** (gatilho de 30 min, 7h–21h) monta o ZIP:
  baixa da Clicksign todos os documentos do envelope (contrato, termos, memorial, projeto), monta
  `Un NN - COMPRADOR 1 e COMPRADOR 2.zip` (`Utilities.zip`), guarda na coluna (envio simples, teto de 20 MB) e pede o
  envio. No máximo 1 tentativa por hora, prazo de 4 min por rodada, desiste em 24 h. Acima de 20 MB não monta: a
  situação diz "ZIP grande … envie à mão" e ninguém tenta de novo sozinho. Nunca lança venda; erro vira linha da situação.
- **Botões** no bloco Mais Controle (ação `mcAnexar`): "Anexar contrato no Mais Controle" quando a situação diz
  `Contrato: não anexado` ou `NÃO pedido` (resolve a unidade 31 e as outras); "Enviar ZIP ao Mais Controle" quando diz
  `Contratos (ZIP): não enviado/não gerado/não guardado` ou `NÃO pedido` — com a coluna vazia, monta o ZIP na hora.
- **Arquivo pela metade:** se o S3 ou a confirmação falham, o robô apaga o registro do arquivo
  (`DELETE /file/delete-batch?fileIds=`); se nem isso der, a situação manda apagar à mão antes de pedir de novo.
- **Robô** (`venda/mc/anexos.py`, só no servidor, só pelo Chrome do porteiro): anexa o contrato no recebimento (mesmo
  nome do lançamento) e sobe o ZIP para a pasta "Contratos Venda" do Orçamento da obra do condomínio. Arquivo com o
  mesmo nome já na pasta = não sobe de novo. A pasta NÃO é criada pelo robô. Escreve só as linhas `Contrato: …` e
  `Contratos (ZIP): …` de MC - SITUAÇÃO. Rotas e prova do site: `venda/mc/ANEXOS-ERP.md`.

### O que o CTO faz (teste primeiro, depois produção)

1. **Notion:** na BANCO DE DADOS VENDAS CONDOMÍNIO criar a coluna `CONTRATOS ASSINADOS (ZIP)` (Arquivos e mídia).
   Sem ela, só o anexo do contrato funciona.
2. **Mais Controle:** conferir que existe a pasta `Contratos Venda` em Obras > Orçamento > CONDOMÍNIO RESERVA DOS IPÊS
   > Arquivos (criar à mão se não houver).
3. **PORTAL-VENDA:** colar `AnexosMC.gs` (arquivo NOVO), `AssinaturaVenda.gs`, `AssinaturaVigia.gs`, `PortalVenda.gs`
   (`venda-v20`) e `CondominioVenda.js` (a vigia `instalarVigiaAssinaturas` tem de estar instalada para o ZIP sair sozinho); publicar a MESMA implantação (nova versão). Precisa de `DB_FILA_ROBO` preenchida (sem a fila,
   a situação diz "NÃO pedido ao robô" — este robô não roda pelo GitHub). Site: `venda-dossie.js?v=63`, cache
   `portal-morais-v267`.
4. **Servidor:** atualizar o clone do portal (git pull) — `servidor/robo_fila.py` passa a aceitar `mc-anexos`. Gravar
   segue as mesmas chaves do lançamento (pedido com aplicar + fila `pode_gravar` + `_central\VENDA_APLICAR.txt`).
   A obra do Orçamento é sempre a do ENDEREÇO da venda (`CONDOMÍNIO …`, a mesma do lançamento) — se o nome da obra no
   ERP for outro, o ZIP volta com "obra não encontrada". Opcional nas `vars` da fila em `robos-portal.json`:
   `MC_PASTA_CONTRATOS_VENDA` (outro nome de pasta).
5. **Conferir:** unidade 31 → bloco Mais Controle → "Anexar contrato no Mais Controle" → em 1 a 3 minutos Atualizar:
   `Contrato: anexado no recebimento` e o PDF na aba Arquivos da venda no ERP.
## Vigia de assinaturas a cada 15 min e pré-reserva dispensada (03/11/2026)

Pedido do dono. O webhook da Clicksign foi descartado: o `/exec` do Apps Script responde **302** e a Clicksign não segue
redirecionamento (conta como falha e pode desligar o webhook). Tudo passa pela vigia (`AssinaturaVigia.gs`).

- **Vigia a cada 15 minutos** (antes 30), das 7h às 21h, nos contratos **e nos termos de pré-reserva** ainda `ENVIADO`.
- **Volta curta com os eventos:** de cada envelope aberto, o GET do envelope e o dos eventos de cada documento (ids
  guardados com a marca em `VIGIA_STATUS_<envelope>`). Recusa e assinatura nova não mudam o status do envelope
  (continua `running`), por isso só o status não bastava. Nada mudou = para aí; mudou = o caminho completo de sempre.
- **Progresso:** `ASSINATURA - PROGRESSO` e `PRÉ-RESERVA - PROGRESSO` (Texto) recebem "3 de 5". Opcionais: sem a
  coluna, nada quebra. A planilha mostra "Assinaturas · assinando · 3 de 5".
- **Recusa, cancelamento, expiração:** a etapa da linha fica vermelha ("recusado", "cancelado", "expirado") e a vigia
  manda **um** e-mail para `ASSINATURA_AVISO_EMAILS` (vírgula ou ponto e vírgula). O botão Atualizar situação não manda
  e-mail (quem clicou já viu). Sem a Propriedade: só o log.
- **Pré-reserva dispensada:** contrato gerado (PDF em `CONTRATO GERADO` ou envelope do contrato) e termo nunca enviado
  (situação vazia, rascunho, cancelado, recusado ou expirado) = `gerarTermoPreReserva`, `salvarContaPreReserva`,
  `salvarConjugePreReserva` e `assinaturaEnviar` do termo respondem `PRE_RESERVA_DISPENSADA` ("O contrato desta unidade
  foi gerado sem a pré-reserva: a pré-reserva foi dispensada."). Termo `ENVIADO` ou `ASSINADO` continua valendo. O
  pagamento da pré-reserva segue aberto. Nada é gravado: é calculado das colunas, então volta sozinho se o contrato sumir.
  No card: "Dispensada — o contrato desta unidade foi gerado direto, sem a pré-reserva."; na planilha: "Pré-reserva ·
  dispensada".
- **Implantar (teste primeiro):** no PORTAL-VENDA colar `AssinaturaVigia.gs`, `AssinaturaVenda.gs`, `PreReservaVenda.gs`
  (de `PreReservaVenda.js`) e `PortalVenda.gs` (`venda-v21`), publicar a MESMA implantação e rodar **uma vez**
  `instalarVigiaAssinaturas` no editor (troca o gatilho para 15 min). Se o MailApp ainda não foi autorizado no projeto,
  o editor pede a permissão nessa hora. O site vai com `venda-dossie.js?v=64`, `venda/assinatura-ui.js?v=26` e o cache
  `portal-morais-v269`.
- **Configurar:** os endereços vão no arquivo `AvisosConfig.gs`, que existe SÓ no Apps Script (fora deste repositório público):
  `var ASSINATURA_AVISO_EMAILS_PADRAO = "a@empresa, b@empresa";`. A Propriedade `ASSINATURA_AVISO_EMAILS`, se existir, vence. No Notion (base do condomínio) as colunas de Texto
  `ASSINATURA - PROGRESSO` e `PRÉ-RESERVA - PROGRESSO`.
- **Conferir:** venda de teste com envelope ENVIADO na sandbox → assinar com um signatário → em até 15 min a planilha
  mostra "1 de N"; recusar com outro → linha vermelha "recusado" e o e-mail chega; unidade com contrato gerado e sem
  termo → aba Pré-reserva mostra "Dispensada" e o Gerar termo some.

## Alterar fluxo guiado pelo simulador (04/11/2026)

Pedido do dono: "os fluxos que nós fazemos à mão devem seguir o princípio do simulador — tirei das primeiras parcelas
pré-chaves, sobe automaticamente o valor do primeiro balão, ou pelo menos um campo de sugestão". Decisão: ajuste
automático com cadeado.

- **Na tela:** mexer no valor ou na quantidade de uma pré-chaves, balão ou pós-chaves trava a linha (🔒). Uns 400 ms
  depois da última tecla, as linhas soltas (🔓) dessas três espécies são refeitas para a Diferença ficar em R$ 0,00 — as
  que mudaram piscam e ganham "ajustado pelo simulador". O cadeado de cada linha trava/solta à mão. Sinal, entrada à
  vista, permuta, pré-reserva, financiamento, FGTS e subsídio nunca mudam. Quando as travas não deixam fechar, cada linha
  mostra "sugestão: R$ X" e o placar oferece **Aplicar sugestão** (a conta sem as travas; os cadeados abrem).
  Recomeçar do fluxo da proposta e o prazo 24x/36x/48x limpam os cadeados; Distribuir e ↻ continuam como eram.
- **A conta** (`FluxoLivre.guiar`): a diferença vai proporcional à régua do simulador — 1ª pré-chaves (por data) 860 por
  parcela, as outras 330; 1º balão 10.000, os outros 7.000; pós-chaves 788,33 por parcela, nunca acima do teto (o da
  proposta, se maior). Nenhuma linha abaixo de R$ 1,00 por parcela (o que não cabe vai para as outras). Quantidade e
  datas ficam; os centavos fecham no último balão solto.
- **Cadeados são só da tela** (não são gravados). Validações e servidor não mudaram.
- **Implantar:** sobe com o site (FluxoLivre v13, venda-dossie v70, cache v289). No Apps Script nada é obrigatório: o
  servidor não usa `guiar`; colar `FluxoLivre.gs` de novo só para manter a cópia igual.

## Financiamento menor que a carta no Alterar fluxo (05/11/2026)

Pedido do dono: "alguns preferem reduzir o valor a financiar (nunca pode ser maior que o valor da carta de aprovação)".

- **Na tela:** a linha Financiamento ganha o campo de valor (sem quantidade, data, ↻ nem ✕) e a nota "até R$ X (carta de
  aprovação)". X = o financiamento da proposta (VALOR DO CRÉDITO). Baixar o valor refaz as pré-chaves, balões e
  pós-chaves soltos pela régua do simulador (o financiamento não trava nem é mexido pelo simulador). FGTS, subsídio e
  pré-reserva continuam fixos.
- **Regra (`FluxoLivre.validar`, a mesma na tela e no servidor):** financiamento > 0 e até o da proposta, na mesma
  quantidade de linhas; acima = "O financiamento não pode passar do valor aprovado na carta: R$ X". A coluna VALOR DO
  CRÉDITO não é regravada (continua sendo a carta).
- **Quem lê o financiamento do fluxo alterado:** contrato (já lia a linha `fin`), robô do Mais Controle
  (`venda/mc/condominio.py`: parcelas já saíam das linhas; agora o dado `financiado` também), cartão (quadro do pro
  soluto e "como se chega", com a carta ao lado quando reduzido), Gerar venda (`CondominioVenda.mapear` copia o VALOR
  FINANCIADO da linha).
- **Implantar (teste primeiro):** no PORTAL-VENDA colar `FluxoLivre.gs` (de `venda/FluxoLivre.js`), `CondominioVenda.gs`
  (de `venda/CondominioVenda.js`) e `PortalVenda.gs` (`venda-v24`) e publicar a MESMA implantação — sem o FluxoLivre novo
  o servidor recusa o fluxo com financiamento reduzido. Robô: `git pull` no servidor (`venda/mc/condominio.py`). Site:
  FluxoLivre v14, venda-dossie v71, cache v290.

## Casa de rua: contrato assinado vai ao Orçamento e a venda é lançada sozinha (05/11/2026)

Pedido do dono: (a) "toda vez que o contrato for finalizado (assinado por todos) ele tem que ir pro orçamento (dentro
do Mais Controle)"; (b) "o contrato assinado por todos tem que ter a venda criada automaticamente no Mais Controle,
sem ninguém clicar em Ver prévia e Lançar".

- **Vigia** (`AssinaturaVigia.gs`): além do condomínio, relê os contratos ENVIADO da base VENDAS (Propriedade
  `DB_VENDAS`). Quando o PDF assinado entra na casa (pela vigia ou pelo Atualizar situação), `assPosAssinatura_` roda
  também para a casa de rua.
- **Orçamento** (`AnexosMC.gs` + `venda/mc/anexos.py`): na hora em que o PDF entra sai um pedido `mc-anexos` (sempre,
  com ou sem venda). O robô sobe o PDF do CONTRATO ASSINADO para Obras > Orçamento > Arquivos > **Contratos Venda** da
  obra cujo nome é o ENDEREÇO da casa (a mesma regra do lançamento), com o nome do recebimento
  `CONTRATO <ENDEREÇO> CASA 0N - NOME.pdf`; com venda lançada, também anexa no recebimento. Linhas da situação:
  `Contrato no Orçamento: …` e `Contrato: …`. A pasta não é criada pelo robô: sem ela, a linha diz para criar e usar o
  botão Anexar contrato no Mais Controle (que, na casa de rua, funciona sem venda lançada). Se a base VENDAS ganhar a
  coluna `CONTRATOS ASSINADOS (ZIP)`, o ZIP de todos os assinados vai junto, com o nome
  `CONTRATOS <ENDEREÇO> CASA 0N - COMPRADOR 1 e COMPRADOR 2.zip` (no condomínio continua "Un NN - NOME e NOME.zip").
- **Lançamento sem clique** (`MaisControleVenda.gs`, só com `MC_LANCAR_AO_ASSINAR` = SIM): o PDF entrou → pede a
  PRÉVIA pela fila (o mesmo `mcLancar_` do botão) e guarda `MC_AUTO_<página>`. A cada volta da vigia: PRÉVIA OK →
  pede o LANÇAMENTO (com o carimbo da prévia, que o robô confere); MC - VENDA ID preenchido → acabou (pede o
  `mc-anexos` de novo, sem repetir arquivo); RECUSADA/ERRO/JÁ EXISTE/BLOQUEADO → **para**: linha
  `Lançamento automático: parou …` na situação e um e-mail para `ASSINATURA_AVISO_EMAILS` — nunca tenta de novo
  sozinho; 24 h sem terminar → para igual. Venda já lançada nunca é relançada. O condomínio não mudou (continua
  esperando a prévia do botão).
- **Travas de gravar:** as mesmas do botão — o robô só grava com aplicar + `"pode_gravar": true` da fila +
  `_central\VENDA_APLICAR.txt`. A fila "teste" ganhou uma terceira chave, separada: `_central\TESTE_PODE_GRAVAR.txt`
  (ver SERVIDOR-ROBOS.md). Sem ela, a fila de teste continua só fazendo prévia (o lançamento volta BLOQUEADO e o
  automático para com aviso).
- **Implantar (teste primeiro):** no PORTAL-VENDA de teste colar `AssinaturaVigia.gs`, `AssinaturaVenda.gs`,
  `MaisControleVenda.gs` e `AnexosMC.gs`; Propriedades `DB_VENDAS`, `DB_FILA_ROBO` (fila de teste),
  `MC_LANCAR_AO_ASSINAR` = SIM e `ASSINATURA_AVISO_EMAILS`; o gatilho da vigia já instalado (`instalarVigiaAssinaturas`).
  Robô: `git pull` no servidor (`venda/mc/anexos.py`, `servidor/robo_fila.py`). Este pedido não mexeu em versões
  (`VERSAO_VENDA`): quem integra sobe a versão.

## Comissão do corretor (24/11/2026)

Bloco **Comissão do corretor** na tela da venda do **condomínio**: o portal pede pela fila do servidor (`mc-venda`,
ação `comissao`) e o robô `venda/mc/comissao.py` lança no Mais Controle **um** título A PAGAR (à vista ou
Parcelado) para o corretor ou a imobiliária dele, categoria "Comissão Venda de Casa", forma Pix, com o recibo de
cada parcela anexado. Antes, sempre, uma **prévia** com carimbo `[#…]`; o lançamento só grava o que a prévia mostrou.

- **Coluna nova** (texto) `MC - COMISSÃO` na **BANCO DE DADOS VENDAS CONDOMÍNIO**, de **teste e de produção**.
  É a memória do que já foi lançado: as linhas `LANÇADA | …`, `INCERTO | …` e `INCERTO CONFERIDO | …` **nunca se
  apagam** (nem à mão). O saldo da comissão = COMISSÃO − soma das `LANÇADA`.
- **Contra lançar em dobro:** o robô anota `INCERTO | …` na coluna **antes** do POST (sem conseguir anotar, não
  lança) e troca por `LANÇADA | título <id> | … | recibos: pendentes` logo que o ERP devolve o id. Toda execução
  lê no Mais Controle os títulos `COMISSÃO CORRETOR UNIDADE NN` **da obra da venda** (de 30 dias antes da DATA DE
  ASSINATURA DO CONTRATO até hoje + 400 dias); título que a coluna não conhece (lançado à mão, anotação perdida)
  entra como `LANÇADA | … | encontrado no ERP` e desconta do saldo. A prévia mostra a linha "Já lançado no Mais
  Controle: …".
- **Incerto aberto exige prévia nova:** se a coluna tinha um `INCERTO | …` aberto quando o pedido de lançar chegou,
  o robô o confere no Mais Controle (vira `LANÇADA` ou `INCERTO CONFERIDO`), grava a coluna e **recusa** com o código
  `INCERTO_RESOLVIDO_PECA_PREVIA` — nenhum título é criado nessa execução; peça uma prévia nova e lance de novo.
  A lista de títulos do Mais Controle é lida página a página enquanto o ERP avisa `hasNextPage`; com o teto de
  páginas estourado a execução é recusada (nunca decide com leitura incompleta).
- **Variáveis que o robô lê** (na fila do servidor, `_central\robos-portal.json`, bloco `vars` de cada fila; nada
  disso no repositório): `DB_VENDAS_COND` (id da VENDAS CONDOMÍNIO daquela fila; sem ela o robô recusa),
  `DB_CORRETORES` (CORRETORES – CONTRATO, de onde vem a CHAVE PIX quando o cadastro do ERP não tem) e o
  `NOTION_TOKEN` da fila.
- **Travas de gravar:** as mesmas do lançamento da venda — o pedido com aplicar (só ADM/MASTER no portal) +
  `"pode_gravar": true` na fila + o arquivo `_central\VENDA_APLICAR.txt` (só o dono cria). Sem as três, sai a prévia
  com `BLOQUEADO: gravar está desligado neste ambiente`.
- **Chave Pix:** o tipo escrito no cadastro (CPF, CNPJ, CELULAR/TELEFONE, E-MAIL, ALEATÓRIA/EVP) manda. Chave de 14
  dígitos sem tipo escrito e que não fecha como CNPJ é recusada (`PIX_DUVIDOSO`): conferir o cadastro. Chave CPF/CNPJ
  diferente do documento do favorecido só gera um `ATENÇÃO` na prévia.
- **Implantar (teste primeiro):**
  - Apps Script (PORTAL-VENDA de teste, depois o de produção): `venda/ComissaoMC.gs` (novo),
    `venda/PortalVenda.gs` (ações `mcComissao` e `mcComissaoEstado`) e `venda/LogContratoVenda.js` (linha do log).
  - Site: `venda-dossie.js` (bloco da tela).
  - Servidor: `git pull` (`venda/mc/comissao.py`, `venda/mc/erp.py`, `servidor/robo_fila.py`) e conferir as
    variáveis acima em `robos-portal.json`.
  - 1º teste ao vivo: uma prévia numa venda de teste; conferir na coluna o favorecido, o Pix, as parcelas e o "Já
    lançado"; só depois o lançamento, e conferir o título e os recibos no Mais Controle.

## Corretor: coluna APELIDO e "Subir CRECI do corretor" (27/11/2026)

Duas colunas novas na base **CORRETORES – CONTRATO** (Notion; a do teste primeiro, depois a de produção). Sem elas
nada quebra: o portal se comporta como antes e avisa o que falta.

| Coluna | Tipo | Para quê |
|---|---|---|
| `APELIDO` | texto (`rich_text`) | os nomes **como aparecem na VENDAS** (coluna CORRETOR ou IMOBILIÁRIA), separados por vírgula ou `;` (ex.: `IVAN; IVAN NETO`). O título da linha passa a ser o nome completo / razão social que vai no contrato. |
| `CRECI - DOCUMENTO` | arquivos (`files`) | guarda o documento do CRECI subido pelo botão (os anexos antigos ficam; cada subida acrescenta). |

- **Como a linha é achada** (corretor, imobiliária, "AMBOS" e comissão): 1º o **título igual** (como sempre); sem ele, a
  linha cujo `APELIDO` tem o nome (item por item, sem acento e sem diferença de caixa). Apelido em 2 linhas = "cadastro
  duplicado", igual a título repetido. Para a imobiliária o apelido vale antes da regra "único título que começa pelo
  nome".
- **Botão "Subir CRECI do corretor"** (bloco do corretor da aba Contrato da casa de rua; ação `lerCreciCorretor`, mesmas
  permissões do `salvarCamposContrato`, travada com o contrato enviado): a IA configurada (`PROVEDOR_IA`) lê a foto/PDF;
  CPF/CNPJ com dígito verificador e CRECI só com dígitos/pontos/hífen/letra são conferidos por regra antes de entrar
  (o que não passa é descartado e avisado). Só campo **vazio** é preenchido (`CRECI`, `CPF/CNPJ`); campo preenchido e
  diferente aparece como "diverge" e **nunca** é trocado. Sem linha do corretor, cria uma (título = nome lido, `APELIDO` =
  o nome da venda); se o nome lido já é o título de uma linha, usa essa e acrescenta o apelido. O log tem só colunas e tokens.
- **Implantar:** Apps Script (PORTAL-VENDA de teste, depois o de produção): `GerarContrato.gs`, `PortalVenda.gs`
  (venda-v34), `AssinaturaVenda.gs`, `ContratoVenda.gs` (de `ContratoVenda.js`), `ClaudeLeitor.gs` e `OpenAILeitor.gs` (de
  `ClaudeLeitor.js`/`OpenAILeitor.js`, esquema novo `creci`) e `LogContratoVenda.gs` (de `LogContratoVenda.js`). Site:
  `venda-dossie.js` (v105) e `sw.js` (cache v441).
- **1º teste ao vivo (teste):** preencher o `APELIDO` de uma linha, abrir uma venda com esse CORRETOR e conferir o nome
  completo no pré-contrato; subir um CRECI de exemplo numa linha com CRECI e CPF/CNPJ vazios e conferir o preenchimento, o
  arquivo em `CRECI - DOCUMENTO` e (subindo outro depois) a mensagem "diverge".

## Casa de rua: pré-contrato não trava por conta/corretor; documento do corretor PF ou PJ (03/12/2026, venda-v62)

- Faltas de `Corretor:`, `Conta de recebimento:` e banco/agência/conta do vendedor não seguram o PRÉ-contrato: saem `____` em vermelho e voltam em `pendentes`. O contrato FINAL continua exigindo tudo. Condomínio não muda.
- "Subir documento do corretor" aceita CRECI, cartão CNPJ, contrato social e CNH/RG; só preenche campo vazio. Documento de outro nome só grava depois de confirmar. O e-mail lido é apenas sugerido na caixa.
- Recolar/enviar: ContratoVenda, GerarContrato, PortalVenda, AssinaturaVenda, LogContratoVenda, ClaudeLeitor e OpenAILeitor. Nenhuma Propriedade nova.
