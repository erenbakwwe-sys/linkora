/**
 * Row level security policies (idempotent; safe to run on every migration).
 *
 * - `app.bypass_rls = 'on'` (transaction/session setting) lets trusted system code (login,
 *   token refresh, inbound webhooks, bootstrap) work across tenants. It is only ever set by
 *   DatabaseService for code paths wrapped in runAsSystem().
 * - The tenants table is readable without a tenant context. The access check
 *   app.is_accessible_tenant() reads the tenant tree; with RLS on that read it recursed into itself.
 * - Inserts are allowed for the current tenant and its sub-tenants.
 */
export const RLS_TENANT_TABLES = [
  'users', 'teams', 'api_keys', 'sso_connections', 'projects',
  'questionnaires', 'lead_batches', 'leads', 'lead_provenance',
  'lead_consents', 'quarantine_records', 'lead_events', 'lead_scores',
  'lead_outcomes', 'buyers', 'pings', 'posts', 'waterfall_runs',
  'lead_sales', 'price_lists', 'wallets', 'ledger_entries',
  'metering_events', 'returns', 'credit_notes', 'invoices',
  'number_pools', 'campaigns', 'call_lists', 'wrapup_codes',
  'calls', 'call_recordings', 'transcripts', 'agent_sessions',
  'agent_status_log', 'callbacks', 'dnc_entries', 'outbox_events',
  'webhook_endpoints', 'webhook_deliveries', 'shifts', 'time_entries',
  'leave_requests', 'bonus_rules', 'bonus_awards', 'announcements',
  'chat_channels', 'chat_messages', 'topup_requests', 'user_invites', 'legal_acceptances',
];

export const RLS_POLICY_SQL = `
CREATE SCHEMA IF NOT EXISTS app;

CREATE OR REPLACE FUNCTION app.rls_bypass() RETURNS BOOLEAN AS $$
  SELECT COALESCE(current_setting('app.bypass_rls', true), '') = 'on';
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION app.current_tenant_id() RETURNS UUID AS $$
BEGIN
    RETURN NULLIF(current_setting('app.current_tenant_id', true), '')::UUID;
END;
$$ LANGUAGE plpgsql STABLE;

CREATE OR REPLACE FUNCTION app.is_accessible_tenant(row_tenant_id UUID) RETURNS BOOLEAN AS $$
DECLARE
    cur_tenant UUID;
BEGIN
    IF app.rls_bypass() THEN
        RETURN TRUE;
    END IF;
    cur_tenant := app.current_tenant_id();
    IF cur_tenant IS NULL OR row_tenant_id IS NULL THEN
        RETURN FALSE;
    END IF;
    IF row_tenant_id = cur_tenant THEN
        RETURN TRUE;
    END IF;
    RETURN EXISTS (
        WITH RECURSIVE tenant_tree AS (
            SELECT id FROM tenants WHERE parent_tenant_id = cur_tenant
            UNION ALL
            SELECT t.id FROM tenants t INNER JOIN tenant_tree tt ON t.parent_tenant_id = tt.id
        )
        SELECT 1 FROM tenant_tree WHERE id = row_tenant_id
    );
END;
$$ LANGUAGE plpgsql STABLE;

DO $rls$
DECLARE
    tbl text;
    tables text[] := ARRAY[${RLS_TENANT_TABLES.map((t) => `'${t}'`).join(', ')}];
BEGIN
    FOREACH tbl IN ARRAY tables LOOP
        IF to_regclass('public.' || tbl) IS NULL THEN
            CONTINUE;
        END IF;
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
        EXECUTE format('DROP POLICY IF EXISTS %I_tenant_isolation ON %I;', tbl, tbl);
        EXECUTE format('DROP POLICY IF EXISTS %I_tenant_insert ON %I;', tbl, tbl);
        EXECUTE format('CREATE POLICY %I_tenant_isolation ON %I FOR ALL USING (app.is_accessible_tenant(tenant_id));', tbl, tbl);
        EXECUTE format('CREATE POLICY %I_tenant_insert ON %I FOR INSERT WITH CHECK (app.is_accessible_tenant(tenant_id));', tbl, tbl);
    END LOOP;
END;
$rls$;

ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenants_isolation ON tenants;
DROP POLICY IF EXISTS tenants_select ON tenants;
DROP POLICY IF EXISTS tenants_insert ON tenants;
DROP POLICY IF EXISTS tenants_update ON tenants;
DROP POLICY IF EXISTS tenants_delete ON tenants;
CREATE POLICY tenants_select ON tenants FOR SELECT USING (true);
CREATE POLICY tenants_insert ON tenants FOR INSERT WITH CHECK (app.rls_bypass() OR app.is_accessible_tenant(parent_tenant_id));
CREATE POLICY tenants_update ON tenants FOR UPDATE USING (app.rls_bypass() OR app.is_accessible_tenant(id));
CREATE POLICY tenants_delete ON tenants FOR DELETE USING (app.rls_bypass());
`;

/** Idempotent schema additions used by the application (safe to run repeatedly). */
export const SCHEMA_PATCH_SQL = `

ALTER TABLE users ADD COLUMN IF NOT EXISTS display_name VARCHAR(150);
ALTER TABLE users ADD COLUMN IF NOT EXISTS team VARCHAR(100);
ALTER TABLE users ADD COLUMN IF NOT EXISTS caller_id_number VARCHAR(50);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS revenue_share_percent NUMERIC(5, 2) NOT NULL DEFAULT 70;

CREATE TABLE IF NOT EXISTS topup_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    amount_eur NUMERIC(12, 2) NOT NULL,
    reference_code VARCHAR(50) NOT NULL,
    sender_name VARCHAR(200) NOT NULL,
    notes TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    created_by UUID REFERENCES users(id),
    approved_by UUID REFERENCES users(id),
    approved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE topup_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE topup_requests FORCE ROW LEVEL SECURITY;
DO $tp$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'topup_requests' AND policyname = 'topup_requests_tenant_isolation') THEN
        CREATE POLICY topup_requests_tenant_isolation ON topup_requests FOR ALL USING (app.is_accessible_tenant(tenant_id));
    END IF;
END;
$tp$;

-- E-mail addresses are unique across all companies (login by e-mail must never be ambiguous).
-- Answers only yes/no; row level security is lifted for this one lookup and restored afterwards.
CREATE SCHEMA IF NOT EXISTS app;
CREATE OR REPLACE FUNCTION app.email_in_use(check_email TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql VOLATILE AS $fn$
DECLARE
    prev TEXT := COALESCE(current_setting('app.bypass_rls', true), '');
    taken BOOLEAN;
BEGIN
    PERFORM set_config('app.bypass_rls', 'on', true);
    SELECT EXISTS (SELECT 1 FROM users WHERE LOWER(email) = LOWER(check_email)) INTO taken;
    PERFORM set_config('app.bypass_rls', prev, true);
    RETURN taken;
EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('app.bypass_rls', prev, true);
    RAISE;
END;
$fn$;

-- Multi-company platform -------------------------------------------------------------------
-- Standard products (Photovoltaik, Treppenlift, …) are shared, read-only templates for every company.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS is_template BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS is_platform_customer BOOLEAN NOT NULL DEFAULT false;
DO $tpl$
BEGIN
    PERFORM set_config('app.bypass_rls', 'on', true);
    UPDATE projects SET is_template = true
     WHERE id::text LIKE 'cccccccc-0000-0000-0000-%' AND is_template = false;
    PERFORM set_config('app.bypass_rls', '', true);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'projects' AND policyname = 'projects_template_read') THEN
        CREATE POLICY projects_template_read ON projects FOR SELECT USING (is_template);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'questionnaires' AND policyname = 'questionnaires_template_read') THEN
        CREATE POLICY questionnaires_template_read ON questionnaires FOR SELECT
            USING (EXISTS (SELECT 1 FROM projects p WHERE p.id = questionnaires.project_id AND p.is_template));
    END IF;
END;
$tpl$;

-- Invitation links (only the SHA-256 of the token is stored)
CREATE TABLE IF NOT EXISTS user_invites (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash VARCHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE user_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_invites FORCE ROW LEVEL SECURITY;
DO $inv$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'user_invites' AND policyname = 'user_invites_tenant_isolation') THEN
        CREATE POLICY user_invites_tenant_isolation ON user_invites FOR ALL USING (app.is_accessible_tenant(tenant_id));
    END IF;
END;
$inv$;

-- Each company's own buyer / telephony credentials. Secrets are AES-256-GCM encrypted by the API.
CREATE TABLE IF NOT EXISTS tenant_integrations (
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    provider VARCHAR(30) NOT NULL,
    settings JSONB NOT NULL DEFAULT '{}',
    secrets_enc TEXT,
    updated_by UUID,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, provider)
);
ALTER TABLE tenant_integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_integrations FORCE ROW LEVEL SECURITY;
DO $ti$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'tenant_integrations' AND policyname = 'tenant_integrations_own') THEN
        -- strictly the company itself (not a parent company)
        CREATE POLICY tenant_integrations_own ON tenant_integrations FOR ALL
            USING (app.rls_bypass() OR tenant_id = app.current_tenant_id())
            WITH CHECK (app.rls_bypass() OR tenant_id = app.current_tenant_id());
    END IF;
END;
$ti$;

-- Companies on the platform hand their leads to the platform operator, who forwards them and
-- decides their status. Set to true to let a company send to buyers and manage status itself.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS direct_delivery_allowed BOOLEAN NOT NULL DEFAULT false;

-- Hanse Wasserfilter: the platform operator's own product. Companies hand leads over (we call:
-- free water analysis, follow-up 2-3 days later) or call themselves; commission per sale.
DO $hanse$
DECLARE
    platform UUID;
BEGIN
    PERFORM set_config('app.bypass_rls', 'on', true);
    SELECT id INTO platform FROM tenants WHERE id = '11111111-1111-1111-1111-111111111111';
    IF platform IS NOT NULL THEN
        INSERT INTO projects (id, tenant_id, name, slug, description, icon, is_template)
        VALUES ('cccccccc-0000-0000-0000-000000000007', platform, 'Hanse Wasserfilter', 'hansewasserfilter',
                'Kostenlose Wasseranalyse und Wasserfilter (eigenes Produkt)', 'Droplets', true)
        ON CONFLICT (id) DO NOTHING;
        INSERT INTO questionnaires (id, project_id, tenant_id, name)
        VALUES ('dddddddd-0000-0000-0000-000000000007', 'cccccccc-0000-0000-0000-000000000007', platform, 'Standardfragebogen Hanse Wasserfilter')
        ON CONFLICT (id) DO NOTHING;
        INSERT INTO questionnaire_versions (id, questionnaire_id, version, status)
        VALUES ('eeeeeeee-0000-0000-0000-000000000007', 'dddddddd-0000-0000-0000-000000000007', 1, 'PUBLISHED')
        ON CONFLICT DO NOTHING;
        -- call outcomes for every company that has none for this product yet
        INSERT INTO wrapup_codes (tenant_id, project_id, code, label, category, counts_as_conversion)
        SELECT t.id, 'cccccccc-0000-0000-0000-000000000007', c.code, c.label, c.category, c.conv
          FROM tenants t
         CROSS JOIN (VALUES
             ('ANALYSE_VEREINBART', 'Wasseranalyse vereinbart', 'POSITIVE', false),
             ('ANALYSE_DURCHGEFUEHRT', 'Wasseranalyse durchgeführt', 'POSITIVE', false),
             ('VERKAUF', 'Wasserfilter verkauft', 'POSITIVE', true),
             ('RUECKRUF_GEWUENSCHT', 'Rückruf gewünscht', 'RETRY', false),
             ('NICHT_ERREICHT', 'Nicht erreicht / Mailbox', 'RETRY', false),
             ('KEIN_INTERESSE', 'Kein Interesse', 'NEGATIVE', false)
         ) AS c(code, label, category, conv)
         WHERE NOT EXISTS (SELECT 1 FROM wrapup_codes w WHERE w.tenant_id = t.id AND w.project_id = 'cccccccc-0000-0000-0000-000000000007');
    END IF;
    PERFORM set_config('app.bypass_rls', '', true);
END;
$hanse$;

-- Two-factor sign-in (TOTP). The secret is encrypted by the API; recovery codes are stored as SHA-256.
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret_enc TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_enabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_recovery JSONB;
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_enabled_at TIMESTAMPTZ;

-- Acceptance of the platform terms (AGB) and the data processing agreement (AVV, Art. 28 DSGVO)
CREATE TABLE IF NOT EXISTS legal_acceptances (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    user_email VARCHAR(255),
    document VARCHAR(20) NOT NULL,
    version VARCHAR(40) NOT NULL,
    accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    client_ip VARCHAR(64),
    user_agent TEXT
);
CREATE INDEX IF NOT EXISTS idx_legal_acceptances_tenant ON legal_acceptances(tenant_id, document, version);
ALTER TABLE legal_acceptances ENABLE ROW LEVEL SECURITY;
ALTER TABLE legal_acceptances FORCE ROW LEVEL SECURITY;
DO $la$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'legal_acceptances' AND policyname = 'legal_acceptances_tenant_isolation') THEN
        CREATE POLICY legal_acceptances_tenant_isolation ON legal_acceptances FOR ALL USING (app.is_accessible_tenant(tenant_id));
    END IF;
END;
$la$;
-- Billing data of a company (credit notes for Hanse commissions; for the platform company: issuer)
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS billing JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Hanse Wasserfilter: advisors who do the free water analysis, their appointments, filter models,
-- credit notes for paid-out commissions
CREATE TABLE IF NOT EXISTS hanse_advisors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name VARCHAR(120) NOT NULL,
    phone VARCHAR(40),
    postal_prefixes VARCHAR(200),
    work_start SMALLINT NOT NULL DEFAULT 9,
    work_end SMALLINT NOT NULL DEFAULT 18,
    workdays VARCHAR(20) NOT NULL DEFAULT '1,2,3,4,5',
    slot_minutes SMALLINT NOT NULL DEFAULT 60,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS hanse_appointments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    advisor_id UUID NOT NULL REFERENCES hanse_advisors(id) ON DELETE RESTRICT,
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'BOOKED',
    note TEXT,
    sms_status VARCHAR(20),
    sms_error TEXT,
    created_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_hanse_appointments_advisor ON hanse_appointments(advisor_id, starts_at);
CREATE INDEX IF NOT EXISTS idx_hanse_appointments_lead ON hanse_appointments(lead_id);
CREATE TABLE IF NOT EXISTS hanse_filter_models (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name VARCHAR(120) NOT NULL,
    list_price NUMERIC(10, 2),
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE SEQUENCE IF NOT EXISTS hanse_credit_note_seq;
CREATE TABLE IF NOT EXISTS hanse_payouts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    number VARCHAR(40) NOT NULL UNIQUE,
    amount_net NUMERIC(12, 2) NOT NULL,
    vat_rate NUMERIC(5, 2) NOT NULL DEFAULT 0,
    vat NUMERIC(12, 2) NOT NULL DEFAULT 0,
    amount_gross NUMERIC(12, 2) NOT NULL,
    items JSONB NOT NULL DEFAULT '[]'::jsonb,
    recipient JSONB NOT NULL DEFAULT '{}'::jsonb,
    issuer JSONB NOT NULL DEFAULT '{}'::jsonb,
    paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    paid_by VARCHAR(255)
);
CREATE INDEX IF NOT EXISTS idx_hanse_payouts_tenant ON hanse_payouts(tenant_id, paid_at DESC);

-- Applications of call centers that want to join (public form); only the platform reads them
CREATE TABLE IF NOT EXISTS partner_applications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company VARCHAR(200) NOT NULL,
    contact_name VARCHAR(120) NOT NULL,
    email VARCHAR(255) NOT NULL,
    phone VARCHAR(40),
    agents INTEGER,
    message TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'NEU',
    tenant_id UUID REFERENCES tenants(id) ON DELETE SET NULL,
    client_ip VARCHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    decided_at TIMESTAMPTZ,
    decided_by VARCHAR(255)
);

DO $hx$
DECLARE
    tbl text;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['hanse_advisors', 'hanse_appointments', 'hanse_filter_models', 'hanse_payouts'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = tbl AND policyname = tbl || '_tenant_isolation') THEN
            EXECUTE format('CREATE POLICY %I ON %I FOR ALL USING (app.is_accessible_tenant(tenant_id))', tbl || '_tenant_isolation', tbl);
        END IF;
    END LOOP;
    ALTER TABLE partner_applications ENABLE ROW LEVEL SECURITY;
    ALTER TABLE partner_applications FORCE ROW LEVEL SECURITY;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'partner_applications' AND policyname = 'partner_applications_system_only') THEN
        CREATE POLICY partner_applications_system_only ON partner_applications FOR ALL USING (app.rls_bypass());
    END IF;
END;
$hx$;
-- Telephony resale: phone numbers bought from the carrier and sold to the companies, prices per
-- minute (landline / mobile), purchase prices for the margin report
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS minute_rate_mobile_eur NUMERIC(10, 4);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS minute_rate_landline_eur NUMERIC(10, 4);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS number_monthly_eur NUMERIC(10, 2);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS number_holder JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE calls ADD COLUMN IF NOT EXISTS destination_type VARCHAR(20);
ALTER TABLE calls ADD COLUMN IF NOT EXISTS provider_cost_eur NUMERIC(12, 4);
ALTER TABLE calls ADD COLUMN IF NOT EXISTS charged BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS platform_settings (
    key VARCHAR(60) PRIMARY KEY,
    value JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by VARCHAR(255)
);

CREATE TABLE IF NOT EXISTS phone_numbers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    e164 VARCHAR(20) NOT NULL,
    number_type VARCHAR(20) NOT NULL DEFAULT 'local',
    locality VARCHAR(120),
    provider VARCHAR(20) NOT NULL DEFAULT 'telnyx',
    provider_order_id VARCHAR(80),
    provider_number_id VARCHAR(80),
    requirement_group_id VARCHAR(80),
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    status_detail TEXT,
    monthly_price_eur NUMERIC(10, 2) NOT NULL,
    setup_price_eur NUMERIC(10, 2) NOT NULL DEFAULT 0,
    monthly_cost NUMERIC(10, 4),
    upfront_cost NUMERIC(10, 4),
    cost_currency VARCHAR(3),
    assigned_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    next_billing_at TIMESTAMPTZ,
    created_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    activated_at TIMESTAMPTZ,
    released_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_phone_numbers_tenant ON phone_numbers(tenant_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_phone_numbers_live ON phone_numbers(e164) WHERE status IN ('PENDING', 'ACTIVE');

DO $tel$
BEGIN
    ALTER TABLE phone_numbers ENABLE ROW LEVEL SECURITY;
    ALTER TABLE phone_numbers FORCE ROW LEVEL SECURITY;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'phone_numbers' AND policyname = 'phone_numbers_tenant_isolation') THEN
        CREATE POLICY phone_numbers_tenant_isolation ON phone_numbers FOR ALL USING (app.is_accessible_tenant(tenant_id));
    END IF;
    ALTER TABLE platform_settings ENABLE ROW LEVEL SECURITY;
    ALTER TABLE platform_settings FORCE ROW LEVEL SECURITY;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'platform_settings' AND policyname = 'platform_settings_system_only') THEN
        CREATE POLICY platform_settings_system_only ON platform_settings FOR ALL USING (app.rls_bypass());
    END IF;
END;
$tel$;
-- Failed sign-in attempts (limit against password guessing); only read by the API as system
CREATE TABLE IF NOT EXISTS login_attempts (
    id BIGSERIAL PRIMARY KEY,
    key VARCHAR(200) NOT NULL,
    at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_login_attempts_key ON login_attempts(key, at);
DO $la2$
BEGIN
    ALTER TABLE login_attempts ENABLE ROW LEVEL SECURITY;
    ALTER TABLE login_attempts FORCE ROW LEVEL SECURITY;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'login_attempts' AND policyname = 'login_attempts_system_only') THEN
        CREATE POLICY login_attempts_system_only ON login_attempts FOR ALL USING (app.rls_bypass());
    END IF;
END;
$la2$;
-- SIP access per company on the platform's carrier account (calls are billed from the wallet)
CREATE TABLE IF NOT EXISTS sip_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
    provider VARCHAR(20) NOT NULL DEFAULT 'telnyx',
    provider_connection_id VARCHAR(80) NOT NULL,
    user_name VARCHAR(64) NOT NULL,
    password_enc TEXT NOT NULL,
    active BOOLEAN NOT NULL DEFAULT true,
    blocked_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sip_accounts_connection ON sip_accounts(provider_connection_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_calls_provider_record ON calls(telephony_provider, provider_call_id) WHERE provider_call_id IS NOT NULL AND telephony_provider = 'TELNYX_SIP';
DO $sip$
BEGIN
    ALTER TABLE sip_accounts ENABLE ROW LEVEL SECURITY;
    ALTER TABLE sip_accounts FORCE ROW LEVEL SECURITY;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'sip_accounts' AND policyname = 'sip_accounts_tenant_isolation') THEN
        CREATE POLICY sip_accounts_tenant_isolation ON sip_accounts FOR ALL USING (app.is_accessible_tenant(tenant_id));
    END IF;
END;
$sip$;
`;
