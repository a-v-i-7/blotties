import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moves, ordinal, ranks, started, verdict } from '../src/shared/rank.ts';

const p = (id: string, score: number, gained = 0) => ({ id, score, gained }) as any;

test('ties share a place and movement compares before and after the turn', () => {
  assert.deepEqual([...ranks([p('a', 50), p('b', 90), p('c', 50), p('d', 10)]).values()], [2, 1, 2, 4]);
  const list = [p('a', 100, 0), p('b', 300, 250), p('c', 60, 0)];
  assert.deepEqual([...moves(list).values()], [-1, 2, -1]);
  assert.deepEqual([...moves([p('a', 90, 90), p('b', 40, 40)]).values()], [0, 0], 'the first turn has nothing to compare with');
  assert.ok(!started([p('a', 0), p('b', 0)]) && started(list));
});

test('ordinals', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 20].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '20th']);
});

test('the final line', () => {
  const n = (name: string, score: number) => ({ id: name, name, score, gained: 0 }) as any;
  assert.equal(verdict([n('Ann', 300), n('Bob', 200), n('Cal', 0)]), 'Ann wins!');
  assert.equal(verdict([n('Ann', 300), n('Bob', 300), n('Cal', 300)]), 'Ann, Bob and Cal win!');
  assert.equal(verdict([n('Ann', 300), n('Bob', 300)]), 'You scored 300 each as a team!');
  assert.equal(verdict([n('Ann', 300), n('Bob', 100)]), 'Ann wins!');
  assert.equal(verdict([n('Ann', 0), n('Bob', 0)]), 'Nobody scored this time');
});
