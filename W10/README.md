# Hiên · Chat Room W10

Ứng dụng chat tiếng Việt với hai phòng **Phòng Chung** và **Phòng Học tập**. Trong ô soạn tin, nhấn **Enter** để gửi hoặc **Shift+Enter** để xuống dòng. Bạn cũng có thể bấm nút **Gửi**. Khi đang chọn chữ bằng bộ gõ IME, Enter dùng để xác nhận ký tự. Tên và bản nháp thuộc từng tab. Để thử với hai người, mở hai tab mới bằng cách nhập lại địa chỉ và chọn tên riêng.

## Chạy nhanh bản bàn giao

Nhấn phím Windows, tìm **Docker Desktop**, mở ứng dụng và chờ Docker engine sẵn sàng ở chế độ Linux containers. Mở PowerShell. Node.js 22 và npm cần có trong PATH. Script sau dành cho cấu hình W10 độc lập trên máy cá nhân.

```powershell
Set-Location 'D:\Code_lab\WEB\W10'
node --version
docker info --format '{{.ServerVersion}}'
powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1
```

Khi thấy dòng **Chat server**, mở [http://localhost:3010](http://localhost:3010) trong hai hoặc ba tab mới. Giữ cửa sổ PowerShell đang chạy. Script cài thư viện nếu thiếu, tạo cấu hình cục bộ, khởi động hai service, tạo phòng/bucket và build ứng dụng. Nhấn **Ctrl+C** để dừng web. Nếu muốn dừng cả PostgreSQL và SeaweedFS nhưng giữ lịch sử và ảnh, chạy `docker compose --profile storage down`. Chạy lại script để mở lại.

## Chạy trong Windows PowerShell

Cần Node.js 22, npm và Docker Desktop có Linux engine. Chạy từng dòng từ thư mục bài. Script setup tạo khóa ký ngẫu nhiên và giữ nguyên khóa đã có. Mẫu credential trong infra dành cho máy thực hành cục bộ. Trước khi dùng trên máy chung, thay các secret minh họa trong infra/s3.json và .env cho khớp.

```powershell
Set-Location 'D:\Code_lab\WEB\W10'
.\scripts\setup.ps1
npm.cmd ci
docker compose --profile storage up -d
docker compose ps
npm.cmd run migrate
```

Mở bucket lần đầu bằng credential quản trị của gateway độc lập. Nếu đã đổi secret, dùng giá trị đã cấu hình. Sau bootstrap, xóa hai biến ghi đè để server đọc credential ứng dụng từ .env. Script bootstrap kiểm tra bucket hiện có trước khi tạo, rồi ghi, đọc metadata, đọc nội dung và xóa một object thử có UUID riêng.

```powershell
$env:S3_ACCESS_KEY = 'example-admin'
$env:S3_SECRET_KEY = 'replace-admin-secret'
npm.cmd run storage -- --bootstrap
Remove-Item Env:S3_ACCESS_KEY
Remove-Item Env:S3_SECRET_KEY
npm.cmd run storage
npm.cmd run dev
```

Mở http://localhost:5174. Backend ở http://localhost:3002. Vite proxy REST, media và WebSocket. Để chạy bản build trên một cổng, dừng tiến trình dev bằng Ctrl+C, sau đó chạy:

```powershell
npm.cmd run build
npm.cmd start
```

Mở http://localhost:3002. Backend phục vụ cả route /phong/general khi reload. Trong cấu hình nhiều origin, kê khai từng origin chính xác trong ORIGINS.

## Lưu trữ và W9

Compose project w10-chat dùng postgres:16-alpine trên cổng host 5434, SeaweedFS 3.85 trên 8334. Volume pg giữ DB. Volume weed gắn /data, gồm master, volume data và thư mục làm việc của Filer (metadata LevelDB). Trên cùng mạng Compose, backend dùng postgres:5432 và http://seaweed:8333, trên host dùng localhost:5434 và http://localhost:8334. SDK dùng path-style. Chỉ endpoint S3 được publish trên loopback.

```powershell
docker compose --profile storage restart postgres seaweed
docker compose --profile storage logs --tail 60
docker compose --profile storage down
docker compose --profile storage up -d
```

Lệnh down giữ volume. Thêm -v vào down sẽ xóa dữ liệu DB và ảnh.

Nếu W9 đang chạy, chỉ khởi động postgres của W10. Đặt S3_ENDPOINT=http://localhost:8333 và S3_BUCKET=chat-attachments trong .env. Nhờ quản trị gateway tạo credential W10 riêng với Read/Write/List giới hạn ở chat-attachments, theo mẫu identity trong infra/s3.example.json. Chỉ quản trị viên tạo bucket bằng credential quản trị. Chạy bootstrap bằng biến môi trường của quản trị viên, rồi chạy verify với credential ứng dụng như trên. Không nhập credential W9 vào mã nguồn. Ứng dụng chỉ cần Get/Put/Delete theo key, List dùng khi kiểm kê.

## Kiến trúc và quyết định thiết kế

```text
React / Tiptap ─ HTTP history, upload ─ Fastify ─ PostgreSQL
       │                                   │          │
       └──── WebSocket auth/join/send ──────┘          └─ message + attachment + variants
                                           └─ Sharp → SeaweedFS S3
Ảnh trong UI → GET /media/attachments/:id/:kind → DB kiểm attached → S3 GetObject
```

- PostgreSQL là nguồn sự thật. Khóa phòng tuần tự hóa cấp số và commit. Transaction kiểm tra receipt trước khi claim ảnh, ACK và broadcast chạy sau commit. Đối chiếu nội dung JSON đã chuẩn hóa và ID ảnh để phân biệt retry và xung đột.
- Mỗi socket giữ một phòng. Client đăng ký trước khi đồng bộ đến highWaterSeq. Buffer bằng map sequence, chỉ hiển thị đến mốc liên tục. Query hai chiều theo cursor bigint dạng chuỗi. Tab kiểm tra lại khi trở về foreground và mỗi 15 giây. Một backend instance giữ danh sách socket trong RAM.
- Token HS256 hết hạn sau 24 giờ, khóa riêng trong .env. Tên người gửi là snapshot từ token. WebSocket nhận token trong frame auth. API đọc lịch sử hai phòng là công khai.
- Tiptap core, react và starter-kit **3.35.1**, giấy phép **MIT** theo package.json trong từng package. JSON v1 lưu đoạn, đậm, nghiêng, danh sách và link HTTP(S). Allowlist loại thuộc tính ngoài schema, bỏ mark không hỗ trợ và giữ chữ của link sai. Node sai cấu trúc bị từ chối. Nội dung đã lọc bỏ không phục hồi được khi mở rộng allowlist. Khi đổi schema, giữ renderer v1 và bổ sung nhánh đọc phiên bản mới hoặc migration đã kiểm chứng. React hiển thị text node.
- Một ảnh mỗi tin, tối đa 5 MiB, JPEG/PNG/WebP tĩnh, 20 MP, tối đa 6.000 px mỗi cạnh. RAM giữ raw trong thời gian xử lý, tối đa 3 job, 2 luồng Sharp và timeout từng lần mã hóa. Các variant có tên w<cạnh dài thực>, WebP, mục tiêu 480/960/1600. Render srcset dùng **width thật**. Không ghi raw xuống bucket. Key và hàng uploading được commit trước PutObject. Giữ khóa hàng khi upload, worker bỏ qua hàng đang khóa. Worker dọn mỗi 15 giây, TTL pending 30 phút, uploading bỏ dở 2 phút. Xóa metadata sau khi đã xóa hết object.
- Bản nháp và outbox dùng sessionStorage, chỉ lưu JSON và ID ảnh. Object URL preview chỉ sống trong tab. Sau reload khi upload chưa xong, chọn lại file. Mỗi lần gửi có ID cố định. ACK chỉ hợp nhất bản tin tương ứng nên người dùng có thể tiếp tục soạn.

## Kiểm tra dữ liệu trong PostgreSQL

Gửi một tin có nội dung dễ nhận biết, ví dụ **W10 kiểm tra ảnh**, kèm một ảnh. Chờ trạng thái **Đã gửi**. Mở PowerShell thứ hai, vào thư mục dự án và mở `psql`.

```powershell
Set-Location 'D:\Code_lab\WEB\W10'
docker compose --profile storage ps
docker compose exec postgres psql -U chat -d chat
```

```sql
SELECT r.slug, m.id AS message_id, m.room_seq, m.client_message_id, m.body_json,
       a.id AS attachment_id, a.status, v.kind, v.object_key,
       v.width, v.height, v.mime_type, v.byte_size
FROM messages AS m
JOIN rooms AS r ON r.id = m.room_id
LEFT JOIN attachments AS a ON a.id = m.attachment_id
LEFT JOIN attachment_variants AS v ON v.attachment_id = a.id
ORDER BY m.created_at DESC, v.width
LIMIT 40;

SELECT room_id, sender_session_id, client_message_id, count(*)
FROM messages
GROUP BY room_id, sender_session_id, client_message_id
HAVING count(*) > 1;
```

Đối chiếu `slug`, `room_seq` và `body_json` với tin trên giao diện. Tin chỉ có ảnh có `body_json` là SQL NULL. Một tin ảnh có thể xuất hiện trên nhiều dòng vì mỗi dòng là một kích thước ảnh. Truy vấn thứ hai trả về 0 dòng nếu không có tin bị lưu trùng. Ghi lại `message_id`, `attachment_id`, `kind`, `object_key` và `byte_size`, rồi nhập `\q` để thoát.

## Kiểm tra ảnh trong SeaweedFS

Khi bạn chọn ảnh, backend kiểm tra file, tạo các bản WebP có kích thước phù hợp và ghi chúng vào bucket riêng `chat-attachments`. Mỗi bản là một object theo khóa `chat/<attachment_id>/<kind>.webp`. PostgreSQL lưu liên kết giữa tin nhắn và ảnh, trạng thái và metadata từng bản. Dữ liệu ảnh nằm trong volume Docker `w10-chat_weed`. Tệp gốc được xử lý trong RAM.

Sau khi upload, ảnh ở trạng thái `pending`. Khi tin nhắn lưu thành công, ảnh chuyển sang `attached`. Ảnh bỏ chọn hoặc hết hạn được dọn khỏi bucket. Có thể chạy truy vấn sau trong `psql` sau khi chọn ảnh và trước khi bấm **Gửi** để quan sát trạng thái.

```sql
SELECT id, status, created_at, expires_at
FROM attachments
ORDER BY created_at DESC
LIMIT 10;
```

### Xem ảnh đã gửi qua trình duyệt

Mở DevTools → **Network**, tải lại phòng và lọc theo `/media/attachments/`. Bấm vào ảnh để mở bản lớn. URL có dạng `http://localhost:3010/media/attachments/<attachment_id>/<kind>`. Đối chiếu hai giá trị cuối với PostgreSQL. Yêu cầu thành công trả `200` với `Content-Type: image/webp`. Nếu trình duyệt dùng cache, bật **Disable cache** trong Network rồi tải lại. Backend kiểm tra trạng thái `attached` rồi đọc object tương ứng từ SeaweedFS.

### Đối chiếu object trực tiếp bằng AWS CLI

Nếu đã cài AWS CLI, chạy `aws configure --profile w10-chat` một lần. Nhập access key và secret của ứng dụng từ `.env`, chọn region `us-east-1` và output `json`. Các lệnh dưới đây dùng endpoint W10 độc lập. Nếu bạn dùng gateway W9, nhập endpoint tương ứng của W9.

```powershell
$endpoint = 'http://localhost:8334'
$id = Read-Host 'attachment_id từ SQL'
$key = Read-Host 'object_key từ SQL'
aws --profile w10-chat --endpoint-url $endpoint s3api list-objects-v2 --bucket chat-attachments --prefix "chat/$id/"
aws --profile w10-chat --endpoint-url $endpoint s3api head-object --bucket chat-attachments --key $key
aws --profile w10-chat --endpoint-url $endpoint s3api get-object --bucket chat-attachments --key $key '.\attachment-check.webp'
Get-Item -LiteralPath '.\attachment-check.webp' | Select-Object Name, Length
```

So `ContentLength` và `Length` với `byte_size` của đúng `object_key`. Mở tệp đã tải để kiểm tra ảnh. Lệnh `npm.cmd run storage` kiểm tra riêng khả năng ghi, đọc và xóa một object thử trong bucket.

## Kiểm thử

Trong ô soạn tin, nhập dòng thứ nhất, nhấn **Shift+Enter** rồi nhập dòng thứ hai. Cả hai dòng vẫn ở ô soạn. Nhấn **Enter** và xác nhận tab thứ hai nhận đúng một tin có hai dòng. Thử thêm một lần với bộ gõ IME và một lần khi ảnh còn đang tải.

```powershell
npm.cmd run lint
npm.cmd run typecheck
npm.cmd run build
npm.cmd test
npm.cmd run fixtures
npx.cmd playwright install chromium --only-shell
```

Integration và các bài E2E gây lỗi yêu cầu DB w10_test và bucket test riêng. Tạo DB một lần, khai báo credential quản trị test được cấp quyền cho bucket test, rồi chạy migration/bootstrap trong terminal QA. Các ca tạo dữ liệu QA để kiểm lại bằng SQL sau test.

```powershell
docker compose exec postgres createdb -U chat w10_test
$env:NODE_ENV = 'test'
$env:DATABASE_URL = 'postgres://chat:chat-local@localhost:5434/w10_test'
$env:S3_BUCKET = 'w10-test'
$env:S3_ACCESS_KEY = 'example-admin'
$env:S3_SECRET_KEY = 'replace-admin-secret'
npm.cmd run migrate
npm.cmd run storage -- --bootstrap
npm.cmd run integration
$env:PORT = '3012'
$env:ORIGINS = 'http://localhost:3012'
npm.cmd start
```

Trong terminal thứ hai, đặt cùng DATABASE_URL, NODE_ENV, S3_BUCKET và credential QA, sau đó:

```powershell
$env:E2E_URL = 'http://localhost:3012'
$env:QA_URL = $env:E2E_URL
npm.cmd run protocol
npm.cmd run e2e
```

Ca faults tự khởi động một backend QA tạm trên 3017. TEST_FAULT nhận db, ack, put, delete, chỉ có hiệu lực khi NODE_ENV=test. TEST_TTL_SECONDS rút ngắn TTL trong môi trường này. Các script không sửa W9. Xem API.md, TEST_SCENARIO.md và evidence/ để đối chiếu kết quả. Phiên bản chính xác của toàn bộ cây dependency nằm trong package-lock.json.

Các slide 21–28 và 34–37 đã được đọc. Bài được triển khai theo đặc tả hai tệp và yêu cầu bổ sung về ảnh. Mã và kết quả tự động do Codex thực hiện. Phần nhóm tự rà soát, thử độc lập và ký biên bản dành cho người học.


