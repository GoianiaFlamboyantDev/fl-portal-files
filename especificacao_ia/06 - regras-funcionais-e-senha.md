---
spec_id: FL_PORTAL_FILES-SPEC-006
version: "0.5"
revision: 2026-10-16
status: especificado-pendente-implementacao
scope: fl-portal-files
---

# FL_PORTAL_FILES-SPEC-006 — Níveis, herança e senhas

## Modelo existente e regra efetiva no PHP
- sch_portal.tb_unidade.arquivo_seguranca_nivel: 1..4, default 1.
- sch_geral.tb_arquivo_pasta.arquivo_nivel_seguranca: 0..4, default 0.
- sch_geral.tb_arquivo.arquivo_pasta_id identifica a pasta; pasta.unidade_id identifica a unidade da política e da chave.

```text
se nivel_pasta == 0: nivel_efetivo = nivel_unidade
senão: nivel_efetivo = nivel_pasta
```
0 herda a unidade diretamente; não herda pasta pai, unidade pai ou unidade gestora. A regra de prefixo mais longo da proposta anterior não substitui os campos cadastrais. Valor explícito 1..4 da pasta prevalece, inclusive se menor que o da unidade, após autorização de gestão no Portal. Validar faixas no PHP: os DDL lidos não incluem CHECK de faixa.

| Nível efetivo | Resultado | Parâmetro password | Log obrigatório |
|---|---|---|---|
| 1 | Bytes sem identificação/alteração; stream direto e parcial | Ausente | Não |
| 2 | Cópia com PortalFilesCopyId = copia_id gerado no files | Ausente | Sim |
| 3 | Nível 2 + criptografia com senha da unidade | Senha de abertura da unidade | Sim |
| 4 | Nível 2 + criptografia com senha vigente do usuário | Senha de abertura do usuário | Sim |

FUN-001: arquivo_id bigint e usuario_id INT confirmados no PHP são obrigatórios em 2/3/4. Pasta/unidade e versão de registro são resolvidas no Portal. IDs bigint via string decimal quando necessário para evitar perda de precisão JS.
FUN-002: manter originais imutáveis. Nível 1 não gera job; 2/3/4 não fazem fallback. Cada nova intenção gera UUID de cópia novo; consultas internas/retry/Range da mesma intenção conservam UUID.
FUN-003: cabe ao Portal autenticar/autorizar usuário, pasta e arquivo. un de query e passe de link não comprovam identidade nem fornecem senha documental. Pastas compartilhadas com unidade_id=0 exigem contexto explícito de unidade real no Portal para qualquer herança/descriptografia; não assumir unidade da sessão, pai ou gestora por conveniência. Sem contexto unívoco, bloquear 3/4 e a herança não resolvida.

## Funções e chave de armazenamento
Contratos existentes:
```sql
sch_geral.fn_encrypt_text(p_valor varchar, p_chave varchar) RETURNS text
sch_geral.fn_decrypt_text(p_valor text, p_chave varchar) RETURNS text
```
O script usa pgcrypto/pgp_sym_encrypt com AES256 e retorna Base64. A chave textual para senha da unidade é unidade.id; para senha pessoal é usuario_id, independentemente da unidade. O mesmo ID é usado na cifra e na recuperação. O ID não é senha de abertura e nunca é enviado como password ao files. A proteção em repouso depende do controle de acesso, pois IDs são conhecidos.

## Nível 3
PHP obtém unidade.arquivo_senha, descriptografa com ID daquela unidade e passa o texto resultante como password. Campo vazio, falha criptográfica ou senha vazia impedem pedido. Nunca usar a senha do usuário como fallback.

## Nível 4
PHP seleciona sch_geral.tb_usuario_arquivo_senha por usuario_id, not_deleted=true e período vigente na unidade/contexto da entrega. Em um instante de referência t, considerar periodo_ini_dth <= t <= COALESCE(periodo_fim_dth,t), conforme o contrato SQL existente. Limites são inclusivos; NULL é o instante corrente, não infinito. Exigir exatamente um registro vigente; ausência/ambiguidade retorna necessidade de cadastro/renovação, sem fallback à senha da unidade.

Descriptografar senha_crypto com usuario_id::varchar e passar o resultado como password. A senha pessoal vale em todas as unidades; a tabela não precisa de unidade_id e o valor não recebe prefixos. O mantenedor confirmou ausência de registros antigos a migrar.

Revalidar vigência/autorização antes de liberar o link; se a credencial aplicada ficou desatualizada, solicitar nova intenção de preparação, com novo request_id e copia_id. Arquivos já entregues continuam com a senha utilizada naquele momento; não existe revogação de cópia offline.

## Avaliação dos scripts modificados
1. unidade.arquivo_senha é varchar(16), mas fn_encrypt_text retorna Base64 do envelope PGP, que pode ser maior que 16 caracteres. Conferir capacidade real do campo e compatibilidade com o fluxo antes de cadastrar; não truncar ciphertext e não tratar texto inválido como senha em claro. Nenhum ALTER é executado por esta especificação.
2. Comentário de arquivo_senha diz obrigatório em níveis 3 e 4; a semântica definida pelo usuário usa senha da unidade apenas no 3. No 4 exige senha vigente do usuário; não exigir nem utilizar senha de unidade como substituta. O comentário é divergência de documentação do script.
3. Os triggers de período impedem sobreposição; esta revisão não modifica sua regra, não presume vencimento fixo de 365 dias e não recria a tabela.
4. As funções criptográficas e campos existem. portal-files não tem permissão/necessidade de chamá-los; toda resolução pertence ao PHP.

## Preservação e evidência
Identificação em propriedade interna, sem marca visual ou conversão. Nos níveis 3 e 4 verificar round-trip criptográfico e hash do ciphertext final. Guardar hash SHA-256 completo de origem e saída no evento de log; não usar somente trecho Range ou presumir algoritmo do sign_hash. Conteúdo/nível impossível no formato homologado falha sem downgrade.

## Cadastro e alteração pelo Portal
Ao gravar arquivo_senha da unidade, cifrar com unidade.id::varchar. Ao gravar senha_crypto pessoal, cifrar com usuario_id::varchar. Recuperação usa a mesma chave de cada modalidade. O files recebe somente a senha de abertura e não consulta o cofre nem determina a chave.


## Exceção: original com senha de abertura (2026-10-17)

A detecção é feita nos bytes adquiridos, sem flag de cadastro ou parâmetro do navegador. Se o original já estiver criptografado, a cópia recebe identificação e nível de entrega/auditoria 2, inclusive quando a política solicitada é 3 ou 4. Não descriptografar, não trocar senha, não recriptografar e não gravar snapshot da senha do Portal para essa cópia. Preservar os streams criptografados byte a byte. Ver documento 21, que prevalece sobre regras anteriores de bloqueio/recriptografia de entrada protegida.


## Atualização 30/10/2026 — senha pessoal entre unidades
O CRUD usuario_arquivo_senha do Moodle usa o ID institucional do usuário como chave textual para fn_encrypt_text/fn_decrypt_text, sem prefixo ou campo novo. A mesma senha vale em qualquer unidade. Nível 3 continua usando chave da unidade; nível 4 usa usuario_id. Cadastro é somente INSERT; trigger encerra vigência anterior preservando ciphertext. Consulta inicial na home exige senha vigente agora, sem janela de dias; histórico/revelação exigem proprietário ou siteadmin e POST/sesskey para o segredo. Ver especificação canônica no Moodle repositorio/crud/usuario_arquivo_senha/especificacao_ia. PRD ainda não possui esta implantação; nenhum código/configuração de PRD foi alterado.
