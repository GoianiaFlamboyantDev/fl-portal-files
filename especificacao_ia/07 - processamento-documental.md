---
spec_id: FL_PORTAL_FILES-SPEC-007
version: "0.5"
revision: 2026-11-01
status: implementado
scope: fl-portal-files
---

# FL_PORTAL_FILES-SPEC-007 — Processamento documental

Nível 1 não executa estas transformações; aplica streaming conforme 11. Nos níveis 2/3/4, preservar o conteúdo interno e gerar PortalFilesCopyId com o copia_id UUID criado pelo portal-files. Nível 2 identifica; níveis 3 e 4 identificam e depois criptografam com password recebido, já resolvido pelo PHP.

## Matriz documental dos níveis 2/3/4

| Entrada | Identificação | Criptografia de saída | Regra de liberação |
|---|---|---|---|
| DOCX, PPTX | Alteração pontual de ZIP/XML em Node.js | officecrypto-tool, perfil Agile validado | Comparação de partes internas e round-trip criptográfico obrigatórios |
| XLSX | Mesmo mecanismo OOXML | officecrypto-tool | Extensão opcional desta revisão; preservar fórmulas e valores armazenados sem recalcular |
| DOC | POI/POIFS/HPSF, somente propriedades no nível 2 | Worker LibreOffice isolado em 3/4 | Perfil e validação configurável conforme 25 |
| PPT | POI/POIFS/HPSF, somente propriedades | Filtro atual não grava senha de abertura | Nova proteção bloqueada; original já protegido mantém regra de preservação |
| XLS | POI/POIFS/HPSF no nível 2 | Worker LibreOffice isolado em 3/4 | FILEPASS detectado nos bytes; validação de fórmulas e conteúdo conforme 25 |
| DOCM, PPTM, XLSM e variantes/templates | Fora da primeira entrega | Não presumida | Não remover macros nem converter silenciosamente |
| PDF | Apache PDFBox no helper Java | AES-256 nos níveis 3/4 | Metadados e verificação; assinados/protegidos preservados byte a byte; inspeção inconclusiva bloqueada. Contrato em 22 - pdf-e-motivo-preservacao.md |
| Arquivo assinado digitalmente | Não alterar | Avaliação própria | Bloquear transformação; não invalidar assinatura silenciosamente |
| Entrada já criptografada Office suportada | Identificação externa HPSF no envelope OLE; nível 2 | Preservar streams criptográficos, sem decrypt/encrypt | Senha original permanece; bloquear se a identificação não puder ser preservada e verificada |

O officecrypto-tool declara criptografia de DOCX/XLSX/PPTX; seu suporte a descriptografia de formatos antigos não implica suporte a criptografá-los. A API usa buffers, portanto não deve ser tratada como criptografia em streaming. [Documentação do projeto](https://github.com/zurmokeeper/officecrypto-tool).

No POI, `HPSFPropertiesOnlyDocument` permite manipular propriedades sem carregar um modelo de páginas/slides. Seu uso não dispensa a comparação dos streams. [API HPSF](https://poi.apache.org/apidocs/dev/org/apache/poi/hpsf/HPSFPropertiesOnlyDocument.html).

O suporte criptográfico binário do POI depende do formato e algoritmo. Esta especificação não promete AES Agile para DOC/PPT nem permite substituí-lo silenciosamente por RC4. Para OOXML, verificar o perfil efetivamente produzido, sem depender apenas do nome/default da API. [Criptografia no Apache POI](https://poi.apache.org/encryption.html).

## Preservação verificável

### 5.1 Originais

Registrar SHA-256 dos bytes lidos, tamanho, referência e versão de origem. Usar versão imutável ou snapshot; caso a origem mude durante a aquisição, abortar e repetir de forma controlada. Metadados de tamanho/mtime não substituem hash. Nunca sobrescrever original, inclusive em falha ou retry.

### 5.2 Office moderno

Inventariar todas as entradas ZIP e seus hashes sobre bytes descomprimidos. Rejeitar duplicidade de nomes, caminhos ambíguos, ZIP traversal, limites excedidos e XML com entidades externas. Não acessar relações externas.

Alterações permitidas:

1. `docProps/custom.xml`: inserir ou atualizar somente `PortalFilesCopyId`, preservando demais propriedades e tipos, com identificador de propriedade não conflitante.
2. `_rels/.rels`: acrescentar somente o relacionamento necessário, se ausente.
3. `[Content_Types].xml`: acrescentar somente o registro necessário, se ausente.

Todas as outras entradas devem conservar nomes e bytes descomprimidos, incluindo XML de conteúdo, estilos, temas, imagens, anexos e relações. Nas três partes permitidas, comparar estrutura XML e aceitar exclusivamente o delta esperado. Proibido alterar autor, datas, título ou propriedades alheias como efeito colateral.

A representação ZIP pode mudar; isso não autoriza mudança nos conteúdos das entradas. Criptografar o pacote preparado sem abri-lo/salvá-lo por modelo editorial. Descriptografar a saída em ambiente privado e comprovar igualdade byte a byte com o pacote preparado. Depois, validar novamente o manifesto em relação à origem. Senha incorreta deve falhar; o cabeçalho criptográfico deve corresponder ao perfil aprovado.

### 5.3 Office binário

Inventariar a árvore OLE/CFB, streams e hashes. Alterar exclusivamente a propriedade personalizada em `DocumentSummaryInformation`, usando POI/HPSF. Preservar propriedades preexistentes, inclusive as não reconhecidas; se isso não for possível, rejeitar o arquivo.

Todos os streams fora da propriedade autorizada devem manter bytes idênticos. Comparar semanticamente a propriedade alterada; reorganização física de setores OLE não é mudança documental. Se o POI reescrever conteúdo ou outro stream, o teste reprova e a cópia não é publicada. Não usar HWPF/HSLF para abrir e salvar o documento completo apenas para adicionar o identificador.

A nova proteção de DOC/XLS é a exceção controlada detalhada em 25; preservar a identificação pontual e não aplicar regravação ao nível 2. PPT permanece bloqueado para nova senha enquanto o filtro não comprovar proteção de abertura.


## Evidências e aceites
PROC-01: SHA-256 do original completo antes de transformação; nenhum write no original.
PROC-02: cada entrada ZIP não autorizada conserva bytes descomprimidos; partes autorizadas contêm somente delta de propriedade/relacionamento.
PROC-03: streams OLE fora da propriedade permanecem idênticos; propriedade preserva campos anteriores.
PROC-04: níveis 3 e 4 descriptografam exatamente para o pacote preparado; senha incorreta falha e perfil Agile deve ser verificado.
PROC-05: hash final inclui ciphertext; guardar hashes de origem e saída no catálogo e em tb_arquivo_log, sem recalcular a cada Range.
PROC-06: saída abre sem reparo nos clientes homologados; inspeção visual complementa manifesto, não substitui comparação.
PROC-07: assinaturas digitais não podem ser invalidadas silenciosamente; formatos/macros não habilitados falham em transformação, sem conversão.
PROC-08: limites contra ZIP bomb, XML externo, traversal, entrada duplicada, memória e timeout.
PROC-09: officecrypto-tool e POI são dependências fixadas e homologadas antes de produção; capacidades da versão exata precisam de ensaio.
PROC-10: não liberar DOC/PPT criptografado se POI não demonstrar algoritmo/preservação exigidos; nunca downgrade silencioso para RC4 ou nível 2.


## Exceção: original com senha de abertura (2026-10-17)

A detecção é feita nos bytes adquiridos, sem flag de cadastro ou parâmetro do navegador. Se o original já estiver criptografado, a cópia recebe identificação e nível de entrega/auditoria 2, inclusive quando a política solicitada é 3 ou 4. Não descriptografar, não trocar senha, não recriptografar e não gravar snapshot da senha do Portal para essa cópia. Preservar os streams criptografados byte a byte. Ver documento 21, que prevalece sobre regras anteriores de bloqueio/recriptografia de entrada protegida.

## Extensão para senha de formatos binários
Para DOC/XLS/PPT, seguir o contrato 25 do worker isolado. Nível 2 e originais com senha permanecem em POIFS/HPSF. Nova senha usa regravação LibreOffice supervisionada, com recusa se o filtro não proteger a abertura. Esta extensão não altera os perfis OOXML/PDF.
