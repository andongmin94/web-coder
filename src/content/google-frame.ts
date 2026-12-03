// 웹 코더 결과 패널(ai-panel.ts) 안에 뜬 구글 AI 모드에서만, 답과 이어 묻기 칸 말고는 가립니다.
// (위쪽 탭 줄·계정 버튼, 왼쪽 기록 막대, 구글 로고) 사용자가 그냥 연 구글 탭은 건드리지 않습니다.
// 구글의 클래스 이름이 바뀌면 가려지지 않을 뿐 답은 그대로 보입니다.
const HIDE = [
    'body > header', // 왼쪽 위 구글 로고
    '.DZ13He', // 위쪽 탭 줄(AI 모드·전체·이미지…)과 계정 버튼
    '.qEn1od', // 왼쪽 막대(새 대화·기록)
];

const insideWebCoder =
    window !== window.top &&
    location.ancestorOrigins?.[0] === `chrome-extension://${chrome.runtime.id}`;

if (insideWebCoder) {
    const style = document.createElement('style');
    style.textContent = `${HIDE.join(',\n')} { display: none !important; }`;
    (document.head ?? document.documentElement).append(style);
}
