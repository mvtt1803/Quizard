<script lang="ts">
  import { detectAiModels, extractQuestionsWithAi, loadAiModels, loadAiSettings, loadAiSettingsForPreset, saveAiModels, saveAiSettings, splitTextIntoChunks, type AiPreset, type AiSettings } from '../lib/aiClient'
  import { extractDocxText } from '../lib/parser'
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

  let shuffleQuestions = $state(false)
  let shuffleOptions = $state(false)
  let busy = $state(false)
  let error = $state('')
  const initialAiSettings = loadAiSettings()
  const initialAiModels = loadAiModels(initialAiSettings.preset)
  const hasCachedAiModel = initialAiModels.includes(initialAiSettings.model)
  let aiSettings = $state<AiSettings>(initialAiSettings)
  let aiProgress = $state('')
  let aiChunkIndex = $state(0)
  let aiChunkCount = $state(0)
  let availableAiModels = $state<string[]>(initialAiModels)
  let aiConnectionStatus = $state<'not-detected' | 'checking' | 'connected' | 'saved'>(
    hasCachedAiModel ? 'saved' : 'not-detected',
  )
  let aiConnectionMessage = $state(hasCachedAiModel
    ? `Đang dùng danh sách ${initialAiModels.length} model đã lưu. Quizard sẽ kiểm tra kết nối khi gửi yêu cầu.`
    : 'Chưa kiểm tra nhà cung cấp AI.')
  let aiReady = $derived(
    (aiConnectionStatus === 'connected' || aiConnectionStatus === 'saved') &&
    availableAiModels.includes(aiSettings.model),
  )

  $effect(() => {
    try {
      saveAiSettings($state.snapshot(aiSettings))
    } catch {
      error = 'Không thể lưu cấu hình AI trong bộ nhớ trình duyệt.'
    }
  })

  function restoreSavedModels(): boolean {
    availableAiModels = loadAiModels(aiSettings.preset)
    if (availableAiModels.includes(aiSettings.model)) {
      aiConnectionStatus = 'saved'
      aiConnectionMessage = `Đang dùng danh sách ${availableAiModels.length} model đã lưu. Quizard sẽ kiểm tra kết nối khi gửi yêu cầu.`
      return true
    } else {
      aiConnectionStatus = 'not-detected'
      aiConnectionMessage = availableAiModels.length
        ? 'Model hiện tại không có trong danh sách đã lưu. Hãy kiểm tra kết nối để cập nhật danh sách.'
        : 'Chưa kiểm tra nhà cung cấp AI.'
      return false
    }
  }

  function choosePreset(preset: AiPreset) {
    aiSettings = loadAiSettingsForPreset(preset)
    restoreSavedModels()
  }

  function markAiSettingsChanged() {
    if (availableAiModels.includes(aiSettings.model)) {
      aiConnectionStatus = 'saved'
      aiConnectionMessage = `Đang dùng danh sách ${availableAiModels.length} model đã lưu. Quizard sẽ kiểm tra kết nối khi gửi yêu cầu.`
    } else {
      aiConnectionStatus = 'not-detected'
      aiConnectionMessage = 'Model chưa có trong danh sách đã lưu. Hãy kiểm tra kết nối để cập nhật danh sách.'
    }
  }

  async function checkAiConnection() {
    aiConnectionStatus = 'checking'
    aiConnectionMessage = 'Đang kiểm tra kết nối…'
    availableAiModels = []
    try {
      const models = await detectAiModels($state.snapshot(aiSettings))
      availableAiModels = models
      aiConnectionStatus = 'connected'
      try {
        saveAiModels(aiSettings.preset, models)
      } catch {
        error = 'Đã kết nối nhưng không thể lưu danh sách model trong bộ nhớ trình duyệt.'
      }
      if (models.length) {
        if (!models.includes(aiSettings.model)) aiSettings.model = models[0]
        aiConnectionMessage = aiSettings.preset === 'gemini'
          ? `Đã kết nối Gemini, tìm thấy ${models.length} model có thể tạo nội dung.`
          : aiSettings.preset === 'openai'
            ? `Đã kết nối OpenAI, tìm thấy ${models.length} model có sẵn.`
            : aiSettings.preset === 'claude'
              ? `Đã kết nối Claude, tìm thấy ${models.length} model có sẵn.`
              : `Đã kết nối, tìm thấy ${models.length} model có sẵn. Quizard không tự tải model.`
      } else {
        aiConnectionMessage = aiSettings.preset === 'gemini'
          ? 'Kết nối thành công nhưng không tìm thấy model Gemini hỗ trợ tạo nội dung.'
          : aiSettings.preset === 'openai'
            ? 'Kết nối thành công nhưng tài khoản OpenAI chưa trả về model nào.'
            : aiSettings.preset === 'claude'
              ? 'Kết nối thành công nhưng tài khoản Anthropic chưa trả về model nào.'
              : 'Đã kết nối máy chủ nhưng chưa tìm thấy model. Hãy nạp hoặc tải model trong Ollama/LM Studio trước.'
      }
    } catch (cause) {
      const canUseSavedModels = restoreSavedModels()
      const providerName = aiSettings.preset === 'gemini' ? 'Gemini' : aiSettings.preset === 'openai' ? 'OpenAI' : aiSettings.preset === 'claude' ? 'Claude' : 'máy chủ AI cục bộ'
      const failure = cause instanceof Error ? cause.message : 'Lỗi không xác định.'
      aiConnectionMessage = canUseSavedModels
        ? `Không kiểm tra được kết nối ${providerName}; vẫn giữ danh sách model đã lưu. ${failure}`
        : `Chưa kết nối được ${providerName}. ${failure}`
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
      const concurrency = aiSettings.preset === 'ollama' || aiSettings.preset === 'lm-studio' ? 1 : 3
      for (let start = 0; start < chunks.length; start += concurrency) {
        const batch = chunks.slice(start, start + concurrency)
        aiChunkIndex = start + 1
        aiProgress = batch.length === 1
          ? `Đang xử lý cụm ${start + 1}/${chunks.length}`
          : `Đang xử lý các cụm ${start + 1}-${Math.min(start + batch.length, chunks.length)}`
        try {
          const batchResults = await Promise.all(batch.map((chunk) => extractQuestionsWithAi(chunk, $state.snapshot(aiSettings))))
          batchResults.forEach((batchQuestions) => questions.push(...batchQuestions))
          aiChunkIndex = Math.min(start + batch.length, chunks.length)
        } catch (cause) {
          const message = cause instanceof Error ? cause.message : 'Lỗi không xác định.'
          throw new Error(`Cụm ${start + 1}-${Math.min(start + batch.length, chunks.length)}: ${message}`)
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
    <div class="import-actions">
      <label class="upload-box ai-primary-upload" class:unavailable={!aiReady || busy}>
        <span class="upload-icon" aria-hidden="true">✦</span>
        <span>
          <strong>{busy ? aiProgress || 'Đang tách đề bằng AI…' : 'Tách tệp bằng AI'}</strong>
          <small>DOCX, PDF hoặc TXT · cần cấu hình và kết nối AI</small>
          {#if !aiReady}
            <small class="upload-hint">Cấu hình AI và kiểm tra kết nối một lần để tải danh sách model.</small>
          {/if}
        </span>
        <input type="file" accept=".docx,.txt,.pdf,text/plain,application/pdf" onchange={parseFileWithAi} disabled={busy || !aiReady} />
      </label>
      <label class="button-label outline secondary">
        Nhập bản sao lưu JSON
        <input type="file" accept=".json,application/json" onchange={restoreFile} />
      </label>
    </div>
    <div class="ai-connection" role="status" aria-live="polite">
      <div>
        <strong>{aiConnectionStatus === 'checking' ? 'Đang kiểm tra kết nối…' : aiConnectionStatus === 'connected' ? 'Đã kết nối nhà cung cấp AI' : aiConnectionStatus === 'saved' ? 'Đang dùng cấu hình AI đã lưu' : aiSettings.preset === 'gemini' ? 'Gemini chưa được kết nối' : aiSettings.preset === 'openai' ? 'OpenAI chưa được kết nối' : aiSettings.preset === 'claude' ? 'Claude chưa được kết nối' : 'Chưa phát hiện máy chủ AI cục bộ'}</strong>
        <p>{aiConnectionMessage}</p>
        {#if aiConnectionStatus === 'not-detected'}
          {#if aiSettings.preset === 'gemini'}
            <small>Gemini cần API Key và Internet. Tạo API Key tại <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noreferrer">Google AI Studio</a>. Nội dung đề sẽ được gửi đến Google để xử lý.</small>
          {:else if aiSettings.preset === 'openai'}
            <small>OpenAI cần API Key và Internet. Tạo khóa tại <a href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer">OpenAI Platform</a>. Nội dung đề sẽ được gửi đến OpenAI; API Key lưu trong localStorage trên thiết bị này.</small>
          {:else if aiSettings.preset === 'claude'}
            <small>Claude cần API Key và Internet. Tạo khóa tại <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">Anthropic Console</a>. Nội dung đề sẽ được gửi đến Anthropic; API Key lưu trong localStorage trên thiết bị này.</small>
          {:else}
            <small>Quizard không kèm Ollama, LM Studio hay model. Cài riêng nếu cần: <a href="https://ollama.com/download" target="_blank" rel="noreferrer">Ollama</a> · <a href="https://lmstudio.ai/download" target="_blank" rel="noreferrer">LM Studio</a>. Các tính năng khác vẫn hoạt động bình thường.</small>
          {/if}
        {/if}
      </div>
      <button class="outline secondary" type="button" onclick={checkAiConnection} disabled={aiConnectionStatus === 'checking'}>
        {aiConnectionStatus === 'checking' ? 'Đang kiểm tra…' : aiConnectionStatus === 'connected' || aiConnectionStatus === 'saved' ? 'Kiểm tra lại kết nối' : 'Kiểm tra kết nối'}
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
            <option value="openai">OpenAI</option>
            <option value="claude">Claude (Anthropic)</option>
          </select>
        </label>
        <label for="ai-model">Model
          <input id="ai-model" list="available-ai-models" bind:value={aiSettings.model} oninput={markAiSettingsChanged} placeholder="Kiểm tra kết nối để tìm model có sẵn" />
          <datalist id="available-ai-models">
            {#each availableAiModels as model (model)}
              <option value={model}></option>
            {/each}
          </datalist>
        </label>
        <label for="ai-api-key">API Key <small>{aiSettings.preset === 'gemini' || aiSettings.preset === 'openai' || aiSettings.preset === 'claude' ? '(bắt buộc)' : '(tùy chọn, tùy cấu hình local)'}</small>
          <input id="ai-api-key" type="password" autocomplete="off" bind:value={aiSettings.apiKey} oninput={markAiSettingsChanged} placeholder={aiSettings.preset === 'gemini' ? 'Nhập API Key từ Google AI Studio' : aiSettings.preset === 'openai' ? 'Nhập API Key từ OpenAI Platform' : aiSettings.preset === 'claude' ? 'Nhập API Key từ Anthropic Console' : 'Để trống nếu máy chủ local không yêu cầu'} />
        </label>
      </div>
      {#if aiSettings.preset === 'gemini'}
        <small class="muted">Gemini chạy trên dịch vụ Google, cần Internet và API Key. Nội dung đề được gửi đến Google; API Key lưu trong localStorage trên thiết bị này. <a href="https://ai.google.dev/gemini-api/docs" target="_blank" rel="noreferrer">Tìm hiểu Gemini API</a>.</small>
      {:else if aiSettings.preset === 'openai'}
        <small class="muted">OpenAI chạy trên dịch vụ OpenAI, cần Internet và API Key. Nội dung đề được gửi đến OpenAI; API Key lưu trong localStorage trên thiết bị này. <a href="https://platform.openai.com/docs" target="_blank" rel="noreferrer">Tìm hiểu OpenAI API</a>.</small>
      {:else if aiSettings.preset === 'claude'}
        <small class="muted">Claude chạy trên dịch vụ Anthropic, cần Internet và API Key. Nội dung đề được gửi đến Anthropic; API Key lưu trong localStorage trên thiết bị này. <a href="https://docs.anthropic.com/en/api/getting-started" target="_blank" rel="noreferrer">Tìm hiểu Claude API</a>.</small>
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
  <footer class="privacy-note"><span aria-hidden="true">●</span> Bộ đề và tiến độ lưu trên thiết bị này. Ollama/LM Studio xử lý cục bộ; Gemini, OpenAI và Claude gửi nội dung đề đến nhà cung cấp tương ứng khi bạn chọn các dịch vụ này.</footer>
</main>
