/** 검색어: 앞뒤 공백을 지우고 여러 칸 띄운 것을 한 칸으로 */
export const searchQuery = (text: string) => text.trim().replace(/\s+/g, ' ');

export const searchUrl = (query: string) =>
    `https://www.google.com/search?udm=50&q=${encodeURIComponent(query)}`;
