import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCppIntel, CPP_SNIPPETS, mergeDocumentNames } from './cpp.ts';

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

test('C++ 자동완성: clang이 늦으면 직전 결과에 지금 코드의 이름을 더해 바로 보여 준다', async () => {
    let calls = 0;
    const slow = (output: string, ms: number) =>
        new Promise<string>((r) => setTimeout(() => r(output), ms));
    // 처음에는 기다려서 받은 결과를 쓰고, 그것을 기억해 둡니다.
    const intel = createCppIntel(async () => {
        calls++;
        return calls === 1
            ? 'COMPLETION: printf : [#int#]printf(<#const char *#>)\n'
            : slow('', 500);
    }, 'c++17');
    const first = await intel.complete!('p', 1, false);
    assert.ok(first!.items.some((i) => i.label === 'printf'));
    const started = Date.now();
    const second = await intel.complete!('int counter = 0;\nc', 18, false);
    assert.ok(Date.now() - started < 300, '늦은 clang을 기다리지 않음');
    const labels = second!.items.map((i) => i.label);
    assert.ok(labels.includes('printf'), '직전 결과');
    assert.ok(labels.includes('counter'), '새로 만든 변수');
    assert.ok(!labels.includes('int'), '키워드는 빼기');
});

test('mergeDocumentNames: 이미 있는 이름·키워드·한 글자는 더하지 않는다', () => {
    const merged = mergeDocumentNames(
        [{ label: 'printf', kind: 'function' }],
        'int ans; printf(ans); x',
        24
    );
    assert.deepEqual(
        merged.map((i) => i.label),
        ['printf', 'ans']
    );
});
