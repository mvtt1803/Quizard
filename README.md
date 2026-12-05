# Quizard

Ứng dụng web tĩnh luyện trắc nghiệm, chạy hoàn toàn trong trình duyệt. Đề và tiến độ được lưu trong IndexedDB trên thiết bị; tệp DOCX được giải nén cục bộ.

## Chạy bản web

```sh
npm install
npm run dev
```

## Build và triển khai web

```sh
npm run build
npm run preview
```

Lệnh build tạo website tĩnh trong thư mục `dist/`. Có thể triển khai thư mục này lên dịch vụ hosting tĩnh bất kỳ; không cần backend. Dữ liệu đề và tiến độ được lưu riêng trong trình duyệt trên thiết bị hiện tại.

### Triển khai lên Vercel

Repo đã có `vercel.json` cấu hình build bằng `npm run build` và thư mục đầu ra `dist/`.

1. Đẩy repo lên GitHub, GitLab hoặc Bitbucket.
2. Trên [Vercel](https://vercel.com/new), chọn **Add New Project** rồi import repo.
3. Giữ cấu hình build mặc định từ `vercel.json`, chọn **Deploy**.

Không cần tạo biến môi trường hay backend cho phiên bản hiện tại. Người dùng tự nhập API key trong ứng dụng; không đưa API key vào biến `VITE_*` vì các biến đó sẽ được đóng gói và hiển thị trong trình duyệt.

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

Chọn model có sẵn, sau đó tách văn bản hoặc tệp `.txt` / `.docx` / `.pdf`. Lần đầu, bấm **Kiểm tra kết nối** để lấy danh sách model. Cấu hình riêng cho từng nhà cung cấp và danh sách model được lưu trong `localStorage`;
những lần sau Quizard dùng lại danh sách đã lưu và thử kết nối khi gửi yêu cầu, không bắt kiểm tra trước mỗi lần. Có thể bấm **Kiểm tra lại kết nối** để làm mới danh sách. Văn bản dài được xử lý tuần tự thành cụm khoảng 6.000 ký tự rồi mở trong màn hình xem trước.

**Lưu ý riêng tư:** Ollama và LM Studio xử lý nội dung trên máy bạn. Khi chọn Gemini, OpenAI hoặc Claude, nội dung đề được gửi đến nhà cung cấp tương ứng; không dùng các dịch vụ này cho tài liệu bạn không muốn chia sẻ ra ngoài. Cấu hình và API Key được lưu trong `localStorage` trên thiết bị. Nếu không cấu hình hoặc kết nối AI, các tính năng lõi của Quizard vẫn hoạt động. Kết nối tới Ollama/LM Studio từ trình duyệt có thể cần cho phép truy cập mạng cục bộ trong cấu hình CORS của máy chủ đó.
