// 문법이 기억나지 않을 때 바로 물어보는 구글 AI 모드. 답은 결과 패널 안에 띄웁니다. (ai-panel.ts)
// (udm=50이 구글 검색의 AI 모드 탭입니다)

/** 검색어: 앞뒤 공백을 지우고 여러 칸 띄운 것을 한 칸으로 */
export const searchQuery = (text: string) => text.trim().replace(/\s+/g, ' ');

export const searchUrl = (query: string) =>
    `https://www.google.com/search?udm=50&q=${encodeURIComponent(query)}`;
