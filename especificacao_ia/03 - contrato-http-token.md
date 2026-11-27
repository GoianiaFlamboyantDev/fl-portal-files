---
spec_id: FL_PORTAL_FILES-SPEC-003
version: "0.5"
revision: 2026-10-16
status: especificado-pendente-implementacao
scope: fl-portal-files
---

# FL_PORTAL_FILES-SPEC-003 — HTTP, parâmetros e JWT

## Rotas alvo
| Rota | Contrato |
|---|---|
| GET /health | Vida; service=fl-portal-files, sem consultar banco |
| GET /ready | Prontidão de armazenamento/estado local/worker e situação do gravador; sem SELECT no banco |
| GET /metrics | Métricas internas, sem SQL de leitura |
| GET /active-streams | Administração interna, estado de streams em memória |
| POST /v1/jobs | Preparação 2/3/4; JWT interno, Idempotency-Key; 202 |
| GET /v1/jobs/{id} | Estado do manifesto local, dono/tenant autorizado; nunca tabela de log |
| GET/HEAD /files/<token> ou /files?token=<token> | Origem autorizada em 1 ou cópia ready em 2/3/4 |

Publicar no gateway somente /files-api/v1/jobs e /files-api/v1/jobs/{id}, com reescrita para /v1/jobs e JWT interno obrigatorio. Nao publicar /v1/* de forma generica. Retirar /v1/audit/events da proposta anterior: consulta de histórico cabe ao Portal, fora do files. Não existe endpoint público que aceite alterações de política, senha em query ou origem arbitrária.

## Parâmetros resolvidos no PHP
```json
{
  "request_id": "intencao-opaca",
  "code": "shortcode",
  "arquivo_id": "123456",
  "usuario_id": 123,
  "unidade_id": 5,
  "arquivo_pasta_id": "42",
  "arquivo_versao": "7",
  "policy_version": "snapshot-da-politica",
  "security_level": 4,
  "source": {"storage": "nextcloud_unid_5", "path": "storage/unid_5/doc/exemplo.docx", "version": "snapshot", "sha256": "hash-origem"},
  "filename": "exemplo.docx",
  "mime": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "password": "<texto-descriptografado-no-portal>"
}
```
Exemplo de contrato, não valores reais. security_level é nível EFETIVO inteiro 1..4; POST aceita 2/3/4. PHP já resolveu pasta=0, unidade e origem da senha. Node não consulta nem recebe nomes de funções SQL, ciphertext de cadastro ou chave de descriptografia.

Nível 2 proíbe password. Níveis 3 e 4 exigem string não vazia, limitada e compatível com formato. Node valida estrutura, faixa, emissor, TTL, vínculo com objeto e consistência do manifesto; confia no PHP assinante quanto à escolha unidade versus usuário. password só no corpo POST interno protegido por TLS. Ausente no JWT, query, logs, manifestos, fila persistente, resposta e argv.

arquivo_id bigint/arquivo_pasta_id e arquivo_versao são strings decimais quando excedem precisão segura JS; usuario_id mantém INT positivo. unidade_id é o contexto inequívoco já resolvido no PHP. Não aceitar copy_id do chamador: gerar UUID no files, persistido no manifesto local e posteriormente no log.

## Autenticação e idempotência
JWT interno Authorization: Bearer, HS256/typ=JWT, iss configurado, aud=fl-portal-files-api, sub=serviço Portal, scope=prepare ou status, iat/exp/jti obrigatórios. No POST, body_sha256 assina bytes UTF-8 exatos; não registrar digest do corpo que contém segredo. Segredo distinto do download.

Idempotency-Key vinculada ao emissor, unidade e request_id. Manifesto local conserva fingerprint canônico dos parâmetros não secretos e HMAC da senha com chave própria (nunca hash simples). Repetição idêntica devolve mesmo job/copy_id; alteração do pedido retorna 409. Em awaiting_password após restart, o mesmo pedido autorizado reenvia password; validar HMAC/identidade sem criar outra cópia. Mudança de senha/política exige nova intenção, não edição da cópia ready.

202 retorna job_id, copy_id, status e status_url interno. ready inclui metadados finais e expires_at; sem senha. awaiting_password indica necessidade de reenvio pelo Portal, não consulta direta do Node à senha. GET de estado lê somente manifesto autorizado.

## Token de entrega
HS256/typ=JWT, iss configurado, aud=fl-portal-files; iat/exp/jti, sub, security_level, scope, unidade_id, arquivo_pasta_id, policy_version, storage e path ou file_id, mime, filename, disposition e code. Em 2/3/4, exigir arquivo_id, usuario_id, arquivo_versao e copy_id iguais ao manifesto. sub identifica o mesmo usuário. Campos de unidade/pasta substituem tenant_id/folder_id ambíguos dos exemplos anteriores; não aceitar aliases conflitantes.

1: scope=original, origem/alias/path autorizados pelo PHP; sem job. 2/3/4: scope=copy, alvo final do manifesto, sem acesso ao original. Validar tipagem, algoritmo/audiência exatos, exp e limite TTL; padrão proposto 300 s e exp <= expires_at da cópia. Bearer pode ser reutilizado para retomada no prazo; jti não é uso único. Mudança de permissão bloqueia novas emissões pelo PHP, mas não revoga arquivo offline.

## Resposta binária e indisponibilidade
Manter GET/HEAD, 200/206/416, bytes finais, ETag/hash final de cópia e Last-Modified da publicação. MIME correto e filename seguro com filename* UTF-8; private,no-store e no-referrer. HEAD não prepara nem registra download.

Range simples (fechado, aberto, sufixo), Content-Range/Length corretos e If-Range com mesma versão. Não fingir 206 quando origem retorna 200. Cancelar leitura ao desconectar, encerrar conexão em erro após headers e nunca concatenar JSON ao arquivo. Streaming detalhado em 11.

Em 2/3/4, exigir confirmação durável do início pelo LogDeArquivo antes do primeiro corpo. Falha do gravador retorna 503; não fazer downgrade. Nível 1 não depende de PostgreSQL/log documental. /ready pode informar degradação do log por falhas recentes/timeout de conexão; não emitir SELECT 1 nem simular download para testá-lo.

Erros: 400 parâmetros, 401 JWT, 403 autorização/escopo, 404 alvo, 405 método, 409 idempotência, 410 cópia expirada para dono autorizado, 413 limite, 415 formato, 422 preservação/proteção impossível, 429 fila cheia, 503 dependência necessária, 500 sanitizado. Nenhum erro contém senha, ciphertext de cadastro ou URL assinada.


## Revisao de configuracao e gateway (2026-10-17)

Veja [15 — Configuracao e gateway](15%20-%20configuracao-e-gateway.md) para variaveis efetivas e validacoes. O dominio publico entrega /files e /files/* via APISIX; /files-health e /files-ready apontam para /health e /ready. A API de jobs e publicada apenas como /files-api/v1/jobs e /files-api/v1/jobs/{id}, autenticada por JWT interno e HTTPS/443; /metrics e /active-streams permanecem locais em 9443. O emissor PHP deve usar issuer fl-portal e audiences fl-portal-files (download) e fl-portal-files-api (API), compativeis com os defaults agora explicitos no .env.


## Detecção de proteção e nível entregue
POST de nível 3/4 aceita ausência de password na primeira chamada. O worker analisa o original; se precisa aplicar criptografia, retorna awaiting_password para reenvio idempotente com credencial. Origem já criptografada não precisa de senha. Em ready, requested_security_level conserva a política, security_level informa o nível efetivo (2 quando source_encrypted=true), e source_encrypted é resultado interno do worker, nunca parâmetro aceito no POST. PHP só aceita a exceção com esses campos coerentes e contexto autorizado revalidado. JWT /files e log usam nível efetivo 2; a política configurada não é alterada. Manifestos antigos ready continuam com seu nível anterior. Novas intenções usam fingerprintVersion=2, com identidade sem password e HMAC separado para recusar troca de senha após fornecida; manifestos anteriores mantêm comparação legada.
