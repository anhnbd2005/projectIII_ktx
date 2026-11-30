-- Basic executable allocation flow: draft plan -> review -> confirm.
CREATE TABLE IF NOT EXISTS allocation_plans (
  code TEXT PRIMARY KEY,
  round_code TEXT NOT NULL REFERENCES registration_rounds(code),
  status TEXT NOT NULL DEFAULT 'DU_KIEN'
    CHECK (status IN ('DU_KIEN', 'DA_XAC_NHAN', 'DA_HUY')),
  seed TEXT NOT NULL,
  config_json TEXT NOT NULL,
  trace_json TEXT NOT NULL,
  compat_score REAL NOT NULL DEFAULT 0,
  balance_score REAL NOT NULL DEFAULT 0,
  plan_score REAL NOT NULL DEFAULT 0,
  eligible_count INTEGER NOT NULL DEFAULT 0 CHECK (eligible_count >= 0),
  selected_count INTEGER NOT NULL DEFAULT 0 CHECK (selected_count >= 0),
  assigned_count INTEGER NOT NULL DEFAULT 0 CHECK (assigned_count >= 0),
  unassigned_count INTEGER NOT NULL DEFAULT 0 CHECK (unassigned_count >= 0),
  created_by TEXT NOT NULL REFERENCES accounts(id),
  created_at TEXT NOT NULL,
  confirmed_by TEXT REFERENCES accounts(id),
  confirmed_at TEXT
);

CREATE TABLE IF NOT EXISTS allocation_details (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_code TEXT NOT NULL REFERENCES allocation_plans(code) ON DELETE CASCADE,
  application_code TEXT NOT NULL REFERENCES applications(code),
  room_code TEXT REFERENCES rooms(code),
  bed_code TEXT REFERENCES beds(code),
  status TEXT NOT NULL
    CHECK (status IN ('DA_XEP_DU_KIEN', 'CHUA_XEP', 'DA_CHOT')),
  compatibility_score REAL,
  unassigned_reason TEXT,
  UNIQUE (plan_code, application_code),
  UNIQUE (plan_code, bed_code)
);

CREATE TABLE IF NOT EXISTS dorm_contracts (
  code TEXT PRIMARY KEY,
  application_code TEXT NOT NULL UNIQUE REFERENCES applications(code),
  student_code TEXT NOT NULL REFERENCES students(code),
  bed_code TEXT NOT NULL UNIQUE REFERENCES beds(code),
  status TEXT NOT NULL DEFAULT 'CHO_NHAN_PHONG'
    CHECK (status IN ('CHO_NHAN_PHONG', 'CON_HIEU_LUC', 'DA_HUY', 'DA_THANH_LY')),
  created_by TEXT NOT NULL REFERENCES accounts(id),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_allocation_round ON allocation_plans(round_code, created_at);
CREATE INDEX IF NOT EXISTS idx_allocation_detail_plan ON allocation_details(plan_code, status);
CREATE INDEX IF NOT EXISTS idx_contract_student ON dorm_contracts(student_code, status);
