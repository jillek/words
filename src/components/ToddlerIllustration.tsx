import { useState } from 'react'
import {
  Apple,
  Baby,
  Banana,
  Bike,
  Bird,
  BookOpen,
  Bus,
  Car,
  Cat,
  CloudRain,
  Dog,
  Fish,
  Flower2,
  Globe2,
  Heart,
  House,
  Milk,
  Moon,
  Plane,
  PawPrint,
  PersonStanding,
  School,
  Shirt,
  Sun,
  TreePine,
  Utensils,
  UsersRound,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { Language } from '../types/curriculum'
import { stripDisplayQualifier } from '../utils/wordDisplay'

interface ToddlerIllustrationProps {
  word: string
  translation: string
  language: Language
  onPlayWord: () => void
}

const concreteIcons: { terms: string[]; icon: LucideIcon }[] = [
  { terms: ['banana', 'banaan'], icon: Banana },
  { terms: ['apple', 'appel', 'aardbei', 'strawberry', 'peer', 'pear'], icon: Apple },
  { terms: ['dog', 'hond', 'puppy'], icon: Dog },
  { terms: ['cat', 'kat', 'poes', 'kitty'], icon: Cat },
  { terms: ['car', 'auto', 'automobile'], icon: Car },
  { terms: ['bus', 'coach'], icon: Bus },
  { terms: ['tree', 'boom', 'plant', 'tree trunk'], icon: TreePine },
  { terms: ['earth', 'soil', 'ground', 'aarde'], icon: Globe2 },
  { terms: ['home', 'house', 'huis', 'woning', 'room', 'kamer'], icon: House },
  { terms: ['sun', 'zon', 'sunshine'], icon: Sun },
  { terms: ['baby', 'infant', 'baby'], icon: Baby },
  { terms: ['milk', 'melk'], icon: Milk },
  { terms: ['book', 'boek', 'storybook'], icon: BookOpen },
  { terms: ['fish', 'vis'], icon: Fish },
  { terms: ['animal', 'dier', 'beest', 'paw'], icon: PawPrint },
  { terms: ['bird', 'vogel', 'bird'], icon: Bird },
  { terms: ['flower', 'bloem', 'blossom'], icon: Flower2 },
  { terms: ['rain', 'regen', 'rainy'], icon: CloudRain },
  { terms: ['moon', 'maan'], icon: Moon },
  { terms: ['clothes', 'clothing', 'shirt', 'kleding', 'jas', 'broek', 'dress'], icon: Shirt },
  {
    terms: [
      'food', 'eten', 'meal', 'dinner', 'lunch', 'breakfast', 'potato',
      'aardappel', 'vegetable', 'vegetables', 'groente', 'bread', 'brood',
      'cheese', 'kaas', 'egg', 'ei', 'fruit',
    ],
    icon: Utensils,
  },
  { terms: ['family', 'familie', 'people', 'person', 'friend', 'vriend', 'mensen'], icon: UsersRound },
  { terms: ['school', 'klas', 'classroom', 'teacher', 'juf', 'school'], icon: School },
  { terms: ['bike', 'bicycle', 'fiets'], icon: Bike },
  { terms: ['plane', 'airplane', 'vliegtuig'], icon: Plane },
  { terms: ['heart', 'hart', 'love', 'liefde'], icon: Heart },
]

const timeWords = new Set([
  'vandaag', 'morgen', 'gisteren', 'nu', 'straks', 'later', 'vroeger',
  'eerst', 'daarna', 'toen', 'tijd', 'dag', 'week', 'maand', 'jaar',
  'today', 'tomorrow', 'yesterday', 'now', 'later', 'before', 'after',
  'first', 'then', 'time', 'day', 'week', 'month', 'year',
])

const socialWords = new Set([
  'samen', 'vriend', 'vriendje', 'vriendin', 'helpen', 'delen', 'bedankt',
  'alsjeblieft', 'hallo', 'dag', 'groeten', 'beurt', 'samenwerken',
  'together', 'friend', 'help', 'share', 'please', 'hello', 'goodbye',
  'turn', 'welcome', 'thank you',
])

const functionWords = new Set([
  'aan', 'achter', 'af', 'al', 'als', 'bij', 'binnen', 'boven', 'buiten',
  'dan', 'dat', 'de', 'door', 'dus', 'een', 'en', 'er', 'geen', 'het',
  'hier', 'hoe', 'in', 'ja', 'je', 'maar', 'met', 'na', 'naar', 'nee',
  'niet', 'nog', 'of', 'om', 'onder', 'op', 'ook', 'over', 'te', 'tegen',
  'tot', 'uit', 'van', 'voor', 'waar', 'wat', 'wie', 'wij', 'zij', 'zo',
])

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function hasTerm(text: string, term: string): boolean {
  return ` ${text} `.includes(` ${normalizeText(term)} `)
}

function syllableCount(value: string): number {
  const cleanWord = value.split('(')[0]!.replace(/-/g, ' ')
  const groups = cleanWord.match(/[aeiouy]+/gi)
  return Math.max(1, groups?.length ?? 0)
}

function abstractCategory(word: string, translation: string): string | null {
  const normalizedWord = normalizeText(word.split('(')[0]!)
  const normalizedMeaning = normalizeText(translation)
  const allText = `${normalizedWord} ${normalizedMeaning}`

  if (
    timeWords.has(normalizedWord) ||
    [...timeWords].some((term) => hasTerm(normalizedMeaning, term))
  ) {
    return 'Tijd'
  }
  if (
    socialWords.has(normalizedWord) ||
    [...socialWords].some((term) => hasTerm(normalizedMeaning, term))
  ) {
    return 'Sociaal'
  }
  if (/^(to |can |must |should |may )/.test(normalizedMeaning)) {
    return 'Actie'
  }
  if (
    functionWords.has(normalizedWord) ||
    /^(on|in|at|by|for|from|of|to|with|without|and|or|but|not)\b/.test(allText)
  ) {
    return 'Woordje'
  }
  return null
}

function pastelClass(value: string): string {
  let hash = 0
  for (const character of value) {
    hash = (hash * 31 + character.charCodeAt(0)) | 0
  }
  return `toddler-illustration--pastel-${Math.abs(hash) % 4}`
}

export default function ToddlerIllustration({
  word,
  translation,
  language,
  onPlayWord,
}: ToddlerIllustrationProps) {
  const [activeBeat, setActiveBeat] = useState<number | null>(null)
  const displayWord = stripDisplayQualifier(word)
  const text = normalizeText(`${displayWord} ${translation}`)
  const isAnnotatedBodyPart =
    /\(\s*lichaamsdeel\s*\)/i.test(word) && normalizeText(displayWord) === 'arm'
  const concreteIcon = isAnnotatedBodyPart
    ? PersonStanding
    : concreteIcons.find(({ terms }) =>
        terms.some((term) => hasTerm(text, term)),
      )?.icon
  const badgeClass = pastelClass(word)

  if (concreteIcon) {
    const Icon = concreteIcon
    return (
      <div
        className={`toddler-illustration toddler-illustration--concrete ${badgeClass}`}
        role="img"
        aria-label={`${displayWord} illustration`}
      >
        <Icon aria-hidden="true" />
      </div>
    )
  }

  const category = abstractCategory(word, translation) ?? 'Woordje'
  const beats = syllableCount(displayWord)
  return (
    <div className={`toddler-illustration toddler-illustration--abstract ${badgeClass}`}>
      <span className="toddler-category-pill">{category}</span>
      <strong className="toddler-abstract-word" lang={language}>{displayWord}</strong>
      <div className="toddler-syllable-dots" role="group" aria-label={`${beats} syllable beats`}>
        {Array.from({ length: beats }, (_, index) => (
          <button
            key={index}
            type="button"
            className={`toddler-syllable-dot ${activeBeat === index ? 'is-tapped' : ''}`}
            aria-label={`Tap syllable ${index + 1} of ${beats}`}
            onClick={() => {
              setActiveBeat(index)
              onPlayWord()
            }}
          />
        ))}
      </div>
    </div>
  )
}
