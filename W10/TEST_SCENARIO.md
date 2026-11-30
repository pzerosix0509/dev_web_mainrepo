# Kịch bản nghiệm thu Chat Room W10

Chạy trên môi trường test với dữ liệu riêng. Đây là kịch bản dự kiến. Agent triển khai cần cập nhật tên lệnh, cổng, service, payload và đường dẫn theo ứng dụng thực tế, sau đó ghi Pass, Fail hoặc Chưa chạy cho từng mục. Tham chiếu [slide 35–37](https://pub.nndkhoa9.win/web/week10/block11-realtime-chat-interactive.html#35).

## Hướng dẫn sử dụng kịch bản đã triển khai

1. Từ thư mục W10, chạy từng lệnh bên dưới. Đợi dòng Chat server rồi mở http://localhost:3010. Để chạy bộ tự động có fault injection, dùng môi trường QA trong README (cổng 3012 và 3017).
2. Mở ba tab mới bằng cách nhập URL, đặt tên An Nguyễn, Bình và Chi. Chọn Phòng Chung cho An/Bình, Phòng Học tập cho Chi. Giữ Network → Preserve log. Lọc Fetch/XHR khi theo dõi HTTP, chọn WS → Messages khi theo dõi frame. Không chia sẻ giá trị token ở frame auth.
3. Từ tab An, nhập hai đoạn, chọn chữ rồi bấm Đậm hoặc Nghiêng, thêm danh sách và liên kết. Gửi và đối chiếu Bình/Chi. Đổi Bình sang Phòng Học tập rồi quay về. F5 và so lại tên, ảnh, lịch sử.
4. Tải fixtures/portrait.png, đợi Đã tải rồi Gửi. Mở ảnh lớn. Thử fake.jpg, truncated.jpg, exact-5MiB.jpg, over-5MiB.jpg, too-many-pixels.png, too-wide.png, orientation-gps.jpg. Giữ một đoạn đang soạn để kiểm tra bản nháp sau lỗi. Bỏ ảnh gọi DELETE. Variant ảnh dọc 1000×2000 có width descriptor 240w, 480w, 800w.
5. Cho Bình mất mạng, bảo đảm socket thật sự đã đóng và UI báo Đang kết nối lại. An gửi thêm, bật lại mạng của Bình. Chờ Đã kết nối, đối chiếu room.joined, afterSeq và clientMessageId. Với bản Vite, chú ý chỉ ngắt WebSocket ứng dụng có pathname /ws. Nên dùng bản build cho bản quay.
6. Chạy ca phân trang tự động trên DB QA để tạo hơn 60 tin. Tự cuộn lên gần đầu, chờ tin mới từ tab khác rồi bấm Tin nhắn mới. Dùng hai truy vấn SQL và lệnh S3 ở cuối tài liệu này để so messageId, attachmentId, key, byte size.
7. Chọn một tin có ảnh, ghi ID và tải variant. Dừng backend bằng Ctrl+C, restart hai service với volume, mở lại bằng start.ps1 và so ảnh/ID. Quay chuỗi thao tác này cùng DevTools. Không dùng down -v.

```powershell
Set-Location 'D:\Code_lab\WEB\W10'
powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1
```

Tạo fixture từ một cửa sổ PowerShell khác sau khi cài thư viện:

```powershell
Set-Location 'D:\Code_lab\WEB\W10'
npm.cmd run fixtures
```

Endpoint S3 độc lập là http://localhost:8334. Ví dụ 8333 trong phần AWS CLI bên dưới dành cho W9. Tên service chính xác là postgres và seaweed, bucket chat-attachments. GET history trả messages và hasMore; frame auth/room.join/message.send dùng contract trong API.md.

## Biên bản tại thời điểm bàn giao

| Ca | Kết quả đã ghi nhận | Phần người học có thể đối chiếu tiếp |
|---|---|---|
| ROOM-01 | Đã thấy tin đến cùng phòng, cách ly phòng khác và đổi phòng trong E2E | Kiểm tra WS trên ba tab |
| ROOM-02 | Pass kiểm tra giao thức gửi trước join và sai phòng | Đổi phòng nhanh khi REST đang tải |
| UI-01 | Pass mobile và điều hướng phòng bằng bàn phím, unit avatar | IME thật, tên trùng, focus và trình đọc màn hình |
| TXT-01 | Pass chữ đậm qua reload trong E2E | Nghiêng, danh sách, link và nhiều đoạn qua cả hai tab |
| TXT-02 | Pass unit về cấu trúc, giới hạn byte, khoảng trắng, URL và thuộc tính | Đối chiếu nội dung đã lọc trong DB |
| IMG-01 | Pass upload, pending/attached, gửi ảnh và đọc qua media trong integration/protocol/E2E | Ghi Network khi gửi ảnh kèm chữ và chỉ có ảnh |
| IMG-02 | Pass các ca file giả, MIME sai, file cắt, cạnh quá dài, nhiều file và HTTP 413 | Tự thử mẫu đúng ngưỡng 5 MiB và quá 20 MP |
| IMG-03 | Pass kích thước ảnh dọc, srcset, ảnh nhỏ, alpha, EXIF orientation và bỏ metadata | Mở bản lớn và kiểm GPS bằng công cụ đọc metadata |
| IMG-04 | Pass sai phiên, ảnh đã attached, TTL và retry xóa | Đối chiếu từng key sau khi bỏ ảnh |
| IMG-05 | Pass lỗi sau Put, dọn lease hết hạn và tranh chấp gửi/xóa trong integration | Tái hiện crash đúng giữa hai lần Put |
| SEND-01 | Pass rollback, giữ ảnh pending, trạng thái lỗi đúng bong bóng, tab khác không có tin | Chụp trạng thái Đang gửi khi tăng độ trễ |
| SEND-02 | Pass retry đồng thời, ID xung đột và commit mất ACK với đúng một bản ghi | So các frame ACK/event và ID |
| SYNC-01 | Lần E2E cưỡng bức ngắt socket cuối ghi Fail do timeout chờ tin bù; trace cũng ghi Vite mất socket HMR. Đã giới hạn mô phỏng ở /ws và thêm xử lý online cho client. Chưa chạy lại sau chỉnh sửa theo yêu cầu dừng test. | Ưu tiên kiểm tra trên bản build trước khi đánh dấu Pass |
| HIST-01 | Pass thử 65 tin, trang đầu 30, tải trước, giữ anchor và nút Tin nhắn mới | Quay thao tác cuộn |
| PERSIST-01 | Pass restart backend, PostgreSQL và SeaweedFS native bằng thư mục dữ liệu bền vững; cùng ID, key và SHA-256 trước/sau | Chạy lại trên Docker Compose của nhóm |

**Báo cáo lỗi thực tế.** Khi typecheck lần đầu, StarterKit kéo một bản @tiptap/core khác với bản editor React dùng. TypeScript từ chối extension và các lệnh toggleBold/setParagraph. Đã đồng bộ core/react/starter-kit ở 3.35.1, chốt cây dependency trong lockfile. Typecheck, build và E2E gửi chữ đậm sau đó đã chạy được. Lỗi timeout SYNC-01 và trạng thái sau chỉnh sửa được ghi riêng ở bảng trên.

**Bằng chứng.** evidence/ có ảnh vào phòng, chat và lỗi gửi, video tab An/Bình/Chi, video restart.webm, persistence.json (DB/object trước và sau, SHA-256, HTTP/WS đã lược token) cùng log test. Video các tab là bản ghi viewport Playwright. Phần quay nhiều tab có DevTools Network trên màn hình và kiểm thử độc lập bởi nhóm vẫn cần người học thực hiện theo bước 2–7. Docker CLI có mặt nhưng Linux engine không mở được trong phiên thực hiện, nên integration và restart đã dùng PostgreSQL/SeaweedFS native.

**Phân công.** Mã, tài liệu và các lần chạy tự động trên do Codex thực hiện. Người học tự ghi tên, ngày, những phần đã đọc/sửa và kết quả quan sát độc lập khi nghiệm thu.

## Chuẩn bị

1. Khởi động stack theo README. Mở ba tab độc lập cùng URL frontend. An và Bình vào **Phòng Chung**, Chi vào **Phòng Học tập**. Mở DevTools → Network, bật Preserve log, dùng bộ lọc Fetch/XHR và WS khi cần.
2. Chuẩn bị ảnh JPEG/PNG thật, một ảnh có EXIF orientation và GPS giả, ảnh nhỏ hơn 480 px, ảnh ngang và ảnh dọc lớn hơn 1.600 px, file ở sát hai phía ngưỡng 5 MiB, ảnh vượt pixel/chiều cạnh, ảnh bị cắt, và file văn bản vô hại đổi đuôi JPEG. Thử MIME không khớp và file có chữ ký ảnh nhưng nội dung hỏng. Dùng fixture rich text vô hại để xác minh schema, allowlist, thuộc tính HTML nguy hiểm và URL ngoài chính sách không được render.
3. Dùng TTL ngắn trong môi trường test. Chuẩn bị fault injection dành riêng cho test để mô phỏng lỗi ghi DB, mất ACK sau commit và lỗi object storage. Cấm bật cấu hình mô phỏng lỗi trên môi trường dùng thật.

## Ca kiểm thử

| Mã | Thao tác | Kết quả và bằng chứng cần đối chiếu |
|---|---|---|
| ROOM-01 | Ba tab tham gia như trên. Gửi tin từ An, rồi từ Chi. Đổi Bình sang phòng Chi. | Mỗi phòng chỉ nhận live event của chính phòng. Tab đã đổi phòng ngừng nhận phòng cũ và thấy đúng lịch sử phòng mới. WS frames và DB `room_id` khớp. |
| ROOM-02 | Thử gửi trước khi join, gửi với phòng khác, đổi phòng nhanh trong lúc API đang tải. | Server trả lỗi có cấu trúc cho request sai phòng. UI hiện dữ liệu thuộc phòng cuối cùng. |
| UI-01 | Thử tên lỗi, tên Unicode, tên trùng, bàn phím, IME tiếng Việt, desktop/mobile. | Avatar hai chữ, tên người gửi, bong bóng mình/người khác, sidebar và top bar đúng; hai phiên độc lập dù trùng tên. Mobile chọn/đổi phòng được. |
| TXT-01 | Gửi nhiều đoạn, đậm, nghiêng, danh sách chấm/số, link HTTP(S) hợp lệ. | Cả hai tab và lần reload hiển thị cùng định dạng. DB có `body_format`, `body_version`, `body_json` sạch. |
| TXT-02 | Gửi payload sai schema, vượt 10 KiB, chỉ khoảng trắng; thử nội dung có thuộc tính hoặc liên kết ngoài allowlist trong môi trường test. | Dữ liệu sai bị từ chối; nội dung bị lọc không được lưu/phát; phần hợp lệ còn lại hiển thị an toàn. Tin không ảnh và rỗng sau lọc bị từ chối. |
| IMG-01 | Chọn ảnh hợp lệ, quan sát upload xong rồi gửi tin chỉ có ảnh và tin có ảnh kèm văn bản. | Upload trả ID sau khi sẵn sàng, DB `pending` trước gửi và `attached` sau commit. Mỗi tin có tối đa một `attachment_id`; cả hai tab xem được ảnh. |
| IMG-02 | Thử file vượt 5 MiB, request nhiều file, ảnh vượt pixel/cạnh, file giả đuôi, MIME không khớp, ảnh hỏng/truncated. | Frontend báo lỗi sớm khi phù hợp; backend vẫn thực thi giới hạn khi thử độc lập. File vượt byte nhận 413. Bản nháp còn, ảnh lỗi không tạo tin và không để object bền vững sau cleanup. |
| IMG-03 | Gửi ảnh dọc/ngang lớn, ảnh nhỏ và ảnh có orientation/GPS giả. Mở ảnh trong bong bóng và bản lớn. | S3 và DB khớp số variant, kích thước thật, MIME và key. Cạnh dài mục tiêu 480/960/1.600 px, không upscale, bỏ kích thước trùng. Ảnh đúng chiều và không còn GPS. Network cho thấy lịch sử dùng URL ảnh phù hợp, chỉ tải bản lớn khi cần. |
| IMG-04 | Upload rồi bấm Bỏ ảnh. Upload ảnh khác và để hết TTL. Thử bỏ ảnh bằng phiên khác và thử bỏ ảnh đã gửi. | Bỏ ảnh đúng phiên và TTL dọn hết variant/metadata. Từ chối sai phiên và ảnh đã attached. Tạo lỗi xóa S3 để xác minh trạng thái deleting và lần retry. |
| IMG-05 | Tiêm lỗi sau khi ghi một phần variant hoặc trước khi hoàn tất metadata. Khởi động lại backend. | Upload dở không dùng để gửi; cleanup phục hồi sau restart, không còn key mồ côi. Thử gửi và bỏ ảnh đồng thời, chỉ một đường thành công. |
| SEND-01 | Gửi tin khi có độ trễ có kiểm soát. Tiêm lỗi ghi DB và thử lại. | Chỉ An thấy Đang gửi. Lỗi ghi hiện chữ đỏ ở vị trí trạng thái, Bình không có tin và DB không có record. Ảnh còn pending nếu transaction rollback. Sau thành công, ACK/broadcast chứa bản ghi đã commit. |
| SEND-02 | Mô phỏng commit thành công nhưng mất ACK; reconnect và gửi lại cùng `clientMessageId`. Thử gửi đồng thời hai lần cùng ID. | Một record DB, một bong bóng chính thức, cùng `messageId` và `roomSeq`. Retry không phát sự kiện tạo tin lần nữa. Payload khác dùng cùng ID nhận lỗi xung đột. |
| SYNC-01 | Ngắt mạng Bình, An gửi nhiều tin, kết nối lại và gửi thêm trong lúc Bình tải bù. | Join, REST `afterSeq` và WS hiện trên Network. Bình nhận đủ và đúng thứ tự, không trùng. Tin chưa xác nhận được đối chiếu hoặc gửi lại cùng ID. |
| HIST-01 | Seed/gửi hơn 60 tin, mở lại phòng, cuộn lên, sau đó cho tin mới đến khi đang xem tin cũ. | Ban đầu chỉ lấy khoảng 30 tin mới; gần đầu mới fetch `beforeSeq`; giữ vị trí cuộn khi chèn; hết trang thì dừng. Có chỉ báo tin mới và nút quay xuống cuối. |
| PERSIST-01 | Gửi tin có ảnh, tải lại tab rồi restart backend. Sau đó restart PostgreSQL và SeaweedFS với volume giữ nguyên. | Room history, ID, rich text, file và metadata tồn tại sau restart. So sánh cùng bản ghi DB và object key trước/sau. |

## Xem dữ liệu trong PostgreSQL

Mở `psql` với service và tài khoản ghi trong README. Nếu Compose đặt tên service là `postgres` và DB là `chat`, ví dụ từ PowerShell:

```powershell
docker compose exec postgres psql -U chat -d chat
```

Ghi lại `messageId` và `attachmentId` hiển thị trong response/WS. Trong psql, chạy truy vấn sau và đối chiếu tên phòng, thứ tự tin, nội dung và đường dẫn lưu từng variant:

```sql
SELECT r.slug, m.room_seq, m.id AS message_id,
       m.sender_name, m.body_format, m.body_version, m.body_json,
       a.id AS attachment_id, a.status,
       v.kind, v.object_key, v.mime_type, v.width, v.height, v.byte_size
FROM messages m
JOIN rooms r ON r.id = m.room_id
LEFT JOIN attachments a ON a.id = m.attachment_id
LEFT JOIN attachment_variants v ON v.attachment_id = a.id
WHERE r.slug = 'general'
ORDER BY m.room_seq DESC, v.width DESC
LIMIT 30;

SELECT room_id, sender_session_id, client_message_id, count(*)
FROM messages
GROUP BY room_id, sender_session_id, client_message_id
HAVING count(*) > 1;

SELECT id, room_id, status, expires_at
FROM attachments
ORDER BY created_at DESC;
```

Truy vấn đầu có thể có nhiều dòng cho cùng tin vì mỗi dòng tương ứng một variant. Truy vấn kiểm tra trùng phải trả 0 dòng. Khi kiểm một ca retry, lọc trực tiếp theo `client_message_id` để xác nhận có đúng một bản ghi.

## Xem file trong SeaweedFS

Dùng profile AWS CLI dành riêng cho bài test hoặc script tương đương của dự án. Mẫu dưới đây dùng gateway W9 nếu đã cấu hình bucket W10 trên đó. Đổi cổng theo README nếu chạy SeaweedFS độc lập.

```powershell
$chatS3Endpoint = 'http://localhost:8333'
$chatObjectKey = 'chat/THAY-BANG-ATTACHMENT-ID/THAY-BANG-TEN-VARIANT.webp'
aws --profile w10-chat --endpoint-url $chatS3Endpoint s3api list-objects-v2 --bucket chat-attachments --prefix 'chat/THAY-BANG-ATTACHMENT-ID/'
aws --profile w10-chat --endpoint-url $chatS3Endpoint s3api head-object --bucket chat-attachments --key $chatObjectKey
aws --profile w10-chat --endpoint-url $chatS3Endpoint s3api get-object --bucket chat-attachments --key $chatObjectKey '.\attachment-check.webp'
```

Lấy key chính xác từ SQL. Nếu profile ứng dụng không có quyền List, dùng Head/Get theo key hoặc profile QA có quyền đọc danh sách bucket. So sánh Content-Type và Content-Length với DB, mở file để kiểm tra orientation và ảnh xem được. Có thể dùng ExifTool kiểm GPS trên fixture đầu vào và file đã tải. Với ảnh đã dọn, dùng profile QA có đủ quyền để phân biệt object không tồn tại với lỗi quyền truy cập.

## Hồ sơ nộp

- Video mở nhiều tab và Network, cho thấy REST upload/history, WS send/ACK/broadcast, cách ly phòng, reload, ngắt mạng/reconnect và restart backend.
- Bằng chứng tin nhắn → mã bản ghi DB → object key → file SeaweedFS. Bổ sung bằng chứng fixture lỗi, cleanup, kiểm tra gửi lặp và ít nhất một bug report thực tế với bước tái hiện, mong đợi, thực tế và trạng thái.
- Biên bản ghi phiên bản, lệnh, Pass/Fail/Chưa chạy, tên người đã tự kiểm thử, giới hạn còn lại và phần mã do agent sinh hoặc nhóm đã sửa/rà soát.

