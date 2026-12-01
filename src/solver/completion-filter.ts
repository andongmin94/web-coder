// 자동완성 거르기: IntelliJ처럼 이름의 앞부분이나 단어 조각의 시작이 맞는 것만 보여 줍니다.
// (CodeMirror 기본은 글자가 순서대로만 있으면 맞다고 봐서 "vec"에 remove_cv, strverscmp까지 나옴)
// 단어 조각: `_` 뒤, 소문자 다음 대문자(camelCase), 숫자 앞. "back" → push_back, "Line" → readLine

/** 단어 조각이 시작하는 위치들 (0 포함) */
const segmentStarts = (label: string) => {
    const starts = [0];
    for (let i = 1; i < label.length; i++) {
        const prev = label[i - 1];
        const cur = label[i];
        if (prev === '_' || prev === '.' || prev === ':') starts.push(i);
        else if (/[a-z0-9]/.test(prev) && /[A-Z]/.test(cur)) starts.push(i);
    }
    return starts;
};

/**
 * 맞으면 점수(클수록 위)와 칠할 범위, 아니면 null.
 * 앞부분이 맞으면(대소문자까지 같으면 더) 가장 높고, 단어 조각이 맞으면 그다음.
 */
export const matchCompletion = (label: string, query: string) => {
    if (!query) return { score: 0, from: 0, to: 0 };
    const lower = label.toLowerCase();
    const q = query.toLowerCase();
    if (lower.startsWith(q))
        return { score: label.startsWith(query) ? 300 : 200, from: 0, to: query.length };
    for (const start of segmentStarts(label)) {
        if (start > 0 && lower.startsWith(q, start))
            return { score: 100, from: start, to: start + query.length };
    }
    return null;
};
