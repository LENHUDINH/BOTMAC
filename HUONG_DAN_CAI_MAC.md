# Cài Bot Farm Minecraft trên macOS

## Cài app

1. Mở `Bot-Farm-Minecraft-1.0.1-arm64.dmg`.
2. Kéo **Bot Farm Minecraft** vào **Applications**.
3. Mở app từ Applications. Nếu macOS chặn lần mở đầu vì app chưa ký Developer ID, nhấp chuột phải app, chọn **Open**, rồi xác nhận mở.
4. Thêm bot và cấu hình máy chủ trong dashboard. Cấu hình được lưu riêng trong thư mục dữ liệu của app tại `~/Library/Application Support/Bot Farm Minecraft/`.

App này được đóng gói cho Mac Apple Silicon (M1/M2/M3/M4). File cài đặt không chứa `config.json` hoặc mật khẩu bot trên máy phát triển.

## Chạy và thoát

- Đóng cửa sổ bằng nút đỏ sẽ giữ app và bot chạy nền; bấm biểu tượng app trong Dock để mở lại dashboard.
- Chọn **Quit Bot Farm Minecraft** trong menu app hoặc nhấn `Command + Q` để dừng bot và thoát hoàn toàn.
- Máy Mac cần bật và có kết nối mạng để bot hoạt động.

## Tạo lại DMG

Từ thư mục project, chạy:

```sh
npm install
npm run dist:mac
```

File DMG được tạo trong `dist/`.

## Tạo bộ cài Windows

```sh
npm install
npm run dist:win
```

Windows cần được đóng gói trên Windows, hoặc trên macOS/Linux bằng Docker image có Wine. File cài `.exe` được tạo trong `dist/`.
