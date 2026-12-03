# Quizard

Ứng dụng web tĩnh luyện trắc nghiệm, chạy hoàn toàn trong trình duyệt. Đề và tiến độ được lưu trong IndexedDB trên thiết bị; tệp DOCX được giải nén cục bộ.

## Chạy bản web

```sh
npm install
npm run dev
```

## Chạy và đóng gói ứng dụng desktop

Quizard dùng Tauri 2 để tạo installer Windows dạng NSIS. Máy phát triển cần Node.js, Rust (1.94 trở lên), Microsoft C++ Build Tools và WebView2 Runtime.

```powershell
npm install
npm run desktop:dev
npm run desktop:build
```

Installer được tạo trong `src-tauri/target/release/bundle/nsis/`. Quizard không đóng gói Ollama, LM Studio hoặc bất kỳ model nào; thiếu máy chủ AI không ảnh hưởng thư viện, nhập đề thủ công, làm bài hay lưu tiến độ.

Tại thư mục gốc repo có shortcut `Quizard-Setup.lnk` tới installer và `Uninstall-Quizard.bat` để mở trình gỡ cài đặt do NSIS tạo sau khi cài app. Có thể gỡ app bình thường qua **Settings → Apps → Installed apps**; shortcut setup chỉ dùng trên máy có bản repo/build ở đúng vị trí.

## Kiểm tra và build

```sh
npm test
npm run check
npm run build
```

Ứng dụng nhận tệp `.docx`, `.txt`, `.pdf`, văn bản dán trực tiếp và bản sao lưu JSON. Với PDF dạng văn bản, Quizard trích xuất cục bộ và dùng định dạng in đậm làm tín hiệu đáp án. PDF scan cần có lớp văn bản/OCR; Quizard không gửi ảnh hoặc đề đến dịch vụ bên ngoài. Khi dán đề, có thể nhập thêm bảng đáp án rời như `1A 2C 3D`. Chỉnh sửa đáp án trong màn hình xem trước trước khi lưu bộ đề.

## AI cục bộ tùy chọn

Trong khu vực AI, chọn Ollama (`http://localhost:11434/v1`) hoặc LM Studio (`http://localhost:1234/v1`), rồi bấm **Kiểm tra kết nối**. Quizard chỉ truy vấn danh sách model mà máy chủ hiện có; không tải hoặc cài model thay người dùng. Chọn model đã có sẵn để tách văn bản hoặc tệp `.txt` / `.docx` / `.pdf`. Văn bản dài được xử lý tuần tự thành cụm khoảng 6.000 ký tự và kết quả mở trong màn hình xem trước. Base URL, model và API Key tùy chọn được lưu trong `localStorage`.

Nếu chưa cài máy chủ AI, Quizard vẫn hoạt động bình thường; mục AI sẽ hướng dẫn cài Ollama tại `ollama.com/download` hoặc LM Studio tại `lmstudio.ai/download`. Bản desktop gọi API loopback qua Tauri HTTP plugin với quyền giới hạn vào `localhost`, `127.0.0.1` và `::1`, nên không cần mở CORS cho Quizard. API Key (nếu có) chỉ dùng cho endpoint loopback.
