import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import type { Question } from '../types'
import { parseRawText } from './parser'

GlobalWorkerOptions.workerSrc = new URL('../../node_modules/pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString()

interface PositionedTextItem {
  text: string
  x: number
  y: number
  width: number
  fontName: string
}

export interface ExtractedPdfText {
  text: string
  boldLineNumbers: number[]
}

export async function extractPdfText(file: File): Promise<ExtractedPdfText> {
  const document = await getDocument({ data: await file.arrayBuffer() }).promise
  const lines: string[] = []
  const boldLineNumbers: number[] = []

  const pageBatchSize = 4
  for (let pageStart = 1; pageStart <= document.numPages; pageStart += pageBatchSize) {
    const pageNumbers = Array.from(
      { length: Math.min(pageBatchSize, document.numPages - pageStart + 1) },
      (_, offset) => pageStart + offset,
    )
    const pageContents = await Promise.all(pageNumbers.map(async (pageNumber) => {
      const page = await document.getPage(pageNumber)
      return page.getTextContent()
    }))
    for (const content of pageContents) {
      const items: PositionedTextItem[] = content.items
        .filter((item) => 'str' in item && 'transform' in item)
        .map((item) => {
          if (!('str' in item) || !('transform' in item)) throw new Error('Không thể đọc một phần văn bản trong PDF.')
          return {
            text: item.str,
            x: item.transform[4],
            y: item.transform[5],
            width: item.width,
            fontName: item.fontName,
          }
        })
        .filter((item) => item.text.length > 0)
        .sort((left, right) => right.y - left.y || left.x - right.x)

      const pageLines: Array<{ y: number; items: PositionedTextItem[] }> = []
      for (const item of items) {
        const currentLine = pageLines[pageLines.length - 1]
        if (currentLine && Math.abs(currentLine.y - item.y) <= 2.5) {
          currentLine.items.push(item)
        } else {
          pageLines.push({ y: item.y, items: [item] })
        }
      }

      for (const line of pageLines) {
        line.items.sort((left, right) => left.x - right.x)
        let text = ''
        let previousEndX: number | undefined
        for (const item of line.items) {
          if (
            text &&
            previousEndX !== undefined &&
            item.x - previousEndX > 1.5 &&
            !text.endsWith(' ') &&
            !item.text.startsWith(' ')
          ) {
            text += ' '
          }
          text += item.text
          previousEndX = item.x + item.width
        }
        if (!text.trim()) continue
        if (line.items.some((item) => /bold/i.test(item.fontName))) boldLineNumbers.push(lines.length)
        lines.push(text.trim())
      }
    }
  }

  return { text: lines.join('\n'), boldLineNumbers }
}

export async function parsePdfFile(file: File, separateAnswerKey?: string): Promise<Question[]> {
  const extracted = await extractPdfText(file)
  return parseRawText(extracted.text, separateAnswerKey, extracted.boldLineNumbers)
}
