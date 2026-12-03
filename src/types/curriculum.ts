export type TrackId =
  | 'hsk1'
  | 'amsterdamse-schoollijst'
  | 'cantonese-starter'
  | 'english-phonics'
  | 'business-mandarin'
  | 'mandarin-hsk'
  | 'cantonese-edb'
  | 'dutch-bak'
  | 'mandarin-business'

export type Language = 'zh-CN' | 'zh-HK' | 'nl-NL' | 'en-US'
export type LearnerLanguage = 'en' | 'nl' | 'yue'
export type PracticeMode = 'word' | 'sentence'

export interface WordItem {
  id: string
  word: string
  phonetic: string
  translation: string
  example: string
  sourceLang?: Language
  translations?: Record<LearnerLanguage, string>
  exampleTranslations?: Record<LearnerLanguage, string>
  exampleTranslation?: string
  audioExample?: string
  icon?: string
  audioFile: string
  trackId: TrackId
  level: string
  category?: 'toddler' | 'adult'
}

export interface TrackLevel {
  id: string
  title: string
  file: string
  code?: string
  category?: 'toddler' | 'adult'
}

export interface TrackMeta {
  id: TrackId
  title: string
  description: string
  language: Language
  category: 'toddler' | 'adult'
  csvPath?: string
  levels?: TrackLevel[]
}
