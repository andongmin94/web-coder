import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCppIntel, CPP_SNIPPETS } from './cpp.ts';

test('C++ 코드 조각: 이름이 겹치지 않고 모두 자리표시자가 있다', () => {
    const labels = CPP_SNIPPETS.map((s) => s.label);
    assert.equal(new Set(labels).size, labels.length);
    for (const s of CPP_SNIPPETS) assert.match(s.apply ?? '', /\$\{\w*\}/, s.label);
});

test('C++ 자동완성: 한 글자부터 묻고, 코드 조각을 붙인다 (멤버 접근에서는 빼고)', async () => {
    const asked: unknown[] = [];
    const intel = createCppIntel(async (req) => (asked.push(req), ''), 'c++17');
    const one = await intel.complete!('f', 1, false);
    assert.equal(asked.length, 1);
    assert.ok(one!.items.some((i) => i.label === 'fori'));
    const member = await intel.complete!('v.', 2, false);
    assert.ok(!member!.items.some((i) => i.kind === 'snippet'));
    // 단어 없이(빈 자리) 그냥 치는 중에는 묻지 않음
    assert.equal(await intel.complete!(' ', 1, false), null);
});
