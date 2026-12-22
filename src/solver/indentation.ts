import type { EditorState } from '@codemirror/state';
import { ensureSyntaxTree, getIndentation, syntaxTreeAvailable } from '@codemirror/language';

const PARSE_LIMIT_MS = 200;

const PY_HEADER =
    /^\s*(?:if|elif|else|while|try|except|finally|class|match|case|(?:async\s+)?(?:for|def|with))\b/;

/** Python 블록을 여는 콜론이 커서 앞에 있는지 확인합니다. */
export const opensPythonBlock = (state: EditorState, from: number, before: string) => {
    if (!PY_HEADER.test(before)) return false;
    const end = /:\s*(?:#.*)?$/.exec(before);
    if (!end) return false;
    const pos = from + end.index;
    // 문자열·주석·슬라이스 안의 콜론은 제외합니다. 시간 안에 못 읽으면 줄 모양을 따릅니다.
    const tree = ensureSyntaxTree(state, pos + 1, PARSE_LIMIT_MS);
    if (!tree) return true;
    const colon = tree.resolveInner(pos, 1);
    const parent = colon.parent;
    // 조건을 나중에 채우려고 'if :'까지만 쓴 경우에는 오류 노드가 됩니다.
    return (
        colon.name === ':' &&
        (parent?.name === 'Body' || parent?.name === 'MatchBody' || parent?.type.isError)
    );
};

/** 줄의 시작이 앞에서 열린 여러 줄 문자열(docstring 등) 안인지 */
export const startsInString = (state: EditorState, from: number) => {
    const tree = ensureSyntaxTree(state, from + 1, PARSE_LIMIT_MS);
    if (!tree) return false;
    const node = tree.resolveInner(from, 1);
    return /String/.test(node.name) && node.from < from;
};

/**
 * pos가 있는 줄의 문법상 맞는 들여쓰기 칸 수 (모르면 null)
 * CodeMirror는 문법 분석을 짧게(20ms) 끊어, 긴 코드를 막 열었거나 컴퓨터가 바쁘면 이 자리까지 아직 못 읽었을 수 있습니다.
 * 그때 getIndentation은 null을 주므로, 이 자리까지만 마저 분석하고 구합니다.
 */
export const indentationAt = (state: EditorState, pos: number) => {
    if (!syntaxTreeAvailable(state, pos) && ensureSyntaxTree(state, pos, PARSE_LIMIT_MS))
        // 마저 분석한 결과는 다음 상태부터 보입니다.
        return getIndentation(state.update({ filter: false }).state, pos);
    return getIndentation(state, pos);
};
