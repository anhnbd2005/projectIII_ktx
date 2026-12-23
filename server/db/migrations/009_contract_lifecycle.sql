-- Vòng đời hợp đồng sau khi xác nhận phân phòng:
--   CHO_NHAN_PHONG --(nhận phòng)--> CON_HIEU_LUC --(thanh lý)--> DA_THANH_LY
--   CHO_NHAN_PHONG --(hủy, sinh viên không đến)--> DA_HUY
-- Ghi lại thời điểm, người thực hiện và lý do kết thúc ngay trên hợp đồng.
ALTER TABLE dorm_contracts ADD COLUMN checked_in_at TEXT;
ALTER TABLE dorm_contracts ADD COLUMN checked_in_by TEXT REFERENCES accounts(id);
ALTER TABLE dorm_contracts ADD COLUMN ended_at TEXT;
ALTER TABLE dorm_contracts ADD COLUMN ended_by TEXT REFERENCES accounts(id);
ALTER TABLE dorm_contracts ADD COLUMN end_reason TEXT;

-- Yêu cầu sửa chữa: thêm loại sự cố, mức độ khẩn và trạng thái DA_HUY (sinh viên tự hủy khi chưa được tiếp nhận).
-- SQLite không sửa được CHECK nên dựng lại bảng, giữ nguyên dữ liệu cũ (loại KHAC, mức THUONG).
CREATE TABLE maintenance_requests_v2 (
  code TEXT PRIMARY KEY,
  student_code TEXT NOT NULL REFERENCES students(code),
  room_code TEXT REFERENCES rooms(code),
  category TEXT NOT NULL DEFAULT 'KHAC'
    CHECK (category IN ('DIEN','NUOC','NOI_THAT','THIET_BI','MANG','KHAC')),
  priority TEXT NOT NULL DEFAULT 'THUONG'
    CHECK (priority IN ('THUONG','KHAN')),
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'MOI'
    CHECK (status IN ('MOI','DA_TIEP_NHAN','DANG_XU_LY','DA_HOAN_THANH','TU_CHOI','DA_HUY')),
  created_at TEXT NOT NULL,
  handled_by TEXT REFERENCES accounts(id),
  handled_at TEXT,
  result TEXT
);

INSERT INTO maintenance_requests_v2
  (code, student_code, room_code, description, status, created_at, handled_by, handled_at, result)
  SELECT code, student_code, room_code, description, status, created_at, handled_by, handled_at, result
  FROM maintenance_requests;

DROP TABLE maintenance_requests;
ALTER TABLE maintenance_requests_v2 RENAME TO maintenance_requests;

CREATE INDEX IF NOT EXISTS idx_maintenance_status ON maintenance_requests(status, created_at);
CREATE INDEX IF NOT EXISTS idx_maintenance_student ON maintenance_requests(student_code, created_at);
