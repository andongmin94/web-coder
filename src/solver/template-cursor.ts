/**
 * 템플릿을 새로 올릴 때 커서를 둘 곳: 코드를 쓸 줄의 끝.
 * - 공백만 있는 줄(들여쓰기를 넣어 둔 빈 줄: C++·Java의 main 안)이 있으면 그 줄 끝
 * - 없으면 문서 끝 (node.js는 입력 코드와 풀이 사이에 한 줄을 비웁니다)
 */
export const templateCursor = (code: string) => {
    const lines = code.split('\n');
    const indented = lines.findIndex((l) => l.length > 0 && l.trim() === '');
    if (indented < 0) return code.length;
    return lines.slice(0, indented).reduce((n, l) => n + l.length + 1, 0) + lines[indented].length;
};
