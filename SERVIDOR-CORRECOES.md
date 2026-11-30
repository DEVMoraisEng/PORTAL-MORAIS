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

## Fase 2 (depois do token de IA): o motor no Revit

`servidor/correcoes_motor.py`, ligado com `"motor_ligado": true`. Antes de qualquer mudança o robô copia o `.rvt` para
`<pasta>\ARQ\_backup\AAAA-MM-DD_HHMM\`. Depois:
1. **IA lê o despacho** (PDF/prints) e separa os itens: projeto × documento (documento vira "Não é projeto").
2. **Correções prontas** para os itens que já sabemos fazer (regras ensinadas pelo Morais, memória do Analista):
   renomear Quarto 01 → QUARTO DE EMPREGADA (e Quarto 02 → Quarto 01); setas de FACHADA FRONTAL/LATERAL na planta;
   fachada lateral na prancha em 1:75/1:100 sem paredes da frente, sem pós habite-se, sem muros acima de 2,30 e com a
   linha do muro a 2,30; CPF do responsável legal pela escritura; quadro de áreas; linhas fechadas e sem vertical solta.
   Item novo: a IA escreve o código e ele roda primeiro numa cópia.
3. **Revit pelo pyRevit**, sem o MCP (sem a janela de aprovação): `pyrevit run` com o modelo, ou uma rota do pyRevit
   da extensão MoraisEng numa sessão do Revit aberta pela tarefa.
4. **Conferência de cada item**: imagem da vista/prancha exportada + checagens no modelo; o que não passa é desfeito e
   vai como "Não deu" no relatório.
5. Salva, exporta o `ARQ APROVAÇÃO - ….pdf`, roda as regras do Analista de Projetos no PDF novo e entrega.
