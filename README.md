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

## Nhà cung cấp AI

Trong khu vực AI có năm lựa chọn:

- **Ollama** (`http://localhost:11434/v1`) và **LM Studio** (`http://localhost:1234/v1`) chạy cục bộ. Bấm **Kiểm tra kết nối** để liệt kê model đang có; Quizard không tự cài hay tải model. Cài riêng tại `ollama.com/download` hoặc `lmstudio.ai/download`.
- **Gemini** dùng Gemini API qua Internet, cần API Key tạo từ [Google AI Studio](https://aistudio.google.com/app/apikey).
- **OpenAI** dùng OpenAI API qua Internet, cần API Key tạo từ [OpenAI Platform](https://platform.openai.com/api-keys). Quizard kiểm tra các model tài khoản có thể sử dụng.
- **Claude (Anthropic)** dùng Anthropic API qua Internet, cần API Key tạo từ [Anthropic Console](https://console.anthropic.com/settings/keys). Quizard kiểm tra các model tài khoản có thể sử dụng.

Chọn model có sẵn, sau đó tách văn bản hoặc tệp `.txt` / `.docx` / `.pdf`. Văn bản dài được xử lý tuần tự thành cụm khoảng 6.000 ký tự rồi mở trong màn hình xem trước. Cấu hình và API Key được lưu trong `localStorage` trên thiết bị.

**Lưu ý riêng tư:** Ollama và LM Studio xử lý nội dung trên máy bạn. Khi chọn Gemini, OpenAI hoặc Claude, nội dung đề được gửi đến nhà cung cấp tương ứng; không dùng các dịch vụ này cho tài liệu bạn không muốn chia sẻ ra ngoài. Cấu hình và API Key được lưu trong `localStorage` trên thiết bị. Nếu không cấu hình hoặc kết nối AI, các tính năng lõi của Quizard vẫn hoạt động. Bản desktop giới hạn Ollama/LM Studio vào loopback và chỉ cho phép kết nối tới `generativelanguage.googleapis.com`, `api.openai.com` và `api.anthropic.com`.
