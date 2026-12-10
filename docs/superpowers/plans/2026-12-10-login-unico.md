# Login único do portal novo — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** construir e testar, desligado, o caminho "e-mail + senha + código (Cognito) → portal já logado" no endereço novo, sem mudar o endereço antigo.

**Architecture:** o Cloudflare Access usa o Cognito como provedor. O Worker do portal confere o crachá do Access e pede ao Apps Script (PORTAL-LEITURA) um `morais_sessao` para o e-mail, com pedido assinado por `PONTE_SEGREDO`. O `login.html` chama a ponte só no host novo, e a ponte só responde com o interruptor ligado.

**Tech Stack:** Cloudflare Workers (ESM, WebCrypto), Google Apps Script (V8, testado no Node `vm`), HTML/JS puro, Python 3.12 + boto3 (CloudShell), CloudFormation, pytest, `node --test`, Playwright (Chromium).

**Spec:** `docs/superpowers/specs/2026-12-10-login-unico-design.md`

## Global Constraints
- Nada de push, PR, deploy, `clasp push`, nova versão no Apps Script nem clique no painel da AWS/Cloudflare. Tudo fica em branch local.
- Branches: `portal/login-unico` (PORTAL-MORAIS, worktree `_worktrees/nuvem/_wt-login-unico`, base `nuvem/cloudflare-1012` 2b6b6be) e `nuvem/login-unico` (kit-nuvem, worktree `_worktrees/nuvem/_wt-login-unico-kit`, base master 5f231ae).
- Proibido mexer nas branches `nuvem/cloudflare-1012`, `portal/logins-email`, `seguranca/ras-sessao` e `portal/sw-conserto`.
- Segredo nunca em código, teste, log nem evidência. Os testes usam valores gerados na hora. Teste de "não vaza" compara só booleano ou contagem (obs. 0160).
- Interruptor `PONTE_LIGADA` nasce `"nao"` (obs. 0159).
- Valores fixos:
  - host novo `portal.moraisengenhariaeconstrucao.com`;
  - equipe `broad-butterfly-d124`;
  - URL do Apps Script = a do `login.html:107` (medido em 10/12: responde `papel: LEITURA`, `r54`);
  - Propriedade e segredo: `PONTE_SEGREDO`;
  - ação: `sessaoPorEmail`;
  - janela de validade do pedido: 60 000 ms;
  - trava "só aniversário": `sha256$SEM-ACESSO-SO-ANIVERSARIO$0`.
- Ferramentas de teste fora do repositório: `C:/Users/MORAIS~1/AppData/Local/Temp/vl` (boto3 1.44.22, cfn-lint 1.62.0, pytest).

## Modelo por tarefa
| Tarefa | Implementador | Revisor | Motivo |
|---|---|---|---|
| 1 Worker | esta sessão | revisão final (mais capaz) | segurança: verificação de assinatura |
| 2 Apps Script | esta sessão | revisão final | emite sessão: segurança |
| 3 Tela | esta sessão | revisão final | comportamento de entrada |
| 4 Cognito | esta sessão | revisão final | serviço irreversível (pool) |
| 5 Comando ADM | esta sessão | revisão final | escreve em sistema externo |
| 6 Roteiro | esta sessão | revisão final | ordem da noite |

## Review Focus
1. **Crachá de outra aplicação do Access, ou crachá vencido** → recusar (`aud` e `exp`). Teste na Tarefa 1.
2. **Pedido ao Apps Script reaproveitado depois de 60 s, ou com e-mail trocado** → `NAO_AUTORIZADO`. Teste na Tarefa 2.
3. **E-mail com maiúscula ou espaço no LOGINS, ou coluna E-MAIL criada como texto** → acha do mesmo jeito. Teste na Tarefa 2.
4. **Laço infinito login.html ↔ index.html quando a ponte devolve token que o Apps Script recusa** → no máximo uma tentativa automática por aba. Teste na Tarefa 3.
5. **Pool órfão com o mesmo nome** → o comando acha o pool pela saída da pilha, nunca pelo nome. Teste na Tarefa 5.

---

### Tarefa 1: ponte no Worker

**Files:**
- Create: `nuvem/src/ponte.js`, `nuvem/ponte.test.mjs`, `tests/test_ponte_worker.py` (roda o `node --test` dentro do pytest; pula sem Node)
- Modify: `nuvem/src/index.js` (manda `/PORTAL-MORAIS/_ponte/*` para a ponte antes do resto), `nuvem/wrangler.jsonc` (`vars`)

**Interfaces:**
- Produces:
  - `export async function ponte(req, env, agora = Date.now()) : Promise<Response|null>`. Devolve `null` quando o caminho não é `/PORTAL-MORAIS/_ponte/…`.
  - `GET /PORTAL-MORAIS/_ponte/estado` → `{ligada: boolean}`. Sempre responde 200, com `no-store`. Não exige crachá: só revela o interruptor.
  - `POST /PORTAL-MORAIS/_ponte/sessao` → o JSON do Apps Script, ou `{ok:false, erro}`.
  - Contrato com o Apps Script: corpo `{action:"sessaoPorEmail", email, ts, assinatura}`, com `assinatura = base64url(HMAC-SHA256(PONTE_SEGREDO, "sessaoPorEmail|"+email+"|"+ts))`, sem `=`.
- Consumes: `env.PONTE_LIGADA`, `env.ACCESS_EQUIPE`, `env.ACCESS_AUD`, `env.APPS_SCRIPT_URL`, `env.PONTE_SEGREDO`, `env.fetch?` (opcional; os testes injetam, a produção usa `fetch` global).

- [ ] **Step 1: testes que falham** (`nuvem/ponte.test.mjs`). As chaves RSA são geradas na hora com `crypto.subtle`. A resposta de chaves imita a medida: `{keys:[{kid,kty:"RSA",alg:"RS256",use:"sig",e,n}], public_cert, public_certs}`. O dublê do Apps Script imita o medido: um POST recebe 302 com `Location` para `script.googleusercontent.com/macros/echo?...`, e o GET nesse endereço devolve o JSON. O dublê guarda método, URL e corpo de cada chamada e estoura numa chamada que não estava prevista.
  - `desligada: sessao responde 404 e estado {ligada:false}, sem chamar rede` (contagem de chamadas = 0)
  - `ligada: crachá válido → 1 POST ao Apps Script com corpo assinado e 1 GET no Location; devolve {ok,token,sessao} com Cache-Control no-store`. O teste confere o corpo recebido: `action === "sessaoPorEmail"`, `email` é o do crachá, `ts === agora` e a assinatura recalculada no teste é igual.
  - `recusa sem crachá / assinatura de outra chave / aud de outra aplicação / exp no passado / iss de outra equipe / sem email / Origin diferente` → 403 `NAO_AUTORIZADO`, e 0 chamadas ao Apps Script.
  - `kid desconhecido busca as chaves de novo uma vez` (2 buscas de certs, não 3).
  - `GET em _ponte/sessao` → 405.
  - `Apps Script fora (rede lança ou JSON ilegível)` → 502 `BACKEND_OCUPADO`.
  - `o resto do Worker não muda`: `/PORTAL-MORAIS/` continua servindo o `index.html` do ASSETS.
  - `nada de e-mail ou token no console`: troca o `console.log`/`console.error` por coletor e confere `vazou === false` (booleano, obs. 0160).
- [ ] **Step 2:** `node --test nuvem/ponte.test.mjs` → FALHA: não existe `./src/ponte.js`.
- [ ] **Step 3: implementar** `ponte.js`. A verificação usa `crypto.subtle.importKey("jwk", …, {name:"RSASSA-PKCS1-v1_5", hash:"SHA-256"})`. As chaves ficam guardadas na memória do módulo. O Apps Script é chamado com `redirect:"manual"` + GET no `Location`, porque o fluxo medido em 10/12 é POST→302→GET. O resto da `index.js` fica igual.
- [ ] **Step 4:** `node --test nuvem/ponte.test.mjs` e `python -m pytest tests/test_ponte_worker.py tests/test_nuvem.py -q` → PASS.
- [ ] **Step 5:** `npx --yes wrangler@4.171.0 deploy --dry-run -c nuvem/wrangler.jsonc --outdir <tmp>` → empacota sem erro (sem login, sem publicar). Commit.

### Tarefa 2: `sessaoPorEmail` no Apps Script

**Files:**
- Create: `apps-script/PonteCloudflare.gs`, `tests/test_ponte_apps_script.py`

**Interfaces:**
- Produces: `function ponteSessaoPorEmail_(p) -> {ok:true, token, sessao:{login,pessoa,nome,tipo,acessos}, via:"ponte"} | {ok:false, erro}`, com `erro` ∈ `PONTE_DESLIGADA | NAO_AUTORIZADO | SEM_LOGIN_PARA_EMAIL | EMAIL_REPETIDO | BACKEND_OCUPADO` (falha ao ler o Notion).
- Consumes (do `Código.js` publicado, no mesmo escopo global): `CONFIG.DB.LOGINS`, `CONFIG.SESSION_HORAS`, `queryAll_`, `titulo_`, `texto_`, `assinar_`, `cachePut_`, `CACHE_LONGO`, `prop_`.
- Linha para o `handle_` (fica no roteiro, conferida por teste): `    if (action === "sessaoPorEmail" && typeof ponteSessaoPorEmail_ === "function") return out_(ponteSessaoPorEmail_(p));`

- [ ] **Step 1: testes que falham.** Usam o harness `vm` do `test_logins_email.py`. As linhas do LOGINS ficam no formato da API: E-MAIL como `{type:"email", email}` e também como `rich_text`. O HMAC e o base64 usam `Utilities` falso feito com o `crypto` do Node.
  - `e-mail certo devolve sessão igual à do login_`: o `login_` e o `assinar_` são extraídos do `Código.js` publicado (`_worktrees/nuvem/apps-script-copia/PORTAL-LEITURA/Código.js`; pula se o arquivo não existir). Com a mesma linha, `sessao` é igual campo a campo e o payload do token difere só em `exp`.
  - `maiúscula e espaço no LOGINS e no pedido casam`; `coluna E-MAIL de texto casa`.
  - `nenhum → SEM_LOGIN_PARA_EMAIL`; `dois → EMAIL_REPETIDO`, e o texto da resposta não contém nenhum dos dois logins; `SENHA vazia ou trava só-aniversário → SEM_LOGIN_PARA_EMAIL`.
  - `sem Propriedade → PONTE_DESLIGADA, sem ler o Notion`; `ts 60001 ms no passado ou no futuro → NAO_AUTORIZADO`; `ts 59999 → ok`; `assinatura de outro e-mail → NAO_AUTORIZADO`; `assinatura com um caractere trocado → NAO_AUTORIZADO`. Nenhum desses lê o Notion (contagem = 0).
  - `Notion lança → BACKEND_OCUPADO`.
  - `log não tem o e-mail`: `vazou === false`.
  - `linha do handle_`: inserida depois da linha do `mkRobo` numa cópia do `Código.js` publicado, `node --check` passa; a posição fica antes de `var sess = verificar_(`; a linha aparece igual no roteiro (Tarefa 6).
- [ ] **Step 2:** `pytest tests/test_ponte_apps_script.py` → FALHA (arquivo .gs ausente).
- [ ] **Step 3: implementar `PonteCloudflare.gs`.** A comparação da assinatura percorre todos os caracteres (sem `===` curto). O log diz só `"ponte: sessão para " + login` ou o código do erro.
- [ ] **Step 4:** pytest → PASS. Rodar contra uma cópia com a conferência do `ts` removida: os testes de janela falham (controle positivo).
- [ ] **Step 5:** Commit.

### Tarefa 3: `login.html`, `app.js` e `sw.js`

**Files:**
- Modify: `login.html` (bloco novo antes do auto-login otimista), `app.js:101` (`sair`) e o começo do `app.js` (conferir `via` no host novo), `sw.js:168` (`CACHE` → `portal-morais-v505`, com a nota)
- Create: `tests/test_login_unico_navegador.py` (Playwright). O teste abre `https://portal.moraisengenhariaeconstrucao.com/PORTAL-MORAIS/login.html` com `page.route("**/*")`: os arquivos vêm do disco e `_ponte/*` e o Apps Script vêm do dublê. Não usa rede.

**Interfaces:**
- Consumes: as rotas da Tarefa 1 e a resposta da Tarefa 2 (`via:"ponte"`).
- Produces: `morais_sessao` = `{token, ...sessao, via:"ponte"}` no `localStorage`.

- [ ] **Step 1: testes que falham.**
  - `ponte 404 → formulário de hoje visível`;
  - `ponte ok → localStorage tem via ponte e vai para index.html`;
  - `SEM_LOGIN_PARA_EMAIL → aviso com link para devmoraiseng.github.io/PORTAL-MORAIS/ e sem campo de senha visível`;
  - `erro/timeout → Tentar de novo, sem formulário`;
  - `?saiu=1 → não chama a ponte até clicar Entrar de novo`;
  - `Trocar de usuário apaga morais_sessao e vai para /cdn-cgi/access/logout`;
  - `host antigo (devmoraiseng.github.io) nunca chama _ponte e mostra o formulário`;
  - `app.js no host novo com ponte ligada e sessão sem via → volta ao login; com ponte desligada → fica`;
  - `uma única tentativa automática por aba`: com a ponte devolvendo token e o index recusando, a ponte é chamada 1 vez e depois aparece "Tentar de novo";
  - `sw.js compila` (já existe `tests/test_sw_compila.py`).
- [ ] **Step 2:** pytest do arquivo novo → FALHA.
- [ ] **Step 3: implementar.**
- [ ] **Step 4:** pytest do arquivo novo + `test_login_vencido_navegador.py` + `test_sw_compila.py` → PASS.
- [ ] **Step 5:** Commit.

### Tarefa 4: Cognito com "esqueci a senha" pelo ADM (kit-nuvem)

**Files:** Modify `aws/login-cognito.yaml` (`AccountRecoverySetting`, `Description`). Create `test_login_cognito.py` (kit).
- [ ] **Step 1: testes que falham:** `recuperação é admin_only e só ela`; `MFA ON com EMAIL_OTP continua`; `cfn-lint sem erro` (pula sem cfn-lint); `controle: cópia com admin_only + verified_email juntos → o teste de recuperação acusa`.
- [ ] **Step 2:** rodar → FALHA (hoje é `verified_email`).
- [ ] **Step 3:** trocar para `RecoveryMechanisms: [ { Name: admin_only, Priority: 1 } ]` e explicar o porquê no comentário.
- [ ] **Step 4:** PASS e `cfn-lint --regions sa-east-1 aws/login-cognito.yaml` → 0 erros. Commit.

### Tarefa 5: comando do ADM (kit-nuvem)

**Files:** Create `aws/contas_cognito.py`, `test_contas_cognito.py`.

**Interfaces:** `python3 contas_cognito.py {conferir LISTA | criar LISTA [--sim] | refazer EMAIL [--sim] | desativar EMAIL [--sim]} [--pilha portal-login] [--regiao sa-east-1]`. Funções testáveis: `ler_lista(texto) -> list[Pessoa]`, `pool_da_pilha(cf, pilha) -> str`, e `conferir/criar/refazer/desativar(cognito, pool, ..., sim: bool) -> list[str]` (linhas para imprimir).

- [ ] **Step 1: testes que falham.** Usam `botocore.stub.Stubber`, que confere parâmetros e respostas contra o modelo da AWS.
  - `lista com e-mail inválido ou repetido para tudo`;
  - `pool vem da saída PoolId da pilha` (o Stubber recebe só `describe_stacks`; `list_user_pools` não está na fila, e chamá-lo estoura);
  - `criar sem --sim não chama AdminCreateUser`;
  - `criar com --sim manda email, email_verified=true, name, custom:login_antigo, DesiredDeliveryMediums=[EMAIL]`;
  - `já existe (UsernameExistsException) é pulado`;
  - `refazer: AdminSetUserPassword Permanent=False e depois AdminCreateUser RESEND, nessa ordem; a senha aleatória não aparece na saída` (booleano);
  - `desativar: Disable + GlobalSignOut + imprime os 3 passos manuais`;
  - `erro da AWS mostra só o código`.
- [ ] **Step 2:** FALHA → **Step 3:** implementar (só `boto3`, `secrets.token_urlsafe` para a senha descartada) → **Step 4:** PASS → **Step 5:** commit.

### Tarefa 6: roteiro de ativação

**Files:** Create `docs/superpowers/specs/2026-12-10-login-unico-roteiro.md`.
- [ ] O roteiro traz, para cada passo, quem faz, como conferir e como voltar atrás. A ordem é a do desenho. A linha do `handle_` aparece literal (o teste da Tarefa 2 confere). Inclui o teste com 3 pessoas escolhidas pelo Gustavo, o rascunho da mensagem à equipe e a ordem de juntar as branches.
- [ ] Commit.
