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
  it('preserves the LM Studio provider settings', () => {
    vi.stubGlobal('localStorage', {
      getItem: vi.fn().mockReturnValue(JSON.stringify({
        preset: 'lm-studio',
        model: 'local-model',
        apiKey: '',
      })),
    })

    expect(loadAiSettings()).toEqual({
      preset: 'lm-studio',
      model: 'local-model',
      apiKey: '',
    })
  })

  it('migrates the former custom Ollama endpoint to the Ollama provider', () => {
    vi.stubGlobal('localStorage', {
      getItem: vi.fn().mockReturnValue(JSON.stringify({
        preset: 'custom',
        baseUrl: 'http://localhost:11434/v1',
        model: 'qwen2.5:7b',
        apiKey: '',
      })),
    })

    expect(loadAiSettings()).toEqual(DEFAULT_AI_SETTINGS)
  })

  it('returns Ollama defaults when no saved settings exist', () => {
    vi.stubGlobal('localStorage', { getItem: vi.fn().mockReturnValue(null) })
    expect(loadAiSettings()).toEqual(DEFAULT_AI_SETTINGS)
  })
})

describe('detectAiModels', () => {
  it('discovers local LM Studio models without downloading them', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      data: [{ id: 'mistral-local' }, { id: 'qwen-local' }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)

    const models = await detectAiModels({
      preset: 'lm-studio',
      model: '',
      apiKey: '',
    })

    expect(models).toEqual(['mistral-local', 'qwen-local'])
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:1234/v1/models',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('lists only Gemini models supporting content generation', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      models: [
        { name: 'models/gemini-2.5-flash', baseModelId: 'gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-embedding', supportedGenerationMethods: ['embedContent'] },
        { name: 'models/gemini-1.5-pro', supportedGenerationMethods: ['generateContent'] },
      ],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)

    const models = await detectAiModels({
      preset: 'gemini',
      model: 'gemini-2.5-flash',
      apiKey: 'test-key',
    })

    expect(models).toEqual(['gemini-2.5-flash', 'gemini-1.5-pro'])
    expect(fetchMock).toHaveBeenCalledWith(
      'https://generativelanguage.googleapis.com/v1beta/models',
      expect.objectContaining({ headers: { 'x-goog-api-key': 'test-key' } }),
    )
  })

  it('requires a Gemini API key before making a request', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    await expect(detectAiModels({
      preset: 'gemini',
      model: 'gemini-2.5-flash',
      apiKey: '',
    })).rejects.toThrow('Gemini cần API Key.')

    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('extractQuestionsWithAi', () => {
  it('uses the LM Studio OpenAI-compatible endpoint and optional bearer key', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: '{"questions":[{"prompt":"Q?","options":[{"key":"A","text":"A"},{"key":"B","text":"B"}],"correctKeys":["A"]}]}' } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)

    await extractQuestionsWithAi('Đề mẫu', {
      preset: 'lm-studio',
      model: 'quiz-model',
      apiKey: 'secret-key',
    })

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:1234/v1/chat/completions',
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer secret-key' }) }),
    )
  })

  it('uses Gemini generateContent with a header API key and structured JSON mode', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      candidates: [{
        content: {
          parts: [{ text: '{"questions":[{"prompt":"Q?","options":[{"key":"A","text":"A"},{"key":"B","text":"B"}],"correctKeys":["A"]}]}' }],
        },
      }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)

    const questions = await extractQuestionsWithAi('Đề mẫu', {
      preset: 'gemini',
      model: 'gemini-2.5-flash',
      apiKey: 'gemini-secret',
    })

    expect(questions).toHaveLength(1)
    expect(fetchMock).toHaveBeenCalledWith(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
      expect.objectContaining({
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': 'gemini-secret' },
        body: expect.stringContaining('"responseMimeType":"application/json"'),
      }),
    )
  })

  it('retries Gemini 503 once and completes when the service recovers', async () => {
    const success = new Response(JSON.stringify({
      candidates: [{
        content: {
          parts: [{ text: '{"questions":[{"prompt":"Q?","options":[{"key":"A","text":"A"},{"key":"B","text":"B"}],"correctKeys":["A"]}]}' }],
        },
      }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('temporarily unavailable', { status: 503 }))
      .mockResolvedValueOnce(success)
    vi.stubGlobal('fetch', fetchMock)

    const questions = await extractQuestionsWithAi('Đề mẫu', {
      preset: 'gemini',
      model: 'gemini-3.5-flash-lite',
      apiKey: 'gemini-secret',
    })

    expect(questions).toHaveLength(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('returns a clear Vietnamese message after Gemini remains overloaded', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('service unavailable', { status: 503 }))
      .mockResolvedValueOnce(new Response('service unavailable', { status: 503 }))
      .mockResolvedValueOnce(new Response('service unavailable', { status: 503 }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(extractQuestionsWithAi('Đề mẫu', {
      preset: 'gemini',
      model: 'gemini-3.5-flash-lite',
      apiKey: 'gemini-secret',
    })).rejects.toThrow('Gemini đang quá tải tạm thời (HTTP 503). Quizard đã tự thử lại')

    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('requires a Gemini API key and never sends without one', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    await expect(extractQuestionsWithAi('Đề riêng tư', {
      preset: 'gemini',
      model: 'gemini-2.5-flash',
      apiKey: '',
    })).rejects.toThrow('Gemini cần API Key.')

    expect(fetchMock).not.toHaveBeenCalled()
  })
})
