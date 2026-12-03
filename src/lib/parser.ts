import JSZip from 'jszip'
import type { OptionItem, Question } from '../types'

interface TextStyle {
  bold?: boolean
  underline?: boolean
  highlight?: boolean
  color?: boolean
}

interface TextSegment {
  text: string
  style: TextStyle
}

interface SourceLine {
  text: string
  segments: TextSegment[]
}

interface ParsedOption {
  key: string
  text: string
  markerStart: number
  start: number
  end: number
  starred: boolean
}

interface ParsedQuestion extends Question {
  sourceNumber?: number
  starredKeys: string[]
  styledKeys: string[]
  boldKeys: string[]
  allOptionsBold: boolean
}

const QUESTION_START = /^\s*(?:(?:câu|question)\s*)?(\d+)\s*[:.)]\s*(.*)$/i
const EXPLICIT_ANSWER = /^\s*(?:đáp\s*án|chọn)\s*:?\s*([a-f](?:\s*[,;/]\s*[a-f])*)\s*$/i
const EXPLANATION = /^\s*(?:giải\s*thích|lời\s*giải)\s*:\s*(.*)$/i
const OPTION_MARKER = /(?:^|[\t ]+)(\*)?\s*([A-F])[\.\):]\s*/gi
const ANSWER_HEADER_PREFIX = /^\s*(?:(?:bảng|table)\s+)?(?:đáp\s*án|answer\s*key)\b/i
const ANSWER_HEADER_ONLY = /^\s*(?:(?:bảng|table)\s+)?(?:đáp\s*án|answer\s*key)(?:\s+(?:trắc\s*nghiệm|các\s*câu hỏi))?\s*:?\s*$/i
const ANSWER_ENTRY = /(?:^|[\s,;|])(?:câu\s*)?(\d+)\s*[:.)-]?\s*([A-F])(?=$|[\s,;|])/gi

export function stripQuestionNumbering(prompt: string): string {
  return prompt.trim().replace(/^(?:(?:câu|question)\s*)?\d+\s*[:.)]\s*/i, '')
}

function isEnabled(value: string | null, ignored: string[] = []): boolean {
  return value === null || !ignored.includes(value.toLowerCase())
}

function readParagraph(paragraph: Element): SourceLine {
  const rawSegments: TextSegment[] = []
  for (const run of Array.from(paragraph.getElementsByTagNameNS('*', 'r'))) {
    const properties = Array.from(run.children).find((child) => child.localName === 'rPr') ?? null
    const bold = Array.from(properties?.getElementsByTagNameNS('*', 'b') ?? [])
      .some((element) => isEnabled(element.getAttribute('w:val') ?? element.getAttribute('val'), ['0', 'false']))
    const underline = Array.from(properties?.getElementsByTagNameNS('*', 'u') ?? [])
      .some((element) => isEnabled(element.getAttribute('w:val') ?? element.getAttribute('val'), ['none']))
    const highlight = Array.from(properties?.getElementsByTagNameNS('*', 'highlight') ?? [])
      .some((element) => isEnabled(element.getAttribute('w:val') ?? element.getAttribute('val'), ['none']))
    const color = Array.from(properties?.getElementsByTagNameNS('*', 'color') ?? [])
      .some((element) => isEnabled(element.getAttribute('w:val') ?? element.getAttribute('val'), ['auto', '000000']))
    const style = { bold, underline, highlight, color }
    const runText = Array.from(run.getElementsByTagNameNS('*', 't')).map((text) => text.textContent ?? '').join('')
    if (runText) rawSegments.push({ text: runText, style })
    if (Array.from(run.getElementsByTagNameNS('*', 'tab')).length > 0) rawSegments.push({ text: '\t', style: {} })
    if (Array.from(run.getElementsByTagNameNS('*', 'br')).length > 0) rawSegments.push({ text: '\n', style: {} })
  }
  const rawText = rawSegments.map((segment) => segment.text).join('')
  const trimStart = rawText.length - rawText.trimStart().length
  const trimEnd = rawText.trimEnd().length
  let offset = 0
  const segments: TextSegment[] = []
  for (const segment of rawSegments) {
    const from = Math.max(0, trimStart - offset)
    const to = Math.min(segment.text.length, trimEnd - offset)
    if (to > from) segments.push({ text: segment.text.slice(from, to), style: segment.style })
    offset += segment.text.length
  }
  const text = rawText.trim()
  return { text, segments }
}

function plainLine(text: string, bold = false): SourceLine {
  return { text, segments: [{ text, style: { bold } }] }
}

function isSectionHeading(text: string): boolean {
  return /^\s*\d+\s*[.)]\s*.+\(\s*\d+\s*câu\s*\)\s*$/i.test(text)
}

function sliceHasStyle(line: SourceLine, start: number, end: number, styleName: keyof TextStyle): boolean {
  let offset = 0
  for (const segment of line.segments) {
    const segmentEnd = offset + segment.text.length
    if (segmentEnd > start && offset < end && segment.style[styleName]) return true
    offset = segmentEnd
  }
  return false
}

function hasTwoColumnOptions(lines: SourceLine[], lineIndex: number): boolean {
  const keysInLine = (index: number): string[] =>
    Array.from(lines[index].text.matchAll(OPTION_MARKER), (match) => match[2].toUpperCase())
  const currentKeys = keysInLine(lineIndex).join('')

  let nextLineIndex = lineIndex + 1
  while (nextLineIndex < lines.length && !lines[nextLineIndex].text.trim()) nextLineIndex += 1
  const nextKeys = nextLineIndex < lines.length ? keysInLine(nextLineIndex).join('') : ''

  let previousLineIndex = lineIndex - 1
  while (previousLineIndex >= 0 && !lines[previousLineIndex].text.trim()) previousLineIndex -= 1
  const previousKeys = previousLineIndex >= 0 ? keysInLine(previousLineIndex).join('') : ''

  return (currentKeys === 'AC' && nextKeys === 'BD') || (currentKeys === 'BD' && previousKeys === 'AC')
}

function optionsInLine(line: SourceLine, allowTwoColumn = false): ParsedOption[] {
  const markers = Array.from(line.text.matchAll(OPTION_MARKER))
  const firstMarker = markers[0]
  if (firstMarker) {
    const markerIndex = firstMarker.index ?? 0
    const markerStart = markerIndex + (firstMarker[1] ? firstMarker[0].indexOf('*') : firstMarker[0].indexOf(firstMarker[2]))
    const prefix = line.text.slice(0, markerStart).trim()
    if (prefix && !/[?!.:]\s*$/.test(prefix)) return []
  }
  const optionMarkers = markers.length ? [markers[0]] : []
  for (const marker of markers.slice(1)) {
    const previousMarker = optionMarkers[optionMarkers.length - 1]
    const previousKey = previousMarker[2].toUpperCase().charCodeAt(0)
    const previousTextStart = (previousMarker.index ?? 0) + previousMarker[0].length
    const markerIndex = marker.index ?? 0
    const markerStart = markerIndex + (marker[1] ? marker[0].indexOf('*') : marker[0].indexOf(marker[2]))
    const previousText = line.text.slice(previousTextStart, markerStart).trimEnd()
    const spacing = marker[0].match(/^[\t ]+/)?.[0].length ?? 0
    const nextKey = marker[2].toUpperCase().charCodeAt(0)
    const columnPair = allowTwoColumn && (
      (previousKey === 65 && nextKey === 67) || (previousKey === 66 && nextKey === 68)
    )
    if (nextKey === previousKey + 1 || /[.!?:;]\s*$/.test(previousText) || spacing >= 2 || columnPair) {
      optionMarkers.push(marker)
    }
  }
  return optionMarkers.map((match, index) => {
    const markerIndex = match.index ?? 0
    const marker = match[0]
    const markerStart = markerIndex + (match[1] ? marker.indexOf('*') : marker.indexOf(match[2]))
    const key = match[2].toUpperCase()
    const textStart = markerIndex + marker.length
    const next = optionMarkers[index + 1]
    const nextMarker = next
      ? (next.index ?? 0) + (next[1] ? next[0].indexOf('*') : next[0].indexOf(next[2]))
      : line.text.length
    return {
      key,
      text: line.text.slice(textStart, nextMarker).trim(),
      markerStart,
      start: textStart,
      end: nextMarker,
      starred: Boolean(match[1]),
    }
  }).filter((option) => option.text.length > 0)
}

function findAnswerMappings(lines: SourceLine[]): { mappings: Map<number, string[]>; answerLines: Set<SourceLine> } {
  const mappings = new Map<number, string[]>()
  const answerLines = new Set<SourceLine>()
  let inAnswerSection = false
  for (const line of lines) {
    const answerHeader = ANSWER_HEADER_PREFIX.test(line.text)
    if (answerHeader) {
      inAnswerSection = true
      if (ANSWER_HEADER_ONLY.test(line.text)) continue
    }
    const tableText = answerHeader
      ? line.text.replace(ANSWER_HEADER_PREFIX, '').replace(/^\s*:?\s*/, '')
      : line.text
    const matches = Array.from(tableText.matchAll(ANSWER_ENTRY))
    const remaining = tableText.replace(ANSWER_ENTRY, '').trim()
    const looksLikeTable = !remaining && (matches.length >= 2 || (inAnswerSection && matches.length > 0))
    if (looksLikeTable) {
      answerLines.add(line)
      for (const match of matches) {
        const number = Number(match[1])
        const keys = mappings.get(number) ?? []
        keys.push(match[2].toUpperCase())
        mappings.set(number, keys)
      }
      continue
    }
    if (inAnswerSection && line.text.trim()) inAnswerSection = false
  }
  return { mappings, answerLines }
}

function parseAnswerKey(answerKey: string): Map<number, string[]> {
  const mappings = new Map<number, string[]>()
  const matches = Array.from(answerKey.matchAll(ANSWER_ENTRY))
  for (const match of matches) {
    mappings.set(Number(match[1]), [match[2].toUpperCase()])
  }
  return mappings
}

function parseLines(lines: SourceLine[], separateAnswerKey = ''): Question[] {
  const { mappings: answerKeyMap, answerLines } = findAnswerMappings(lines)
  for (const [number, keys] of parseAnswerKey(separateAnswerKey)) answerKeyMap.set(number, keys)
  const hasNumberedQuestions = lines.some((line) => QUESTION_START.test(line.text) && !isSectionHeading(line.text))
  const working: ParsedQuestion[] = []
  let current: ParsedQuestion | undefined
  let explanationMode = false
  let sawNumberedQuestion = false

  const createQuestion = (prompt: string, sourceNumber?: number): ParsedQuestion => ({
    id: crypto.randomUUID(),
    prompt: prompt.trim(),
    options: [],
    correctKeys: [],
    attempts: 0,
    wrongCount: 0,
    sourceNumber,
    starredKeys: [],
    styledKeys: [],
    boldKeys: [],
    allOptionsBold: false,
  })

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const sourceLine = lines[lineIndex]
    if (answerLines.has(sourceLine)) continue
    let line = sourceLine
    const text = line.text.trim()
    if (!text) continue

    const questionMatch = text.match(QUESTION_START)
    if (questionMatch && isSectionHeading(text)) continue
    if (questionMatch) {
      sawNumberedQuestion = true
      current = createQuestion(questionMatch[2], Number(questionMatch[1]))
      working.push(current)
      explanationMode = false
      const inlineOption = optionsInLine(plainLine(questionMatch[2]), hasTwoColumnOptions(lines, lineIndex))[0]
      if (!inlineOption) continue
      current.prompt = questionMatch[2].slice(0, inlineOption.markerStart).trim()
      line = plainLine(questionMatch[2].slice(inlineOption.markerStart))
    }

    if (/^\s*đáp\s*án\b/i.test(text) && !EXPLICIT_ANSWER.test(text)) continue
    const explicitAnswer = text.match(EXPLICIT_ANSWER)
    if (explicitAnswer && current) {
      current.correctKeys = explicitAnswer[1].match(/[A-F]/gi)?.map((key) => key.toUpperCase()) ?? []
      explanationMode = false
      continue
    }

    const explanationMatch = text.match(EXPLANATION)
    if (explanationMatch && current) {
      current.explanation = explanationMatch[1].trim()
      explanationMode = true
      continue
    }
    if (explanationMode && current) {
      current.explanation = [current.explanation, text].filter(Boolean).join('\n')
      continue
    }

    const parsedOptions = optionsInLine(line, hasTwoColumnOptions(lines, lineIndex))
    if (parsedOptions.length) {
      const firstMarkerIndex = parsedOptions[0].markerStart
      const beforeOptions = line.text.slice(0, Math.max(0, firstMarkerIndex)).trim()
      if (!current || (beforeOptions && !current.options.length)) {
        current = createQuestion(beforeOptions)
        working.push(current)
      } else if (beforeOptions && !current.options.length) {
        current.prompt = [current.prompt, beforeOptions].filter(Boolean).join('\n')
      }
      if (!current) continue
      const question = current
      explanationMode = false
      for (const option of parsedOptions) {
        const item: OptionItem = { key: option.key, text: option.text }
        question.options.push(item)
        if (option.starred) question.starredKeys.push(option.key)
        if (['underline', 'highlight', 'color'].some((style) => sliceHasStyle(line, option.start, option.end, style as keyof TextStyle))) {
          question.styledKeys.push(option.key)
        }
        if (sliceHasStyle(line, option.start, option.end, 'bold')) question.boldKeys.push(option.key)
      }
      question.allOptionsBold = question.options.every((option) => question.boldKeys.includes(option.key))
      continue
    }

    if (!current) {
      if (hasNumberedQuestions && !sawNumberedQuestion) continue
      current = createQuestion(text)
      working.push(current)
    } else if (current.options.length) {
      const last = current.options[current.options.length - 1]
      last.text = `${last.text}\n${text}`.trim()
    } else {
      current.prompt = [current.prompt, text].filter(Boolean).join('\n')
    }
  }

  for (const question of working) question.options.sort((left, right) => left.key.localeCompare(right.key))
  resolveCorrectKeys(working, answerKeyMap)

  return working.map(({ sourceNumber: _sourceNumber, starredKeys: _starred, styledKeys: _styled, boldKeys: _bold, allOptionsBold: _allBold, ...question }) => question)
}

function resolveCorrectKeys(questions: ParsedQuestion[], answerKeyMap: Map<number, string[]>): void {
  for (let index = 0; index < questions.length; index += 1) {
    const question = questions[index]
    const mappedKeys = question.sourceNumber ? answerKeyMap.get(question.sourceNumber) : answerKeyMap.get(index + 1)
    if (!question.correctKeys.length && mappedKeys?.length) {
      question.correctKeys = mappedKeys
    } else if (!question.correctKeys.length && question.starredKeys.length) {
      question.correctKeys = [...question.starredKeys]
    } else if (!question.correctKeys.length && question.styledKeys.length) {
      question.correctKeys = [...new Set(question.styledKeys)]
    } else if (!question.correctKeys.length && question.boldKeys.length && !question.allOptionsBold) {
      question.correctKeys = [...new Set(question.boldKeys)]
    }
  }
}

export function parseRawText(raw: string, separateAnswerKey?: string, boldLineNumbers: number[] = []): Question[] {
  const boldLines = new Set(boldLineNumbers)
  const normalized = raw.replace(/\r\n?/g, '\n').split('\n').map((text, index) => plainLine(text, boldLines.has(index)))
  return parseLines(normalized, separateAnswerKey)
}

export function cleanAiJsonResponse(response: string): string {
  const content = response.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
  try {
    JSON.parse(content)
    return content
  } catch {
    const start = content.search(/[\[{]/)
    if (start < 0) throw new Error('Phản hồi AI không chứa dữ liệu JSON.')

    const opening = content[start]
    const closing = opening === '{' ? '}' : ']'
    let depth = 0
    let inString = false
    let escaped = false
    for (let index = start; index < content.length; index += 1) {
      const character = content[index]
      if (inString) {
        if (escaped) escaped = false
        else if (character === '\\') escaped = true
        else if (character === '"') inString = false
        continue
      }
      if (character === '"') inString = true
      else if (character === opening) depth += 1
      else if (character === closing) {
        depth -= 1
        if (depth === 0) return content.slice(start, index + 1)
      }
    }
    throw new Error('Phản hồi AI có JSON chưa hoàn chỉnh.')
  }
}

export async function parseDocxFile(file: File, separateAnswerKey?: string): Promise<Question[]> {
  const archive = await JSZip.loadAsync(file)
  const document = archive.file('word/document.xml')
  if (!document) throw new Error('Tệp DOCX không có nội dung word/document.xml.')
  const xml = await document.async('text')
  const parsed = new DOMParser().parseFromString(xml, 'application/xml')
  if (parsed.getElementsByTagName('parsererror').length) throw new Error('Không thể đọc cấu trúc XML của tệp DOCX.')
  const paragraphs = Array.from(parsed.getElementsByTagNameNS('*', 'p'))
  return parseLines(paragraphs.map(readParagraph), separateAnswerKey)
}

export async function extractDocxText(file: File): Promise<string> {
  const archive = await JSZip.loadAsync(file)
  const document = archive.file('word/document.xml')
  if (!document) throw new Error('Tệp DOCX không có nội dung word/document.xml.')
  const xml = await document.async('text')
  const parsed = new DOMParser().parseFromString(xml, 'application/xml')
  if (parsed.getElementsByTagName('parsererror').length) throw new Error('Không thể đọc cấu trúc XML của tệp DOCX.')
  return Array.from(parsed.getElementsByTagNameNS('*', 'p'))
    .map((paragraph) => Array.from(paragraph.getElementsByTagNameNS('*', 't')).map((text) => text.textContent ?? '').join(''))
    .filter((line) => line.trim())
    .join('\n')
}
