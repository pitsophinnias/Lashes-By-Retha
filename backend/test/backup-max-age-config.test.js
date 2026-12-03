const { test } = require('node:test')
const assert = require('node:assert')
const { resolveBackupMaxAgeHours, DEFAULT_BACKUP_MAX_AGE_HOURS } = require('../src/security/backupConfig')

test('defaults to 26 hours when BACKUP_MAX_AGE_HOURS is unset', () => {
  assert.strictEqual(DEFAULT_BACKUP_MAX_AGE_HOURS, 26)
  assert.strictEqual(resolveBackupMaxAgeHours(undefined), 26)
  assert.strictEqual(resolveBackupMaxAgeHours(''), 26)
})

test('uses a valid custom value, e.g. 96 for a twice-weekly schedule', () => {
  assert.strictEqual(resolveBackupMaxAgeHours('96'), 96)
  assert.strictEqual(resolveBackupMaxAgeHours('1.5'), 1.5)
})

test('falls back to 26 and logs a warning for a non-positive or non-numeric value', () => {
  for (const bad of ['0', '-5', 'abc', 'NaN', 'Infinity']) {
    let warned = ''
    const result = resolveBackupMaxAgeHours(bad, (msg) => { warned = msg })
    assert.strictEqual(result, 26, `expected fallback for "${bad}"`)
    assert.ok(warned.includes('BACKUP_MAX_AGE_HOURS'), `expected a warning for "${bad}"`)
  }
})
