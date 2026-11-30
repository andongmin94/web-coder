/**
 * 템플릿을 새로 올릴 때 커서를 둘 곳: 코드를 쓸 줄의 끝.
 * - 공백만 있는 줄(들여쓰기를 넣어 둔 빈 줄: C++·Java의 main 안)이 있으면 그 줄 끝
 * - 없으면 마지막 코드 줄 다음의 빈 줄 (Python·node.js처럼 맨 바깥에 쓰는 템플릿)
 * - 그것도 없으면 맨 끝
 */
export const templateCursor = (code: string) => {
    const lines = code.split('\n');
    const offsetOf = (line: number) =>
        lines.slice(0, line).reduce((n, l) => n + l.length + 1, 0) + lines[line].length;
    const indented = lines.findIndex((l) => l.length > 0 && l.trim() === '');
    if (indented >= 0) return offsetOf(indented);
    let last = lines.length - 1;
    while (last >= 0 && lines[last].trim() === '') last--;
    return last + 1 < lines.length ? offsetOf(last + 1) : code.length;
};
