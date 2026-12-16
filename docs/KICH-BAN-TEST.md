# Kịch bản kiểm thử thuật toán phân phòng

Đạt **59/59** kịch bản.

File này do `npm run test:scenarios` ghi ra. Cột "Mong đợi" viết sẵn trong `tests/scenarios/definitions.mjs`; cột "Thực tế" lấy từ lần chạy gần nhất.

Ký hiệu: P6, P8, P10 là phòng 6, 8, 10 giường. Phòng có mã `M-` ở tòa nam, `F-` ở tòa nữ.

## A. Xếp đủ chỗ và chia đều

| Mã | Kịch bản | Dữ liệu vào | Mong đợi | Thực tế | Kết quả |
| --- | --- | --- | --- | --- | --- |
| A1 | Vừa khít số giường | 12 nam đăng ký P6; 2 phòng P6 nam trống (12 giường) | Xếp đủ 12 người, mỗi phòng 6 | 12/12 người, các phòng: 6, 6 | Đạt |
| A2 | Phòng không cần đầy, chỉ thiếu 1 chỗ | 11 nam đăng ký P6; 2 phòng P6 nam trống (12 giường) | Xếp đủ 11 người: một phòng 6, một phòng 5 | 11/11 người, các phòng: 6, 5 | Đạt |
| A3 | Ví dụ trong proposal: 34 sinh viên, phòng 6 người | 34 nam đăng ký P6; 8 phòng P6 nam trống | Mở đúng 6 phòng (ít nhất có thể), chia 6, 6, 6, 6, 5, 5; còn 2 phòng không mở | 34/34 người, các phòng: 6, 6, 6, 6, 5, 5; 2 phòng không mở | Đạt |
| A4 | Không để ai ở một mình khi có thể chia lại | 7 nam đăng ký P6; 3 phòng P6 nam trống | Chia 4 và 3, không phải 6 và 1 | 7/7 người, các phòng: 4, 3 | Đạt |
| A5 | Chỉ có một sinh viên | 1 nữ đăng ký P8; 1 phòng P8 nữ trống | Vẫn được xếp, thuật toán không lỗi khi phòng không có cặp nào để chấm điểm | 1/1 người, giường F-101-1, điểm cá nhân để trống | Đạt |
| A6 | Đủ cả ba loại phòng, cả nam và nữ | Mỗi giới 5 người P6, 7 người P8, 9 người P10; mỗi nhóm có 1 phòng | Xếp đủ 42 người, ai cũng đúng loại phòng đã đăng ký | 42/42 người, 6 nhóm, đúng loại phòng 100% | Đạt |

## B. Giới tính và phòng trống dùng chung

| Mã | Kịch bản | Dữ liệu vào | Mong đợi | Thực tế | Kết quả |
| --- | --- | --- | --- | --- | --- |
| B1 | Đủ phòng thì nam ở tòa nam, nữ ở tòa nữ | 6 nam, 6 nữ đăng ký P6; 2 phòng ở tòa nam, 2 phòng ở tòa nữ, đều dùng chung | Không phòng nào đổi giới | 12/12 người, 0 phòng đổi giới | Đạt |
| B2 | Nữ thiếu phòng, mượn phòng trống ở tòa nam | 6 nam, 8 nữ đăng ký P6; 3 phòng ở tòa nam, 1 phòng ở tòa nữ | Mượn đúng 1 phòng nam cho nữ; xếp đủ 14 người; không phòng nào lẫn nam nữ | 14/14 người, mượn M-103 cho nữ | Đạt |
| B3 | Phải đổi chéo phòng vì có giường bảo trì | 12 nam, 5 nữ đăng ký P6; tòa nam có phòng 6 và phòng 5 giường dùng được; tòa nữ có một phòng 6 giường | Nam nhận phòng 6 giường của tòa nữ, nữ nhận phòng 5 giường của tòa nam; xếp đủ 17 người | 17/17 người, đổi F-101 sang nam, M-102 sang nữ | Đạt |
| B4 | Không mượn phòng đã có người ở | 7 nữ đăng ký P6; tòa nữ 1 phòng trống; tòa nam 1 phòng đang có 2 nam (còn 4 giường) | Từ chối, vì phòng còn giường nhưng đã có nam ở | Phòng P6: 7 sinh viên (0 nam, 7 nữ), 10 giường trống; cần thêm ít nhất 1 phòng | Đạt |
| B5 | Không mượn phòng bị khóa theo giới tính của tòa | 7 nữ đăng ký P6; tòa nữ 1 phòng trống; tòa nam 1 phòng trống đặt "Chỉ theo giới tính của tòa" | Từ chối và gợi ý bật "dùng chung" | Phòng P6: 7 sinh viên (0 nam, 7 nữ), 12 giường trống; sẽ đủ nếu bật "dùng chung" cho các phòng trống đang cố định giới tính | Đạt |

## C. Không đủ chỗ

| Mã | Kịch bản | Dữ liệu vào | Mong đợi | Thực tế | Kết quả |
| --- | --- | --- | --- | --- | --- |
| C1 | Tổng số giường ít hơn số sinh viên | 13 nam đăng ký P6; 2 phòng P6 (12 giường) | Từ chối toàn bộ, báo cần thêm ít nhất 1 phòng; không xếp dở dang | Phòng P6: 13 sinh viên (13 nam, 0 nữ), 12 giường trống; cần thêm ít nhất 1 phòng | Đạt |
| C2 | Đủ tổng giường nhưng không chia được phòng riêng cho nam và nữ | 7 nam, 5 nữ đăng ký P6; 2 phòng trống (12 giường) | Từ chối: nam cần 2 phòng, nữ cần 1 phòng, tổng 3 phòng | Phòng P6: 12 sinh viên (7 nam, 5 nữ), 12 giường trống; cần thêm ít nhất 1 phòng | Đạt |
| C3 | Không tự đổi loại phòng của sinh viên | 7 nam đăng ký P6; 1 phòng P6 và 3 phòng P8 trống | Từ chối vì thiếu P6, dù P8 còn thừa | Phòng P6: 7 sinh viên (7 nam, 0 nữ), 6 giường trống; cần thêm ít nhất 1 phòng | Đạt |
| C4 | Hồ sơ Đạt vượt chỉ tiêu của đợt | 10 nam đăng ký P6, đủ giường; chỉ tiêu còn 8 | Từ chối, yêu cầu lọc lại hồ sơ; không tự loại ai | Có 10 hồ sơ Đạt nhưng chỉ tiêu còn 8: cần lọc lại hồ sơ ở bước xét duyệt | Đạt |

## D. Phòng đã có người ở

| Mã | Kịch bản | Dữ liệu vào | Mong đợi | Thực tế | Kết quả |
| --- | --- | --- | --- | --- | --- |
| D1 | Lấp phòng dở dang trước khi mở phòng mới | 4 nam đăng ký P6; phòng M-101 có 4 người, M-102 có 4 người (còn 2 + 2 giường); 2 phòng trống | Dùng hết 4 giường ở hai phòng dở dang, không mở phòng mới | 4/4 người vào M-101, M-102; mở 0 phòng mới | Đạt |
| D2 | Phòng còn ít giường nhất được lấp trước | 2 nam đăng ký P6; M-101 còn 4 giường, M-102 còn 1 giường | M-102 nhận 1 người (đầy), M-101 nhận 1 người | M-102: 1 người, M-101: 1 người | Đạt |
| D3 | Người mới được ghép với người đang ở giống mình | M-101 có 1 sinh viên Cơ khí, M-102 có 1 sinh viên CNTT, mỗi phòng còn 2 giường; người mới: 2 CNTT, 2 Cơ khí | 2 người CNTT vào M-102, 2 người Cơ khí vào M-101; người đang ở không bị chuyển | IT01, IT02 → M-102; ME01, ME02 → M-101 | Đạt |

## E. Độ tương đồng và tối ưu

| Mã | Kịch bản | Dữ liệu vào | Mong đợi | Thực tế | Kết quả |
| --- | --- | --- | --- | --- | --- |
| E1 | Tính tay độ tương đồng của một cặp | Cùng tỉnh, cùng xã, cùng vùng, cùng trường, cùng khóa; khác ngành | Sim = 0,28 + 0,08 + 0,12 + 0,16 + 0,12 = 0,76 | Sim = 0,76 | Đạt |
| E2 | Thiếu dữ liệu thì bỏ tiêu chí đó, không trừ điểm | Giống E1 nhưng một người chưa có ngành, và hai người khác khóa | Sim = (0,28 + 0,08 + 0,12 + 0,16) / 0,76 = 0,8421 | Sim = 0,8421 | Đạt |
| E3 | Chương trình chuẩn và tiên tiến là hai ngành khác nhau | Hai sinh viên giống hệt nhau, một người ME1, một người ME-E1 | Mất điểm ngành: Sim = 0,76 | Sim = 0,76 | Đạt |
| E4 | Tách đúng hai nhóm khác hẳn nhau | 4 sinh viên Nghệ An – IT1 – K70 và 4 sinh viên Cà Mau – ME1 – K68, xen kẽ mã; 2 phòng P6 | Mỗi nhóm một phòng, SimScore = 1, F = 1 | 2 phòng thuần nhất, SimScore = 1,00, F = 1,00 | Đạt |
| E5 | Tính tay hàm F khi hai phòng không đều | 11 sinh viên giống hệt nhau; 2 phòng P6 → 6 và 5 người | Var(1; 5/6) = 1/144; F = 1 − 0,5 × 1/144 = 0,9965 | SimScore = 1,00, F = 0,9965 | Đạt |
| E6 | Ví dụ Balanced Greedy 6 sinh viên trong proposal | Ma trận tương đồng S1–S6 của proposal, 3 phòng 2 người | Greedy cho (S5, S4), (S1, S2), (S3, S6), đúng như tính tay | (S5, S4), (S1, S2), (S3, S6) | Đạt |
| E7 | SA so với vét cạn trên 100 bài toán nhỏ | 100 bộ ngẫu nhiên, mỗi bộ 10 sinh viên, 2 phòng 5 giường (126 cách chia) | Không lần nào kém Greedy; ít nhất 95/100 lần đạt đúng tối ưu | 100/100 lần đạt tối ưu; 54 lần tốt hơn Greedy, 0 lần kém | Đạt |
| E8 | Ghép người cùng xã khi mọi tiêu chí khác như nhau | 8 nam cùng tỉnh, trường, ngành, khóa; 4 người xã X1 và 4 người xã X2, xen kẽ mã; 2 phòng P6 | Mỗi xã một phòng, F = 1 | 2 phòng, mỗi phòng một xã, F = 1,00 | Đạt |
| E9 | Cùng tỉnh nhưng khác xã vẫn được tính điểm tỉnh | Hai sinh viên giống hệt nhau, chỉ khác xã; và cặp đó khi một người chưa khai xã | Khác xã: Sim = 0,92. Chưa khai xã: bỏ tiêu chí xã, Sim = 1,00 | Khác xã: 0,92; chưa khai xã: 1,00 | Đạt |

## F. Tính ổn định

| Mã | Kịch bản | Dữ liệu vào | Mong đợi | Thực tế | Kết quả |
| --- | --- | --- | --- | --- | --- |
| F1 | Cùng dữ liệu, cùng seed thì cùng kết quả | 34 sinh viên, 6 phòng P6; chạy 5 lần với một seed | 5 lần giống hệt nhau đến từng giường | 5 lần chạy, 1 kết quả duy nhất | Đạt |
| F2 | Thời gian nộp và thứ tự hồ sơ không ảnh hưởng | Dữ liệu F1, đảo ngược thứ tự và đổi toàn bộ thời gian nộp | Kết quả không đổi | Kết quả giống hệt nhau | Đạt |
| F3 | Đổi seed vẫn xếp đủ và hợp lệ | Dữ liệu F1 với 20 seed khác nhau | Cả 20 lần đủ 34 người, hợp lệ, điểm chênh không quá 5% | 20/20 lần đủ người; F từ 0,7507 đến 0,7567 | Đạt |

## G. Chạy trên CSDL và API thật

| Mã | Kịch bản | Dữ liệu vào | Mong đợi | Thực tế | Kết quả |
| --- | --- | --- | --- | --- | --- |
| G1 | Chỉ lấy hồ sơ và giường hợp lệ từ CSDL | Đợt demo 98 hồ sơ, 102 giường. Đổi 1 hồ sơ thành Không đạt, 1 giường bảo trì, 1 phòng P10 bảo trì, tòa B13 sửa chữa | Còn 97 hồ sơ; 102 − 1 − 10 − 24 = 67 giường | 97 hồ sơ, 67 giường | Đạt |
| G2 | Luồng chính: tạo phương án rồi xác nhận | Đợt demo 98 sinh viên, qua API với tài khoản cán bộ | Tạo: 98 người, chưa giữ giường. Xác nhận: 98 giường Giữ chỗ, 98 hợp đồng, 0 vi phạm | 98 giường Giữ chỗ, 98 hợp đồng Chờ nhận phòng, 0 vi phạm | Đạt |
| G3 | Chưa đóng đợt hoặc còn hồ sơ chờ duyệt thì không được chạy | Đợt demo: lần lượt mở lại đợt, rồi đóng đợt nhưng để 1 hồ sơ Chờ duyệt | Cả hai lần bị từ chối, không lưu phương án | "Phải đóng đợt trước khi tạo phương án phân phòng"; "Còn 1 hồ sơ chưa có kết quả xét duyệt" | Đạt |
| G4 | Chỉ cán bộ quản lý được phân phòng | Gọi API tạo phương án khi chưa đăng nhập, và bằng tài khoản sinh viên | Lần lượt 401 và 403 | Chưa đăng nhập: 401; sinh viên: 403 | Đạt |
| G5 | Thiếu phòng thì API báo lỗi, không lưu gì | Đợt demo, đóng 1 phòng P6 nữ: 26 người P6 còn 24 giường | Lỗi 409 ghi rõ cần thêm ít nhất 1 phòng P6; 0 phương án được lưu | 409: "Chưa thể xếp hết sinh viên. Phòng P6: 26 sinh viên (14 nam, 12 nữ), 24 giường trống; cần thêm ít nhất 1 phòng" | Đạt |
| G6 | Một giường bị dùng mất trước khi xác nhận | Tạo phương án, đổi 1 giường trong phương án sang Bảo trì, rồi xác nhận | Từ chối toàn bộ; không hợp đồng nào được tạo, không giường nào bị giữ | 409: "Giường B6-101-8 không còn trống"; 0 hợp đồng, 0 giường bị giữ | Đạt |
| G7 | Phòng chuyển sang bảo trì trước khi xác nhận | Tạo phương án, đổi phòng B5-101 sang Bảo trì, rồi xác nhận | Từ chối toàn bộ, vì không được giao phòng đang bảo trì | 409: "Phòng B5-101 không còn hoạt động" | Đạt |
| G8 | Xác nhận hai lần và phương án cũ | Tạo 2 phương án, xác nhận phương án 1 hai lần, rồi xác nhận phương án 2 | Chỉ lần đầu thành công; phương án 2 tự hủy; vẫn đúng 98 hợp đồng | Mã trả về: 200, 400, 400; 98 hợp đồng | Đạt |
| G9 | Đợt thứ hai lấp tiếp phòng của đợt trước | Xác nhận đợt demo (P6 nam còn 4 giường lẻ), rồi mở đợt mới có 3 nam đăng ký P6 | 3 người vào các phòng đang có nam ở, không mở phòng mới, người cũ giữ nguyên chỗ | 3/3 người vào B10-101, B10-102, B5-102; 98 người cũ giữ nguyên | Đạt |
| G10 | Tòa chuyển sang sửa chữa trước khi xác nhận | Tạo phương án, đổi tòa B13 sang Sửa chữa, rồi xác nhận; sau đó mở lại tòa và xác nhận lần nữa | Lần đầu bị từ chối, không tạo hợp đồng; lần sau thành công với 98 hợp đồng | 409: "Phòng B13-102 không còn hoạt động"; mở lại tòa: 98 hợp đồng | Đạt |
| G11 | Mã xã được đọc từ CSDL cho cả người mới và người đang ở | Đợt demo: gán xã cho ALG002, và cho ALG001 đang ở phòng B9-102 theo đợt cũ | Dữ liệu vào của thuật toán có đúng mã xã của cả hai | ALG002 (mới): 16681; ALG001 (đang ở): 13285 | Đạt |

## H. Quy mô lớn và ngẫu nhiên

| Mã | Kịch bản | Dữ liệu vào | Mong đợi | Thực tế | Kết quả |
| --- | --- | --- | --- | --- | --- |
| H1 | 2.000 bộ dữ liệu ngẫu nhiên, đối chiếu với vét cạn | Mỗi bộ 1–7 phòng P6 (có phòng dở dang, giường bảo trì, phòng khóa giới), 0–19 nam và 0–19 nữ | Có cách xếp hết thì thuật toán luôn xếp hết và đổi giới ít phòng nhất; không có thì từ chối | 942 bộ xếp hết, 1054 bộ từ chối đúng, 0 sai lệch | Đạt |
| H2 | 500 sinh viên | Bộ dữ liệu experiments/data/kb1-500: 543 giường, 58 người đang ở | Đủ 500 người, 0 vi phạm, dưới 5 giây | 500/500 người, 0 vi phạm, F = 0,3790, 0,29 giây | Đạt |
| H3 | 1.000 sinh viên | Bộ dữ liệu experiments/data/kb2-1000: 1.073 giường, 51 người đang ở | Đủ 1.000 người, 0 vi phạm, dưới 5 giây | 1000/1000 người, 0 vi phạm, F = 0,4532, 0,60 giây | Đạt |

## I. Chuyển phòng thủ công (kéo thả)

| Mã | Kịch bản | Dữ liệu vào | Mong đợi | Thực tế | Kết quả |
| --- | --- | --- | --- | --- | --- |
| I1 | Chuyển sang phòng còn chỗ | Phương án demo; kéo 1 nam P6 sang phòng P6 nam khác còn giường trống | Chuyển được; sinh viên có giường mới, điểm được tính lại, chưa giữ giường nào | Đã chuyển Lê Đức Phúc từ B10-101 sang B5-102 | Đạt |
| I2 | Hoán đổi hai sinh viên khi cả hai phòng đều đầy | Hai phòng P8 nam đều 8/8; thả một sinh viên lên một sinh viên ở phòng kia | Hai người đổi giường cho nhau, hai phòng vẫn 8/8 | Đã hoán đổi Nguyễn Đức Sơn và Vũ Quang Dũng | Đạt |
| I3 | Sai loại phòng | Kéo 1 nam đăng ký P8 sang phòng P6 nam còn chỗ | Không cho chuyển, báo sai loại phòng; phương án giữ nguyên | Không chuyển được: Nguyễn Đức Sơn không vào được B5-102 (sai loại phòng: sinh viên đăng ký P8, phòng này là P6) | Đạt |
| I4 | Sai giới tính, kể cả khi hoán đổi | Kéo 1 nữ P6 sang phòng P6 đang xếp nam còn chỗ; rồi thả 1 nữ P8 lên 1 nam P8 | Cả hai lần không cho chuyển, báo sai giới tính; phương án giữ nguyên | Không chuyển được: Đặng Thu Dung không vào được B5-102 (sai giới tính: phòng đang dành cho nam) | Đạt |
| I5 | Phòng đã đủ người | Kéo 1 nam P8 từ B5-101 thả vào phòng B6-101 đang 8/8 (không thả lên sinh viên nào) | Không cho chuyển, gợi ý hoán đổi; phương án giữ nguyên | Không chuyển được: phòng B6-101 đã đủ người; hãy thả lên một sinh viên trong phòng để hoán đổi | Đạt |
| I11 | Phòng 7/8 người nhưng giường còn lại đang bảo trì | Giường B6-101-5 bảo trì, thêm phòng P8 B6-102; kéo 1 nam P8 từ phòng khác vào B6-101 đang 7/8 | Không cho chuyển, báo rõ giường số 5 đang bảo trì; vẫn hoán đổi được | Không chuyển được: phòng B6-101 không còn giường dùng được (giường số 5 đang bảo trì); hãy thả lên một sinh viên trong phòng để hoán đổi | Đạt |
| I6 | Chuyển vào phòng trống của tòa khác giới | Thêm phòng P6 trống B9-103 ở tòa nữ. Kéo 1 nam vào khi phòng khóa theo tòa, rồi khi phòng dùng chung; sau đó kéo 1 nữ vào | Phòng khóa: không cho. Dùng chung: được, và từ đó phòng thành phòng nam nên nữ không vào được | Khóa: từ chối; dùng chung: chuyển được; nữ vào sau: từ chối | Đạt |
| I7 | Phòng đã có người ở từ trước | ALG001 (nữ) đang ở B9-102 theo đợt cũ; kéo 1 nam P8, rồi 1 nữ P8 vào phòng này | Nam: không cho. Nữ: được nếu còn giường, và người đang ở giữ nguyên | Nam: từ chối; nữ: Đã hoán đổi Hoàng Thu Quỳnh và Trần Ngọc Mai | Đạt |
| I8 | Chỉ chỉnh được phương án dự kiến, và chỉ cán bộ được chỉnh | Gọi chuyển phòng bằng tài khoản sinh viên; rồi xác nhận phương án và chuyển tiếp | Lần lượt 403 và 409 | Sinh viên: 403; sau xác nhận: 409 "Chỉ chuyển phòng được khi phương án còn ở trạng thái Dự kiến" | Đạt |
| I9 | Xác nhận sau khi chỉnh tay | Hoán đổi 2 sinh viên và chuyển 1 sinh viên, rồi xác nhận | 98 hợp đồng đúng theo giường sau khi chỉnh, 0 vi phạm | 98 hợp đồng khớp, 0 vi phạm | Đạt |
| I10 | 300 thao tác kéo thả ngẫu nhiên | Thêm 1 phòng P6 trống dùng chung; 300 lần chuyển hoặc hoán đổi ngẫu nhiên, đúng lẫn sai | Sau mỗi lần, phương án vẫn đủ 98 người, 0 vi phạm; lần bị từ chối không đổi gì; điểm luôn khớp khi tính lại | 27 lần chuyển được, 273 lần từ chối, 0 vi phạm | Đạt |

## J. Trọng số tùy chỉnh trước khi tạo phương án

| Mã | Kịch bản | Dữ liệu vào | Mong đợi | Thực tế | Kết quả |
| --- | --- | --- | --- | --- | --- |
| J1 | Đổi trọng số thì đổi cách ghép | 8 nam: 2 tỉnh × 2 ngành, mỗi tổ hợp 2 người; 2 phòng P6. Chạy với tỉnh 100%, rồi với ngành 100% | Lần 1 mỗi phòng một tỉnh, lần 2 mỗi phòng một ngành | Tỉnh 100%: 2 phòng thuần tỉnh; ngành 100%: 2 phòng thuần ngành | Đạt |
| J2 | Trọng số không hợp lệ bị từ chối | Gửi lần lượt: tổng 90%, có số âm, thiếu một tiêu chí, tiêu chí lạ | Cả bốn lần lỗi 400, không lưu phương án nào | "Tổng trọng số phải bằng 100%, hiện là 90%" | Đạt |
| J3 | Không gửi trọng số thì dùng mặc định trong code | Tạo phương án không kèm trọng số, rồi tạo lại với đúng trọng số mặc định | Hai phương án giống hệt nhau, và trọng số được lưu trong phương án | Giống hệt nhau | Đạt |
| J4 | Chuyển tay dùng đúng trọng số của phương án | Tạo phương án demo với ngành 100%, rồi hoán đổi 2 nam P8 | Điểm sau khi chuyển tính theo ngành 100%, không quay về mặc định | F: 0,3682 → 0,3572 | Đạt |
