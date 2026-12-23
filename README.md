# Hệ thống quản lý ký túc xá — React + Node.js + SQLite

Ứng dụng web quản lý ký túc xá (Project III), gồm ba cổng: sinh viên, cán bộ quản lý, vận hành – kế toán. Các chức năng đăng nhập theo vai trò, quản lý cơ sở vật chất, sinh viên, đợt đăng ký, xét duyệt hồ sơ, vận hành – kế toán và nhật ký thao tác đã hoạt động.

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

Dữ liệu mẫu (tên, quê quán… đều là giả lập) còn có đợt **`DOT-ALGO-DEMO`** (đã đóng) gồm **98 hồ sơ Đạt** của 98 sinh viên `ALG001…` (không có tài khoản đăng nhập), 5 nhà (B5, B6, B10 nam; B9, B13 nữ), 13 phòng, 102 giường, 3 loại phòng 6/8/10 người — dùng để chạy thuật toán phân phòng.

## 4. Chức năng

### Chung
- Đăng nhập theo cổng (sinh viên / cán bộ quản lý / vận hành – kế toán), mật khẩu băm scrypt, phiên đăng nhập bằng cookie HttpOnly, phân quyền ở mọi API, đổi mật khẩu.
- Sai mật khẩu 5 lần liên tiếp (cùng email, cùng máy) thì tạm khóa đăng nhập 15 phút.

### Cán bộ quản lý
- **Tổng quan:** số sinh viên, tòa, phòng, giường trống, đợt đang mở, hồ sơ chờ xử lý, hợp đồng chờ nhận phòng / đang ở / hết hạn, hóa đơn quá hạn, yêu cầu sửa chữa đang mở; danh sách đợt gần đây.
- **Tòa nhà:** thêm/sửa tòa (giới tính, số tầng, trạng thái); hiển thị số phòng và giường trống/tổng; không cho đổi giới tính tòa đã có phòng; không chuyển tòa đang có người sang *Sửa chữa*.
- **Loại phòng:** sức chứa, tiền ở/tháng, định mức điện nước; không cho giảm sức chứa dưới số giường đã tạo.
- **Phòng & giường:** tạo phòng (tầng không vượt số tầng của tòa), tạo giường (không vượt sức chứa, không trùng số giường); chỉ đặt tay trạng thái Trống/Bảo trì; không đưa phòng đang có người vào bảo trì; hiển thị giường trống/sức chứa.
- **Sinh viên:** thêm/sửa hồ sơ sinh viên và tài khoản; trường/khoa, ngành, tỉnh và xã phường chọn từ danh mục; điểm rèn luyện được để trống (tân sinh viên); không đổi giới tính khi sinh viên đang ở hoặc đang được giữ giường.
- **Đợt đăng ký:** thời gian mở/đóng, học kỳ, chỉ tiêu, nhóm đối tượng (tất cả / UT1 / UT2 / UT3 / thường); không đổi chỉ tiêu khi đã có hồ sơ; không mở lại đợt đã đóng.
  - *Thời hạn hợp đồng* (từ tháng – đến tháng) tự điền theo học kỳ: HK1 tháng 9 → tháng 1 năm sau, HK2 tháng 2 → 6, HK hè tháng 7 → 8; sửa được cho đến khi đợt có hợp đồng.
- **Xét duyệt hồ sơ:** Đạt / Không đạt / Chờ bổ sung (kèm lý do); xem danh sách hồ sơ Đạt của từng đợt và trạng thái sẵn sàng phân phòng (đợt đã đóng, không còn hồ sơ chờ duyệt, đủ chỗ cho mọi hồ sơ).
  - Cảnh báo khi số hồ sơ Đạt vượt chỉ tiêu; *thu hồi Đạt* (kèm lý do) với hồ sơ chưa có hợp đồng để lọc lại — các phương án dự kiến của đợt bị hủy để lập lại.
  - Không duyệt Đạt cho sinh viên đang có hợp đồng.
- **Phân phòng:** giao diện tạo phương án *Dự kiến* (gọi thuật toán), xem kết quả từng sinh viên, xác nhận phương án → tạo hợp đồng *Chờ nhận phòng*, giữ giường.
- **Hợp đồng lưu trú:** danh sách hợp đồng kèm thời hạn (chép từ đợt khi xác nhận phân phòng), lọc theo trạng thái / đợt / đã hết hạn, tìm theo sinh viên hoặc phòng.
  - *Nhận phòng:* Chờ nhận phòng → Còn hiệu lực, giường Giữ chỗ → Đang ở. Không nhận phòng khi hợp đồng đã hết thời hạn.
  - *Hủy* (sinh viên không đến, phải ghi lý do): Chờ nhận phòng → Đã hủy, giường → Trống.
  - *Thanh lý* (trả phòng, phải ghi lý do): Còn hiệu lực → Đã thanh lý, giường → Trống. Hệ thống tự lập hóa đơn tiền phòng các tháng chưa tính (kể cả tháng trả phòng); chỉ thanh lý khi đã thu hết.
  - *Thanh lý hàng loạt* các hợp đồng đã hết thời hạn; người còn nợ được giữ lại.
  - Lưu thời điểm, người thực hiện và lý do trên hợp đồng.
- **Nhật ký thao tác:** ghi lại các thao tác quan trọng (tạo/sửa dữ liệu, xét duyệt, tạo/xác nhận phương án, nhận phòng, hủy, thanh lý, hóa đơn…); hiển thị người thực hiện, tên thao tác và chi tiết bằng tiếng Việt; lọc theo loại dữ liệu, tìm theo mã hoặc email; xem thêm theo trang.

### Sinh viên
- **Tổng quan:** số giường trống phù hợp giới tính của mình, chia theo tòa.
- **Đăng ký nội trú:** mỗi đợt một hồ sơ, chọn loại phòng (kèm giá và định mức), ghi minh chứng; bổ sung khi cán bộ yêu cầu; thời điểm nộp do server ghi và không đổi khi bổ sung; tự rút hồ sơ khi chưa có kết quả. Sinh viên đang có hợp đồng không đăng ký thêm được.
- **Chỗ ở của tôi:** phòng, giường, nhà, trạng thái và thời hạn hợp đồng sau khi phương án được xác nhận; bảng hồ sơ có cột phòng / giường.
- **Dịch vụ nội trú:** xem hóa đơn (kèm hạn nộp, tổng còn nợ); gửi yêu cầu sửa chữa chọn loại sự cố (điện, nước, nội thất, thiết bị, mạng, khác) và mức độ (thông thường / khẩn cấp). Chỉ sinh viên đã nhận phòng mới gửi được, phòng lấy theo hợp đồng đang ở. Tự hủy được yêu cầu chưa được tiếp nhận.

### Vận hành – kế toán
- **Tính tiền theo tháng:** mỗi sinh viên một hóa đơn mỗi tháng = tiền phòng đủ tháng + điện, nước vượt định mức. Tháng phải trả: từ tháng nhận phòng (không sớm hơn tháng bắt đầu hợp đồng) đến tháng kết thúc hợp đồng. Không ghi nhận / lập hóa đơn cho tháng chưa tới.
- **Lập hóa đơn tiền phòng tháng:** lập cho mọi sinh viên phải trả tháng đó mà chưa có hóa đơn (phòng chưa ghi điện nước vẫn thu tiền phòng); không lập trùng.
- **Điện nước:** ghi chỉ số theo phòng và tháng; phần vượt định mức chia đều cho sinh viên phải trả tiền tháng đó và cộng vào hóa đơn tháng (tạo hóa đơn nếu chưa có). Chỉ số đầu tự điền từ tháng trước và không được nhỏ hơn. Mỗi phòng mỗi tháng ghi một lần; ghi sai thì xóa rồi ghi lại (bỏ tiền điện nước khỏi hóa đơn, giữ tiền phòng; không xóa được khi đã thu tiền).
- **Hóa đơn:** mã `HOADON-<tháng>-<mã SV>`; hóa đơn chưa thu quá hạn nộp tự chuyển *Quá hạn*; xác nhận đã thu, hoàn tác khi bấm nhầm; lọc theo trạng thái.
- **Sửa chữa:** yêu cầu còn mở và khẩn cấp lên đầu; trạng thái chỉ đi tiếp (Mới → Đã tiếp nhận → Đang xử lý → Hoàn thành / Từ chối), không lùi; yêu cầu đã kết thúc hoặc đã hủy không sửa được.

## 5. Thuật toán phân phòng

Balanced Greedy + Simulated Annealing, theo proposal của dự án.

| File | Vai trò |
| --- | --- |
| `server/db/migrations/006_allocation_reference.sql` | Bảng vùng, 34 tỉnh thành, tên tỉnh cũ; cột `students.program` (ngành) |
| `server/db/migrations/007_catalog.sql` | Trường/khoa, 68 ngành, 3.321 xã phường; mã danh mục của sinh viên |
| `server/src/allocation-data.js` | Toàn bộ câu SELECT đầu vào, tra tên → mã cho hồ sơ cũ chưa có mã |
| `server/src/allocation-engine.js` | Thuật toán, hàm thuần, không đụng CSDL |
| `server/src/allocation-move.js` | Chuyển phòng thủ công: kiểm tra ràng buộc cứng, hoán đổi, tính lại điểm |
| `src/pages/AllocationBoard.jsx` | Bảng kéo thả trên trang Phân phòng |
| `server/src/api.js` | Lưu phương án *Dự kiến*, xác nhận trong một giao dịch |
| `scripts/try-allocation.mjs` | Chạy thử trên CSDL thật, chỉ đọc |

1. **Kiểm tra đủ chỗ:** mọi hồ sơ Đạt đều phải được xếp, không có danh sách chờ. Không đủ chỗ thì dừng và báo cần thêm bao nhiêu phòng. Thời gian nộp không ảnh hưởng kết quả.
2. **Gán giới tính phòng trống và tách nhóm** theo giới tính × loại phòng. Mỗi giới ở tòa của mình; chỉ khi thiếu mới dùng phòng trống dùng chung (`rooms.is_shared = 1`) của giới kia, với số phòng ít nhất.
3. **Phương án đầu:** lấp phòng đã có người trước (ít giường trống nhất trước), mở ít phòng mới nhất và chia đều, rồi chọn người bằng Balanced Greedy.
4. **Đánh giá:** `F = SimScore − λ1·Var(tỉ lệ lấp đầy)`. SimScore là trung bình điểm các phòng, tính cả người đang ở sẵn.
5. **Tối ưu:** SA hoán đổi hai sinh viên khác phòng; chạy `starts` lần, giữ lần tốt nhất. Nhiệt độ chia cho số phòng của nhóm. Dừng sớm sau K chu kỳ không cải thiện, chỉ đếm từ nửa sau của quá trình làm nguội.
6. **Kiểm tra** ràng buộc cứng, phân giường, thống kê.

| Tiêu chí | Trọng số | Cột |
| --- | --- | --- |
| Cùng tỉnh | 0,28 | `province_code` |
| Cùng xã/phường | 0,08 | `commune_code` |
| Cùng vùng | 0,12 | suy ra từ tỉnh |
| Cùng trường/khoa | 0,16 | `school_code` |
| Cùng ngành | 0,24 | `program_code` (chương trình chuẩn và tiên tiến là hai ngành khác nhau) |
| Cùng khóa | 0,12 | `cohort` |

**Chuyển phòng thủ công.** Khi phương án còn *Dự kiến*, cán bộ kéo sinh viên vào chỗ trống để chuyển, hoặc thả lên sinh viên khác để hoán đổi. Server từ chối nếu sai giới tính, sai loại phòng, phòng đã đủ hoặc không hoạt động. Mỗi lần chuyển được lưu vào `trace.manual_changes` và nhật ký thao tác.

Thiếu dữ liệu ở tiêu chí nào thì bỏ tiêu chí đó khỏi cặp. Trọng số chỉnh được trên màn hình Phân phòng trước mỗi lần chạy (tổng 100%) và được lưu cùng phương án; giá trị mặc định ở `CRITERIA`. Tham số SA sửa ở `DEFAULTS`. Cùng dữ liệu, tham số và *Mã lần chạy* luôn cho cùng kết quả.

Chạy thử: `node scripts/try-allocation.mjs [MA_DOT] [SEED] [STARTS] [ITERATIONS]`, hoặc đăng nhập `canbo@ktx.local` → **Phân phòng** → đợt `DOT-ALGO-DEMO`.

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
| `006_allocation_reference.sql` | Vùng, tỉnh thành, tên tỉnh cũ; ngành học của sinh viên |
| `007_catalog.sql` | Trường/khoa, ngành, xã phường; liên kết sinh viên với danh mục |
| `008_shared_rooms.sql` | Phòng trống dùng chung cho nam và nữ; giới tính hiện tại của phòng |
| `009_contract_lifecycle.sql` | Thời điểm nhận phòng, kết thúc, lý do trên hợp đồng; loại sự cố, mức độ, trạng thái *Đã hủy* cho yêu cầu sửa chữa |
| `010_contract_term.sql` | Thời hạn hợp đồng (từ tháng – đến tháng) trên đợt đăng ký và hợp đồng |

**Không sửa file migration đã có.** Muốn đổi cấu trúc: `npm run db:backup`, tạo file mới `011_....sql`, chạy `npm run db:migrate` và `npm test`.

## 8. Cấu trúc thư mục

```text
app-local/
├── src/                      # React (Vite)
│   ├── App.jsx               # Đăng nhập, bố cục, menu theo vai trò
│   ├── api.js                # Gọi API, nhãn tiếng Việt, định dạng tiền/ngày
│   ├── components/UI.jsx     # Thành phần giao diện dùng chung
│   └── pages/                # AdminBasics, Applications, Allocation, Contracts, Operations
├── server/
│   ├── db/migrations/        # 001 → 010
│   ├── scripts/              # init, seed, backup, status, check
│   └── src/
│       ├── index.js          # HTTP server
│       ├── api.js            # Toàn bộ REST API, phân quyền, kiểm tra dữ liệu
│       ├── allocation-data.js    # SELECT dữ liệu cho phân phòng
│       ├── allocation-engine.js  # Thuật toán phân phòng
│       ├── auth.js           # Băm mật khẩu, phiên đăng nhập
│       ├── config.js         # Đọc .env
│       └── db.js             # Kết nối SQLite, migration, dữ liệu mẫu
├── tests/                    # node --test, mỗi test dùng CSDL tạm riêng
├── scripts/                  # dev.mjs (API + Vite), try-allocation.mjs (chạy thử phân phòng)
├── .github/workflows/ci.yml  # CI: kiểm tra cú pháp, test, build
└── .env.example              # Chép thành .env
```

## 9. Trạng thái test

`npm test`: 64 test, tất cả đạt.

`npm run test:scenarios` chạy 59 kịch bản của thuật toán phân phòng và ghi kết quả vào `docs/KICH-BAN-TEST.md`.
