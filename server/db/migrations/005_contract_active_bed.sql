-- Một giường chỉ có tối đa MỘT hợp đồng đang hiệu lực (CHO_NHAN_PHONG / CON_HIEU_LUC).
-- Bản 003 đặt UNIQUE(bed_code) trên mọi hợp đồng, khiến giường đã từng có hợp đồng bị hủy
-- hoặc thanh lý không bao giờ cấp lại được. SQLite không xóa được ràng buộc cột nên dựng lại bảng.
CREATE TABLE dorm_contracts_v2 (
  code TEXT PRIMARY KEY,
  application_code TEXT NOT NULL UNIQUE REFERENCES applications(code),
  student_code TEXT NOT NULL REFERENCES students(code),
  bed_code TEXT NOT NULL REFERENCES beds(code),
  status TEXT NOT NULL DEFAULT 'CHO_NHAN_PHONG'
    CHECK (status IN ('CHO_NHAN_PHONG', 'CON_HIEU_LUC', 'DA_HUY', 'DA_THANH_LY')),
  created_by TEXT NOT NULL REFERENCES accounts(id),
  created_at TEXT NOT NULL
);

INSERT INTO dorm_contracts_v2 (code, application_code, student_code, bed_code, status, created_by, created_at)
  SELECT code, application_code, student_code, bed_code, status, created_by, created_at FROM dorm_contracts;

DROP TABLE dorm_contracts;
ALTER TABLE dorm_contracts_v2 RENAME TO dorm_contracts;

CREATE INDEX IF NOT EXISTS idx_contract_student ON dorm_contracts(student_code, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_contract_active_bed ON dorm_contracts(bed_code)
  WHERE status IN ('CHO_NHAN_PHONG', 'CON_HIEU_LUC');
