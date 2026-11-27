-- Portal Files 0.5: REFERENCIA DOCUMENTAL DO ESQUEMA JA EXISTENTE.
-- Nao executar CREATE/ALTER no startup; nao e migration.
-- Núcleo histórico acrescido dos campos de proteção e motivo de preservação.
-- CHECK esperado aceita nivel 4. Nenhum trigger generico e exigido.
-- A existencia das tabelas e premissa; compatibilidade real nao foi consultada.
-- Corpo integral comentado para impedir recriacao acidental.
/*
CREATE TABLE sch_log.tb_arquivo_log (
    id bigserial NOT NULL,
    arquivo_id bigint NOT NULL,
    usuario_id INT NOT NULL,
    copia_id uuid NOT NULL,
    nivel_seguranca smallint NOT NULL,
    arquivo_original_protegido boolean,
    arquivo_original_motivo_preservacao text,
    arquivo_versao bigint NOT NULL,
    arquivo_original_hash bytea NOT NULL,
    arquivo_baixado_hash bytea NOT NULL,
    iniciado_em timestamp NOT NULL,
    concluido_em timestamp NULL,
    situacao varchar(16) DEFAULT 'iniciado' NOT NULL,
    created_at timestamp NOT NULL,
    CONSTRAINT pk_tb_arquivo_log PRIMARY KEY (id),
    CONSTRAINT uq_tb_arquivo_log_copia UNIQUE (copia_id),
    CONSTRAINT fk_tb_arquivo_log_arquivo FOREIGN KEY (arquivo_id)
        REFERENCES sch_geral.tb_arquivo(id) ON DELETE RESTRICT,
    CONSTRAINT ck_tb_arquivo_log_identificadores CHECK
        (arquivo_id > 0 AND usuario_id > 0 AND arquivo_versao >= 0),
    CONSTRAINT ck_tb_arquivo_log_nivel CHECK (nivel_seguranca IN (2, 3, 4)),
    CONSTRAINT ck_tb_arquivo_log_hashes CHECK
        (octet_length(arquivo_original_hash) = 32 AND octet_length(arquivo_baixado_hash) = 32),
    CONSTRAINT ck_tb_arquivo_log_situacao CHECK
        (situacao IN ('iniciado', 'parcial', 'concluido', 'inconclusivo')),
    CONSTRAINT ck_tb_arquivo_log_conclusao CHECK (
        (situacao = 'concluido' AND concluido_em IS NOT NULL AND concluido_em >= iniciado_em)
        OR (situacao <> 'concluido' AND concluido_em IS NULL)
    )
);
CREATE INDEX idx_tb_arquivo_log_arquivo_data
    ON sch_log.tb_arquivo_log USING btree (arquivo_id, iniciado_em DESC);
CREATE INDEX idx_tb_arquivo_log_usuario_data
    ON sch_log.tb_arquivo_log USING btree (usuario_id, iniciado_em DESC);

COMMENT ON TABLE sch_log.tb_arquivo_log IS
'Log compacto dos niveis 2/3/4: uma linha por copia com entrega iniciada. Retomadas e Range reutilizam a linha. Dados cadastrais sao consultados apenas pelo Portal, por arquivo_id. Conclusao exige evidencia de envio integral pelo servidor; nao comprova leitura humana. Sem senhas, tokens, paths ou detalhes por requisicao.';
COMMENT ON COLUMN sch_log.tb_arquivo_log.id IS 'Sequencial e chave primaria no padrao do projeto.';
COMMENT ON COLUMN sch_log.tb_arquivo_log.arquivo_id IS 'ID recebido do Portal, referenciando sch_geral.tb_arquivo; exclusao fisica restrita para preservar rastreabilidade.';
COMMENT ON COLUMN sch_log.tb_arquivo_log.usuario_id IS 'ID INT do usuario autenticado do Portal, recebido como parametro validado.';
COMMENT ON COLUMN sch_log.tb_arquivo_log.copia_id IS 'UUID gerado exclusivamente pelo portal-files e gravado em PortalFilesCopyId; unico por copia, sem exclusao logica.';
COMMENT ON COLUMN sch_log.tb_arquivo_log.nivel_seguranca IS 'Nivel efetivamente aplicado no momento da preparacao: 2 rastreado; 3 rastreado e criptografado com senha da Unidade; 4 rastreado e criptografado com senha do Usuário';
COMMENT ON COLUMN sch_log.tb_arquivo_log.arquivo_versao IS 'Snapshot de sch_geral.tb_arquivo.version_nr na preparacao. Versao do registro, nao garantia isolada da versao binaria.';
COMMENT ON COLUMN sch_log.tb_arquivo_log.arquivo_original_hash IS 'SHA-256 do original completo estavel, em 32 bytes binarios; nao presumir algoritmo de tb_arquivo.sign_hash.';
COMMENT ON COLUMN sch_log.tb_arquivo_log.arquivo_baixado_hash IS 'SHA-256 da copia final completa em 32 bytes; inclui criptografia nos niveis 3 e 4; nao e hash do Range.';
COMMENT ON COLUMN sch_log.tb_arquivo_log.iniciado_em IS 'Primeiro GET autorizado da copia, antes de enviar bytes, em UTC. HEAD/preparacao nao criam log.';
COMMENT ON COLUMN sch_log.tb_arquivo_log.concluido_em IS 'Primeira conclusao integral comprovada no servidor, em UTC; null se apenas parcial ou desconhecida.';
COMMENT ON COLUMN sch_log.tb_arquivo_log.situacao IS 'Estado agregado: iniciado, parcial, concluido ou inconclusivo. Range isolado nao comprova conclusao integral.';
COMMENT ON COLUMN sch_log.tb_arquivo_log.created_at IS 'Data/hora de criacao do registro, em UTC, conforme controle do projeto.';

-- Conversao: INSERT parametrizado com Buffer de 32 bytes ou decode($1, 'hex').
-- Consulta legivel somente no Portal/DBA, nunca no files: SELECT encode(arquivo_original_hash, 'hex'),
-- encode(arquivo_baixado_hash, 'hex') FROM sch_log.tb_arquivo_log;
-- Nao criar indice em hashes antes de haver consulta frequente medida.
*/
-- O adaptador escreve somente log com SQL parametrizado; ver especificacao 12.
-- Leitura de historico, cadastros e fn_decrypt_text pertence ao PHP/Portal.
-- Se existir no banco ck_tb_arquivo_log_exclusao ou trigger dependente dos campos
-- removidos, o mantenedor deve validar/ajustar em implantacao especifica.
-- Nenhum ajuste operacional e executado por este arquivo.
