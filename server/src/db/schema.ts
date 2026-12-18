/** Esquema relacional (idempotente). */
export const SCHEMA_SQL = /* sql */ `
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('admin','gestor','engenheiro','tecnico','inspetor','visualizador')),
  active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS equipment (
  id                 SERIAL PRIMARY KEY,
  asset_code         TEXT NOT NULL UNIQUE,
  tag                TEXT NOT NULL UNIQUE,
  name               TEXT NOT NULL,
  category           TEXT NOT NULL,
  manufacturer       TEXT,
  model              TEXT,
  serial_number      TEXT,
  manufacture_year   INTEGER,
  location           TEXT,
  sector             TEXT,
  technician_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  power_kw           NUMERIC,
  voltage_v          NUMERIC,
  current_a          NUMERIC,
  rpm                NUMERIC,
  temp_normal_c      NUMERIC,
  pressure_bar       NUMERIC,
  vibration_ref_mms  NUMERIC,
  operating_hours    NUMERIC NOT NULL DEFAULT 0,
  installed_at       DATE,
  useful_life_years  NUMERIC,
  status             TEXT NOT NULL DEFAULT 'operacao' CHECK (status IN ('operacao','manutencao','parado','desativado')),
  model_kind         TEXT NOT NULL DEFAULT 'motor',
  notes              TEXT,
  is_demo            BOOLEAN NOT NULL DEFAULT FALSE,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sensor_limits (
  id           SERIAL PRIMARY KEY,
  equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  variable     TEXT NOT NULL,
  unit         TEXT NOT NULL,
  warn_low     DOUBLE PRECISION,
  warn_high    DOUBLE PRECISION,
  alarm_low    DOUBLE PRECISION,
  alarm_high   DOUBLE PRECISION,
  UNIQUE (equipment_id, variable)
);

CREATE TABLE IF NOT EXISTS measurements (
  id           BIGSERIAL PRIMARY KEY,
  equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  variable     TEXT NOT NULL,
  value        DOUBLE PRECISION NOT NULL,
  unit         TEXT NOT NULL,
  source       TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','csv','mqtt','inspecao','api')),
  measured_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  is_demo      BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_meas_eq_var_time ON measurements (equipment_id, variable, measured_at);

CREATE TABLE IF NOT EXISTS inspections (
  id              SERIAL PRIMARY KEY,
  equipment_id    INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  inspector_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  performed_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  condition       TEXT NOT NULL CHECK (condition IN ('normal','atencao','alerta','critico')),
  summary         TEXT NOT NULL,
  findings        TEXT,
  recommendations TEXT,
  checklist       JSONB NOT NULL DEFAULT '[]',
  readings        JSONB NOT NULL DEFAULT '[]',
  is_demo         BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS maintenance_plans (
  id                 SERIAL PRIMARY KEY,
  equipment_id       INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  title              TEXT NOT NULL,
  procedure          TEXT,
  frequency_type     TEXT NOT NULL CHECK (frequency_type IN ('dias','semanas','meses','horas')),
  frequency_value    INTEGER NOT NULL CHECK (frequency_value > 0),
  checklist          JSONB NOT NULL DEFAULT '[]',
  responsible_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  estimated_minutes  INTEGER,
  materials          TEXT,
  tools              TEXT,
  approval_criteria  TEXT,
  last_done_at       TIMESTAMPTZ,
  last_done_hours    NUMERIC,
  next_due_at        TIMESTAMPTZ,
  next_due_hours     NUMERIC,
  active             BOOLEAN NOT NULL DEFAULT TRUE,
  is_demo            BOOLEAN NOT NULL DEFAULT FALSE,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS work_orders (
  id              SERIAL PRIMARY KEY,
  number          TEXT NOT NULL UNIQUE,
  equipment_id    INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  plan_id         INTEGER REFERENCES maintenance_plans(id) ON DELETE SET NULL,
  type            TEXT NOT NULL CHECK (type IN ('corretiva','preventiva','preditiva','inspecao')),
  description     TEXT NOT NULL,
  priority        TEXT NOT NULL CHECK (priority IN ('baixa','media','alta','urgente')),
  status          TEXT NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta','aguardando_aprovacao','em_execucao','aguardando_pecas','concluida','cancelada')),
  is_failure      BOOLEAN NOT NULL DEFAULT FALSE,
  assigned_to     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  opened_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  opened_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  due_at          TIMESTAMPTZ,
  started_at      TIMESTAMPTZ,
  completed_at    TIMESTAMPTZ,
  diagnosis       TEXT,
  procedures      TEXT,
  parts           JSONB NOT NULL DEFAULT '[]',
  checklist       JSONB NOT NULL DEFAULT '[]',
  labor_hours     NUMERIC,
  downtime_hours  NUMERIC,
  labor_cost      NUMERIC NOT NULL DEFAULT 0,
  parts_cost      NUMERIC NOT NULL DEFAULT 0,
  total_cost      NUMERIC NOT NULL DEFAULT 0,
  notes           TEXT,
  approved_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  approved_at     TIMESTAMPTZ,
  signature_data  TEXT,
  signed_by_name  TEXT,
  signed_at       TIMESTAMPTZ,
  is_demo         BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_wo_equipment ON work_orders (equipment_id);

CREATE TABLE IF NOT EXISTS photos (
  id            SERIAL PRIMARY KEY,
  equipment_id  INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  inspection_id INTEGER REFERENCES inspections(id) ON DELETE SET NULL,
  work_order_id INTEGER REFERENCES work_orders(id) ON DELETE SET NULL,
  phase         TEXT NOT NULL DEFAULT 'geral' CHECK (phase IN ('geral','antes','depois')),
  category      TEXT NOT NULL DEFAULT 'geral',
  file_path     TEXT NOT NULL,
  mime          TEXT NOT NULL,
  caption       TEXT,
  notes         TEXT,
  annotations   JSONB NOT NULL DEFAULT '[]',
  taken_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  is_demo       BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_photos_eq ON photos (equipment_id);

CREATE TABLE IF NOT EXISTS documents (
  id            SERIAL PRIMARY KEY,
  equipment_id  INTEGER REFERENCES equipment(id) ON DELETE CASCADE,
  work_order_id INTEGER REFERENCES work_orders(id) ON DELETE SET NULL,
  title         TEXT NOT NULL,
  doc_type      TEXT NOT NULL,
  file_path     TEXT NOT NULL,
  original_name TEXT,
  mime          TEXT NOT NULL,
  size          INTEGER NOT NULL DEFAULT 0,
  uploaded_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS alerts (
  id              SERIAL PRIMARY KEY,
  equipment_id    INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  source          TEXT NOT NULL CHECK (source IN ('preditiva','preventiva','inspecao','sistema')),
  severity        TEXT NOT NULL CHECK (severity IN ('atencao','alerta','critico')),
  rule            TEXT NOT NULL,
  variable        TEXT,
  message         TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo','reconhecido','resolvido')),
  dedupe_key      TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  acknowledged_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  resolved_at     TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_alerts_status ON alerts (status, equipment_id);

CREATE TABLE IF NOT EXISTS audit_log (
  id         BIGSERIAL PRIMARY KEY,
  user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  user_name  TEXT,
  action     TEXT NOT NULL,
  entity     TEXT NOT NULL,
  entity_id  TEXT,
  details    JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_log (entity, entity_id);
`;
