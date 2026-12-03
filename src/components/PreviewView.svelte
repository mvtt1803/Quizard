<script lang="ts">
  import type { Question } from '../types'

  type Props = {
    initialQuestions: Question[]
    initialTitle: string
    onSave: (title: string, questions: Question[], startNow: boolean, shuffleQuestions: boolean, shuffleOptions: boolean) => void
    onCancel: () => void
  }
  let { initialQuestions, initialTitle, onSave, onCancel }: Props = $props()

  let questions = $state<Question[]>([])
  let title = $state('')
  let errorsOnly = $state(false)
  let shuffleQuestions = $state(false)
  let shuffleOptions = $state(false)
  $effect(() => {
    questions = structuredClone($state.snapshot(initialQuestions))
    title = initialTitle
  })
  function hasValidAnswer(question: Question): boolean {
    return question.options.length >= 2
      && question.correctKeys.length > 0
      && question.correctKeys.every((key) => question.options.some((option) => option.key === key))
  }

  let recognizedAnswerCount = $derived(questions.filter(hasValidAnswer).length)
  let errorCount = $derived(questions.filter((question) => !hasValidAnswer(question)).length)
  let visibleQuestions = $derived(errorsOnly
    ? questions.filter((question) => !hasValidAnswer(question))
    : questions)

  function toggleCorrect(question: Question, key: string, checked: boolean) {
    question.correctKeys = checked
      ? [...new Set([...question.correctKeys, key])]
      : question.correctKeys.filter((item) => item !== key)
  }

  function removeQuestion(id: string) {
    questions = questions.filter((question) => question.id !== id)
  }

  function save(startNow: boolean) {
    onSave(title.trim() || 'Bộ đề mới', $state.snapshot(questions), startNow, shuffleQuestions, shuffleOptions)
  }
</script>

<main class="container preview-view">
  <header class="view-header">
    <button class="back-button" type="button" onclick={onCancel}>← Thư viện</button>
    <p class="eyebrow">KIỂM DUYỆT ĐỀ</p>
    <h1>Kiểm tra câu hỏi</h1>
    <p class="muted">Xem lại đáp án được nhận diện và chỉnh sửa trước khi lưu.</p>
  </header>
  <section class="panel preview-summary">
    <label for="set-title">Tên bộ đề</label>
    <input id="set-title" bind:value={title} maxlength="120" />
    <div class="summary-row">
      <strong>{questions.length} câu hỏi</strong>
      <span>{recognizedAnswerCount}/{questions.length} câu có đáp án khớp</span>
      <span class:error-text={errorCount > 0}>{errorCount} câu cần kiểm tra</span>
      <label class="filter-toggle"><input type="checkbox" bind:checked={errorsOnly} /> Chỉ hiện câu lỗi</label>
    </div>
    {#if questions.length}
      <div class="shuffle-controls preview-shuffle-controls" aria-label="Tùy chọn thứ tự khi làm bài">
        <label><input type="checkbox" bind:checked={shuffleQuestions} /> Đảo thứ tự câu hỏi</label>
        <label><input type="checkbox" bind:checked={shuffleOptions} /> Đảo thứ tự đáp án</label>
        <small class="muted">Áp dụng khi chọn “Lưu &amp; Làm bài ngay”.</small>
      </div>
    {/if}
  </section>

  {#if questions.length === 0}
    <div class="empty-state compact-empty">
      <h3>Chưa có câu hỏi để kiểm tra</h3>
      <p>Quizard chưa tách được câu nào. Hãy thử tệp khác hoặc kiểm tra cấu hình và kết nối nhà cung cấp AI.</p>
      <button class="outline secondary" type="button" onclick={onCancel}>Quay lại thư viện</button>
    </div>
  {:else if visibleQuestions.length}
    <section class="question-list" aria-label="Danh sách câu hỏi">
      {#each visibleQuestions as question, index (question.id)}
        {@const invalid = !hasValidAnswer(question)}
        <article class="panel question-editor" class:question-error={invalid}>
          <div class="question-editor-heading">
            <span class="question-number">Câu {questions.indexOf(question) + 1}</span>
            {#if invalid}<span class="error-tag">Cần kiểm tra</span>{/if}
            <button class="remove-button" type="button" aria-label="Xóa câu {index + 1}" onclick={() => removeQuestion(question.id)}>Xóa câu</button>
          </div>
          <label for="prompt-{question.id}">Nội dung câu hỏi</label>
          <textarea id="prompt-{question.id}" rows="2" bind:value={question.prompt}></textarea>
          {#if question.options.length === 0}
            <p class="muted">Chưa nhận diện được phương án. Hãy bổ sung phương án ở đề gốc rồi nhập lại.</p>
          {:else}
            <fieldset>
              <legend>Chọn tất cả đáp án đúng</legend>
              {#each question.options as option (option.key)}
                <label class="option-editor">
                  <input
                    type="checkbox"
                    checked={question.correctKeys.includes(option.key)}
                    onchange={(event) => toggleCorrect(question, option.key, event.currentTarget.checked)}
                  />
                  <span class="option-key">{option.key}</span>
                  <span>{option.text}</span>
                </label>
              {/each}
            </fieldset>
          {/if}
          {#if hasValidAnswer(question)}
            <small class="muted">Đáp án nhận diện: {question.correctKeys.join(', ')}</small>
          {:else}
            <small class="error-text">{question.correctKeys.length ? 'Đáp án không khớp với phương án' : 'Chưa tìm thấy đáp án trong tệp'}</small>
          {/if}
          {#if question.explanation}
            <small class="muted">Lời giải: {question.explanation}</small>
          {/if}
        </article>
      {/each}
    </section>
  {:else}
    <div class="empty-state compact-empty">
      <h3>Không còn câu lỗi</h3>
      <p>Tắt bộ lọc để xem toàn bộ bộ đề.</p>
    </div>
  {/if}

  <div class="sticky-actions">
    <button class="outline secondary" type="button" onclick={onCancel}>Hủy</button>
    <button class="outline" type="button" onclick={() => save(false)} disabled={!questions.length}>Lưu bộ đề</button>
    <button type="button" onclick={() => save(true)} disabled={!questions.length}>Lưu &amp; Làm bài ngay <span aria-hidden="true">→</span></button>
  </div>
</main>
