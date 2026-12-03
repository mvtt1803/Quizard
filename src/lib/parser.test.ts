import { describe, expect, it } from 'vitest'
import { cleanAiJsonResponse, parseRawText, stripQuestionNumbering } from './parser'

describe('stripQuestionNumbering', () => {
  it('removes a source question number and label from the prompt start', () => {
    expect(stripQuestionNumbering('Câu 55: Sự thay thế này được thực hiện thông qua cách mạng nào?'))
      .toBe('Sự thay thế này được thực hiện thông qua cách mạng nào?')
    expect(stripQuestionNumbering('55) What is the answer?')).toBe('What is the answer?')
  })

  it('preserves numbers that are part of the question itself', () => {
    expect(stripQuestionNumbering('Năm 1945 có sự kiện nào?')).toBe('Năm 1945 có sự kiện nào?')
  })
})

describe('parseRawText', () => {
  it('recognizes a starred correct option', () => {
    const [question] = parseRawText('Câu 1: 2 + 2 bằng bao nhiêu?\nA. 3\n*B. 4\nC. 5')
    expect(question.correctKeys).toEqual(['B'])
  })

  it('splits options that share the question line', () => {
    const [question] = parseRawText('Câu 1: Chọn số chẵn? A. 1  B. 2')
    expect(question.prompt).toBe('Chọn số chẵn?')
    expect(question.options).toEqual([
      { key: 'A', text: '1' },
      { key: 'B', text: '2' },
    ])
  })

  it('reads an explicit answer line', () => {
    const [question] = parseRawText('Câu 1: Chọn đáp án\nA. Một\nB. Hai\nC. Ba\nĐáp án: C')
    expect(question.correctKeys).toEqual(['C'])
  })

  it('reads an explicit answer without a colon', () => {
    const [question] = parseRawText('Câu 1: Chọn đáp án\nA. Một\nB. Hai\nC. Ba\nĐáp án D')
    expect(question.correctKeys).toEqual(['D'])
  })

  it('applies an answer key table at the end', () => {
    const questions = parseRawText('Câu 1: Câu một?\nA. A\nB. B\nC. C\n\nCâu 2: Câu hai?\nA. A\nB. B\nC. C\n\nĐÁP ÁN\n1A 2B')
    expect(questions.map((question) => question.correctKeys)).toEqual([['A'], ['B']])
    expect(questions).toHaveLength(2)
    expect(questions[1].options[2].text).toBe('C')
  })

  it('matches answer entries listed one per line under a Bảng đáp án heading', () => {
    const questions = parseRawText(
      'Câu 1: Câu một?\nA. A\nB. B\nCâu 2: Câu hai?\nA. A\nB. B\nBẢNG ĐÁP ÁN\nCâu 1: B\n2. A',
    )
    expect(questions).toHaveLength(2)
    expect(questions.map((question) => question.correctKeys)).toEqual([['B'], ['A']])
  })

  it('reads a spaced answer table and gives explicit answer lines priority', () => {
    const questions = parseRawText(
      'Câu 1: Câu một?\nA. A\nB. B\nC. C\nĐáp án: C\n\nCâu 2: Câu hai?\nA. A\nB. B\nC. C\n\nĐÁP ÁN\n1. A  2. B',
    )
    expect(questions.map((question) => question.correctKeys)).toEqual([['C'], ['B']])
  })

  it('uses a separately pasted answer key', () => {
    const questions = parseRawText(
      'Câu 1: Câu một?\nA. A\nB. B\nC. C\n\nCâu 2: Câu hai?\nA. A\nB. B\nC. C',
      '1A 2C',
    )
    expect(questions.map((question) => question.correctKeys)).toEqual([['A'], ['C']])
  })

  it('splits options written horizontally on one line', () => {
    const [question] = parseRawText('1. Chọn số chẵn?\nA. 1  B. 2  C. 3')
    expect(question.options).toEqual([
      { key: 'A', text: '1' },
      { key: 'B', text: '2' },
      { key: 'C', text: '3' },
    ])
  })

  it('recognizes two-column options extracted row by row from a PDF', () => {
    const [question] = parseRawText('Câu 1: Chọn đáp án đúng?\nA. Lựa chọn thứ nhất C. Lựa chọn thứ ba\nB. Lựa chọn thứ hai D. Lựa chọn thứ tư')
    expect(question.options).toEqual([
      { key: 'A', text: 'Lựa chọn thứ nhất' },
      { key: 'B', text: 'Lựa chọn thứ hai' },
      { key: 'C', text: 'Lựa chọn thứ ba' },
      { key: 'D', text: 'Lựa chọn thứ tư' },
    ])
  })

  it('joins wrapped question prompt lines before the options', () => {
    const [question] = parseRawText('Câu 1: Đây là phần đầu\ncủa câu hỏi?\nA. Đúng\nB. Sai')
    expect(question.prompt).toBe('Đây là phần đầu\ncủa câu hỏi?')
  })

  it('does not split a question at an in-sentence name such as C. Mác', () => {
    const [question] = parseRawText(
      'Câu 1. Ai là người được C. Mác coi là sáng lập ra kinh tế chính trị?\nA. Địa tô của C. Mác\nB. D. Ricardo\nC. W. Petty\nD. R.T. Mathus\nĐáp án D',
    )
    expect(question.prompt).toBe('Ai là người được C. Mác coi là sáng lập ra kinh tế chính trị?')
    expect(question.options).toHaveLength(4)
    expect(question.options[0].text).toBe('Địa tô của C. Mác')
    expect(question.correctKeys).toEqual(['D'])
  })

  it('ignores a document title and numbered topic headings before quiz questions', () => {
    const questions = parseRawText(
      '200 CÂU TRẮC NGHIỆM\n1. Chủ đề thứ nhất (12 câu)\nCâu 1. Câu hỏi thứ nhất?\nA. A\nB. B\nCâu 2. Câu hỏi thứ hai?\nA. A\nB. B\nĐÁP ÁN:\n1A 2B',
    )
    expect(questions).toHaveLength(2)
    expect(questions.map((question) => question.correctKeys)).toEqual([['A'], ['B']])
  })

  it('leaves correctKeys empty when no answer is marked', () => {
    const [question] = parseRawText('Câu 1: Câu hỏi?\nA. Một\nB. Hai')
    expect(question.correctKeys).toEqual([])
  })

  it('uses bold PDF text lines as correct-answer hints', () => {
    const [question] = parseRawText('Câu 1: Câu hỏi?\nA. Một\nB. Hai', undefined, [2])
    expect(question.correctKeys).toEqual(['B'])
  })

  it('captures explanations and wrapped option text', () => {
    const [question] = parseRawText('1) Câu hỏi?\nA. Lựa chọn\nnối dòng\nB. Khác\nGiải thích: Vì đây là đáp án.')
    expect(question.options[0].text).toBe('Lựa chọn\nnối dòng')
    expect(question.explanation).toBe('Vì đây là đáp án.')
  })

  it('cleans AI JSON responses both with and without markdown fences', () => {
    const json = '[{"prompt":"Câu hỏi?","options":[],"correctKeys":[]}]'
    expect(cleanAiJsonResponse(`\`\`\`json\n${json}\n\`\`\``)).toBe(json)
    expect(cleanAiJsonResponse(`Kết quả:\n${json}\nHoàn tất.`)).toBe(json)
  })
})
