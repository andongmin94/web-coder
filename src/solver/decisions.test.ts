import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    chooseInitialLanguage,
    codeAfterSwitch,
    submitWarning,
    verdictSummary,
} from './decisions.ts';
import type { ResolvedLanguage } from '../shared/languages.ts';
import { memoryUsage, type Verdict } from './tests-view.ts';

const lang = (
    id: string,
    label: string,
    runtime: ResolvedLanguage['runtime']
): ResolvedLanguage => ({
    id,
    label,
    runtime,
});
const CPP = lang('84', 'C++17', 'cpp');
const PY = lang('28', 'Python 3', 'python');
const languages = [PY, CPP];

test('수정 제출: 지원하는 언어면 그 언어와 그 코드로', () => {
    const r = chooseInitialLanguage(
        languages,
        { selectedLanguageId: '28', initialSource: 'print(1)' },
        'C++17'
    );
    assert.deepEqual(
        [r.language.id, r.initialCode, r.unsupportedSource],
        ['28', 'print(1)', false]
    );
});

test('수정 제출: 지원하지 않는 언어(Rust)의 코드는 다른 언어 칸에 올리지 않는다', () => {
    const r = chooseInitialLanguage(
        languages,
        { selectedLanguageId: '94', initialSource: 'fn main() {}' },
        'Python 3'
    );
    assert.equal(r.language.id, '28'); // 마지막으로 고른 언어
    assert.equal(r.initialCode, undefined); // 저장해 둔 코드를 덮어쓰지 않음
    assert.equal(r.unsupportedSource, true);
});

test('새 제출: 폭 없는 공백만 있는 폼은 빈 것으로, 마지막 언어 → C++17 순서', () => {
    const empty = { selectedLanguageId: '28', initialSource: '​\n' };
    assert.equal(chooseInitialLanguage(languages, empty, undefined).language.id, '84');
    assert.equal(chooseInitialLanguage(languages, empty, 'Python 3').language.id, '28');
    assert.equal(chooseInitialLanguage(languages, empty, undefined).unsupportedSource, false);
});

test('문제별 언어가 전체 설정보다 우선하며, 수정 제출은 폼에 있는 언어를 쓴다', () => {
    const form = { selectedLanguageId: '84', initialSource: '' };
    assert.equal(chooseInitialLanguage(languages, form, 'C++17', '28').language.id, '28');
    assert.equal(chooseInitialLanguage(languages, form, 'Python 3', 'unknown').language.id, '28');
    assert.equal(
        chooseInitialLanguage(
            languages,
            { ...form, initialSource: 'int main(){}' },
            'Python 3',
            '28'
        ).language.id,
        '84'
    );
});

test('메모리 90%부터 근접 경고, 고정 스택이 큰 QuickJS는 증가량만 표시', () => {
    const mb = 1024 * 1024;
    const out = {
        stdout: '',
        stderr: '',
        truncated: false,
        exitCode: 0,
        initialMemoryBytes: 20 * mb,
        memoryBytes: 90 * mb,
    };
    assert.equal(memoryUsage(out, 101)?.warning, '');
    assert.match(memoryUsage(out, 100)!.warning, /90%/);
    assert.match(memoryUsage(out, 80)!.warning, /넘었습니다/);
    assert.match(memoryUsage(out, null)!.note, /20.0MB.*70.0MB/);
    const deep = memoryUsage({ ...out, memoryGrowthOnly: true }, 80);
    assert.equal(deep?.warning, '');
    assert.equal(deep?.label, '+70.0MB');
});

const base = {
    functionOnly: false,
    verdicts: ['pass', 'fail'] as Verdict[],
    compileError: false,
    hasCustomTests: false,
};

test('제출 경고는 지금 코드로 판정한 결과만 센다', () => {
    assert.equal(submitWarning({ ...base, verdicts: [] }), null);
    assert.match(submitWarning({ ...base, compileError: true })!, /컴파일 에러/);
    assert.equal(submitWarning(base), '예제 2개 중 1개를 통과하지 못했습니다.');
    assert.equal(
        submitWarning({ ...base, hasCustomTests: true, verdicts: ['fail', 'cancelled', 'output'] }),
        '예제와 내 테스트 1개 중 1개를 통과하지 못했습니다.'
    );
    assert.equal(submitWarning({ ...base, functionOnly: true }), null);
    assert.equal(submitWarning({ ...base, verdicts: ['pass', 'pass'] }), null);
});

test('모든 테스트에 통과 판정이 있을 때만 모두 통과로 표시한다', () => {
    assert.equal(verdictSummary(['pass'], 3).text, '1개 통과 · 2개 미실행');
    assert.equal(verdictSummary(['pass', 'pass'], 2).text, '✓ 모두 통과 (2/2)');
    assert.equal(
        verdictSummary(['pass', 'output', 'cancelled'], 3).text,
        '1개 통과 · 1개 중단 · 1개 출력만 확인'
    );
    assert.equal(verdictSummary(['fail'], 3).className, 'status-fail');
});

test('언어 바꾸기: 같은 계열이면 쓰던 코드를 가져오고, 저장해 둔 코드는 덮어쓰지 않는다', () => {
    const template = 'int main() {}';
    const pick = (saved: string | undefined, current: string | undefined) =>
        codeAfterSwitch({ saved, current, template });
    assert.deepEqual(pick(undefined, 'a'), { code: 'a', from: 'current' });
    assert.deepEqual(pick('b', 'a'), { code: 'b', from: 'saved' });
    assert.deepEqual(pick(' \n', 'a'), { code: 'a', from: 'current' });
    // 다른 계열이거나 아직 아무것도 쓰지 않았으면 템플릿
    assert.deepEqual(pick(undefined, undefined), { code: template, from: 'template' });
    assert.deepEqual(pick(undefined, template), { code: template, from: 'template' });
    assert.deepEqual(pick(undefined, ''), { code: template, from: 'template' });
    // 다른 계열에서 온 경우 일부러 비워 둔 코드는 그대로
    assert.deepEqual(pick('', undefined), { code: '', from: 'saved' });
});
