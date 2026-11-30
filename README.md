# Hệ thống quản lý ký túc xá — React + Node.js + SQLite

Ứng dụng web quản lý ký túc xá (Project III), gồm ba cổng: sinh viên, cán bộ quản lý, vận hành – kế toán. Các chức năng đăng nhập theo vai trò, quản lý cơ sở vật chất, sinh viên, đợt đăng ký, xét duyệt hồ sơ, vận hành – kế toán và nhật ký thao tác đã hoạt động.

> **Trạng thái:** thuật toán phân phòng đang được phát triển — hiện chỉ có khung hàm và giao diện (xem [mục 5](#5-thuật-toán-phân-phòng-đang-phát-triển)).

## 1. Yêu cầu

- Node.js **22.16.0 trở lên** (`node -v`). Module `node:sqlite` có thể in `ExperimentalWarning` — không phải lỗi.
- npm và kết nối mạng cho lần `npm install` đầu tiên.
- Không cần cài máy chủ CSDL: dữ liệu nằm trong file SQLite trên máy.

## 2. Cài đặt và chạy

Mở **CMD** tại thư mục có `package.json`:

```bat
copy .env.example .env
npm install
npm run db:init
npm run db:seed
npm test
npm run dev
```

- Giao diện: **http://localhost:5173**
- API: http://localhost:3001/api/health

CSDL được tạo tại `server/data/ktx.sqlite` (không đưa lên Git). Mỗi máy có CSDL riêng; muốn tạo lại từ đầu: dừng `npm run dev`, chạy `npm run db:backup`, xóa các file `server/data/ktx.sqlite*`, rồi `npm run db:seed`.

## 3. Tài khoản demo

Ở trang đăng nhập phải **chọn đúng cổng** trước khi đăng nhập.

| Cổng | Vai trò | Email | Mật khẩu |
| --- | --- | --- | --- |
| Cán bộ quản lý | Quản trị hệ thống | `admin@ktx.local` | `Admin@123456` |
| Cán bộ quản lý | Cán bộ KTX | `canbo@ktx.local` | `Canbo@123456` |
| Vận hành – kế toán | Nhân viên vận hành – kế toán | `vanhanh@ktx.local` | `Vanhanh@123456` |
| Sinh viên | Nguyễn Minh Anh (nam) | `sv01@ktx.local` | `Sinhvien@123456` |
| Sinh viên | Trần Thị Lan (nữ) | `sv02@ktx.local` | `Sinhvien@123456` |
| Sinh viên | Lê Hoàng Nam (nam, nhóm UT2) | `sv03@ktx.local` | `Sinhvien@123456` |

Đây là tài khoản và mật khẩu **demo**, chỉ được tạo khi `SEED_DEMO=true` (khai báo trong `.env`). Không bật dữ liệu demo khi triển khai thật.

Dữ liệu mẫu (tên, quê quán… đều là giả lập) còn có đợt **`DOT-ALGO-DEMO`** (đã đóng) gồm **98 hồ sơ Đạt** của 98 sinh viên `ALG001…` (không có tài khoản đăng nhập), 5 nhà (B5, B6, B10 nam; B9, B13 nữ), 12 phòng, 96 giường, 3 loại phòng 6/8/10 người — dùng để chạy thuật toán phân phòng.

## 4. Chức năng

### Chung
- Đăng nhập theo cổng (sinh viên / cán bộ quản lý / vận hành – kế toán), mật khẩu băm scrypt, phiên đăng nhập bằng cookie HttpOnly, phân quyền ở mọi API, đổi mật khẩu.

### Cán bộ quản lý
- **Tổng quan:** số sinh viên, tòa, phòng, giường trống, đợt đang mở, hồ sơ chờ xử lý; danh sách đợt gần đây.
- **Tòa nhà:** thêm/sửa tòa (giới tính, số tầng, trạng thái); hiển thị số phòng và giường trống/tổng; không cho đổi giới tính tòa đã có phòng.
- **Loại phòng:** sức chứa, tiền ở/tháng, định mức điện nước; không cho giảm sức chứa dưới số giường đã tạo.
- **Phòng & giường:** tạo phòng (tầng không vượt số tầng của tòa), tạo giường (không vượt sức chứa, không trùng số giường); chỉ đặt tay trạng thái Trống/Bảo trì; hiển thị giường trống/sức chứa.
- **Sinh viên:** thêm/sửa hồ sơ sinh viên và tài khoản; điểm rèn luyện được để trống (tân sinh viên).
- **Đợt đăng ký:** thời gian mở/đóng, học kỳ, chỉ tiêu, nhóm đối tượng (tất cả / UT1 / UT2 / UT3 / thường); không đổi chỉ tiêu khi đã có hồ sơ; không mở lại đợt đã đóng.
- **Xét duyệt hồ sơ:** Đạt / Không đạt / Chờ bổ sung (kèm lý do); xem danh sách hồ sơ theo thứ tự nộp của từng đợt và trạng thái sẵn sàng phân phòng (đợt đã đóng, không còn hồ sơ chờ duyệt).
- **Phân phòng:** giao diện tạo phương án *Dự kiến* (gọi thuật toán), xem kết quả từng sinh viên, xác nhận phương án, hủy hợp đồng khi sinh viên không nhận phòng (`POST /api/contracts/:code/cancel`).
- **Nhật ký thao tác:** ghi lại các thao tác quan trọng (tạo/sửa dữ liệu, xét duyệt, tạo/xác nhận phương án, hủy hợp đồng…) kèm người thực hiện.

### Sinh viên
- **Tổng quan:** số giường trống phù hợp giới tính của mình, chia theo tòa.
- **Đăng ký nội trú:** mỗi đợt một hồ sơ, chọn loại phòng (kèm giá và định mức), ghi minh chứng; bổ sung khi cán bộ yêu cầu; thời điểm nộp do server ghi và không đổi khi bổ sung.
- **Dịch vụ nội trú:** xem hóa đơn, gửi yêu cầu sửa chữa.

### Vận hành – kế toán
- Ghi chỉ số điện nước theo phòng và kỳ → lập hóa đơn (tiền phòng + điện, nước vượt định mức) cho sinh viên đang ở; đối soát thanh toán; tiếp nhận và xử lý yêu cầu sửa chữa.

## 5. Thuật toán phân phòng (đang phát triển)

Quy tắc chọn hồ sơ và cách xếp phòng **chưa được triển khai**. File **`server/src/allocation-engine.js`** hiện chỉ có khung hàm, ghi chú đầy đủ dữ liệu vào/ra.

**Phần đã có trong `server/src/api.js`:**
- **Dữ liệu đầu vào** do hàm `allocationInput` chuẩn bị: hồ sơ Đạt chưa từng có hợp đồng, giường trống hợp lệ, chỉ tiêu còn lại. Thứ tự sắp và các trường hiện có chỉ là mặc định — cần dữ liệu hoặc thứ tự khác thì sửa hàm này.
- **Lưu và xác nhận phương án:** phương án được lưu ở trạng thái *Dự kiến* (chưa giữ giường). Khi xác nhận, API kiểm tra lại toàn bộ trong một giao dịch, giữ giường, tạo hợp đồng *Chờ nhận phòng*, hủy các bản dự kiến khác của đợt; lỗi ở bất kỳ bước nào thì hoàn tác. Thuật toán chỉ cần trả về kết quả, không cần ghi CSDL.

**Các hàm cần triển khai:**

| Hàm | Được gọi ở | Việc cần làm |
| --- | --- | --- |
| `selectApplications(applications, beds, quota)` | `GET /api/fifo/:round` (xem trước) và bước đầu của tạo phương án | Chọn hồ sơ đưa vào xếp phòng; phần còn lại vào danh sách chờ kèm lý do |
| `runAllocation({ applications, beds, seed, config })` | `POST /api/allocation-plans/generate` | Xếp hồ sơ đã chọn vào giường, trả về điểm và thông tin quá trình để hiển thị |
| `verifyHardConstraints(assignments)` | Đã có sẵn | Kiểm tra đúng giới tính tòa, đúng loại phòng, giường trống, không trùng — nên gọi với kết quả trước khi trả về |

- Giữ đúng tên hàm và cấu trúc dữ liệu trả về thì API và giao diện không cần sửa. Nếu đổi cấu trúc `trace`, sửa phần hiển thị trong `src/pages/Allocation.jsx`.
- Tham số `config.starts`, `config.iterations` lấy từ màn hình Phân phòng; ý nghĩa do người triển khai quy định (có thể bỏ qua).
- Xem kết quả: đăng nhập `canbo@ktx.local` → **Phân phòng** → chọn đợt `DOT-ALGO-DEMO` → *Tạo phương án dự kiến*. Danh sách chọn/chờ xem ở **Xét duyệt hồ sơ**.
- Trong `tests/allocation.test.mjs` có 3 test đánh dấu `todo` (ràng buộc cứng, tái lập theo seed, tạo – xác nhận phương án). Khi triển khai xong, bỏ `todo` và bổ sung test cho các quy tắc mới.

## 6. Các lệnh

| Lệnh | Công dụng |
| --- | --- |
| `npm run dev` | Chạy API (cổng 3001) và giao diện (cổng 5173) |
| `npm run dev:api` / `npm run dev:web` | Chỉ chạy API / chỉ chạy giao diện |
| `npm test` | Chạy toàn bộ test (API, nghiệp vụ, bảo mật, migration, vận hành, phân phòng) |
| `npm run check:server` | Kiểm tra cú pháp backend |
| `npm run build` / `npm start` | Build giao diện / chạy backend phục vụ bản build tại cổng 3001 |
| `npm run db:init` (= `db:migrate`) | Tạo CSDL, áp dụng migration còn thiếu, giữ dữ liệu |
| `npm run db:seed` | Nạp dữ liệu mẫu (không ghi đè dữ liệu đã có) |
| `npm run db:status` / `npm run db:check` | Xem migration, số bản ghi / kiểm tra toàn vẹn và khóa ngoại |
| `npm run db:backup` | Sao lưu CSDL vào `backups/` |

## 7. CSDL và migration

Cấu trúc bảng nằm trong `server/db/migrations/`, mỗi file chạy **một lần** và được kiểm tra checksum:

| File | Nội dung |
| --- | --- |
| `001_initial.sql` | Tòa, loại phòng, phòng, giường, sinh viên, nhân viên, tài khoản, phiên, đợt, hồ sơ |
| `002_audit_events.sql` | Nhật ký thao tác |
| `003_allocation_plans.sql` | Phương án phân phòng, chi tiết phương án, hợp đồng lưu trú |
| `004_operations.sql` | Chỉ số điện nước, hóa đơn, yêu cầu sửa chữa |
| `005_contract_active_bed.sql` | Mỗi giường tối đa một hợp đồng đang hiệu lực |

**Không sửa file migration đã có.** Muốn đổi cấu trúc: `npm run db:backup`, tạo file mới `006_....sql`, chạy `npm run db:migrate` và `npm test`.

## 8. Cấu trúc thư mục

```text
app-local/
├── src/                      # React (Vite)
│   ├── App.jsx               # Đăng nhập, bố cục, menu theo vai trò
│   ├── api.js                # Gọi API, nhãn tiếng Việt, định dạng tiền/ngày
│   ├── components/UI.jsx     # Thành phần giao diện dùng chung
│   └── pages/                # AdminBasics, Applications, Allocation, Operations
├── server/
│   ├── db/migrations/        # 001 → 005
│   ├── scripts/              # init, seed, backup, status, check
│   └── src/
│       ├── index.js          # HTTP server
│       ├── api.js            # Toàn bộ REST API, phân quyền, kiểm tra dữ liệu
│       ├── allocation-engine.js  # THUẬT TOÁN PHÂN PHÒNG — cần triển khai
│       ├── auth.js           # Băm mật khẩu, phiên đăng nhập
│       ├── config.js         # Đọc .env
│       └── db.js             # Kết nối SQLite, migration, dữ liệu mẫu
├── tests/                    # node --test, mỗi test dùng CSDL tạm riêng
├── scripts/dev.mjs           # Chạy song song API + Vite
├── .github/workflows/ci.yml  # CI: kiểm tra cú pháp, test, build
└── .env.example              # Chép thành .env
```

## 9. Trạng thái test

`npm test`: 25 test — **22 đạt**, **3 `todo`** chờ thuật toán phân phòng.
