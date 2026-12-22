// solver.ts에서 상태와 화면 없이 판단만 하는 부분 (decisions.test.ts에서 확인)
import type { ResolvedLanguage } from '../shared/languages.ts';
import { isBadVerdict, type Verdict } from './tests-view.ts';

/** BOJ의 빈 에디터에는 폭 없는 공백(U+200B)이나 BOM이 들어 있을 수 있습니다. */
const hasCode = (source: string) => source.replace(/[\s​﻿]/g, '').length > 0;

/**
 * 웹 코더를 열 때 고를 언어와, 에디터에 올릴 폼의 코드(수정 제출).
 * - 폼에 코드가 있고 그 언어를 지원하면: 그 언어와 그 코드
 * - 폼의 코드가 지원하지 않는 언어(Rust 등)면: 그 코드는 쓰지 않습니다. 다른 언어 칸에 올리면
 *   그 언어로 저장해 둔 코드를 덮어쓰고 엉뚱한 언어로 제출하게 됩니다. (unsupportedSource로 알림)
 * - 그 밖에는 이 문제에서 쓴 언어 → 마지막으로 고른 언어 → C++17 → 폼에서 고른 언어 → 첫 언어
 */
export const chooseInitialLanguage = (
    languages: ResolvedLanguage[],
    form: { selectedLanguageId: string | null; initialSource: string },
    lastLanguageLabel: string | undefined,
    problemLanguageId?: string
): {
    language: ResolvedLanguage;
    initialCode: string | undefined;
    /** 폼에 지원하지 않는 언어의 코드가 있었음 */
    unsupportedSource: boolean;
} => {
    const fromForm = languages.find((l) => l.id === form.selectedLanguageId);
    const formCode = hasCode(form.initialSource);
    const useForm = fromForm !== undefined && formCode;
    const language =
        (useForm ? fromForm : undefined) ??
        languages.find((l) => l.id === problemLanguageId) ??
        languages.find((l) => l.label === lastLanguageLabel) ??
        languages.find((l) => l.label === 'C++17') ??
        fromForm ??
        languages[0];
    return {
        language,
        initialCode: useForm ? form.initialSource : undefined,
        unsupportedSource: !fromForm && formCode,
    };
};

/**
 * 언어를 바꿨을 때 올릴 코드.
 * Python 3 → PyPy3, C++17 → C++20처럼 같은 계열로 바꾸면 쓰던 코드를 이어서 씁니다.
 * 그 언어로 저장해 둔 코드가 있으면 덮어쓰지 않고 그것을 엽니다.
 */
export const codeAfterSwitch = (opts: {
    saved: string | undefined;
    /** 같은 계열의 언어에서 쓰던 코드 (다른 계열이면 undefined) */
    current: string | undefined;
    template: string;
}): { code: string; from: 'saved' | 'current' | 'template' } => {
    const { saved, current, template } = opts;
    // 다 지운 채 저장된 칸은 쓰던 코드로 채웁니다.
    if (saved !== undefined && (hasCode(saved) || current === undefined))
        return { code: saved, from: 'saved' };
    if (current !== undefined && hasCode(current) && current !== template)
        return { code: current, from: 'current' };
    return saved !== undefined
        ? { code: saved, from: 'saved' }
        : { code: template, from: 'template' };
};

/** 화면에 표시할 판정과 제출 경고는 같은 기준으로 셉니다. */
const countJudged = (verdicts: Verdict[]) => {
    const passed = verdicts.filter((v) => v === 'pass').length;
    const failed = verdicts.filter(isBadVerdict).length;
    return { passed, failed, judged: passed + failed };
};

export const verdictSummary = (verdicts: Verdict[], total: number) => {
    const { passed, failed, judged } = countJudged(verdicts);
    if (total > 0 && passed === total)
        return { className: 'status-pass', text: `✓ 모두 통과 (${passed}/${total})` };
    if (judged === total && failed)
        return { className: 'status-fail', text: `✕ ${passed}/${total} 통과` };

    const cancelled = verdicts.filter((v) => v === 'cancelled').length;
    if (cancelled === total && total > 0) return { className: 'status-hint', text: '중단했습니다' };
    const output = verdicts.filter((v) => v === 'output').length;
    const errors = verdicts.length - judged - cancelled - output;
    const idle = total - verdicts.length;
    const parts = [
        passed && `${passed}개 통과`,
        failed && `${failed}개 실패`,
        errors && `실행기 오류 ${errors}개`,
        idle && `${idle}개 미실행`,
        cancelled && `${cancelled}개 중단`,
        output && `${output}개 출력만 확인`,
    ];
    return {
        className: failed || errors ? 'status-fail' : 'status-hint',
        text: parts.filter(Boolean).join(' · '),
    };
};

/** 지금 코드의 실패만 확인합니다. 개별 실행과 전체 실행을 구분하지 않습니다. */
export const submitWarning = (opts: {
    functionOnly: boolean;
    compileError: boolean;
    verdicts: Verdict[];
    hasCustomTests: boolean;
}): string | null => {
    if (opts.functionOnly) return null;
    if (opts.compileError) return '컴파일 에러가 있는 코드입니다.';
    const { failed, judged } = countJudged(opts.verdicts);
    if (!failed) return null;
    const what = opts.hasCustomTests ? '예제와 내 테스트' : '예제';
    return `${what} ${judged}개 중 ${failed}개를 통과하지 못했습니다.`;
};
