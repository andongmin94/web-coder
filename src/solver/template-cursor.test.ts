import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveLanguage, RUNTIMES } from '../shared/languages.ts';
import { templateCursor } from './template-cursor.ts';

/** 커서 앞까지의 마지막 줄(커서가 있는 줄의 커서 앞부분)과 그 줄 번호 */
const at = (code: string) => {
    const before = code.slice(0, templateCursor(code)).split('\n');
    return { line: before.length, text: before.at(-1) };
};

test('C++ 템플릿: 위아래를 비우고 8번째 줄의 들여쓰기 끝에서 시작', () => {
    const code = RUNTIMES.cpp.template;
    assert.deepEqual(at(code), { line: 8, text: '    ' });
    assert.deepEqual(code.split('\n').slice(6, 10), ['', '    ', '', '    return 0;']);
});

test('C++ (Clang)도 일반 C++과 같은 템플릿을 사용', () => {
    for (const label of ['C++17 (Clang)', 'C++20 (Clang)', 'C++23 (Clang)']) {
        const lang = resolveLanguage({ id: '1', label });
        assert.equal(lang?.runtime, 'cpp');
    }
});

test('Java 템플릿: 입력 준비 아래 한 줄을 비우고 8번째 줄에서 시작', () => {
    const code = RUNTIMES.java.template;
    assert.deepEqual(at(code), { line: 8, text: '        ' });
    assert.deepEqual(code.split('\n').slice(6, 9), ['', '        ', '    }']);
});

test('Python은 빈 문서의 첫 칸에서 시작', () => {
    const code = RUNTIMES.python.template;
    assert.equal(code, '');
    assert.equal(templateCursor(code), 0);
});

test('node.js 템플릿: 입력 코드 아래 한 줄을 비우고 3번째 줄에서 시작', () => {
    assert.deepEqual(at(RUNTIMES.javascript.template), { line: 3, text: '' });
});

test('빈 줄이 없으면 맨 끝, 빈 문서는 0', () => {
    assert.equal(templateCursor('a\nb'), 3);
    assert.equal(templateCursor(''), 0);
    assert.equal(templateCursor('x\n'), 2);
});
