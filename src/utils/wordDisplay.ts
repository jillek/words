export function stripDisplayQualifier(word: string): string {
  return word.replace(/\s*\(\s*lichaamsdeel\s*\)/gi, '').trim()
}
