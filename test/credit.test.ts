// Checks on the credit for Google's ground. Run: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { googleCredit } from '../src/credit.ts'

test("Google's name stands by itself, whatever the line it sends begins with", () => {
  assert.deepEqual(googleCredit('Google; Imagery ©2026 Airbus,  Maxar Technologies'), { by: 'Google', line: 'Imagery ©2026 Airbus, Maxar Technologies', status: '' })
  assert.deepEqual(googleCredit('Imagery ©2026 Airbus', '120/500 MB'), { by: 'Google', line: 'Imagery ©2026 Airbus', status: '120/500 MB' })
  assert.equal(googleCredit('Google').line, '')
  assert.equal(googleCredit('Google, Landsat / Copernicus').line, 'Landsat / Copernicus')
})
