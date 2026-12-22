import assert from 'node:assert/strict'
import test from 'node:test'

import {
  REASON_GROUPS,
  describeReasonCode,
  listReasonCodes,
  normalizeReasonCode
} from '../lib/reasons.js'

test('原因码：已知码原样保留，大小写与空白归一', () => {
  assert.equal(normalizeReasonCode('report-ready'), 'report-ready')
  assert.equal(normalizeReasonCode('  VERIFY-PASS  '), 'verify-pass')
  assert.equal(normalizeReasonCode('drop-reason-missing'), 'drop-reason-missing')
})

test('原因码：未知码归为 other，空值走 fallback', () => {
  assert.equal(normalizeReasonCode('model-said-maybe'), 'other')
  assert.equal(normalizeReasonCode(''), 'unspecified')
  assert.equal(normalizeReasonCode(null), 'unspecified')
  assert.equal(normalizeReasonCode(undefined, 'accepted'), 'accepted')
})

test('原因码：描述与分组查询稳定，未知码仍能拿到 label', () => {
  assert.equal(describeReasonCode('verify-pass').label, '验收通过')
  assert.equal(describeReasonCode('nope').label, '其它')
  assert.deepEqual(
    listReasonCodes('admission').map((item) => item.code),
    [
      'no-admission-rule',
      'not-admissible',
      'accepted',
      'stopped',
      'ignored',
      'unavailable',
      'eval-timeout',
      'eval-error',
      'reopen'
    ]
  )
  assert.deepEqual(
    [...new Set(listReasonCodes().map((item) => item.group))].sort(),
    [...REASON_GROUPS].sort()
  )
})
