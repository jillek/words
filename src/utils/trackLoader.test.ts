import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { parseTrackCsv } from './trackLoader.ts'

function readTrack(path: string): string {
  return readFileSync(new URL(`../../public/tracks/${path}`, import.meta.url), 'utf8')
}

test('parses the unified Dutch BAK dataset with its word and example audio paths', () => {
  const words = parseTrackCsv(readTrack('dutch_bak/peuters_kleuters_multilang.csv'), 'dutch-bak')

  assert.equal(words.length, 3019)
  assert.equal(words[0]?.id, 'nl-bak-groep1_basis-0001')
  assert.equal(words[0]?.translations?.en, 'to pet / stroke')
  assert.equal(words[0]?.translations?.yue, '摸 / 撫摸')
  assert.equal(words[0]?.sourceLang, 'nl-NL')
  assert.equal(words[0]?.audioFile, 'audio/dutch_bak/groep1_basis/0001.mp3')
  assert.equal(words[0]?.audioExample, 'audio/dutch_bak/groep1_basis/0001_example.mp3')

  for (const word of words) {
    const exampleAudioPath = word.audioFile.replace(/(\.[^./]+)$/, '_example$1')
    if (existsSync(new URL(`../../public/${exampleAudioPath}`, import.meta.url))) {
      assert.equal(word.audioExample, exampleAudioPath, `${word.id} should link its available example audio`)
    }
  }
})

test('parses unified HSK and grooming datasets with localized text and row-specific source languages', () => {
  const hskWords = parseTrackCsv(readTrack('mandarin/hsk1-3_multilang.csv'), 'mandarin-hsk')
  const groomingWords = parseTrackCsv(
    readTrack('mandarin/grooming_beauty_multilang_v2.csv'),
    'mandarin-business',
  )

  assert.equal(hskWords.length, 2226)
  assert.equal(hskWords.filter((word) => word.level === 'HSK1').length, 497)
  assert.equal(hskWords[0]?.sourceLang, 'zh-CN')
  assert.equal(hskWords[0]?.phonetic, 'ài')
  assert.equal(hskWords[0]?.exampleTranslations?.nl, 'Ik houd heel veel van mijn vader en moeder.')
  assert.equal(groomingWords.length, 394)
  assert.ok(groomingWords.some((word) => word.example === ''))
  assert.equal(groomingWords[0]?.audioExample, '')
})

test('continues to parse legacy track CSVs without multilingual columns', () => {
  const words = parseTrackCsv(
    'id,word,phonetic,translation,example,level,category,icon,audio_file\n' +
      'old-1,你好,nǐ hǎo,hello,你好！,K1,toddler,,audio/hello.mp3',
    'cantonese-starter',
  )

  assert.equal(words[0]?.translation, 'hello')
  assert.equal(words[0]?.sourceLang, undefined)
  assert.equal(words[0]?.audioExample, undefined)
})
