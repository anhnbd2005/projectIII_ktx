-- Hợp đồng theo kỳ: ở từ tháng nào đến tháng nào (YYYY-MM), tính tiền phòng theo tháng trong khoảng đó.
-- Đợt đăng ký giữ thời hạn mặc định; để trống thì suy ra từ học kỳ + năm học
--   HK1: tháng 9 → tháng 1 năm sau · HK2: tháng 2 → tháng 6 · HK hè: tháng 7 → tháng 8.
-- Hợp đồng chép thời hạn của đợt lúc xác nhận phân phòng, sửa đợt về sau không làm đổi hợp đồng đã ký.
ALTER TABLE registration_rounds ADD COLUMN term_start TEXT
  CHECK (term_start IS NULL OR term_start GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]');
ALTER TABLE registration_rounds ADD COLUMN term_end TEXT
  CHECK (term_end IS NULL OR term_end GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]');
ALTER TABLE dorm_contracts ADD COLUMN term_start TEXT;
ALTER TABLE dorm_contracts ADD COLUMN term_end TEXT;

-- Đợt và hợp đồng đã có: suy ra theo học kỳ khi năm học đúng dạng YYYY-YYYY.
UPDATE registration_rounds SET
  term_start = CASE semester
    WHEN 1 THEN substr(academic_year,1,4) || '-09'
    WHEN 2 THEN substr(academic_year,6,4) || '-02'
    ELSE substr(academic_year,6,4) || '-07' END,
  term_end = CASE semester
    WHEN 1 THEN substr(academic_year,6,4) || '-01'
    WHEN 2 THEN substr(academic_year,6,4) || '-06'
    ELSE substr(academic_year,6,4) || '-08' END
WHERE academic_year GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9]';

UPDATE dorm_contracts SET
  term_start = (SELECT r.term_start FROM applications a JOIN registration_rounds r ON r.code = a.round_code
                WHERE a.code = dorm_contracts.application_code),
  term_end = (SELECT r.term_end FROM applications a JOIN registration_rounds r ON r.code = a.round_code
              WHERE a.code = dorm_contracts.application_code);

CREATE INDEX IF NOT EXISTS idx_invoice_period ON invoices(period, room_code);
