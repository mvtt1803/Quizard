import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_AI_SETTINGS,
  detectAiModels,
  extractQuestionsWithAi,
  loadAiSettings,
  parseAiQuestionsResponse,
  splitTextIntoChunks,
} from './aiClient'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('splitTextIntoChunks', () => {
  it('splits long text near the requested length without losing text', () => {
    const text = `${'a'.repeat(7)}\n${'b'.repeat(7)}\n${'c'.repeat(7)}`
    const chunks = splitTextIntoChunks(text, 10)
    expect(chunks).toHaveLength(3)
    expect(chunks.join('\n')).toBe(text)
    expect(chunks.every((chunk) => chunk.length <= 10)).toBe(true)
  })

  it('returns no chunks for whitespace-only input', () => {
    expect(splitTextIntoChunks(' \n ')).toEqual([])
  })

  it('prefers a nearby question boundary for chunk splits', () => {
    const text = `${'a'.repeat(64)}\nCâu 2: Phần tiếp theo`
    expect(splitTextIntoChunks(text, 60)[0]).toBe('a'.repeat(64))
  })
})

describe('parseAiQuestionsResponse', () => {
  it('parses JSON wrapped in a code fence and initializes quiz progress', () => {
    const questions = parseAiQuestionsResponse('```json\n{"questions":[{"prompt":"1 + 1?","options":[{"key":"A","text":"2"},{"key":"B","text":"3"}],"correctKeys":["A"],"explanation":"Cộng hai số."}]}\n```')
    expect(questions).toHaveLength(1)
    expect(questions[0]).toMatchObject({
      prompt: '1 + 1?',
      correctKeys: ['A'],
      explanation: 'Cộng hai số.',
      attempts: 0,
      wrongCount: 0,
    })
  })

  it('rejects malformed question data clearly', () => {
    expect(() => parseAiQuestionsResponse('{"questions":[{"prompt":"Thiếu đáp án"}]}'))
      .toThrow('Câu 1 trong phản hồi AI thiếu nội dung, phương án hoặc đáp án.')
  })
})

describe('loadAiSettings', () => {
  it('preserves the LM Studio preset and endpoint from local storage', () => {
    vi.stubGlobal('localStorage', {
      getItem: vi.fn().mockReturnValue(JSON.stringify({
        preset: 'lm-studio',
        baseUrl: 'http://localhost:1234/v1',
        model: 'local-model',
        apiKey: '',
      })),
    })

    expect(loadAiSettings()).toMatchObject({
      preset: 'lm-studio',
      baseUrl: 'http://localhost:1234/v1',
      model: 'local-model',
    })
  })

  it('returns Ollama defaults when no saved settings exist', () => {
    vi.stubGlobal('localStorage', { getItem: vi.fn().mockReturnValue(null) })
    expect(loadAiSettings()).toEqual(DEFAULT_AI_SETTINGS)
  })
})

describe('detectAiModels', () => {
  it('discovers models already served by LM Studio without downloading them', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      data: [{ id: 'mistral-local' }, { id: 'qwen-local' }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)

    const models = await detectAiModels({
      preset: 'lm-studio',
      baseUrl: 'http://localhost:1234/v1',
      model: '',
      apiKey: '',
    })

    expect(models).toEqual(['mistral-local', 'qwen-local'])
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:1234/v1/models',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('does not probe a non-local AI endpoint', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    await expect(detectAiModels({
      preset: 'custom',
      baseUrl: 'https://example.test/v1',
      model: 'model',
      apiKey: '',
    })).rejects.toThrow('Không gửi đề đến máy chủ bên ngoài.')

    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('extractQuestionsWithAi', () => {
  it('uses the local OpenAI-compatible endpoint and optional bearer key', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: '{"questions":[{"prompt":"Q?","options":[{"key":"A","text":"A"},{"key":"B","text":"B"}],"correctKeys":["A"]}]}' } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)

    await extractQuestionsWithAi('Đề mẫu', {
      preset: 'lm-studio',
      baseUrl: 'http://localhost:1234/v1/',
      model: 'quiz-model',
      apiKey: 'secret-key',
    })

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:1234/v1/chat/completions',
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer secret-key' }) }),
    )
  })

  it('rejects remote endpoints without sending the exam text', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    await expect(extractQuestionsWithAi('Đề riêng tư', {
      preset: 'custom',
      baseUrl: 'https://example.test/v1',
      model: 'quiz-model',
      apiKey: '',
    })).rejects.toThrow('Không gửi đề đến máy chủ bên ngoài.')

    expect(fetchMock).not.toHaveBeenCalled()
  })
})
