<script lang="ts">
  import type { Question } from '../types'

  type Props = {
    title: string
    questions: Question[]
    onAnswer: (questionId: string, correct: boolean) => void
    onExit: () => void
  }
  let { title, questions, onAnswer, onExit }: Props = $props()

  let quizQuestions = $state<Question[]>([])
  $effect(() => {
    quizQuestions = structuredClone($state.snapshot(questions))
  })
  let currentIndex = $state(0)
  let selectedKey = $state<string | null>(null)
  let correctCount = $state(0)
  let wrongIds = $state<string[]>([])
  let answered = $state(false)
  let orderedOptions = $derived(quizQuestions[currentIndex]?.options ?? [])
  let currentQuestion = $derived(quizQuestions[currentIndex])
  let progress = $derived(quizQuestions.length ? ((currentIndex + (answered ? 1 : 0)) / quizQuestions.length) * 100 : 0)
  let finished = $derived(currentIndex >= quizQuestions.length)
  let percentage = $derived(quizQuestions.length ? Math.round((correctCount / quizQuestions.length) * 100) : 0)

  function choose(key: string) {
    if (answered || !currentQuestion) return
    selectedKey = key
    answered = true
    const correct = currentQuestion.correctKeys.includes(key)
    if (correct) correctCount += 1
    else wrongIds = [...wrongIds, currentQuestion.id]
    onAnswer(currentQuestion.id, correct)
  }

  function next() {
    if (!answered) return
    currentIndex += 1
    selectedKey = null
    answered = false
  }

  function restartWrong() {
    const byId = new Map(quizQuestions.map((question) => [question.id, question]))
    quizQuestions = wrongIds.map((id) => byId.get(id)).filter((question): question is Question => Boolean(question))
    currentIndex = 0
    selectedKey = null
    answered = false
    correctCount = 0
    wrongIds = []
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return
    if (finished) return
    if (!answered && /^[1-6]$/.test(event.key)) {
      const option = orderedOptions[Number(event.key) - 1]
      if (option) {
        event.preventDefault()
        choose(option.key)
      }
    } else if (answered && ['Enter', ' ', 'ArrowRight'].includes(event.key)) {
      event.preventDefault()
      next()
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<main class="container quiz-view">
  <header class="quiz-topbar">
    <button class="back-button" type="button" onclick={onExit}>← Thư viện</button>
    <span class="quiz-set-title">{title}</span>
  </header>
  {#if finished}
    <section class="result-card panel">
      <p class="eyebrow">HOÀN THÀNH</p>
      <div class="result-score">{percentage}<span>%</span></div>
      <h1>{correctCount} / {quizQuestions.length} câu đúng</h1>
      <p class="muted">Bạn đã hoàn thành lượt luyện tập này.</p>
      <div class="result-actions">
        {#if wrongIds.length}
          <button type="button" onclick={restartWrong}>Làm lại các câu vừa sai <span aria-hidden="true">↻</span></button>
        {/if}
        <button class="outline secondary" type="button" onclick={onExit}>Về thư viện</button>
      </div>
    </section>
  {:else if currentQuestion}
    <div class="progress-row">
      <span>Câu {currentIndex + 1} <span class="muted">/ {quizQuestions.length}</span></span>
      <span class="correct-total">{correctCount} đúng</span>
    </div>
    <progress value={progress} max="100" aria-label="Tiến độ bài làm"></progress>
    <article class="panel quiz-question">
      <div class="question-eyebrow"><span>CÂU HỎI {String(currentIndex + 1).padStart(2, '0')}</span><span>{currentQuestion.options.length} phương án</span></div>
      <h1>{currentQuestion.prompt}</h1>
      <div class="answer-list">
        {#each orderedOptions as option, index (option.key)}
          {@const isRight = currentQuestion.correctKeys.includes(option.key)}
          {@const isSelected = selectedKey === option.key}
          {@const answerClass = answered && isRight ? 'answer-correct' : answered && isSelected && !isRight ? 'answer-wrong' : ''}
          <button
            type="button"
            class="answer-option {answerClass}"
            disabled={answered}
            onclick={() => choose(option.key)}
          >
            <span class="answer-key">{index + 1}</span>
            <span>{option.text}</span>
            {#if answered && isRight}<span class="answer-mark" aria-label="Đáp án đúng">✓</span>{/if}
            {#if answered && isSelected && !isRight}<span class="answer-mark" aria-label="Đáp án bạn chọn">×</span>{/if}
          </button>
        {/each}
      </div>
      {#if answered}
        <div class="feedback" class:feedback-correct={currentQuestion.correctKeys.includes(selectedKey ?? '')} class:feedback-wrong={!currentQuestion.correctKeys.includes(selectedKey ?? '')}>
          <strong>{currentQuestion.correctKeys.includes(selectedKey ?? '') ? 'Chính xác!' : `Chưa đúng. Đáp án: ${currentQuestion.correctKeys.join(', ') || 'chưa được thiết lập'}`}</strong>
          {#if currentQuestion.explanation}<p>{currentQuestion.explanation}</p>{/if}
        </div>
        <div class="next-row">
          <span class="muted">Enter / Space để tiếp tục</span>
          <button type="button" onclick={next}>{currentIndex === quizQuestions.length - 1 ? 'Xem kết quả' : 'Câu tiếp theo'} <span aria-hidden="true">→</span></button>
        </div>
      {:else}
        <p class="keyboard-hint">Nhấn phím <kbd>1</kbd>–<kbd>{Math.min(6, orderedOptions.length)}</kbd> để chọn đáp án</p>
      {/if}
    </article>
  {/if}
</main>
