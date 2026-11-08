# Originais com senha preservada

## Regra funcional
Quando um original Office suportado já possui criptografia de abertura, não aplicar a senha da unidade (3) ou do usuário (4). Tratar a emissão como nível 2: identificar e auditar, preservando a senha e o conteúdo criptografado. Nível 1 continua original sem transformação. A mesma preservação também habilita entrada criptografada no nível 2.

Não há flag adicional no cadastro. officecrypto-tool.isEncrypted examina o arquivo OLE/CFB adquirido. Entradas inválidas, assinadas ou cujo envelope não possa ser preservado falham sem entrega do original como fallback. Detecção não significa descobrir a senha. Restrições de edição de XML sem criptografia de abertura não equivalem a esta regra; elas continuam preservadas pelo fluxo OOXML normal.

## Identificação e prova de preservação
OOXML criptografado é transportado em OLE/CFB. POI/HPSF acrescenta PortalFilesCopyId na seção personalizada externa de DocumentSummaryInformation, sem abrir ou descriptografar o documento. EncryptionInfo, EncryptedPackage, DataSpaces e todos os demais streams conservam hashes idênticos. DOC/PPT criptografados seguem a mesma regra de propriedade externa; não passam por modelo editorial. O helper verifica a classificação de criptografia e o manifesto de streams antes e depois; rejeita propriedades que não consegue preservar.

O hash total do arquivo muda porque a identificação e a organização do envelope mudam. A senha original e os streams criptográficos permanecem. A identificação externa não é uma assinatura criptográfica; Com identificador, permitir consulta do registro autorizado mesmo com hash divergente e sinalizar possível modificação. Somente a correspondência do hash confirma integridade; sem identificador, manter busca exata por hash.

## Contrato e senhas
Primeiro pedido pode omitir password em 3/4. Se o original não está criptografado, worker retorna awaiting_password e PHP reenvia a senha autorizada na mesma intenção. Se já está protegido, termina com source_encrypted=true, requested_security_level igual à política solicitada e security_level=2. Esses campos são gerados pelo serviço, não aceitos do navegador ou no corpo de criação.

PHP revalida contexto e política, emite token com nível 2 e não salva snapshot da senha de unidade/usuário: ela não foi usada. Registro de auditoria usa nível 2. A senha original é desconhecida pelo Portal; consulta histórica não deve apresentar a senha da unidade/usuário como senha dessa cópia. Política configurada da pasta/unidade permanece 3/4.

Após restart, trabalhos incompletos voltam à análise da origem sem exigir senha antes da detecção. Cópias ready antigas não são reclassificadas; regenerar uma nova intenção se necessário. Não modificar esquemas, grants, credenciais ou dados de produção.

## Validação e implantação
Testes cobrem DOCX/PPTX/XLSX criptografados nos níveis 2/3/4, decrypt com senha original, rejeição da senha do Portal, igualdade dos streams criptográficos, identificação externa, JWT/auditoria nível 2, retomada idempotente de origem sem senha e fluxo PHP sem senha cadastrada. POI possui testes sintéticos de preservação DOC/PPT, também protegidos; homologar documentos reais no Office antes de ampliar os formatos em produção.

Sincronizar código/testes/especificações para servidor. No Debian portal-files: ./web-server.sh recreate; ./web-server.sh health; ./web-server.sh ready. A integração PHP fica no repositório montado do Moodle; não requer mudança de configuração ou do APISIX. Se OPcache não detectar alterações automaticamente, recarregar o serviço web do Moodle conforme procedimento operacional.

## Origem da proteção registrada no download
O evento registrarInicio inclui arquivo_original_protegido, booleano obtido exclusivamente de job.sourceEncrypted, produzido pela inspeção do arquivo. true indica senha/criptografia preexistente preservada, false indica original inspecionado sem essa proteção e null indica informação indisponível. Não derivar esse campo do nível solicitado/efetivo, nem aceitar do navegador. Persistir nos adaptadores PostgreSQL e arquivo e incluir na identidade idempotente do log. Jobs sem o atributo permanecem null. O nível efetivo continua 2 para original protegido; nenhuma senha de origem é conhecida ou registrada. Níveis 3/4 continuam utilizando snapshot da senha aplicada pelo sistema.

Antes de iniciar uma imagem com esse gravador, executar portal_files_05_origem_protecao.sql no banco do log. Não há migração automática nem inferência retroativa. A consulta administrativa diferencia proteção preexistente, senha do sistema, ausência de senha aplicada pelo sistema e informação indisponível.

## Habilitação de senha pessoal por Unidade
arquivo_permite_senha_usuario, boolean NOT NULL DEFAULT false, permite nível 4 na Unidade e nas pastas. Senha pessoal continua global por usuário; habilitação e solicitação inicial consideram a Unidade atual ($USER->tenancy_id). Não solicitar senha pessoal em Unidade desabilitada. Trocar para Unidade habilitada verifica vigência na entrada da página principal. Views ocultam nível 4 desabilitado e services rejeitam envio forjado. Desmarcar a opção retira nível 4 da lista; configurações antigas de nível 4 são entregues com a política de senha da Unidade.

Download nível 4: usar senha pessoal vigente; na ausência, senha da Unidade com nível efetivo 3, snapshot e chave da Unidade. Sem ambas, o worker preserva primeiro qualquer proteção preexistente; para original sem proteção, prepara somente aviso-protecao-arquivo.txt contendo “É preciso definir uma senha para proteção dos arquivos desta Unidade. Procure o Administrador da Unidade para que ele possa orientá-lo.”. O portal-files envia esse aviso por stream com MIME text/plain e nome .txt. Não entrega conteúdo do documento sem a proteção exigida, não cria snapshot e não registra o aviso como download do documento. O aviso é autorizado por token vinculado ao job e à política. Nenhuma senha entra em log, JWT ou estado persistido do job.

## PDF e motivo de preservação
Ler `22 - pdf-e-motivo-preservacao.md`. PDF assinado/protegido segue a exceção de preservação byte a byte; a propriedade externa HPSF é exclusiva do fluxo Office. Aplicar o novo campo de motivo conforme o script 23/canônico 07 antes da imagem nova.
