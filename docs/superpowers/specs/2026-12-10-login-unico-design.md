# Tela única de entrada do portal novo — desenho (10/12/2026)

Branch `portal/login-unico` (PORTAL-MORAIS) + `nuvem/login-unico` (kit-nuvem, local).
Nada é ativado por este trabalho: tudo nasce desligado e entra numa noite futura, com o "publica" do Gustavo.

## Por quê

Em `portal.moraisengenhariaeconstrucao.com` a pessoa passa hoje por duas telas: o código da Cloudflare e o login do portal.
Gustavo quer uma tela só, com a marca Morais: **e-mail + senha + código por e-mail**. Navegador lembrado por 30 dias (decidido em 07/12).
O endereço antigo (`devmoraiseng.github.io/PORTAL-MORAIS/`) continua igual, com o login de hoje, enquanto existir.

## Objetivos, não-objetivos, anti-objetivos

- **Objetivo:** uma tela (Cognito, em `entrar.moraisengenhariaeconstrucao.com`) e o portal abre já logado, com o mesmo TIPO/ACESSOS do LOGINS.
- **Não é agora:** Supabase, tela de criar logins dentro do portal (fica para a migração ao Supabase), fechar o endereço antigo, robôs.
- **Anti-objetivo (seria fracasso mesmo funcionando):** em algum momento o portal novo abrir **sem senha** (só e-mail + código); a ponte entregar sessão para quem não passou pela Cloudflare; o endereço antigo mudar de comportamento; segredo em código, commit, log ou chat.

## Decisões do Gustavo (10/12/2026, nesta sessão)

| Ponto | Decisão |
|---|---|
| Esqueci a senha | **ADM refaz**: comando que manda ao e-mail da pessoa uma senha provisória nova; ela cria a própria no 1º login. (A AWS não aceita recuperação por e-mail quando o código do login vai por e-mail — conferido na documentação; foi o que derrubou a fase 2 em 08/12.) |
| Quem não tem e-mail no LOGINS, e-mail repetido, ou divide login | **Só aviso, sem entrar** pelo endereço novo; o antigo continua. |
| Quem cria as contas no Cognito | **Comando do ADM** (lista de e-mails → mostra o que fará → só cria com "sim"). |
| Ordem | A ponte liga **na mesma noite** que o Cognito, nunca antes. |
| Anteriores | Cognito (07/12); 30 dias; `entrar.`; sem caixa de resposta (08/12). |

## Abordagens consideradas

1. **Escolhida — Cognito na porta (OIDC) + ponte no Worker do portal.** A Cloudflare confere a pessoa pelo Cognito; o Worker do portal lê o e-mail já conferido e pede ao Apps Script um `morais_sessao` para esse e-mail. Muda pouco: o Apps Script, o Notion e as permissões continuam iguais.
2. Worker emitindo o `morais_sessao` sozinho (com `SESSION_SECRET` e `NOTION_TOKEN` na Cloudflare): descartada. Espalha o segredo-mestre da sessão e duplica a regra do login fora do Apps Script.
3. Apps Script conferindo o crachá da Cloudflare direto (RS256): descartada. O Apps Script não tem verificação RSA nativa.
4. Tela própria com SDK do Cognito (para "lembrar navegador para sempre"): descartada em 07/12. Exigiria um servidor OIDC nosso.

## Como funciona (ativado)

```
navegador ─► Cloudflare Access ─OIDC─► Cognito (entrar., e-mail+senha+código)
                │ e-mail na lista da política "portal"
                ▼
  portal.…/PORTAL-MORAIS/login.html ──POST /PORTAL-MORAIS/_ponte/sessao──► Worker interno-portal-morais
                                                     │ 1. confere o crachá Cf-Access-Jwt-Assertion (RS256, iss, aud, exp)
                                                     │ 2. POST Apps Script {action:"sessaoPorEmail", email, ts, assinatura}
                                                     ▼
                                     Apps Script (mesma URL /exec do login.html) ─► LOGINS (Notion), coluna E-MAIL
                                                     ◄── {ok, token, sessao}  (mesmo formato do action "login")
```

### Peça 1 — Worker (`nuvem/src/index.js` do PORTAL-MORAIS)
- Rota nova: `POST /PORTAL-MORAIS/_ponte/sessao`. Qualquer outro método nessa rota → 405. O resto do Worker não muda.
- **Interruptor explícito:** `vars.PONTE_LIGADA` no `nuvem/wrangler.jsonc`. Nasce `"nao"`; desligada, a rota responde **404**, como se não existisse. Ligar = um commit que troca para `"sim"` e preenche `ACCESS_AUD`, juntado na noite. (Lição 0159: escopo se trava com interruptor no código, nunca com "falta um segredo".)
- `vars`: `PONTE_LIGADA`, `ACCESS_EQUIPE` (`broad-butterfly-d124`), `ACCESS_AUD` (etiqueta AUD da aplicação `portal`, não é segredo), `APPS_SCRIPT_URL` (a mesma URL do `login.html`).
- Segredo: `PONTE_SEGREDO`, gravado pelo Gustavo com `wrangler secret put` (o deploy do workflow não apaga segredos).
- Confere, nesta ordem, e recusa com `{ok:false, erro:"NAO_AUTORIZADO"}` e 403:
  - `Origin` igual a `https://portal.moraisengenhariaeconstrucao.com`;
  - crachá `Cf-Access-Jwt-Assertion` presente; assinatura RS256 com a chave de `https://<equipe>.cloudflareaccess.com/cdn-cgi/access/certs` (guardada na memória do Worker e buscada de novo quando o `kid` é desconhecido);
  - `iss` igual a `https://<equipe>.cloudflareaccess.com`; `aud` contém `ACCESS_AUD`; `exp` no futuro (`nbf`, se houver, no passado);
  - campo `email` presente.
- Pede ao Apps Script: `{action:"sessaoPorEmail", email, ts, assinatura}`. `ts` é em milissegundos; `assinatura` é o base64url de `HMAC-SHA256(PONTE_SEGREDO, "sessaoPorEmail|" + email + "|" + ts)`.
- Devolve ao navegador só `{ok, token, sessao}` ou `{ok:false, erro}`, com `Cache-Control: no-store`. Falha de rede ou resposta ilegível do Apps Script → 502 `{ok:false, erro:"BACKEND_OCUPADO"}`. Nunca grava e-mail nem token em log.

### Peça 2 — Apps Script (`apps-script/PonteCloudflare.gs`, projeto do `login.html`, o PORTAL-LEITURA)
- `ponteSessaoPorEmail_(p)`:
  1. sem a Propriedade `PONTE_SEGREDO` → `PONTE_DESLIGADA` (fecha);
  2. `ts` a mais de 60 s de agora, ou assinatura diferente (comparação sem atalho) → `NAO_AUTORIZADO`;
  3. lê o LOGINS inteiro (menos de 30 linhas) e compara `E-MAIL` em minúsculas, sem espaços, aceitando coluna de e-mail ou de texto (igual ao `lcEmailDe_`);
  4. nenhuma linha → `SEM_LOGIN_PARA_EMAIL`; mais de uma → `EMAIL_REPETIDO`, sem dizer quais logins; uma linha com SENHA vazia ou igual à trava "só aniversário" (`sha256$SEM-ACESSO-SO-ANIVERSARIO$0`) → `SEM_LOGIN_PARA_EMAIL`;
  5. uma linha válida → monta a sessão **igual ao `login_`**: `u`, `p`, `n` (NOME vale mais que o nome da PESSOA), `t`, `a`, `exp` = agora + `CONFIG.SESSION_HORAS`. Usa `assinar_` e aquece o cache `acessos_<login>` como o `login_` faz.
- Log: só "ponte: sessão para <login>" ou o código do erro. Nunca o e-mail.
- Uma linha no `handle_` do `Código.js`, logo depois da linha do `mkRobo` (antes do `verificar_`): `if (action === "sessaoPorEmail" && typeof ponteSessaoPorEmail_ === "function") return out_(ponteSessaoPorEmail_(p));`. O Gustavo cola essa linha à mão (Ctrl+F), sem colar o `Código.js` inteiro de 373 mil caracteres.

### Peça 3 — `login.html` e `app.js`
- Só no host `portal.moraisengenhariaeconstrucao.com`, sem sessão salva e sem `?saiu=1`: mostra "Entrando…", esconde o formulário e chama a ponte (`fetch` relativo, `POST`, `credentials: "same-origin"`, tempo-limite de 25 s).
  - 404 → ponte desligada: mostra o formulário de hoje (é o que acontece até a noite da ativação).
  - `ok` → grava `morais_sessao` no `localStorage` (como "manter conectado") e vai para `index.html`.
  - `SEM_LOGIN_PARA_EMAIL` / `EMAIL_REPETIDO` → aviso "Seu e-mail ainda não está ligado a um login do portal. Peça ao ADM.", com link para o endereço antigo e botão "Trocar de usuário" (`/cdn-cgi/access/logout`). Sem formulário.
  - outro erro, tempo esgotado ou resposta que não é JSON → "Não consegui confirmar sua entrada" + "Tentar de novo" + link para o endereço antigo. Sem formulário.
- `?saiu=1` no host novo: "Você saiu do portal." + "Entrar de novo" (chama a ponte) + "Trocar de usuário" (`/cdn-cgi/access/logout`).
- `app.js` `sair()` vai para `login.html?saiu=1`. O `irParaLogin()` (sessão recusada) continua indo para `login.html` e, no host novo, a ponte refaz a sessão sozinha.
- Endereço antigo: o `?saiu=1` é ignorado e tudo fica igual.
- **Sessões que já existiam (escolha minha, revisão do desenho):** a sessão que a ponte cria leva `via:"ponte"`.
  - No host novo, o `app.js` pergunta uma vez por aba ao Worker se a ponte está ligada: `GET /PORTAL-MORAIS/_ponte/estado` → `{ligada}`, sem chamar o Apps Script.
  - Se está ligada e a sessão salva não veio da ponte, a sessão é descartada e o `irParaLogin()` refaz pela ponte. Sem isso, quem entrou pelo formulário antigo, inclusive em login dividido, continuaria assim até 30 dias depois da ativação, contra a decisão "só aviso, sem entrar".
  - Com a ponte desligada, nada muda.
  - "Trocar de usuário" apaga a sessão salva antes de sair da Cloudflare.
  - Limite aceito: outra pessoa abrindo o mesmo navegador sem sair herda a sessão (já é assim hoje).
- Na ativação, revogar todas as sessões do app `portal` na Cloudflare, para que todos passem pelo Cognito.
- `sw.js`: sobe o `CACHE` (o `login.html` está na lista).

### Peça 4 — Cognito (`kit-nuvem/aws/login-cognito.yaml`)
- `AccountRecoverySetting`: `admin_only` (no lugar de `verified_email`). É o único conserto da causa da falha de 08/12. O resto do modelo fica igual: 30 dias, `entrar.`, sem Reply-To, marca.
- Ponto não confirmado na documentação: se o link "Esqueci a senha" some da tela ou aparece e dá erro com `admin_only`. É teste da noite; se aparecer, a mensagem de erro do Cognito orienta pouco, e a mensagem à equipe já diz "esqueceu a senha? avise o ADM".

### Peça 5 — Comando do ADM (`kit-nuvem/aws/contas_cognito.py`)
- Roda no **AWS CloudShell** (console da AWS, já logado; nenhuma chave de acesso no PC). Usa só `boto3`, que já vem lá.
- Acha o pool pela **saída `PoolId` da pilha `portal-login`**, nunca pelo nome, porque o pool órfão de 08/12 tem o mesmo nome.
- Lista de entrada: `email;login;nome` por linha (`#` comenta). Para tudo se houver e-mail inválido ou repetido na lista.
- `conferir LISTA`: mostra quem será criado, quem já existe, quem está desativado e quem está no pool mas fora da lista.
- `criar LISTA [--sim]`: sem `--sim`, só mostra. Com `--sim`, usa `AdminCreateUser` com `email`, `email_verified=true`, `name` e `custom:login_antigo`, e `DesiredDeliveryMediums=[EMAIL]`. O Cognito manda o convite com senha provisória (7 dias). Quem já existe é pulado; repetir o comando não estraga nada.
- `refazer EMAIL [--sim]` (esqueci a senha): `AdminSetUserPassword` com uma senha aleatória descartada (`Permanent=false`, a conta fica em "trocar senha"), depois `AdminCreateUser MessageAction=RESEND`, que gera e manda por e-mail uma provisória nova. O ADM nunca vê senha nenhuma.
- `desativar EMAIL [--sim]`: `AdminDisableUser` + `AdminUserGlobalSignOut`. **Impede a próxima entrada; não derruba quem já está dentro.**
  - O comando imprime os outros três passos manuais: tirar o e-mail da lista da Cloudflare, revogar a sessão da pessoa no Zero Trust (Usuários) e esvaziar a SENHA e os ACESSOS no LOGINS.
  - Furo que já existe hoje, fora deste trabalho, anotado como pendência: o `morais_sessao` (HMAC, 30 dias) continua valendo mesmo com a linha apagada, porque o `acessosFrescos_` sem linha mantém o que já estava no token.
- Nunca imprime senha nem token; erro da AWS aparece só com o código.

## Custo
Menos de R$ 1/mês para menos de 20 pessoas: Cognito Essentials grátis até 10 mil usuários ativos por mês; SES US$ 0,10 por mil e-mails; Cloudflare grátis até 50 pessoas.

## Ativação (noite futura) e volta atrás — resumo
Roteiro completo em `docs/superpowers/specs/2026-12-10-login-unico-roteiro.md`, parte desta entrega. Ele traz quem faz cada passo, como conferir e como voltar atrás, o teste com 3 pessoas que o Gustavo escolhe (com E-MAIL preenchido no LOGINS, ele incluído) e o rascunho da mensagem à equipe ("esqueceu a senha? avise o ADM").
- **Ordem para ligar:**
  1. AWS: apagar o pool órfão e aplicar a fase 2 (`SesVerificado=sim`, certificado);
  2. testar a tela com 3 pessoas de teste;
  3. Cloudflare: Cognito como provedor (único) do app `portal`, ainda com a ponte desligada (continuam duas telas, agora com senha);
  4. Apps Script: Propriedade `PONTE_SEGREDO`, `PonteCloudflare` e a linha no `handle_`, nova versão;
  5. `wrangler secret put PONTE_SEGREDO`;
  6. juntar o commit que liga `PONTE_LIGADA`.
- **Volta atrás:** primeiro desligar a ponte (reverter o commit do interruptor), **depois** voltar o app para o One-time PIN. Nessa ordem, o portal nunca fica sem senha.

## Deixado para quem constrói
Nomes de funções internas e mensagens de tela, desde que digam o mesmo.

## Ordem de juntar (depende de outras branches)
1. `nuvem/cloudflare-1012` (base desta branch);
2. `portal/sw-conserto` e `portal/logins-email` (a coluna E-MAIL precisa existir e estar preenchida);
3. `portal/login-unico`. O `sw.js` vai conflitar na linha do `CACHE`: fica o maior número + 1, com as notas das duas.
`seguranca/ras-sessao` não toca nos mesmos arquivos.
