export interface OptionItem {
  key: string
  text: string
}

export interface Question {
  id: string
  prompt: string
  options: OptionItem[]
  correctKeys: string[]
  explanation?: string
  attempts: number
  wrongCount: number
}

export interface QuizSet {
  id: string
  title: string
  createdAt: number
  questions: Question[]
}
