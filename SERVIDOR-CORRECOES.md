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

Limites por pedido (opcionais no bloco "correcoes"): `"ia_modelo": "claude-sonnet-5-5"`, `"ia_max_passos": 80`,
`"ia_max_tokens": 3000000`, `"revit_exe"`, `"rotas_porta": 48884`.
