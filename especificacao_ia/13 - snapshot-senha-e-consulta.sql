-- Instalação manual da estrutura atual; sem conversão de dados.
BEGIN;
ALTER TABLE sch_portal.tb_unidade ALTER COLUMN arquivo_senha TYPE text;
CREATE SCHEMA IF NOT EXISTS sch_log;
CREATE TABLE IF NOT EXISTS sch_log.tb_arquivo_copia_seguranca (
    id bigserial PRIMARY KEY,
    copia_id uuid NOT NULL UNIQUE,
    unidade_id bigint NOT NULL REFERENCES sch_portal.tb_unidade(id),
    usuario_id integer NOT NULL,
    nivel_seguranca smallint NOT NULL CHECK (nivel_seguranca IN (3, 4)),
    senha_crypto text NOT NULL CHECK (senha_crypto <> ''),
    created_at timestamp NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
);
COMMENT ON TABLE sch_log.tb_arquivo_copia_seguranca IS
    'Senha cifrada imutável vinculada à cópia. Não comprova entrega; consultar tb_arquivo_log.';
COMMENT ON COLUMN sch_log.tb_arquivo_copia_seguranca.unidade_id IS
    'Unidade histórica da preparação; chave de abertura somente no nível 3. Nível 4 usa usuario_id.';
COMMENT ON COLUMN sch_log.tb_arquivo_copia_seguranca.senha_crypto IS
    'Ciphertext original: nível 3 com chave unidade_id; nível 4 com chave usuario_id. Sem prefixo.';
CREATE OR REPLACE FUNCTION sch_log.fn_arquivo_copia_seguranca_imutavel()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW IS DISTINCT FROM OLD THEN
        RAISE EXCEPTION 'Snapshot de segurança da cópia é imutável';
    END IF;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS tr_arquivo_copia_seguranca_imutavel ON sch_log.tb_arquivo_copia_seguranca;
CREATE TRIGGER tr_arquivo_copia_seguranca_imutavel BEFORE UPDATE ON sch_log.tb_arquivo_copia_seguranca
    FOR EACH ROW EXECUTE FUNCTION sch_log.fn_arquivo_copia_seguranca_imutavel();
ALTER TABLE sch_log.tb_arquivo_copia_seguranca ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS arquivo_copia_seguranca_unidade ON sch_log.tb_arquivo_copia_seguranca;
CREATE POLICY arquivo_copia_seguranca_unidade ON sch_log.tb_arquivo_copia_seguranca
    FOR ALL TO gp_unidade_usr
    USING (CURRENT_USER = concat('user_', unidade_id))
    WITH CHECK (CURRENT_USER = concat('user_', unidade_id));
ALTER TABLE sch_log.tb_arquivo_copia_seguranca OWNER TO db_owner;
GRANT USAGE ON SCHEMA sch_log TO gp_unidade_usr;
GRANT SELECT, INSERT, UPDATE ON sch_log.tb_arquivo_copia_seguranca TO gp_unidade_usr;
GRANT USAGE ON SEQUENCE sch_log.tb_arquivo_copia_seguranca_id_seq TO gp_unidade_usr;
CREATE INDEX IF NOT EXISTS idx_tb_arquivo_log_hash_baixado ON sch_log.tb_arquivo_log (arquivo_baixado_hash);
GRANT SELECT ON sch_log.tb_arquivo_log TO gp_unidade_usr;
COMMIT;
