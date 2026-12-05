# Hướng dẫn Bot Minecraft Đa Tài Khoản (Multi-Bot) trên macOS & Đám Mây

Hệ thống hỗ trợ treo **nhiều tài khoản Minecraft cùng lúc (Multi-bot)** trên server `khyxlab.top` (Cụm KHYXRPG) kèm **Giao diện Client Web có thanh chọn Player** trực quan.

---

## 1. Các tính năng Đa Tài Khoản mới được thêm vào:

1. **Thanh chọn Player (Player Tabs Bar)**:
   - Hiển thị danh sách tất cả các tài khoản bot dạng tab có đèn trạng thái (🟢 Online / 🔴 Offline / 🟡 Reconnecting).
   - Bấm vào tài khoản nào để:
     - Xem riêng màn hình nhật ký Console của bot đó.
     - Xem riêng Máu (❤️), Đói (🍗), Tọa độ vị trí (X, Y, Z) của bot đó.
     - Điều khiển riêng bot đó (`/home`, `/sit`, `Restart`, `Xóa bot`).
   - Hoặc chọn tab **`🌐 Tất cả Bot`** để xem tổng quan toàn bộ dàn bot.

2. **Thêm / Xóa Bot trực tiếp trên Web**:
   - Nhấn nút **[➕ Thêm Bot Mới]** trên giao diện Web: Chỉ cần nhập tên nhân vật và mật khẩu login, bot mới sẽ được tự động tạo và khởi chạy ngay lập tức.
   - Nút **[🗑️ Xóa Bot Này]** để gỡ bỏ tài khoản không dùng nữa.

3. **Cơ chế khởi động so le (Staggered Login)**:
   - Các bot sẽ vào server cách nhau 4 giây để tránh bị server kick vì đăng nhập nhiều nick cùng 1 tích tắc.

4. **Nút điều khiển Toàn Thể**:
   - **▶ Chạy Tất Cả**: Khởi động toàn bộ dàn bot.
   - **🔄 Restart All**: Khởi động lại toàn bộ dàn bot.
   - **⏹ Dừng Tất Cả**: Dừng toàn bộ bot an toàn.

---

## 2. Chu kỳ kỹ năng & mô hình lưu riêng theo từng bot:

1. **Mô hình kỹ năng riêng từng bot**:
   - Mỗi bot có danh sách ô kỹ năng + số giây giữ riêng (`skillSlots` trong `config.json`), hoàn toàn độc lập giữa các tài khoản.
   - Khi chọn bot nào trên Web, thanh "DÙNG KỸ NĂNG" tự nạp đúng mô hình của bot đó.

2. **Nút [💾 LƯU KỸ NĂNG]**:
   - Lưu các ô đang tích + số giây riêng cho bot đang chọn mà KHÔNG cần bật chu kỳ, không ngắt kết nối.
   - Bot đã bật chu kỳ sẽ dùng lại đúng mô hình đã lưu sau khi restart hoặc kết nối lại.

3. **BẬT/TẮT CHU KỲ cũng được lưu**:
   - Bật = lưu `skillCycleEnabled: true` → bot tự khôi phục chu kỳ sau khi reconnect/kick/restart.
   - Tắt = bot sẽ không tự bật lại cho tới khi bạn chủ động bật.

4. **Tự nhường chuỗi phục hồi**:
   - Đang ở Hub / chạy chuỗi vào lại RPG / hồi sinh: chu kỳ kỹ năng tự TẠM DỪNG (nút hiện "CHU KỲ TẠM DỪNG"); về lại cụm RPG thì tự chạy tiếp.
   - Bot tự chấp nhận gói tài nguyên khi máy chủ yêu cầu. Sau khi nhận diện vị trí qua tin nhắn/bảng điểm, nếu chưa xác nhận đang ở RPG bot gửi `/server khyxrpg` (bao gồm khi đang ở Hub hoặc vị trí chưa rõ); nếu đã ở RPG thì bỏ qua lệnh chuyển cụm. Bot chờ xác nhận vào RPG trước khi gửi `/home` và `/sit`; nếu chưa vào được thì tự thử lại và tạm dừng các lệnh farm.

## 3. Tự phục hồi thông minh (chỉ hành động khi thật sự cần):

1. **Khi phát hiện Hub/Lobby** (tin nhắn máy chủ hoặc bảng điểm chứa từ khóa đã cấu hình), bot chạy chuỗi vào lại RPG. Nếu tên cụm bị scoreboard mã hóa nên chưa nhận diện được, bot vẫn thử `/server khyxrpg`; nếu chưa vào RPG, bot chờ theo chu kỳ kiểm tra vị trí đã đặt trong Cài đặt (mặc định 10 giây, cấu hình hiện tại 30 giây) rồi tự thử lại.
2. **Chỉ khi tọa độ lệch quá ngưỡng** so với điểm farm chuẩn (mặc định 10 block, đổi trong "Lệch tối đa") bot mới gửi `/home` + `/sit` — kỹ năng hút quái đẩy nhẹ 7-9 block không còn gây phục hồi liên tục.
3. Chưa có điểm farm chuẩn thì chỉ ghi nhớ vị trí, không tự phục hồi.

## 4. Cách chạy trên Mac:

```bash
cd ~/BOTMAC
npm start
```

Mở trình duyệt (Safari hoặc Chrome):
👉 **[http://localhost:3000](http://localhost:3000)**
