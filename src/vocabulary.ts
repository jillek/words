import Papa from 'papaparse'
import { pinyin } from 'pinyin-pro'
import csv from '../vocabulary.csv?raw'

export interface VocabularyItem {
  id: string
  word: string
  example: string
  category: string
  audio_file: string
  audio_example?: string
  status: string
}

export interface Translation {
  meaning: string
  example: string
}

const starterWords = ['需要', '想', '可以', '能够', '应该', '必须', '觉得', '认为', '知道', '了解', '学习', '使用', '开始', '结束', '继续', '停止', '完成', '确认', '检查', '发现', '找到', '解决', '处理', '帮助', '支持', '推动', '提高', '增加', '减少', '改变']

export const initialTranslations: Record<string, Translation> = {
  '001': { meaning: 'to need', example: 'We need more data.' },
  '002': { meaning: 'to want; to think', example: 'I want to understand this proposal.' },
  '003': { meaning: 'can; may', example: 'We can discuss it tomorrow.' },
  '004': { meaning: 'to be able to', example: 'This sensor can measure force.' },
  '005': { meaning: 'should', example: 'We should validate it first.' },
  '006': { meaning: 'must', example: 'We must reduce risk.' },
  '007': { meaning: 'to feel; to think', example: 'I think this proposal is feasible.' },
  '008': { meaning: 'to believe; to consider', example: 'The team thinks testing is needed.' },
  '009': { meaning: 'to know', example: 'I know about this problem.' },
  '010': { meaning: 'to understand; to learn about', example: 'We need to understand our users.' },
  '011': { meaning: 'to study; to learn', example: 'We are still learning.' },
  '012': { meaning: 'to use', example: 'Please use the product correctly.' },
  '013': { meaning: 'to start; to begin', example: 'Testing starts now.' },
  '014': { meaning: 'to end; to finish', example: 'The meeting ends at five.' },
  '015': { meaning: 'to continue', example: 'We continue moving the project forward.' },
  '016': { meaning: 'to stop', example: 'Please stop the test first.' },
  '017': { meaning: 'to complete', example: 'The team has completed the test.' },
  '018': { meaning: 'to confirm', example: 'Please confirm the next step.' },
  '019': { meaning: 'to check; to inspect', example: 'Please check the sensor.' },
  '020': { meaning: 'to discover; to find', example: 'We found a problem.' },
  '021': { meaning: 'to find', example: 'We found the cause.' },
  '022': { meaning: 'to solve', example: 'This solution can solve the problem.' },
  '023': { meaning: 'to handle; to deal with', example: 'The team is handling the problem.' },
  '024': { meaning: 'to help', example: 'This data can help with decisions.' },
  '025': { meaning: 'to support', example: 'The data supports this conclusion.' },
  '026': { meaning: 'to advance; to drive forward', example: 'We will move the project forward.' },
  '027': { meaning: 'to improve; to raise', example: 'This design can improve accuracy.' },
  '028': { meaning: 'to increase', example: 'The pressure is increasing.' },
  '029': { meaning: 'to reduce; to decrease', example: 'We need to reduce the error.' },
  '030': { meaning: 'to change', example: 'The user will change how they grip it.' },
}

export const vocabulary = Papa.parse<VocabularyItem>(csv, {
  header: true,
  skipEmptyLines: true,
}).data.filter((item) => item.id && item.word)

export function translationKey(item: VocabularyItem): string {
  return `${item.id}:${item.word}`
}

export function starterTranslation(item: VocabularyItem): Translation | undefined {
  return starterWords[Number(item.id) - 1] === item.word ? initialTranslations[item.id] : undefined
}

export function romanize(text: string): string {
  return pinyin(text, { toneType: 'symbol', toneSandhi: false })
}

export function syllableTone(syllable: string): number {
  if (/[āēīōūǖ]/i.test(syllable)) return 1
  if (/[áéíóúǘńḿ]/i.test(syllable)) return 2
  if (/[ǎěǐǒǔǚň]/i.test(syllable)) return 3
  if (/[àèìòùǜǹ]/i.test(syllable)) return 4
  return 5
}