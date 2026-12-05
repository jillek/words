import assert from 'node:assert/strict'
import test from 'node:test'
import { renderToStaticMarkup } from 'react-dom/server'
import PitchComparison from './PitchComparison'
import type { AzureAssessmentResult } from './utils/azureSpeech'

const result: AzureAssessmentResult = {
  recognitionStatus: 'Success',
  recognizedText: 'appel',
  accuracyScore: 0,
  fluencyScore: 0,
  completenessScore: 0,
  pronScore: 0,
  words: [],
}

function renderFeedback(assessment: AzureAssessmentResult, kidsMode: boolean, assessmentLoading = false) {
  return renderToStaticMarkup(
    <PitchComparison
      referenceUrl=""
      recording={null}
      assessment={assessment}
      assessmentLoading={assessmentLoading}
      assessmentMode="word"
      referenceText="appel"
      hasExample
      kidsMode={kidsMode}
      toddler={kidsMode}
    />,
  )
}

test('shows the existing three-star assessment scale for children and adults', () => {
  assert.match(renderFeedback({ ...result, accuracyScore: 50 }, true), /2 out of 3 stars/)
  assert.match(renderFeedback({ ...result, accuracyScore: 74 }, false), /1 out of 3 stars/)
  assert.match(renderFeedback({ ...result, accuracyScore: 75 }, false), /2 out of 3 stars/)
  assert.match(renderFeedback({ ...result, accuracyScore: 85 }, false), /3 out of 3 stars/)
})

test('keeps the no-match hint and hides feedback while assessing', () => {
  const noMatch = { ...result, recognitionStatus: 'NoMatch' }
  const feedback = renderFeedback(noMatch, true)
  assert.match(feedback, /1 out of 3 stars/)
  assert.match(feedback, /Try the full example sentence/)
  assert.equal(renderFeedback(result, true, true), '')
})
