import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchCompletion } from './completion-filter.ts';

test('앞부분이 맞으면 맞음 (대소문자까지 같으면 더 위)', () => {
    assert.deepEqual(matchCompletion('vector', 'vec'), { score: 300, from: 0, to: 3 });
    assert.equal(matchCompletion('Vector', 'vec')?.score, 200);
});

test('단어 조각의 시작이 맞아도 맞음: _ 뒤, camelCase, :: 뒤', () => {
    assert.deepEqual(matchCompletion('push_back', 'back'), { score: 100, from: 5, to: 9 });
    assert.deepEqual(matchCompletion('readLine', 'line'), { score: 100, from: 4, to: 8 });
    assert.equal(matchCompletion('std::sort', 'sort')?.from, 5);
});

test('글자만 흩어져 있으면 맞지 않음 (CodeMirror 기본의 퍼지 일치와 다름)', () => {
    assert.equal(matchCompletion('remove_cv', 'vec'), null);
    assert.equal(matchCompletion('strverscmp', 'vec'), null);
    assert.equal(matchCompletion('iovec', 'vec'), null);
});

test('빈 검색어는 모두 맞음', () => {
    assert.deepEqual(matchCompletion('anything', ''), { score: 0, from: 0, to: 0 });
});
