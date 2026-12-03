# Quizard

Ứng dụng web tĩnh luyện trắc nghiệm, chạy hoàn toàn trong trình duyệt. Đề và tiến độ được lưu trong IndexedDB trên thiết bị; tệp DOCX được giải nén cục bộ.

## Chạy ứng dụng

```sh
npm install
npm run dev
```

## Kiểm tra và build

```sh
npm test
npm run check
npm run build
```

Ứng dụng nhận tệp `.docx`, `.txt`, văn bản dán trực tiếp và bản sao lưu JSON. Chỉnh sửa đáp án trong màn hình xem trước trước khi lưu bộ đề.

## Tách đề bằng AI cục bộ

Trong phần **Dán văn bản**, mở **Tách bằng AI cục bộ** để chọn Ollama, LM Studio hoặc một server OpenAI-compatible. Chọn model sau khi kiểm tra kết nối, sau đó dán văn bản hoặc tải `.txt` / `.docx`. Cấu hình được lưu trong `localStorage`; nội dung được gửi tuần tự đến server đã chọn và không cần API Key. Kết quả sẽ mở trong màn hình xem trước để kiểm duyệt.

Mặc định Quizard dùng `http://localhost:11434/v1` cho Ollama và hỗ trợ preset `http://localhost:1234/v1` cho LM Studio. Nếu trình duyệt không kết nối được, bật CORS cho server: đặt `OLLAMA_ORIGINS="*"` với Ollama hoặc bật **Enable CORS** trong LM Studio.
