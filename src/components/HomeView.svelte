<script lang="ts">
  import { AI_SETTINGS_KEY, defaultModelForPreset, detectAiModels, extractQuestionsWithAi, loadAiSettings, splitTextIntoChunks, type AiPreset, type AiSettings } from '../lib/aiClient'
  import { extractDocxText, parseDocxFile, parseRawText } from '../lib/parser'
  import type { Question, QuizSet } from '../types'

  type Props = {
    quizSets: QuizSet[]
    onPreview: (questions: Question[], title: string) => void
    onStart: (quizSet: QuizSet, wrongOnly: boolean, shuffleQuestions: boolean, shuffleOptions: boolean) => void
    onDelete: (id: string) => void
    onExport: (quizSet: QuizSet) => void
    onRestore: (file: File) => void
  }
  let { quizSets, onPreview, onStart, onDelete, onExport, onRestore }: Props = $props()

  let pasteOpen = $state(false)
  let pastedText = $state('')
  let shuffleQuestions = $state(false)
  let shuffleOptions = $state(false)
  let busy = $state(false)
  let error = $state('')
  let aiSettings = $state<AiSettings>(loadAiSettings())
  let aiProgress = $state('')
  let aiChunkIndex = $state(0)
  let aiChunkCount = $state(0)
  let separateAnswerKey = $state('')
  let aiConnectionStatus = $state<'not-detected' | 'checking' | 'connected'>('not-detected')
  let aiConnectionMessage = $state('Chưa kiểm tra nhà cung cấp AI.')
  let availableAiModels = $state<string[]>([])
  let aiReady = $derived(aiConnectionStatus === 'connected' && availableAiModels.includes(aiSettings.model))

  $effect(() => {
    try {
      localStorage.setItem(AI_SETTINGS_KEY, JSON.stringify($state.snapshot(aiSettings)))
    } catch {
      error = 'Không thể lưu cấu hình AI trong bộ nhớ trình duyệt.'
    }
  })

  function choosePreset(preset: AiPreset) {
    aiSettings = { preset, model: defaultModelForPreset(preset), apiKey: '' }
    availableAiModels = []
    aiConnectionStatus = 'not-detected'
    aiConnectionMessage = 'Chưa kiểm tra nhà cung cấp AI.'
  }

  function markAiSettingsChanged() {
    availableAiModels = []
    aiConnectionStatus = 'not-detected'
    aiConnectionMessage = 'Cấu hình đã thay đổi. Hãy kiểm tra lại kết nối.'
  }

  async function checkAiConnection() {
    aiConnectionStatus = 'checking'
    aiConnectionMessage = 'Đang kiểm tra kết nối…'
    availableAiModels = []
    try {
      const models = await detectAiModels($state.snapshot(aiSettings))
      availableAiModels = models
      aiConnectionStatus = 'connected'
      if (models.length) {
        if (!models.includes(aiSettings.model)) aiSettings.model = models[0]
        aiConnectionMessage = aiSettings.preset === 'gemini'
          ? `Đã kết nối Gemini, tìm thấy ${models.length} model có thể tạo nội dung.`
          : `Đã kết nối, tìm thấy ${models.length} model có sẵn. Quizard không tự tải model.`
      } else {
        aiConnectionMessage = aiSettings.preset === 'gemini'
          ? 'Kết nối thành công nhưng không tìm thấy model Gemini hỗ trợ tạo nội dung.'
          : 'Đã kết nối máy chủ nhưng chưa tìm thấy model. Hãy nạp hoặc tải model trong Ollama/LM Studio trước.'
      }
    } catch (cause) {
      aiConnectionStatus = 'not-detected'
      const providerName = aiSettings.preset === 'gemini' ? 'Gemini' : 'máy chủ AI cục bộ'
      aiConnectionMessage = cause instanceof Error ? `Chưa kết nối được ${providerName}. ${cause.message}` : `Chưa kết nối được ${providerName}.`
    }
  }

  async function parseWithAi(text: string, title: string) {
    const chunks = splitTextIntoChunks(text)
    if (!chunks.length) {
      error = 'Chưa có nội dung đề để gửi đến AI.'
      return
    }

    busy = true
    aiChunkCount = 0
    error = ''
    aiChunkIndex = 0
    aiChunkCount = chunks.length
    aiProgress = `Đang xử lý cụm 1/${chunks.length}`
    try {
      const questions: Question[] = []
      for (let index = 0; index < chunks.length; index += 1) {
        aiChunkIndex = index + 1
        aiProgress = `Đang xử lý cụm ${index + 1}/${chunks.length}`
        try {
          questions.push(...await extractQuestionsWithAi(chunks[index], $state.snapshot(aiSettings)))
        } catch (cause) {
          const message = cause instanceof Error ? cause.message : 'Lỗi không xác định.'
          throw new Error(`Cụm ${index + 1}/${chunks.length}: ${message}`)
        }
      }
      if (!questions.length) throw new Error('AI không tìm thấy câu hỏi nào trong nội dung đã gửi.')
      onPreview(questions, title)
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Không thể tách đề bằng AI.'
    } finally {
      busy = false
      aiProgress = ''
    }
  }

  async function parseFileWithAi(event: Event) {
    const input = event.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    if (!file) return
    try {
      let text: string
      if (file.name.toLowerCase().endsWith('.docx')) {
        text = await extractDocxText(file)
      } else if (file.name.toLowerCase().endsWith('.pdf')) {
        const { extractPdfText } = await import('../lib/pdfParser')
        text = (await extractPdfText(file)).text
      } else {
        text = await file.text()
      }
      if (!text.trim() && file.name.toLowerCase().endsWith('.pdf')) {
        throw new Error('PDF không có lớp văn bản để đọc. Hãy dùng PDF có OCR hoặc dán nội dung đã nhận dạng.')
      }
      await parseWithAi(text, file.name.replace(/\.(docx|txt|pdf)$/i, ''))
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Không thể đọc tệp để tách bằng AI.'
    } finally {
      input.value = ''
    }
  }

  async function parseFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    if (!file) return
    busy = true
    aiChunkCount = 0
    error = ''
    try {
      const lowerName = file.name.toLowerCase()
      let questions: Question[]
      if (lowerName.endsWith('.pdf')) {
        const { extractPdfText } = await import('../lib/pdfParser')
        const extracted = await extractPdfText(file)
        questions = parseRawText(extracted.text, separateAnswerKey, extracted.boldLineNumbers)
      } else if (lowerName.endsWith('.docx')) {
        questions = await parseDocxFile(file, separateAnswerKey)
      } else {
        questions = parseRawText(await file.text(), separateAnswerKey)
      }
      if (!questions.length) {
        throw new Error(lowerName.endsWith('.pdf')
          ? 'Không tìm thấy câu hỏi. Nếu đây là PDF scan, hãy dùng bản có OCR/lớp văn bản rồi thử lại.'
          : 'Không tìm thấy câu hỏi nào. Hãy kiểm tra định dạng tệp hoặc dùng tính năng tách đề bằng AI.')
      }
      onPreview(questions, file.name.replace(/\.(docx|txt|pdf)$/i, ''))
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Không thể đọc tệp.'
    } finally {
      busy = false
      input.value = ''
    }
  }

  function parsePastedText() {
    error = ''
    try {
      const questions = parseRawText(pastedText, separateAnswerKey)
      if (!questions.length) throw new Error('Chưa tìm thấy câu hỏi. Hãy thêm nội dung đề.')
      onPreview(questions, 'Bộ đề mới')
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Không thể tách văn bản.'
    }
  }

  function restoreFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    if (file) onRestore(file)
    input.value = ''
  }
</script>

<main class="container home">
  <header class="hero">
    <div class="hero-copy">
      <p class="eyebrow"><span class="eyebrow-dot"></span> HỌC TẬP CỦA BẠN, TRÊN THIẾT BỊ CỦA BẠN</p>
      <h1>Quizard<span class="brand-dot">.</span></h1>
      <p class="muted">Biến đề trắc nghiệm thành buổi ôn tập tức thì.</p>
      <div class="hero-trust"><span aria-hidden="true">✦</span> Học theo cách của bạn · Dữ liệu AI tùy nhà cung cấp</div>
    </div>
    <div class="hero-art" aria-hidden="true">
      <span class="hero-spark hero-spark-one">✳</span>
      <span class="hero-spark hero-spark-two">✦</span>
      <div class="hero-flashcard">
        <div class="flashcard-top"><span>GÓC HỌC TẬP</span><span>✦</span></div>
        <p>HÔM NAY, BẠN SẼ HỌC GÌ?</p>
        <strong>Mỗi câu đúng<br />là một bước tiến.</strong>
        <div class="flashcard-options"><span>A</span><span>B</span><span>C</span><span class="option-active">D</span></div>
      </div>
      <div class="hero-float"><span>✓</span><div><strong>Tiến bộ mỗi ngày</strong><small>Theo nhịp riêng của bạn</small></div></div>
    </div>
  </header>

  <section class="panel import-panel" aria-labelledby="import-title">
    <div class="section-heading">
      <div>
        <p class="eyebrow">BẮT ĐẦU</p>
        <h2 id="import-title">Tạo bộ đề mới</h2>
      </div>
    </div>
    <label class="upload-box">
      <span class="upload-icon" aria-hidden="true">↑</span>
      <span><strong>{busy ? aiProgress || 'Đang đọc đề…' : 'Chọn tệp đề'}</strong><small>DOCX, PDF hoặc TXT · xử lý ngay trên trình duyệt</small></span>
      <input type="file" accept=".docx,.txt,.pdf,text/plain,application/pdf" onchange={parseFile} disabled={busy} />
    </label>
    <div class="inline-actions">
      <button class="outline secondary" type="button" onclick={() => (pasteOpen = !pasteOpen)}>
        {pasteOpen ? 'Đóng khung dán' : 'Dán văn bản'}
      </button>
      <label class="button-label outline secondary">
        Nhập JSON
        <input type="file" accept=".json,application/json" onchange={restoreFile} />
      </label>
      <label class="button-label outline secondary">
        Tách tệp bằng AI
        <input type="file" accept=".docx,.txt,.pdf,text/plain,application/pdf" onchange={parseFileWithAi} disabled={busy || !aiReady} />
      </label>
    </div>
    <div class="ai-connection" role="status" aria-live="polite">
      <div>
        <strong>{aiConnectionStatus === 'checking' ? 'Đang kiểm tra kết nối…' : aiConnectionStatus === 'connected' ? 'Đã kết nối nhà cung cấp AI' : aiSettings.preset === 'gemini' ? 'Gemini chưa được kết nối' : 'Chưa phát hiện máy chủ AI cục bộ'}</strong>
        <p>{aiConnectionMessage}</p>
        {#if aiConnectionStatus !== 'connected'}
          {#if aiSettings.preset === 'gemini'}
            <small>Gemini cần API Key và Internet. Tạo API Key tại <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noreferrer">Google AI Studio</a>. Nội dung đề sẽ được gửi đến Google để xử lý.</small>
          {:else}
            <small>Quizard không kèm Ollama, LM Studio hay model. Cài riêng nếu cần: <a href="https://ollama.com/download" target="_blank" rel="noreferrer">Ollama</a> · <a href="https://lmstudio.ai/download" target="_blank" rel="noreferrer">LM Studio</a>. Các tính năng khác vẫn hoạt động bình thường.</small>
          {/if}
        {/if}
      </div>
      <button class="outline secondary" type="button" onclick={checkAiConnection} disabled={aiConnectionStatus === 'checking'}>
        {aiConnectionStatus === 'checking' ? 'Đang kiểm tra…' : 'Kiểm tra kết nối'}
      </button>
    </div>
    <details class="ai-settings">
      <summary>Cấu hình AI tách đề</summary>
      <div class="ai-settings-grid">
        <label for="ai-preset">Dịch vụ
          <select id="ai-preset" value={aiSettings.preset} onchange={(event) => choosePreset(event.currentTarget.value as AiPreset)}>
            <option value="ollama">Ollama (Local)</option>
            <option value="lm-studio">LM Studio (Local)</option>
            <option value="gemini">Gemini</option>
          </select>
        </label>
        <label for="ai-model">Model
          <input id="ai-model" list="available-ai-models" bind:value={aiSettings.model} placeholder="Kiểm tra kết nối để tìm model có sẵn" />
          <datalist id="available-ai-models">
            {#each availableAiModels as model (model)}
              <option value={model}></option>
            {/each}
          </datalist>
        </label>
        <label for="ai-api-key">API Key <small>{aiSettings.preset === 'gemini' ? '(bắt buộc)' : '(tùy chọn, tùy cấu hình local)'}</small>
          <input id="ai-api-key" type="password" autocomplete="off" bind:value={aiSettings.apiKey} oninput={markAiSettingsChanged} placeholder={aiSettings.preset === 'gemini' ? 'Nhập API Key từ Google AI Studio' : 'Để trống nếu máy chủ local không yêu cầu'} />
        </label>
      </div>
      {#if aiSettings.preset === 'gemini'}
        <small class="muted">Gemini chạy trên dịch vụ Google, cần Internet và API Key. Nội dung đề được gửi đến Google; API Key lưu trong localStorage trên thiết bị này. <a href="https://ai.google.dev/gemini-api/docs" target="_blank" rel="noreferrer">Tìm hiểu Gemini API</a>.</small>
      {:else}
        <small class="muted">Ollama và LM Studio chạy trên máy này; Quizard không gửi đề hoặc API Key ra ngoài. Quizard không tự cài hay tải model. Cấu hình được lưu trong localStorage.</small>
      {/if}
    </details>
    {#if busy && aiChunkCount > 0}
      <div class="ai-progress" role="status">
        <progress value={aiChunkIndex} max={aiChunkCount} aria-label="Tiến độ xử lý bằng AI"></progress>
        <small>{aiProgress}</small>
      </div>
    {/if}
    {#if pasteOpen}
      <div class="paste-area">
        <label for="pasted-quiz">Dán nội dung đề thi</label>
        <textarea id="pasted-quiz" rows="8" bind:value={pastedText} placeholder="Câu 1: ...&#10;A. ...&#10;B. ...&#10;Đáp án: A"></textarea>
        <label for="separate-answer-key">Dán bảng đáp án riêng (nếu tách khỏi đề)</label>
        <input id="separate-answer-key" bind:value={separateAnswerKey} placeholder="Ví dụ: 1A 2C 3D..." />
        <div class="paste-actions">
          <button type="button" class="outline secondary" onclick={parsePastedText} disabled={busy}>Tách câu hỏi trên thiết bị</button>
          <button type="button" onclick={() => parseWithAi(pastedText, 'Bộ đề mới')} disabled={busy || !pastedText.trim() || !aiReady}>
            {busy ? aiProgress : 'Tách văn bản bằng AI'}
          </button>
        </div>
      </div>
    {/if}
    {#if error}<p class="error-message" role="alert">{error}</p>{/if}
  </section>

  <section class="library" aria-labelledby="library-title">
    <div class="section-heading">
      <div>
        <p class="eyebrow">THƯ VIỆN CỦA BẠN</p>
        <h2 id="library-title">Bộ đề đã lưu <span class="count-pill">{quizSets.length}</span></h2>
      </div>
      {#if quizSets.length}
        <div class="shuffle-controls">
          <label><input type="checkbox" bind:checked={shuffleQuestions} /> Đảo thứ tự câu hỏi</label>
          <label><input type="checkbox" bind:checked={shuffleOptions} /> Đảo thứ tự phương án</label>
        </div>
      {/if}
    </div>
    {#if quizSets.length === 0}
      <div class="empty-state">
        <span aria-hidden="true">✳</span>
        <h3>Chưa có bộ đề nào</h3>
        <p>Tải lên hoặc dán một đề trắc nghiệm để bắt đầu ôn tập.</p>
      </div>
    {:else}
      <div class="quiz-list">
        {#each quizSets as quizSet (quizSet.id)}
          {@const wrongQuestions = quizSet.questions.filter((question) => question.wrongCount > 0).length}
          <article class="quiz-card">
            <div class="quiz-card-main">
              <h3>{quizSet.title}</h3>
              <p>{quizSet.questions.length} câu hỏi <span aria-hidden="true">·</span> {wrongQuestions} câu từng làm sai</p>
            </div>
            <div class="quiz-card-actions">
              <button type="button" onclick={() => onStart(quizSet, false, shuffleQuestions, shuffleOptions)}>Làm tất cả <span aria-hidden="true">→</span></button>
              {#if wrongQuestions > 0}
                <button class="outline secondary" type="button" onclick={() => onStart(quizSet, true, shuffleQuestions, shuffleOptions)}>Ôn câu sai ({wrongQuestions})</button>
              {/if}
              <button class="outline secondary compact" type="button" aria-label="Xuất JSON {quizSet.title}" onclick={() => onExport(quizSet)}>Xuất JSON</button>
              <button class="outline contrast compact" type="button" aria-label="Xóa {quizSet.title}" onclick={() => onDelete(quizSet.id)}>Xóa</button>
            </div>
          </article>
        {/each}
      </div>
    {/if}
  </section>
  <footer class="privacy-note"><span aria-hidden="true">●</span> Bộ đề và tiến độ lưu trên thiết bị này. Ollama/LM Studio xử lý cục bộ; Gemini gửi nội dung đề đến Google khi bạn chọn nhà cung cấp này.</footer>
</main>
