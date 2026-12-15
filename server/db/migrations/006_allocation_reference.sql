-- Dữ liệu tham chiếu cho thuật toán phân phòng: vùng, tỉnh thành (34 đơn vị từ 01/7/2025), tên tỉnh cũ, ngành học.
-- Không sửa students.hometown_province: khi đọc, server/src/allocation-data.js tra tên này sang mã tỉnh.
CREATE TABLE regions (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);
CREATE TABLE provinces (
  code TEXT PRIMARY KEY,              -- mã theo Quyết định 19/2025/QĐ-TTg
  name TEXT NOT NULL UNIQUE,
  region_code TEXT NOT NULL REFERENCES regions(code)  -- vùng theo Nghị quyết 306/NQ-CP (2025)
);
CREATE TABLE province_aliases (
  name TEXT PRIMARY KEY,              -- tên tỉnh trước sáp nhập hoặc cách viết khác
  province_code TEXT NOT NULL REFERENCES provinces(code)
);

INSERT INTO regions(code, name) VALUES
  ('TDMNPB','Trung du và miền núi phía Bắc'),
  ('DBSH','Đồng bằng sông Hồng'),
  ('BTB','Bắc Trung Bộ'),
  ('NTBTN','Duyên hải Nam Trung Bộ và Tây Nguyên'),
  ('DNB','Đông Nam Bộ'),
  ('DBSCL','Đồng bằng sông Cửu Long');

INSERT INTO provinces(code, name, region_code) VALUES
  ('04','Cao Bằng','TDMNPB'), ('08','Tuyên Quang','TDMNPB'), ('11','Điện Biên','TDMNPB'),
  ('12','Lai Châu','TDMNPB'), ('14','Sơn La','TDMNPB'), ('15','Lào Cai','TDMNPB'),
  ('19','Thái Nguyên','TDMNPB'), ('20','Lạng Sơn','TDMNPB'), ('25','Phú Thọ','TDMNPB'),
  ('01','Hà Nội','DBSH'), ('22','Quảng Ninh','DBSH'), ('24','Bắc Ninh','DBSH'),
  ('31','Hải Phòng','DBSH'), ('33','Hưng Yên','DBSH'), ('37','Ninh Bình','DBSH'),
  ('38','Thanh Hóa','BTB'), ('40','Nghệ An','BTB'), ('42','Hà Tĩnh','BTB'),
  ('44','Quảng Trị','BTB'), ('46','Huế','BTB'),
  ('48','Đà Nẵng','NTBTN'), ('51','Quảng Ngãi','NTBTN'), ('52','Gia Lai','NTBTN'),
  ('56','Khánh Hòa','NTBTN'), ('66','Đắk Lắk','NTBTN'), ('68','Lâm Đồng','NTBTN'),
  ('75','Đồng Nai','DNB'), ('79','Hồ Chí Minh','DNB'), ('80','Tây Ninh','DNB'),
  ('82','Đồng Tháp','DBSCL'), ('86','Vĩnh Long','DBSCL'), ('91','An Giang','DBSCL'),
  ('92','Cần Thơ','DBSCL'), ('96','Cà Mau','DBSCL');

INSERT INTO province_aliases(name, province_code) VALUES
  ('Hà Giang','08'), ('Yên Bái','15'), ('Bắc Kạn','19'), ('Vĩnh Phúc','25'), ('Hòa Bình','25'),
  ('Bắc Giang','24'), ('Hải Dương','31'), ('Thái Bình','33'), ('Hà Nam','37'), ('Nam Định','37'),
  ('Quảng Bình','44'), ('Thừa Thiên Huế','46'), ('Quảng Nam','48'), ('Kon Tum','51'), ('Bình Định','52'),
  ('Ninh Thuận','56'), ('Phú Yên','66'), ('Đắk Nông','68'), ('Bình Thuận','68'), ('Bình Phước','75'),
  ('Bà Rịa - Vũng Tàu','79'), ('Bình Dương','79'), ('HCM','79'), ('Sài Gòn','79'), ('Long An','80'),
  ('Tiền Giang','82'), ('Bến Tre','86'), ('Trà Vinh','86'), ('Kiên Giang','91'),
  ('Sóc Trăng','92'), ('Hậu Giang','92'), ('Bạc Liêu','96'),
  ('Thanh Hoá','38'), ('Khánh Hoà','56'), ('Hoà Bình','25');

-- Ngành học: để trống được; thiếu thì thuật toán bỏ tiêu chí "cùng ngành" cho cặp đó.
ALTER TABLE students ADD COLUMN program TEXT;
