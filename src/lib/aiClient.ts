import type { OptionItem, Question } from '../types'
import { cleanAiJsonResponse } from './parser'

export type AiPreset = 'ollama' | 'lm-studio' | 'custom'

export interface AiSettings {
  preset: AiPreset
  baseUrl: string
  model: string
  apiKey: string
}

export const AI_SETTINGS_KEY = 'quizard:ai-settings'
export const AI_CHUNK_SIZE = 6000

export const DEFAULT_AI_SETTINGS: AiSettings = {
  preset: 'ollama',
  baseUrl: 'http://localhost:11434/v1',
  model: 'qwen2.5:7b',
  apiKey: '',
}

export function loadAiSettings(): AiSettings {
  try {
    const stored = localStorage.getItem(AI_SETTINGS_KEY)
    if (!stored) return { ...DEFAULT_AI_SETTINGS }
    const value: unknown = JSON.parse(stored)
    if (!value || typeof value !== 'object') return { ...DEFAULT_AI_SETTINGS }

    const storedPreset = (value as Record<string, unknown>).preset
    const candidate = value as Partial<AiSettings>
    return {
      preset: storedPreset === 'lm-studio' || storedPreset === 'custom' ? storedPreset : 'ollama',
      baseUrl: typeof candidate.baseUrl === 'string' ? candidate.baseUrl : DEFAULT_AI_SETTINGS.baseUrl,
      model: typeof candidate.model === 'string' ? candidate.model : DEFAULT_AI_SETTINGS.model,
      apiKey: typeof candidate.apiKey === 'string' ? candidate.apiKey : '',
    }
  } catch {
    return { ...DEFAULT_AI_SETTINGS }
  }
}

export function splitTextIntoChunks(text: string, maxLength = AI_CHUNK_SIZE): string[] {
  const normalized = text.replace(/\r\n?/g, '\n').trim()
  if (!normalized) return []
  if (!Number.isInteger(maxLength) || maxLength < 1) throw new Error('Kích thước cụm văn bản phải lớn hơn 0.')

  const chunks: string[] = []
  let remaining = normalized
  while (remaining.length > maxLength) {
    const minBoundary = Math.floor(maxLength * 0.6)
    let splitAt = remaining.lastIndexOf('\n', maxLength)
    const boundaryLimit = Math.floor(maxLength * 1.1)
    const searchEnd = boundaryLimit + 128
    const questionStarts = Array.from(remaining.slice(0, searchEnd).matchAll(/^\s*(?:(?:câu|question)\s*)?\d+\s*[:.)]/gim))
      .map((match) => match.index ?? 0)
      .filter((index) => index >= minBoundary && index <= boundaryLimit)
    if (questionStarts.length) splitAt = questionStarts[questionStarts.length - 1]
    if (splitAt < minBoundary) splitAt = maxLength
    const chunk = remaining.slice(0, splitAt).trim()
    if (chunk) chunks.push(chunk)
    remaining = remaining.slice(splitAt).trim()
  }
  if (remaining) chunks.push(remaining)
  return chunks
}

function asQuestion(value: unknown, index: number): Question {
  if (!value || typeof value !== 'object') throw new Error(`Câu ${index + 1} trong phản hồi AI không hợp lệ.`)
  const candidate = value as Record<string, unknown>
  if (typeof candidate.prompt !== 'string' || !Array.isArray(candidate.options) || !Array.isArray(candidate.correctKeys)) {
    throw new Error(`Câu ${index + 1} trong phản hồi AI thiếu nội dung, phương án hoặc đáp án.`)
  }

  const options: OptionItem[] = candidate.options.map((option: unknown, optionIndex: number) => {
    if (!option || typeof option !== 'object') throw new Error(`Phương án ${optionIndex + 1} của câu ${index + 1} không hợp lệ.`)
    const item = option as Record<string, unknown>
    if (typeof item.key !== 'string' || typeof item.text !== 'string') {
      throw new Error(`Phương án ${optionIndex + 1} của câu ${index + 1} thiếu mã hoặc nội dung.`)
    }
    return { key: item.key.trim().toUpperCase(), text: item.text.trim() }
  })

  const correctKeys = candidate.correctKeys.map((key: unknown) => {
    if (typeof key !== 'string') throw new Error(`Đáp án của câu ${index + 1} không hợp lệ.`)
    return key.trim().toUpperCase()
  })
  const question: Question = {
    id: crypto.randomUUID(),
    prompt: candidate.prompt.trim(),
    options,
    correctKeys,
    attempts: 0,
    wrongCount: 0,
  }
  if (typeof candidate.explanation === 'string' && candidate.explanation.trim()) {
    question.explanation = candidate.explanation.trim()
  }
  return question
}

export function parseAiQuestionsResponse(content: string): Question[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(cleanAiJsonResponse(content))
  } catch (cause) {
    if (cause instanceof Error && cause.message.startsWith('Phản hồi AI')) throw cause
    throw new Error('Không thể đọc JSON do AI trả về. Hãy thử lại hoặc kiểm tra model.')
  }

  const questions = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>).questions
      : undefined
  if (!Array.isArray(questions) || questions.length === 0) {
    throw new Error('AI không trả về danh sách câu hỏi hợp lệ.')
  }
  return questions.map(asQuestion)
}

function localApiBaseUrl(value: string): string {
  const baseUrl = value.trim().replace(/\/+$/, '')
  if (!baseUrl) throw new Error('Vui lòng nhập Base URL của dịch vụ AI.')

  let url: URL
  try {
    url = new URL(baseUrl)
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error()
  } catch {
    throw new Error('Base URL không hợp lệ. Hãy nhập địa chỉ HTTP hoặc HTTPS, ví dụ http://localhost:11434/v1.')
  }
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (!['localhost', '127.0.0.1', '::1'].includes(hostname)) {
    throw new Error('Để giữ dữ liệu trên máy này, Base URL phải dùng localhost, 127.0.0.1 hoặc ::1. Không gửi đề đến máy chủ bên ngoài.')
  }
  return baseUrl
}

async function requestLocalAi(url: string, init: RequestInit): Promise<Response> {
  const { isTauri } = await import('@tauri-apps/api/core')
  if (isTauri()) {
    const { fetch: tauriFetch } = await import('@tauri-apps/plugin-http')
    return tauriFetch(url, init)
  }
  return fetch(url, init)
}

function createHeaders(settings: AiSettings, json = false): Record<string, string> {
  const headers: Record<string, string> = {}
  if (json) headers['Content-Type'] = 'application/json'
  if (settings.apiKey.trim()) headers.Authorization = `Bearer ${settings.apiKey.trim()}`
  return headers
}

export async function detectAiModels(settings: AiSettings): Promise<string[]> {
  const baseUrl = localApiBaseUrl(settings.baseUrl)
  let response: Response
  try {
    response = await requestLocalAi(`${baseUrl}/models`, {
      method: 'GET',
      headers: createHeaders(settings),
    })
  } catch {
    throw new Error('Không kết nối được máy chủ AI cục bộ. Hãy mở Ollama hoặc LM Studio và bật API server; nếu đang dùng bản web trong trình duyệt, kết nối có thể bị CORS chặn.')
  }
  if (!response.ok) {
    const details = (await response.text()).trim().slice(0, 300)
    throw new Error(`Máy chủ AI trả lỗi HTTP ${response.status}${details ? `: ${details}` : ''}`)
  }

  let data: unknown
  try {
    data = await response.json()
  } catch {
    throw new Error('Máy chủ AI trả về danh sách model không hợp lệ.')
  }
  if (!data || typeof data !== 'object' || !Array.isArray((data as { data?: unknown }).data)) {
    throw new Error('Máy chủ AI không trả về danh sách model theo chuẩn OpenAI-compatible.')
  }
  return (data as { data: Array<{ id?: unknown }> }).data
    .map((model) => model && typeof model.id === 'string' ? model.id : '')
    .filter(Boolean)
}

export async function extractQuestionsWithAi(text: string, settings: AiSettings): Promise<Question[]> {
  const baseUrl = localApiBaseUrl(settings.baseUrl)
  const model = settings.model.trim()
  if (!model) throw new Error('Hãy chọn một model đã có sẵn trên máy chủ AI.')

  const endpoint = `${baseUrl}/chat/completions`
  let response: Response
  try {
    response = await requestLocalAi(endpoint, {
      method: 'POST',
      headers: createHeaders(settings, true),
      body: JSON.stringify({
        model,
        temperature: 0.1,
        messages: [
          {
            role: 'system',
            content: 'Bạn là trợ lý chuyển đề trắc nghiệm thành dữ liệu có cấu trúc. Trả lời CHỈ bằng JSON hợp lệ theo dạng {"questions":[{"prompt":"...","options":[{"key":"A","text":"..."}],"correctKeys":["A"],"explanation":"..."}]}. Giữ nguyên ngôn ngữ và nội dung đề. Không tự suy đoán đáp án nếu không có dấu hiệu; khi không biết, dùng correctKeys rỗng. Không thêm markdown hay văn bản ngoài JSON.',
          },
          { role: 'user', content: `Hãy tách các câu hỏi trắc nghiệm sau thành JSON theo định dạng đã yêu cầu:\n\n${text}` },
        ],
      }),
    })
  } catch {
    throw new Error('Không kết nối được máy chủ AI cục bộ. Hãy kiểm tra Ollama hoặc LM Studio đang chạy và model đã được nạp.')
  }

  if (!response.ok) {
    const details = (await response.text()).trim().slice(0, 300)
    throw new Error(`Dịch vụ AI trả lỗi HTTP ${response.status}${details ? `: ${details}` : ''}`)
  }

  let data: unknown
  try {
    data = await response.json()
  } catch {
    throw new Error('Dịch vụ AI trả về phản hồi không phải JSON.')
  }
  const content = data && typeof data === 'object'
    ? (data as { choices?: Array<{ message?: { content?: unknown } }> }).choices?.[0]?.message?.content
    : undefined
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('Phản hồi từ dịch vụ AI không có nội dung. Hãy kiểm tra tên model và thử lại.')
  }
  return parseAiQuestionsResponse(content)
}
