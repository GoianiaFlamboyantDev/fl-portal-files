# CRUDs e consulta administrativa de segurança

O Moodle controla a política: pasta zero herda a unidade; nível 3 usa senha de unidade e nível 4 usa senha pessoal, igual em todas as unidades. Cifrar/decifrar nível 3 com unidade_id e nível 4 com usuario_id, sem prefixo. O Node recebe o contexto autorizado; não consulta tabelas funcionais nem funções de criptografia.

O navegador recebe o arquivo por fluxo síncrono: PHP aguarda internamente a preparação, libera a sessão e responde com redirecionamento para a cópia pronta. API via HTTPS/443/APISIX; não há página de polling. HEAD/Range/If-Range seguem os contratos HTTP do serviço.

Antes do link de níveis efetivos 3/4, o Moodle preserva em sch_log.tb_arquivo_copia_seguranca o ciphertext vinculado ao UUID da cópia. Snapshot é imutável e não comprova entrega: os registros de tb_arquivo_log representam a transmissão. O Node usa somente seu adaptador de gravação do log, sem acesso à senha histórica do snapshot.

Original já cifrado é identificado sem trocar senha, descriptografar ou recriptografar. A entrega/auditoria passa ao nível efetivo 2, sem snapshot de senha do Portal. Ver 21 - originais-com-senha-preservada.md.

A consulta administrativa do Moodle usa arquivo/view_filecopy_seguranca_detalhes e service_filecopy_seguranca_detalhes. Biblioteca em arquivo/lib/filecopy. Lê documento local até 64 MiB no navegador e envia somente SHA-256 e identificador, quando disponível. Com identificador, permitir consulta do registro autorizado mesmo com hash divergente e sinalizar possível modificação. Somente a correspondência do hash confirma integridade; sem identificador, manter busca exata por hash. Em documento cifrado, o hash permite identificação sem abrir o conteúdo.

Exige permissão do executor e siteadmin ou username em CFG->files_service_audit_admins. Administradores adicionais ficam limitados à tenancy corrente. Service usa POST e sesskey, sem debug, cache ou dados parciais em falhas. A senha vem exclusivamente do snapshot; se ausente, é indisponível. Não usar senha atual nem inferência temporal. A tela mascara o segredo e o limpa após 60 segundos, ao ocultar/sair ou trocar o arquivo.

O contrato de manutenção fica no Moodle em repositorio/crud/arquivo/especificacao_ia/00 - seguranca_portal_files.md. O script 13 é a estrutura para instalação manual, sem conversão de registros. Permissões ficam em portal_files_03_permissoes_consulta.sql no repositório Moodle; não executar scripts no startup. Documentos de especificação usam NN - nome_do_arquivo.md; evidências ficam em subpasta própria.
