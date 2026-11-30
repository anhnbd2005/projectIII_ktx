CREATE TABLE IF NOT EXISTS buildings (
      code TEXT PRIMARY KEY, name TEXT NOT NULL, gender_policy TEXT NOT NULL
        CHECK (gender_policy IN ('NAM', 'NU')),
      floors INTEGER NOT NULL CHECK (floors > 0),
      status TEXT NOT NULL DEFAULT 'HOAT_DONG'
        CHECK (status IN ('HOAT_DONG', 'SUA_CHUA'))
    );
    CREATE TABLE IF NOT EXISTS room_types (
      code TEXT PRIMARY KEY, name TEXT NOT NULL,
      capacity INTEGER NOT NULL CHECK (capacity > 0),
      monthly_fee INTEGER NOT NULL CHECK (monthly_fee >= 0),
      electricity_allowance INTEGER NOT NULL DEFAULT 0 CHECK (electricity_allowance >= 0),
      water_allowance INTEGER NOT NULL DEFAULT 0 CHECK (water_allowance >= 0)
    );
    CREATE TABLE IF NOT EXISTS rooms (
      code TEXT PRIMARY KEY,
      building_code TEXT NOT NULL REFERENCES buildings(code),
      room_type_code TEXT NOT NULL REFERENCES room_types(code),
      floor INTEGER NOT NULL CHECK (floor > 0),
      status TEXT NOT NULL DEFAULT 'BINH_THUONG'
        CHECK (status IN ('BINH_THUONG', 'BAO_TRI'))
    );
    CREATE TABLE IF NOT EXISTS beds (
      code TEXT PRIMARY KEY,
      room_code TEXT NOT NULL REFERENCES rooms(code),
      bed_number INTEGER NOT NULL CHECK (bed_number > 0),
      status TEXT NOT NULL DEFAULT 'TRONG'
        CHECK (status IN ('TRONG', 'GIU_CHO', 'DANG_O', 'BAO_TRI')),
      UNIQUE (room_code, bed_number)
    );
    CREATE TABLE IF NOT EXISTS students (
      code TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      birth_date TEXT,
      gender TEXT NOT NULL CHECK (gender IN ('NAM', 'NU')),
      faculty TEXT NOT NULL,
      cohort TEXT NOT NULL,
      hometown_province TEXT NOT NULL,
      priority_group TEXT NOT NULL DEFAULT 'THUONG'
        CHECK (priority_group IN ('THUONG', 'UT1', 'UT2', 'UT3')),
      training_score INTEGER CHECK (training_score BETWEEN 0 AND 100),
      phone TEXT
    );
    CREATE TABLE IF NOT EXISTS employees (
      code TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      role TEXT NOT NULL CHECK (role IN ('ADMIN', 'MANAGER', 'OPERATOR', 'TECHNICIAN', 'ACCOUNTANT')),
      is_active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('ADMIN', 'MANAGER', 'STUDENT', 'OPERATOR', 'TECHNICIAN', 'ACCOUNTANT')),
      student_code TEXT UNIQUE REFERENCES students(code),
      employee_code TEXT UNIQUE REFERENCES employees(code),
      is_active INTEGER NOT NULL DEFAULT 1,
      CHECK ((student_code IS NOT NULL AND employee_code IS NULL AND role = 'STUDENT')
        OR (student_code IS NULL AND employee_code IS NOT NULL AND role <> 'STUDENT'))
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS registration_rounds (
      code TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      semester INTEGER NOT NULL CHECK (semester BETWEEN 1 AND 3),
      academic_year TEXT NOT NULL,
      opens_at TEXT NOT NULL,
      closes_at TEXT NOT NULL,
      quota INTEGER NOT NULL CHECK (quota > 0),
      allowed_group TEXT NOT NULL DEFAULT 'TAT_CA'
        CHECK (allowed_group IN ('TAT_CA', 'THUONG', 'UT1', 'UT2', 'UT3')),
      status TEXT NOT NULL DEFAULT 'SAP_MO'
        CHECK (status IN ('SAP_MO', 'DANG_MO', 'DA_DONG')),
      CHECK (closes_at > opens_at)
    );
    CREATE TABLE IF NOT EXISTS applications (
      code TEXT PRIMARY KEY,
      student_code TEXT NOT NULL REFERENCES students(code),
      round_code TEXT NOT NULL REFERENCES registration_rounds(code),
      room_type_code TEXT NOT NULL REFERENCES room_types(code),
      preferred_building TEXT REFERENCES buildings(code),
      evidence TEXT,
      submitted_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'CHO_DUYET'
        CHECK (status IN ('CHO_DUYET', 'CHO_BO_SUNG', 'DAT', 'KHONG_DAT')),
      reviewed_by TEXT REFERENCES accounts(id),
      reviewed_at TEXT,
      review_reason TEXT,
      UNIQUE(student_code, round_code)
    );
    CREATE INDEX IF NOT EXISTS idx_applications_fifo ON applications (round_code, status, submitted_at, code);
    CREATE INDEX IF NOT EXISTS idx_beds_room ON beds (room_code, status);
    CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions (expires_at);
