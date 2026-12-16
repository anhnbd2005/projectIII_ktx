-- Phòng trống dùng chung cho nam và nữ (proposal, mục "Điều kiện tiền xử lý" và Bước 2).
-- is_shared = 1: khi trống, phòng có thể được gán cho giới khác với giới của tòa nếu giới đó thiếu phòng.
-- is_shared = 0: luôn theo giới tính của tòa.
ALTER TABLE rooms ADD COLUMN is_shared INTEGER NOT NULL DEFAULT 1 CHECK (is_shared IN (0,1));

-- Giới tính thực tế của phòng: theo người đang có hợp đồng; phòng trống thì theo tòa.
-- can_lend = 1: phòng đang trống hoàn toàn và được phép gán cho giới khác.
CREATE VIEW room_gender AS
SELECT r.code AS room_code,
  COALESCE((SELECT s.gender FROM beds be
      JOIN dorm_contracts c ON c.bed_code = be.code AND c.status IN ('CHO_NHAN_PHONG','CON_HIEU_LUC')
      JOIN students s ON s.code = c.student_code
      WHERE be.room_code = r.code LIMIT 1), b.gender_policy) AS gender,
  CASE WHEN r.is_shared = 1 AND NOT EXISTS (SELECT 1 FROM beds o WHERE o.room_code = r.code
      AND o.status IN ('GIU_CHO','DANG_O')) THEN 1 ELSE 0 END AS can_lend
FROM rooms r JOIN buildings b ON b.code = r.building_code;
