---
spec_id: FL_PORTAL_FILES-SPEC-008
version: "0.5"
revision: 2026-10-16
status: especificado-pendente-implementacao
scope: fl-portal-files
---

# FL_PORTAL_FILES-SPEC-008 — Integração PHP, níveis e parâmetros

## Pontos existentes
short_public_download.php resolve cd ou segmento da URL, chama buscarShortLink, valida passe/login e define mandatory_path=aLink->url antes de my_storage/autoload.php. O helper portal-media_lib.php monta HS256 e 302 somente para vídeo/áudio/imagem. Documentos ainda seguem leitura PHP na base consultada. Manter as URLs externas e o helper media; adicionar portal-files_lib.php separado.

## Resolução obrigatória no PHP
1. Identificar sch_geral.tb_arquivo por referência canônica do link; não usar ID do shortcode como arquivo_id. Resolver arquivo_pasta_id, unidade_id, conexão e acesso por grupos/usuário. Conferir registros ativos e sessão autenticada nos níveis identificados.
2. Ler pasta.arquivo_nivel_seguranca. Se 0, ler unidade.arquivo_seguranca_nivel; caso contrário usar valor da pasta. Validar 1..4. Não deixar Node decidir herança e não converter desconhecido em 1.
3. Para 3, obter unidade.arquivo_senha e chamar fn_decrypt_text com unidade.id em texto. Para 4, obter senha_crypto vigente do usuario_id e descriptografar com usuario_id::varchar. Para 1/2, não consultar nem enviar senha. Ver as restrições e divergências no documento 06.
4. Resolver alias/path permitidos via mandatory_path e configuração my_storage, sem enviar credenciais do backend. Enviar nível efetivo e password quando necessário ao serviço interno, com arquivo_id, usuario_id, unidade_id, arquivo_pasta_id, arquivo_versao e snapshot/hash de origem.
5. Nível 1: JWT curto scope=original e redirect imediato. Níveis 2/3/4: POST /v1/jobs idempotente; receber copia_id e aguardar internamente no PHP, na mesma requisicao HTTP. O navegador recebe somente 302 para o arquivo pronto, nunca pagina/JSON de progresso.
6. Quando ready, revalidar acesso, nível e referência da senha no PHP. Se houve mudança relevante, não reclassificar a cópia existente: criar nova intenção autorizada. Emitir JWT scope=copy vinculado ao manifesto pronto.

Não permitir override tipo_do_link/target/inline, un ou fallback PHP para rebaixar o nível. O valor 0 nunca sai como nível efetivo. PHP não expõe password no navegador, JWT, URL, debug ou log de corpo. SQL de resolução e fn_decrypt_text deve ser parametrizado; não interpolar ID/ciphertext.

## Exemplo lógico de resolução
```php
// Pseudocódigo: consultas pelo mecanismo existente do Portal, com parâmetros.
$nivel = (int)$pasta->arquivo_nivel_seguranca;
if ($nivel === 0) {
    $nivel = (int)$unidade->arquivo_seguranca_nivel;
}
validar_nivel_efetivo($nivel); // 1..4
$params['security_level'] = $nivel;
if ($nivel === 3) {
    $params['password'] = decrypt_no_banco_portal(
        $unidade->arquivo_senha, (string)$unidade->id);
} elseif ($nivel === 4) {
    $registro = senha_usuario_vigente($usuario_id, $instante);
    $params['password'] = decrypt_no_banco_portal(
        $registro->senha_crypto, (string)$usuario_id);
}
// Somente o Portal chama fn_decrypt_text. O files recebe a senha resultante.
```
Os helpers do exemplo são pseudocódigo de contrato, não funções existentes já implementadas. Não passar senha_crypto nem arquivo_senha cifrados como senha de abertura.

## Helper e fronteiras
portal_files_service_resolve_level resolve os campos acima no PHP; resolve_source mantém tradução por tenant/conexão/backend; prepare envia parâmetros autenticados; get_job consulta estado local do serviço; build_token aceita origem autorizada em 1 ou ready em 2/3/4; redirect trata pending/failed explicitamente.

Configuração $CFG->files_service_* independente de media. Portal mantém cofre/cadastro, tabela de usuário e consultas de histórico; my_storage mantém fachada de armazenamento; files mantém preparação/streams/manifestos e grava eventos por adaptador. Não criar no files rota de consulta de log ou resolução SQL de senha.

O log de link existente agrupa por minuto e não substitui log por copia_id. A consulta de histórico é feita pelo Portal com suas próprias credenciais e autorização; RLS da pasta não se propaga automaticamente para o log. A aplicação files não recebe credenciais de consulta aos cadastros.

As mudanças PHP mantêm a fachada my_storage e foram verificadas com php -l; implementação e consulta histórica no documento 14. Nao ha introspeccao Moodle no streaming. O PHP aguarda a preparacao no servidor com prazo limitado, liberando a sessao antes da espera e revalidando a autorizacao antes do 302. A fila e o worker continuam internos ao files.


## Revisao de configuracao e gateway (2026-10-17)

Veja [15 — Configuracao e gateway](15%20-%20configuracao-e-gateway.md) para variaveis efetivas e validacoes. O dominio publico entrega /files e /files/* via APISIX; /files-health e /files-ready apontam para /health e /ready. A API de jobs e publicada apenas como /files-api/v1/jobs e /files-api/v1/jobs/{id}, autenticada por JWT interno e HTTPS/443; /metrics e /active-streams permanecem locais em 9443. O emissor PHP deve usar issuer fl-portal e audiences fl-portal-files (download) e fl-portal-files-api (API), compativeis com os defaults agora explicitos no .env.

A configuracao real do Moodle e aplicada pelo template env-dev/conf/moodle/config.php e seu entrypoint, conforme [16 — Integracao Moodle e diagnostico](16%20-%20integracao-moodle-e-diagnostico.md). Configurar CFG seguindo o media; nao inferir que a ausencia do arquivo privado significa ausencia de configuracao.


## Exceção: original com senha de abertura (2026-10-17)

A detecção é feita nos bytes adquiridos, sem flag de cadastro ou parâmetro do navegador. Se o original já estiver criptografado, a cópia recebe identificação e nível de entrega/auditoria 2, inclusive quando a política solicitada é 3 ou 4. Não descriptografar, não trocar senha, não recriptografar e não gravar snapshot da senha do Portal para essa cópia. Preservar os streams criptografados byte a byte. Ver documento 21, que prevalece sobre regras anteriores de bloqueio/recriptografia de entrada protegida.

O PHP consulta referências de credencial para revalidar a política, mas tolera ausência de senha vigente na análise inicial. Só descriptografa a credencial quando awaiting_password comprova necessidade de aplicar nova proteção. Na exceção de origem protegida, não cria snapshot de senha, emite JWT de nível 2 e conserva autorização, identificação do usuário, versão e policy_version. Não envia senha original, pois não precisa conhecê-la.


## Atualização 30/10/2026 — senha pessoal entre unidades
O CRUD usuario_arquivo_senha do Moodle usa o ID institucional do usuário como chave textual para fn_encrypt_text/fn_decrypt_text, sem prefixo ou campo novo. A mesma senha vale em qualquer unidade. Nível 3 continua usando chave da unidade; nível 4 usa usuario_id. Cadastro é somente INSERT; trigger encerra vigência anterior preservando ciphertext. Consulta inicial na home exige senha vigente agora, sem janela de dias; histórico/revelação exigem proprietário ou siteadmin e POST/sesskey para o segredo. Ver especificação canônica no Moodle repositorio/crud/usuario_arquivo_senha/especificacao_ia. PRD ainda não possui esta implantação; nenhum código/configuração de PRD foi alterado.
