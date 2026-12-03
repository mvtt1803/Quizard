import { get, set } from 'idb-keyval'
import type { QuizSet } from '../types'

const STORAGE_KEY = 'quizard:quiz-sets'

export async function loadQuizSets(): Promise<QuizSet[]> {
  return (await get<QuizSet[]>(STORAGE_KEY)) ?? []
}

export async function saveQuizSets(quizSets: QuizSet[]): Promise<void> {
  await set(STORAGE_KEY, quizSets)
}

export function exportQuizSets(quizSets: QuizSet[]): string {
  return JSON.stringify({ format: 'quizard-backup', version: 1, quizSets }, null, 2)
}

export function importQuizSets(json: string): QuizSet[] {
  const parsed: unknown = JSON.parse(json)
  const quizSets = Array.isArray(parsed) ? parsed : (parsed as { quizSets?: unknown })?.quizSets
  if (!Array.isArray(quizSets)) throw new Error('Tệp sao lưu không chứa danh sách bộ đề hợp lệ.')
  const valid = quizSets.every((set) =>
    typeof set?.id === 'string' &&
    typeof set?.title === 'string' &&
    typeof set?.createdAt === 'number' &&
    Array.isArray(set?.questions) &&
    set.questions.every((question: QuizSet['questions'][number]) =>
      typeof question.id === 'string' &&
      typeof question.prompt === 'string' &&
      Array.isArray(question.options) &&
      Array.isArray(question.correctKeys) &&
      typeof question.attempts === 'number' &&
      typeof question.wrongCount === 'number',
    ),
  )
  if (!valid) throw new Error('Tệp sao lưu có dữ liệu bộ đề không hợp lệ.')
  return quizSets as QuizSet[]
}
