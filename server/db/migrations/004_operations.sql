-- UC08-UC10: basic executable operations/accounting workflow.
CREATE TABLE IF NOT EXISTS meter_readings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_code TEXT NOT NULL REFERENCES rooms(code),
  period TEXT NOT NULL CHECK (period GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'),
  electricity_start INTEGER NOT NULL CHECK (electricity_start >= 0),
  electricity_end INTEGER NOT NULL CHECK (electricity_end >= electricity_start),
  water_start INTEGER NOT NULL CHECK (water_start >= 0),
  water_end INTEGER NOT NULL CHECK (water_end >= water_start),
  electricity_rate INTEGER NOT NULL CHECK (electricity_rate >= 0),
  water_rate INTEGER NOT NULL CHECK (water_rate >= 0),
  resident_count INTEGER NOT NULL CHECK (resident_count >= 0),
  recorded_by TEXT NOT NULL REFERENCES accounts(id),
  recorded_at TEXT NOT NULL,
  UNIQUE (room_code, period)
);

CREATE TABLE IF NOT EXISTS invoices (
  code TEXT PRIMARY KEY,
  student_code TEXT NOT NULL REFERENCES students(code),
  room_code TEXT NOT NULL REFERENCES rooms(code),
  period TEXT NOT NULL,
  room_fee INTEGER NOT NULL DEFAULT 0 CHECK (room_fee >= 0),
  electricity_fee INTEGER NOT NULL DEFAULT 0 CHECK (electricity_fee >= 0),
  water_fee INTEGER NOT NULL DEFAULT 0 CHECK (water_fee >= 0),
  total_amount INTEGER NOT NULL CHECK (total_amount >= 0),
  payment_status TEXT NOT NULL DEFAULT 'CHUA_THANH_TOAN'
    CHECK (payment_status IN ('CHUA_THANH_TOAN','DA_THANH_TOAN','QUA_HAN')),
  due_at TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES accounts(id),
  created_at TEXT NOT NULL,
  reconciled_by TEXT REFERENCES accounts(id),
  reconciled_at TEXT,
  UNIQUE (student_code, period)
);

CREATE TABLE IF NOT EXISTS maintenance_requests (
  code TEXT PRIMARY KEY,
  student_code TEXT NOT NULL REFERENCES students(code),
  room_code TEXT REFERENCES rooms(code),
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'MOI'
    CHECK (status IN ('MOI','DA_TIEP_NHAN','DANG_XU_LY','DA_HOAN_THANH','TU_CHOI')),
  created_at TEXT NOT NULL,
  handled_by TEXT REFERENCES accounts(id),
  handled_at TEXT,
  result TEXT
);

CREATE INDEX IF NOT EXISTS idx_meter_period ON meter_readings(period, room_code);
CREATE INDEX IF NOT EXISTS idx_invoice_student ON invoices(student_code, period);
CREATE INDEX IF NOT EXISTS idx_maintenance_status ON maintenance_requests(status, created_at);
