<script lang="ts">
  import HomeView from './components/HomeView.svelte'
  import PreviewView from './components/PreviewView.svelte'
  import QuizView from './components/QuizView.svelte'
  import { exportQuizSets, importQuizSets, loadQuizSets, saveQuizSets } from './lib/storage'
  import type { Question, QuizSet } from './types'

  type Screen = 'home' | 'preview' | 'quiz'

  let quizSets = $state<QuizSet[]>([])
  let screen = $state<Screen>('home')
  let draftQuestions = $state<Question[]>([])
  let draftTitle = $state('')
  let activeTitle = $state('')
  let activeQuestions = $state<Question[]>([])
  let isLoading = $state(true)
  let appError = $state('')
  let pendingPersistTimer: ReturnType<typeof setTimeout> | undefined

  $effect(() => {
    let active = true
    void loadQuizSets()
      .then((loadedSets) => {
        if (active) quizSets = loadedSets
      })
      .catch((cause: unknown) => {
        if (active) appError = cause instanceof Error ? `Không thể tải dữ liệu đã lưu: ${cause.message}` : 'Không thể tải dữ liệu đã lưu.'
      })
      .finally(() => {
        if (active) isLoading = false
      })
    return () => { active = false }
  })

  async function persistSets() {
    try {
      await saveQuizSets($state.snapshot(quizSets))
      appError = ''
    } catch (cause) {
      appError = cause instanceof Error ? `Không thể lưu vào bộ nhớ trình duyệt: ${cause.message}` : 'Không thể lưu dữ liệu.'
    }
  }

  function schedulePersist() {
    if (pendingPersistTimer) clearTimeout(pendingPersistTimer)
    pendingPersistTimer = setTimeout(() => {
      pendingPersistTimer = undefined
      void persistSets()
    }, 350)
  }

  async function flushPendingPersist() {
    if (!pendingPersistTimer) return
    clearTimeout(pendingPersistTimer)
    pendingPersistTimer = undefined
    await persistSets()
  }

  $effect(() => {
    const flush = () => { void flushPendingPersist() }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', flush)
    }
  })

  function openPreview(questions: Question[], title: string) {
    draftQuestions = structuredClone(questions)
    draftTitle = title
    screen = 'preview'
    appError = ''
  }

  function shuffle<T>(items: T[]): T[] {
    for (let index = items.length - 1; index > 0; index -= 1) {
      const target = Math.floor(Math.random() * (index + 1))
      ;[items[index], items[target]] = [items[target], items[index]]
    }
    return items
  }

  function startQuiz(quizSet: QuizSet, wrongOnly: boolean, shuffleQuestions: boolean, shuffleOptions: boolean) {
    const questions = $state.snapshot(quizSet.questions)
      .map((question) => ({ ...question, options: [...question.options] }))
      .filter((question) => !wrongOnly || question.wrongCount > 0)
    if (shuffleOptions) questions.forEach((question) => shuffle(question.options))
    activeQuestions = shuffleQuestions ? shuffle(questions) : questions
    activeTitle = quizSet.title
    screen = 'quiz'
  }

  async function saveDraft(title: string, questions: Question[], startNow: boolean, shuffleQuestions: boolean, shuffleOptions: boolean) {
    const quizSet: QuizSet = {
      id: crypto.randomUUID(),
      title,
      createdAt: Date.now(),
      questions,
    }
    quizSets = [...quizSets, quizSet]
    await persistSets()
    if (startNow) startQuiz(quizSet, false, shuffleQuestions, shuffleOptions)
    else screen = 'home'
  }

  async function deleteQuizSet(id: string) {
    quizSets = quizSets.filter((quizSet) => quizSet.id !== id)
    await persistSets()
  }

  function exportQuizSet(quizSet: QuizSet) {
    const content = exportQuizSets([quizSet])
    const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${quizSet.title.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'quizard'}.json`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  async function restoreQuizSets(file: File) {
    try {
      const imported = importQuizSets(await file.text())
      const byId = new Map(quizSets.map((quizSet) => [quizSet.id, quizSet]))
      imported.forEach((quizSet) => byId.set(quizSet.id, quizSet))
      quizSets = Array.from(byId.values())
      await persistSets()
    } catch (cause) {
      appError = cause instanceof Error ? `Không thể nhập bản sao lưu: ${cause.message}` : 'Không thể nhập bản sao lưu.'
    }
  }

  function recordAnswer(questionId: string, correct: boolean) {
    const question = quizSets
      .flatMap((quizSet) => quizSet.questions)
      .find((item) => item.id === questionId)
    if (!question) return
    question.attempts += 1
    if (!correct) question.wrongCount += 1
    schedulePersist()
  }
</script>

{#if isLoading}
  <main class="container loading-screen"><span class="loading-mark">Q.</span><p>Đang mở thư viện…</p></main>
{:else}
  {#if appError}
    <div class="app-alert" role="alert">
      <span>{appError}</span>
      <button type="button" class="alert-dismiss" aria-label="Đóng thông báo" onclick={() => (appError = '')}>×</button>
    </div>
  {/if}
  {#if screen === 'home'}
    <HomeView
      {quizSets}
      onPreview={openPreview}
      onStart={startQuiz}
      onDelete={deleteQuizSet}
      onExport={exportQuizSet}
      onRestore={restoreQuizSets}
    />
  {:else if screen === 'preview'}
    <PreviewView
      initialQuestions={draftQuestions}
      initialTitle={draftTitle}
      onSave={saveDraft}
      onCancel={() => (screen = 'home')}
    />
  {:else}
    <QuizView
      title={activeTitle}
      questions={activeQuestions}
      onAnswer={recordAnswer}
      onExit={() => (screen = 'home')}
    />
  {/if}
{/if}
