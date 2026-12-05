import type { OptionItem, Question } from '../types'
import { cleanAiJsonResponse, stripQuestionNumbering } from './parser'

export type AiPreset = 'ollama' | 'lm-studio' | 'gemini' | 'openai' | 'claude'

export interface AiSettings {
  preset: AiPreset
  model: string
  apiKey: string
}

export const AI_SETTINGS_KEY = 'quizard:ai-settings'
export const AI_PROVIDER_SETTINGS_KEY = 'quizard:ai-provider-settings'
export const AI_MODELS_KEY = 'quizard:ai-models'
export const AI_CHUNK_SIZE = 6000
const AI_PRESETS: AiPreset[] = ['ollama', 'lm-studio', 'gemini', 'openai', 'claude']
const GEMINI_API_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta'
const OPENAI_API_BASE_URL = 'https://api.openai.com/v1'
const ANTHROPIC_API_BASE_URL = 'https://api.anthropic.com/v1'
const GEMINI_503_RETRY_DELAYS_MS = [1000, 2000]
const EXTRACTION_SYSTEM_PROMPT = 'Bạn là trợ lý chuyển đề trắc nghiệm thành dữ liệu có cấu trúc. Trả lời CHỈ bằng JSON hợp lệ theo dạng {"questions":[{"prompt":"...","options":[{"key":"A","text":"..."}],"correctKeys":["A"],"explanation":"..."}]}. Giữ nguyên ngôn ngữ và nội dung đề. Không tự suy đoán đáp án nếu không có dấu hiệu; khi không biết, dùng correctKeys rỗng. Không thêm markdown hay văn bản ngoài JSON.'

export const DEFAULT_AI_SETTINGS: AiSettings = {
  preset: 'ollama',
  model: 'qwen2.5:7b',
  apiKey: '',
}

type ProviderSettings = Pick<AiSettings, 'model' | 'apiKey'>

export function defaultModelForPreset(preset: AiPreset): string {
  if (preset === 'lm-studio') return ''
  if (preset === 'gemini') return 'gemini-2.5-flash'
  if (preset === 'openai') return 'gpt-4o-mini'
  if (preset === 'claude') return 'claude-3-5-haiku-latest'
  return DEFAULT_AI_SETTINGS.model
}

function readProviderSettings(): Partial<Record<AiPreset, ProviderSettings>> {
  try {
    const stored = localStorage.getItem(AI_PROVIDER_SETTINGS_KEY)
    if (!stored) return {}
    const value: unknown = JSON.parse(stored)
    if (!value || typeof value !== 'object') return {}

    return Object.fromEntries(AI_PRESETS.flatMap((preset) => {
      const candidate = (value as Record<string, unknown>)[preset]
      if (!candidate || typeof candidate !== 'object') return []
      const provider = candidate as Record<string, unknown>
      if (typeof provider.model !== 'string' || typeof provider.apiKey !== 'string') return []
      return [[preset, { model: provider.model, apiKey: provider.apiKey }]]
    }))
  } catch {
    return {}
  }
}

export function loadAiSettingsForPreset(preset: AiPreset): AiSettings {
  const saved = readProviderSettings()[preset]
  if (saved) return { preset, ...saved }

  const activeSettings = loadAiSettings()
  return activeSettings.preset === preset
    ? activeSettings
    : { preset, model: defaultModelForPreset(preset), apiKey: '' }
}

export function saveAiSettings(settings: AiSettings): void {
  const providers = readProviderSettings()
  providers[settings.preset] = { model: settings.model, apiKey: settings.apiKey }
  localStorage.setItem(AI_PROVIDER_SETTINGS_KEY, JSON.stringify(providers))
  localStorage.setItem(AI_SETTINGS_KEY, JSON.stringify(settings))
}

export function loadAiModels(preset: AiPreset): string[] {
  try {
    const stored = localStorage.getItem(AI_MODELS_KEY)
    if (!stored) return []
    const value: unknown = JSON.parse(stored)
    if (!value || typeof value !== 'object') return []
    const models = (value as Record<string, unknown>)[preset]
    return Array.isArray(models) && models.every((model) => typeof model === 'string') ? models : []
  } catch {
    return []
  }
}

export function saveAiModels(preset: AiPreset, models: string[]): void {
  let saved: Record<string, unknown> = {}
  try {
    const stored = localStorage.getItem(AI_MODELS_KEY)
    if (stored) {
      const value: unknown = JSON.parse(stored)
      if (value && typeof value === 'object') saved = value as Record<string, unknown>
    }
  } catch {
    saved = {}
  }
  saved[preset] = models
  localStorage.setItem(AI_MODELS_KEY, JSON.stringify(saved))
}

export function loadAiSettings(): AiSettings {
  try {
    const stored = localStorage.getItem(AI_SETTINGS_KEY)
    if (!stored) return { ...DEFAULT_AI_SETTINGS }
    const value: unknown = JSON.parse(stored)
    if (!value || typeof value !== 'object') return { ...DEFAULT_AI_SETTINGS }

    const storedValue = value as Record<string, unknown>
    const candidate = value as Partial<AiSettings>
    const preset: AiPreset = storedValue.preset === 'claude'
      ? 'claude'
      : storedValue.preset === 'openai'
        ? 'openai'
      : storedValue.preset === 'gemini'
        ? 'gemini'
        : storedValue.preset === 'lm-studio' || (storedValue.preset === 'custom' && typeof storedValue.baseUrl === 'string' && /:1234(?:\/|$)/.test(storedValue.baseUrl))
          ? 'lm-studio'
          : 'ollama'
    const providerSettings = readProviderSettings()[preset]
    return {
      preset,
      model: providerSettings?.model ?? (typeof candidate.model === 'string' ? candidate.model : defaultModelForPreset(preset)),
      apiKey: providerSettings?.apiKey ?? (typeof candidate.apiKey === 'string' ? candidate.apiKey : ''),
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
    prompt: stripQuestionNumbering(candidate.prompt),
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

function apiBaseUrl(preset: AiPreset): string {
  if (preset === 'lm-studio') return 'http://localhost:1234/v1'
  return 'http://localhost:11434/v1'
}

function providerName(preset: AiPreset): string {
  if (preset === 'gemini') return 'Gemini'
  if (preset === 'openai') return 'OpenAI'
  if (preset === 'claude') return 'Claude'
  return 'máy chủ AI cục bộ'
}

async function requestAi(url: string, init: RequestInit): Promise<Response> {
  return fetch(url, init)
}

function retryDelay(response: Response, retryIndex: number): number {
  const retryAfter = response.headers.get('Retry-After')
  if (retryAfter) {
    const seconds = Number(retryAfter)
    if (Number.isFinite(seconds)) return Math.min(Math.max(seconds * 1000, 0), 5000)
    const retryAt = Date.parse(retryAfter)
    if (Number.isFinite(retryAt)) return Math.min(Math.max(retryAt - Date.now(), 0), 5000)
  }
  return GEMINI_503_RETRY_DELAYS_MS[retryIndex]
}

async function requestGemini(url: string, init: RequestInit): Promise<Response> {
  for (let retryIndex = 0; ; retryIndex += 1) {
    const response = await requestAi(url, init)
    if (response.status !== 503 || retryIndex >= GEMINI_503_RETRY_DELAYS_MS.length) return response
    await new Promise((resolve) => setTimeout(resolve, retryDelay(response, retryIndex)))
  }
}

function createHeaders(settings: AiSettings, json = false): Record<string, string> {
  const headers: Record<string, string> = {}
  if (json) headers['Content-Type'] = 'application/json'
  if (settings.preset === 'gemini') {
    if (settings.apiKey.trim()) headers['x-goog-api-key'] = settings.apiKey.trim()
  } else if (settings.preset === 'claude') {
    if (settings.apiKey.trim()) headers['x-api-key'] = settings.apiKey.trim()
    headers['anthropic-version'] = '2023-06-01'
    headers['anthropic-dangerous-direct-browser-access'] = 'true'
  } else if (settings.apiKey.trim()) {
    headers.Authorization = `Bearer ${settings.apiKey.trim()}`
  }
  return headers
}

function requireGeminiApiKey(settings: AiSettings): void {
  if (settings.preset === 'gemini' && !settings.apiKey.trim()) {
    throw new Error('Gemini cần API Key. Tạo khóa trong Google AI Studio rồi nhập vào cấu hình.')
  }
}

function requireOpenAiApiKey(settings: AiSettings): void {
  if (settings.preset === 'openai' && !settings.apiKey.trim()) {
    throw new Error('OpenAI cần API Key. Tạo khóa trong OpenAI Platform rồi nhập vào cấu hình.')
  }
}

function requireClaudeApiKey(settings: AiSettings): void {
  if (settings.preset === 'claude' && !settings.apiKey.trim()) {
    throw new Error('Claude cần API Key. Tạo khóa trong Anthropic Console rồi nhập vào cấu hình.')
  }
}

export async function detectAiModels(settings: AiSettings): Promise<string[]> {
  requireGeminiApiKey(settings)
  const isGemini = settings.preset === 'gemini'
  requireOpenAiApiKey(settings)
  const isOpenAi = settings.preset === 'openai'
  requireClaudeApiKey(settings)
  const isClaude = settings.preset === 'claude'
  const endpoint = isGemini
    ? `${GEMINI_API_BASE_URL}/models`
    : isOpenAi
      ? `${OPENAI_API_BASE_URL}/models`
      : isClaude
        ? `${ANTHROPIC_API_BASE_URL}/models`
      : `${apiBaseUrl(settings.preset)}/models`
  let response: Response
  try {
    const request = {
      method: 'GET',
      headers: createHeaders(settings),
    }
    response = isGemini
      ? await requestGemini(endpoint, request)
      : await requestAi(endpoint, request)
  } catch {
    throw new Error(isGemini
      ? 'Không kết nối được Gemini. Hãy kiểm tra Internet và thử lại.'
      : isOpenAi
        ? 'Không kết nối được OpenAI. Hãy kiểm tra Internet và API Key.'
        : isClaude
          ? 'Không kết nối được Claude. Hãy kiểm tra Internet và API Key.'
          : 'Không kết nối được máy chủ AI cục bộ. Hãy mở Ollama hoặc LM Studio và bật API server.')
  }
  if (!response.ok) {
    const details = (await response.text()).trim().slice(0, 300)
    if (isGemini && response.status === 503) {
      throw new Error(`Gemini đang quá tải tạm thời (HTTP 503). Quizard đã tự thử lại nhưng dịch vụ vẫn bận. Hãy đợi một chút rồi thử lại hoặc chọn model Gemini khác.${details ? ` Chi tiết: ${details}` : ''}`)
    }
    throw new Error(`${providerName(settings.preset)} trả lỗi HTTP ${response.status}${details ? `: ${details}` : ''}`)
  }

  let data: unknown
  try {
    data = await response.json()
  } catch {
    throw new Error(`${providerName(settings.preset)} trả về danh sách model không hợp lệ.`)
  }

  if (isGemini) {
    const models = data && typeof data === 'object' ? (data as { models?: unknown }).models : undefined
    if (!Array.isArray(models)) throw new Error('Gemini không trả về danh sách model hợp lệ.')
    return models
      .filter((model): model is { name?: unknown; baseModelId?: unknown; supportedGenerationMethods?: unknown } => Boolean(model) && typeof model === 'object')
      .filter((model) => Array.isArray(model.supportedGenerationMethods) && model.supportedGenerationMethods.includes('generateContent'))
      .map((model) => typeof model.baseModelId === 'string'
        ? model.baseModelId
        : typeof model.name === 'string'
          ? model.name.replace(/^models\//, '')
          : '')
      .filter(Boolean)
  }

  if (!data || typeof data !== 'object' || !Array.isArray((data as { data?: unknown }).data)) {
    throw new Error(`${providerName(settings.preset)} không trả về danh sách model hợp lệ.`)
  }
  return (data as { data: Array<{ id?: unknown }> }).data
    .map((model) => model && typeof model.id === 'string' ? model.id : '')
    .filter(Boolean)
}

export async function extractQuestionsWithAi(text: string, settings: AiSettings): Promise<Question[]> {
  const model = settings.model.trim()
  if (!model) throw new Error('Hãy chọn một model đã có sẵn từ nhà cung cấp AI đã chọn.')
  requireGeminiApiKey(settings)
  requireOpenAiApiKey(settings)
  requireClaudeApiKey(settings)
  const isGemini = settings.preset === 'gemini'
  const isOpenAi = settings.preset === 'openai'
  const isClaude = settings.preset === 'claude'
  const endpoint = isGemini
    ? `${GEMINI_API_BASE_URL}/models/${encodeURIComponent(model)}:generateContent`
    : isOpenAi
      ? `${OPENAI_API_BASE_URL}/chat/completions`
      : isClaude
        ? `${ANTHROPIC_API_BASE_URL}/messages`
        : `${apiBaseUrl(settings.preset)}/chat/completions`
  const prompt = `Hãy tách các câu hỏi trắc nghiệm sau thành JSON theo định dạng đã yêu cầu:\n\n${text}`
  const body = isGemini
    ? {
        systemInstruction: { parts: [{ text: EXTRACTION_SYSTEM_PROMPT }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
      }
    : isClaude
      ? {
          model,
          max_tokens: 8192,
          temperature: 0.1,
          system: EXTRACTION_SYSTEM_PROMPT,
          messages: [{ role: 'user', content: prompt }],
        }
    : {
        model,
        temperature: 0.1,
        messages: [
          { role: 'system', content: EXTRACTION_SYSTEM_PROMPT },
          { role: 'user', content: prompt },
        ],
      }

  let response: Response
  try {
    const request = {
      method: 'POST',
      headers: createHeaders(settings, true),
      body: JSON.stringify(body),
    }
    response = isGemini
      ? await requestGemini(endpoint, request)
      : await requestAi(endpoint, request)
  } catch {
    throw new Error(isGemini
      ? 'Không kết nối được Gemini. Hãy kiểm tra Internet, API Key và trạng thái dịch vụ Google AI.'
      : isOpenAi
        ? 'Không kết nối được OpenAI. Hãy kiểm tra Internet, API Key và trạng thái dịch vụ.'
        : isClaude
          ? 'Không kết nối được Claude. Hãy kiểm tra Internet, API Key và trạng thái dịch vụ Anthropic.'
          : 'Không kết nối được máy chủ AI cục bộ. Hãy kiểm tra Ollama hoặc LM Studio đang chạy và model đã được nạp.')
  }

  if (!response.ok) {
    const details = (await response.text()).trim().slice(0, 300)
    if (isGemini && response.status === 503) {
      throw new Error(`Gemini đang quá tải tạm thời (HTTP 503). Quizard đã tự thử lại nhưng dịch vụ vẫn bận. Hãy đợi một chút rồi thử lại hoặc chọn model Gemini khác.${details ? ` Chi tiết: ${details}` : ''}`)
    }
    throw new Error(`${providerName(settings.preset)} trả lỗi HTTP ${response.status}${details ? `: ${details}` : ''}`)
  }

  let data: unknown
  try {
    data = await response.json()
  } catch {
    throw new Error(`${providerName(settings.preset)} trả về phản hồi không phải JSON.`)
  }
  const content = isGemini
    ? data && typeof data === 'object'
      ? (data as { candidates?: Array<{ content?: { parts?: Array<{ text?: unknown }> } }> })
        .candidates?.[0]?.content?.parts?.map((part) => typeof part.text === 'string' ? part.text : '').join('')
      : undefined
    : isClaude
      ? data && typeof data === 'object'
        ? (data as { content?: Array<{ type?: unknown; text?: unknown }> }).content
          ?.filter((block) => block.type === 'text')
          .map((block) => typeof block.text === 'string' ? block.text : '')
          .join('')
        : undefined
    : data && typeof data === 'object'
      ? (data as { choices?: Array<{ message?: { content?: unknown } }> }).choices?.[0]?.message?.content
      : undefined
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error(`${providerName(settings.preset)} không trả về nội dung. Hãy kiểm tra model và thử lại.`)
  }
  return parseAiQuestionsResponse(content)
}
