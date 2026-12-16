import type { EditorState } from '@codemirror/state';
import { ensureSyntaxTree, getIndentation, syntaxTreeAvailable } from '@codemirror/language';

const PARSE_LIMIT_MS = 200;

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
