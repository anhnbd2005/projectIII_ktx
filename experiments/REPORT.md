# Thực nghiệm phân phòng: mọi sinh viên đều có phòng

## Kết luận

- **Xếp đủ 500/500 và 1.000/1.000 sinh viên**, không ai phải chờ. Lần trước là 495 và 997, trên đúng bộ dữ liệu này.
- **0 vi phạm** trong 12 phép kiểm tra độc lập với mã thuật toán.
- **Phòng trống được dùng chung cho nam và nữ**, đúng proposal. Chỉ 2 phòng (KB1) và 1 phòng (KB2) phải đổi giới.
- **Thời gian nộp không ảnh hưởng:** đổi toàn bộ thời gian nộp và xáo thứ tự hồ sơ, kết quả giữ nguyên.
- **Đã sửa lỗi SA dừng sớm:** ở KB2, số lần chạy vô ích giảm từ 277 xuống 3 trên 960 (mục 6).

## 1. Thay đổi so với lần trước

| | Trước | Sau |
| --- | --- | --- |
| Hồ sơ thiếu chỗ | Vào danh sách chờ theo thời gian nộp | Không có danh sách chờ |
| Phòng trống | Cố định theo giới tính của tòa | Dùng chung, đổi giới khi một bên thiếu phòng |
| Không đủ phòng thật | Xếp một phần | Dừng, không lưu gì, báo cần thêm bao nhiêu phòng |
| Thứ tự xét | Thời gian nộp | Mã sinh viên, chỉ để kết quả tái lập được |
| SA dừng sớm | Đếm K từ đầu | Chỉ đếm K từ nửa sau quá trình làm nguội |

Balanced Greedy, hàm F, trọng số và các giá trị tham số **không đổi**.

Mỗi giới vẫn ở tòa của mình. Chỉ khi thiếu, thuật toán mới đổi giới của số phòng trống ít nhất có thể. Phòng đang có người không bao giờ bị đổi. Việc tìm phòng dùng quy hoạch động, nên **hễ có cách xếp hết thì sẽ tìm ra**: 20.000 trường hợp ngẫu nhiên nhỏ đều khớp với vét cạn.

## 2. Kết quả

| Chỉ số | KB1 trước | KB1 sau | KB2 trước | KB2 sau |
| --- | --- | --- | --- | --- |
| Được xếp | 495 | 500 | 997 | 1000 |
| Phải chờ | 5 | 0 | 3 | 0 |
| Giường trống được lấp | 495/543 (91,2%) | 500/543 (92,1%) | 997/1073 (92,9%) | 1000/1073 (93,2%) |
| Phòng được dùng | 74/79 | 75/79 | 138/148 | 139/148 |
| Lấp đầy trung bình mỗi phòng | 97,3% | 97,0% | 98,0% | 97,5% |
| SimScore | 0,3822 | 0,3825 | 0,4573 | 0,4604 |
| Điểm phương án F | 0,3807 | 0,3811 | 0,4561 | 0,4591 |
| Vi phạm ràng buộc | 0 | 0 | 0 | 0 |

Xếp thêm 8 sinh viên mà điểm tương đồng không giảm.

### Các phòng đổi giới

| Kịch bản | Phòng | Loại | Từ → sang |
| --- | --- | --- | --- |
| KB1 | `TN-F1-306` | P8 | nữ → nam |
| KB1 | `TN-M2-208` | P6 | nam → nữ |
| KB2 | `TN-M3-303` | P10 | nam → nữ |

Sau khi xếp, có 2 tầng (KB1) và 1 tầng (KB2) có cả phòng nam lẫn phòng nữ. **Không phòng nào lẫn nam nữ.** Nếu KTX không cho phép điều này ở một số phòng, đặt phòng đó thành "Chỉ theo giới tính của tòa".

### Từng nhóm

**Kịch bản 1**

| Nhóm | Sinh viên | Giường theo tòa | Giường sau khi đổi giới | Phòng dùng | Số phòng × số người | F: Greedy → SA |
| --- | --- | --- | --- | --- | --- | --- |
| Nam P10 | 108 | 116 | 116 | 13 | 5×10, 8×9 | 0,3444 → 0,3655 |
| Nam P6 | 98 | 116 | 110 | 19 | 19×6 | 0,3804 → 0,4160 |
| Nam P8 | 152 | 151 | 158 | 21 | 18×8, 3×7 | 0,3799 → 0,4188 |
| Nữ P10 | 44 | 50 | 50 | 5 | 4×9, 1×8 | 0,2653 → 0,2983 |
| Nữ P6 | 50 | 46 | 52 | 10 | 8×6, 2×5 | 0,3187 → 0,3623 |
| Nữ P8 | 48 | 64 | 57 | 7 | 6×8, 1×7 | 0,2562 → 0,2937 |

**Kịch bản 2**

| Nhóm | Sinh viên | Giường theo tòa | Giường sau khi đổi giới | Phòng dùng | Số phòng × số người | F: Greedy → SA |
| --- | --- | --- | --- | --- | --- | --- |
| Nam P10 | 221 | 230 | 221 | 23 | 22×10, 1×9 | 0,4098 → 0,4291 |
| Nam P6 | 205 | 229 | 229 | 36 | 32×6, 4×5 | 0,4992 → 0,5187 |
| Nam P8 | 283 | 301 | 301 | 38 | 34×8, 4×7 | 0,4779 → 0,4949 |
| Nữ P10 | 101 | 98 | 107 | 11 | 2×10, 9×9 | 0,3336 → 0,3648 |
| Nữ P6 | 80 | 93 | 93 | 15 | 12×6, 3×5 | 0,3900 → 0,4141 |
| Nữ P8 | 110 | 122 | 122 | 16 | 10×8, 6×7 | 0,3537 → 0,3917 |

Số người tính cả người đang ở sẵn. Giường trống còn lại trong mỗi phòng được dùng:

| Số giường trống trong phòng | KB1 | KB2 |
| --- | --- | --- |
| 0 | 59 | 119 |
| 1 | 15 | 20 |
| 2 | 1 | 0 |

Phần lớn phòng kín hoặc chỉ thiếu một chỗ, đúng yêu cầu "phòng không nhất thiết phải đầy". Phòng duy nhất thiếu hai chỗ là do số học: 44 nữ chia vào 5 phòng P10 có tổng 50 giường, nên trống 6 chỗ và phải có một phòng trống 2.

## 3. Tương đồng và cân bằng

| Chỉ số | KB1 · 500 SV | KB2 · 1.000 SV |
| --- | --- | --- |
| Xếp ngẫu nhiên (trung bình 20 lần), SimScore | 0,1405 | 0,1425 |
| **Thuật toán, SimScore** | **0,3825** | **0,4604** |
| Điểm phòng: thấp nhất / trung vị / cao nhất | 0,07 / 0,40 / 0,65 | 0,15 / 0,46 / 0,78 |
| Sinh viên có điểm cá nhân dưới 0,10 | 6 | 4 |
| Trong đó bằng 0 | 2 | 0 |
| Lấp đầy phòng: thấp nhất / độ lệch chuẩn | 80,0% / 5,3% | 83,3% / 5,1% |

Tỉ lệ cặp giống nhau trong phòng, so với hai người bất kỳ cùng nhóm:

| Tiêu chí | Trọng số | KB1: cùng phòng (bất kỳ) | KB2: cùng phòng (bất kỳ) |
| --- | --- | --- | --- |
| Cùng tỉnh | 0,25 | 35,5% (7,5%) | 42,9% (8,0%) |
| Cùng vùng | 0,10 | 64,1% (33,5%) | 68,7% (33,8%) |
| Cùng trường/khoa | 0,20 | 54,5% (17,5%) | 64,7% (18,4%) |
| Cùng ngành | 0,30 | 17,7% (2,3%) | 27,1% (2,1%) |
| Cùng khóa | 0,15 | 42,9% (31,8%) | 46,8% (30,4%) |

Diện ưu tiên: UT1, UT2, UT3 và nhóm không ưu tiên đều được xếp 100%.

## 4. Ràng buộc cứng

Kiểm tra bằng SQL, không dùng hàm nào của thuật toán, ở cả phương án dự kiến lẫn sau khi xác nhận qua API.

| Phép kiểm tra | KB1 | KB2 |
| --- | --- | --- |
| Dùng phòng khác giới tòa khi không được phép | 0 | 0 |
| Phòng lẫn nam nữ (kể cả người đang ở) | 0 | 0 |
| Sai loại phòng | 0 | 0 |
| Phòng vượt sức chứa | 0 | 0 |
| Giường trùng | 0 | 0 |
| Sinh viên trùng | 0 | 0 |
| Giường không trống trước khi xếp | 0 | 0 |
| Phòng hoặc tòa không hoạt động | 0 | 0 |
| Hồ sơ không đạt | 0 | 0 |
| Hồ sơ sai đợt | 0 | 0 |
| Vượt chỉ tiêu | 0 | 0 |
| Hồ sơ Đạt không được xếp giường | 0 | 0 |

Để chắc bộ kiểm tra hoạt động, tôi cố ý cài 5 loại lỗi: sai loại phòng, giường bảo trì, phòng bảo trì, phòng lẫn nam nữ, sinh viên không có giường. Cả 5 đều bị phát hiện, phương án nguyên vẹn không bị báo nhầm.

### Khi thật sự không đủ phòng

Tôi đóng 3 phòng P6 trống để chỉ còn 144 giường cho 148 người. Hệ thống từ chối, không lưu phương án nào, và báo:

> Chưa thể xếp hết sinh viên. Phòng P6: 148 sinh viên (98 nam, 50 nữ), 144 giường trống; cần thêm ít nhất 1 phòng

Loại phòng sinh viên đăng ký vẫn cố định, nên thiếu phòng P6 thì không tự chuyển sang P8. Điều này đúng proposal.

## 5. Thời gian

| Chỉ số | KB1 · 500 SV | KB2 · 1.000 SV |
| --- | --- | --- |
| Chạy thuật toán (trung vị 5 lần) | 222 ms | 551 ms |
| API tạo phương án | 410 ms | 560 ms |
| API xác nhận | 46 ms | 91 ms |

| Sinh viên | Được xếp | Phòng đổi giới | Thời gian |
| --- | --- | --- | --- |
| 250 | 250 | 0 | 0,11 giây |
| 500 | Từ chối, đúng: Phòng P10: 170 sinh viên (135 nam, 35 nữ), 162 giường trống; cần thêm ít nhất 2 phòng | — | — |
| 1000 | 1000 | 0 | 0,55 giây |
| 2000 | 2000 | 2 | 1,51 giây |
| 4000 | 4000 | 0 | 4,50 giây |

Bảng này dùng bộ dữ liệu riêng (seed `KTX-TN-SCALE`). Bộ 500 người ở đây ngẫu nhiên có quá nhiều người chọn P10 nên thiếu giường thật, và hệ thống từ chối đúng. Thuật toán chạy đồng bộ, nên server không trả lời yêu cầu khác trong lúc tính.

## 6. Sửa lỗi SA dừng sớm

SA xuất phát từ phương án Greedy vốn khá tốt. Khi nhiệt độ còn cao, điểm tụt xuống dưới Greedy rồi mới leo lên lúc nguội. Trước đây K được đếm ngay từ đầu, nên nhiều lần chạy dừng sau 30 chu kỳ, trước khi kịp cải thiện. Nay K chỉ đếm từ nửa sau của 72 chu kỳ.

| Cách | KB1: F | KB1: lần vô ích | KB2: F | KB2: F thấp nhất | KB2: lần vô ích | KB2: thời gian |
| --- | --- | --- | --- | --- | --- | --- |
| Cách cũ: đếm K từ đầu | 0,3806 | 68/960 | 0,4560 | 0,4525 | 277/960 | 384 ms |
| Đang dùng: đếm K từ nửa sau | 0,3806 | 0/960 | 0,4606 | 0,4588 | 3/960 | 493 ms |
| Bỏ hẳn dừng sớm | 0,3806 | 0/960 | 0,4606 | 0,4588 | 1/960 | 504 ms |

Trung bình 20 seed. "Lần vô ích" là lần chạy SA không hơn Greedy. Điểm chỉ tăng ở KB2, nơi các nhóm đông hơn.

## Vấn đề còn lại

1. **Vẫn có người lạc lõng:** 6 (KB1) và 4 (KB2) sinh viên có điểm cá nhân dưới 0,10, vì F chỉ tối đa hóa trung bình.
2. **CSDL chưa có cột quốc gia.** Hai sinh viên Lào chưa được tính là cùng quê.

## 7. Cấu hình và tái lập

| Chỉ số | KB1 · 500 SV | KB2 · 1.000 SV |
| --- | --- | --- |
| Seed dữ liệu | `KTX-TN-500` | `KTX-TN-1000` |
| Seed thuật toán | `KTX-2026` | `KTX-2026` |
| Tòa / phòng | 3 / 81 | 5 / 150 |
| Giường trống dùng được | 543 | 1073 |
| Sinh viên đang ở sẵn | 58 | 51 |
| Hồ sơ Không đạt (bị loại) | 20 | 40 |

`starts` = 8, `iterations` = 2000, T0 = 0,02, α = 0,95, Tmin = 0,0005, K = 30, λ1 = 0,5. Node v22.23.5, Intel(R) Xeon(R) Processor @ 2.30GHz, 2 nhân.
SHA-256 của `allocation-engine.js`: `d35dd86b696b94b418437794585b809a90d8f3b59966c196c3ce1cf55deb2cdd`.

Dữ liệu là giả lập. **Các tỉ lệ phân bố là giả định của tôi, không phải số liệu của trường**; xem và sửa ở `ASSUMPTIONS` trong `generate.mjs`.

```bash
node experiments/run.mjs              # chạy trên CSV đã lưu
node experiments/run.mjs --generate   # sinh lại CSV từ seed rồi chạy
node experiments/diagnose.mjs         # so sánh các cách dừng sớm ở mục 6
```

Script dùng CSDL tạm, không đụng `server/data/ktx.sqlite`. Cột "trước" lấy từ `results/results-v2.json`. Kết quả sau khi bỏ danh sách chờ nhưng chưa sửa SA ở `results/results-truoc-khi-sua-SA.json`; chi tiết từng sinh viên và từng phòng ở các file `results/*.csv`.
