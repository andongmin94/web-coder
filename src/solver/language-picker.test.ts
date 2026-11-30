import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchStart } from './language-picker.ts';

test('언어 찾기: 단어 앞부분에 맞으면 (BOJ 언어 상자와 같음)', () => {
    assert.equal(matchStart('Python 3', 'py'), 0);
    assert.equal(matchStart('PyPy3', 'py'), 0);
    assert.equal(matchStart('C++17 (Clang)', 'cl'), 7); // 괄호 뒤 단어
    assert.equal(matchStart('Kotlin (JVM)', 'jvm'), 8);
    assert.equal(matchStart('Java 11', '11'), 5);
    assert.equal(matchStart('Java 11', 'ava'), -1); // 단어 중간은 아님
    assert.equal(matchStart('node.js', 'js'), 5); // 점 뒤도 단어 시작
    assert.equal(matchStart('Ruby', ''), 0);
});
