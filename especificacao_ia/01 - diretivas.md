---
spec_id: FL_PORTAL_FILES-SPEC-001
version: "0.5"
revision: 2026-10-17
status: implementado-validacao-operacional-pendente
scope: fl-portal-files
---

# FL_PORTAL_FILES-SPEC-001 — Diretivas e índice

## Objetivo e estado
Converter a base copiada de portal-media com o menor desvio necessário: HTTP nativo Node.js/CommonJS, HS256, APISIX, proxy transparente e conectores de streams. Acrescentar identificação, criptografia e log substituível. Implementação do fork e integração PHP entregues; detalhes, limites e implantação no documento 14. O banco real não foi alterado.

## Ordem de leitura
1. [02 — Arquitetura](02%20-%20arquitetura.md)
2. [03 — HTTP e tokens](03%20-%20contrato-http-token.md)
3. [04 — Storages](04%20-%20storages.md)
4. [05 — Operação e validação](05%20-%20operacao-e-validacao.md)
5. [06 — Níveis e senhas](06%20-%20regras-funcionais-e-senha.md)
6. [07 — Processamento](07%20-%20processamento-documental.md)
7. [08 — Integração PHP](08%20-%20integracao-portal-my-storage.md)
8. [09 — Estado local e log](09%20-%20fila-auditoria-retencao.md)
9. [10 — Referência SQL do log existente](10%20-%20sch_log.tb_arquivo_log.sql)
10. [11 — Streaming](11%20-%20streaming-e-desempenho.md)
11. [12 — Contrato substituível de gravação](12%20-%20gravacao-log-adaptadores.md)

## Diretivas normativas
DIR-001: PHP/Portal consulta arquivos, pastas, unidades e senhas; verifica permissões e resolve nível efetivo e senha. Envia parâmetros autenticados ao files. portal-files não consulta esses cadastros nem executa funções SQL de criptografia.
DIR-002: pasta.arquivo_nivel_seguranca=0 herda diretamente unidade.arquivo_seguranca_nivel. Níveis efetivos: 1 sem identificação; 2 identificado; 3 identificado e criptografado com senha da unidade; 4 identificado e criptografado com senha do usuário. O valor 0 nunca chega como nível efetivo ao files.
DIR-003: portal-files usa banco somente para gravar log por adaptador. Não usa PostgreSQL para fila, manifestos, cópias, políticas, senhas, consulta de histórico ou recuperação de jobs. Estado técnico durável fica em arquivos privados locais, conforme 09.
DIR-004: serviço prepara e entrega suas cópias via /files. Mídias atuais continuam no portal-media independente. Nível 1 transmite bytes originais por stream; 2/3/4 usam cópia identificada com PortalFilesCopyId gerado pelo files.
DIR-005: originais imutáveis; exceto pelo perfil binário controlado de 25, não converter/reconstruir documentos, inserir marcas visuais ou recomprimir imagens. Criptografia 3/4 altera somente envelope após identificação e verificação do conteúdo.
DIR-006: log compacto obrigatório em 2/3/4, uma linha por cópia cuja entrega começou; sem duplicação por Range. Esquema existente tem 12 campos, incluindo created_at; não possui updated_at, deleted_at ou not_deleted.
DIR-007: toda chamada ao gravador passa por interface de domínio, com PostgreSQL como implementação inicial. Nenhum SQL ou driver pg em handlers, workers documentais ou conectores de storage.
DIR-008: senha é parâmetro interno protegido por TLS, não JWT/URL/log. Segredo em memória por prazo limitado; não persistir senha em texto no banco ou manifesto. Somente o PHP mantém snapshot do ciphertext, conforme 13/14. Nenhum fallback por falha. A exceção explícita para original já criptografado aplica identificação com nível 2, preservando a proteção existente, conforme documento 21.
DIR-009: tabelas/funções dos scripts usuario_senha e tabela de log são tratadas como existentes. Não executar CREATE/ALTER/GRANT, reinstalar pgcrypto ou rodar migrations no startup. Divergências de script/esquema devem ser apontadas e resolvidas em implantação específica.
DIR-010: manter fachada my_storage e URLs de shortcode. Não modificar o projeto portal-media. O PHP integra o serviço files; migrations são entregues para implantação controlada, sem execução automática. Scripts herdados não devem iniciar/atualizar recursos de produção antes da conversão de identidade e configuração.

13. [13 — Migration complementar](13%20-%20snapshot-senha-e-consulta.sql)
14. [14 — Implementação, CRUDs e consulta](14%20-%20implementacao-cruds-e-consulta.md)

## Base consultada
Especificações 0.4 e SQL do log modificado pelo usuário no projeto files; quatro scripts em repositorio/implantacoes/implantacao_a_realizar/usuario_senha: tb_unidade, tb_arquivo_pasta, tb_usuario_arquivo_senha e funcoes_crypto; contrato PHP de short_public_download.php, portal-media_lib.php e my_storage já conferido. Valores privados não integram os artefatos de entrega. SQL não executado.


Atualizacao 2026-10-17: veja [15 — Configuracao e gateway](15%20-%20configuracao-e-gateway.md) para variaveis efetivas, TLS, Google, timeout dos conectores e rotas APISIX. Esta revisao entrega codigo/configuracao; validacao do ambiente apos recriacao/publicacao permanece operacional.

15. [15 — Configuracao e gateway](15%20-%20configuracao-e-gateway.md)

## Manutencao baseada no portal-media

Antes de propor solucoes ou ajustes, consultar as especificacoes e a implementacao equivalente em fl-portal-media/especificacao_ia. Preservar os contratos aplicaveis e justificar as extensoes exclusivas do files.

16. [16 — Integracao Moodle e diagnostico](16%20-%20integracao-moodle-e-diagnostico.md)

17. [17 — API HTTPS padrao e APISIX](17%20-%20api-https-padrao-e-apisix.md)

18. [18 — Download sincrono compativel](18%20-%20download-sincrono-compativel.md)

A interface de download e sincrona para o navegador: nenhum HTML/JS/JSON de progresso. O PHP aguarda a copia no servidor antes de redirecionar, seguindo o padrao media.

19. [19 — PostgreSQL e diagnostico de entrega](19%20-%20postgres-alias-e-diagnostico.md)


## Exceção: original com senha de abertura (2026-10-17)

A detecção é feita nos bytes adquiridos, sem flag de cadastro ou parâmetro do navegador. Se o original já estiver criptografado, a cópia recebe identificação e nível de entrega/auditoria 2, inclusive quando a política solicitada é 3 ou 4. Não descriptografar, não trocar senha, não recriptografar e não gravar snapshot da senha do Portal para essa cópia. Preservar os streams criptografados byte a byte. Ver documento 21, que prevalece sobre regras anteriores de bloqueio/recriptografia de entrada protegida.

21. [21 — Originais com senha preservada](21%20-%20originais-com-senha-preservada.md)

25. [25 — Worker LibreOffice isolado](25%20-%20worker-libreoffice-isolado.md): exceção binária controlada à DIR-005; isolamento, fila, limites e validação configurável.
