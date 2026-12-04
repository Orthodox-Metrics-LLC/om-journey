import assert from 'node:assert/strict'
import test from 'node:test'
import { sortTableRows } from '../src/chms/table-view.ts'

test('operator tables sort natural names in either direction without mutating the source', () => {
  const rows = [{ id: 'a', name: 'Room 12' }, { id: 'b', name: 'Room 2' }, { id: 'c', name: 'Room 1' }]
  assert.deepEqual(sortTableRows(rows, row => row.name, 'ascending').map(row => row.id), ['c', 'b', 'a'])
  assert.deepEqual(sortTableRows(rows, row => row.name, 'descending').map(row => row.id), ['a', 'b', 'c'])
  assert.deepEqual(rows.map(row => row.id), ['a', 'b', 'c'])
})
test('operator table numbers sort numerically, including exact financial cents', () => {
  const rows = [{ cents: 1050 }, { cents: -100 }, { cents: 25 }]
  assert.deepEqual(sortTableRows(rows, row => row.cents, 'ascending').map(row => row.cents), [-100, 25, 1050])
  assert.deepEqual(sortTableRows(rows, row => row.cents, 'descending').map(row => row.cents), [1050, 25, -100])
})
test('operator tables retain stable ties and place empty values last in both directions', () => {
  const rows = [{ id: 'empty', value: '' }, { id: 'first', value: 'Anna' }, { id: 'null', value: null }, { id: 'second', value: 'anna' }, { id: 'missing' }]
  for (const direction of ['ascending', 'descending'] as const) assert.deepEqual(sortTableRows(rows, row => row.value, direction).map(row => row.id), ['first', 'second', 'empty', 'null', 'missing'])
})
test('operator sorting supports projected display values without fetching hidden data', () => {
  const permitted = [{ id: 'p2', first: 'Zoe', last: 'Alpha' }, { id: 'p1', first: 'Anna', last: 'Beta' }]
  assert.deepEqual(sortTableRows(permitted, row => `${row.first} ${row.last}`, 'ascending').map(row => row.id), ['p1', 'p2'])
  assert.deepEqual(sortTableRows([], () => '', 'ascending'), [])
})
