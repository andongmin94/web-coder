// 구글 AI 모드 답을 결과 패널 안에서 봅니다. (새 탭 없이)
// 구글은 다른 페이지 안에 띄우지 못하게 하는 응답 헤더(X-Frame-Options, CSP frame-ancestors)를 보내므로,
// 이 확장 프로그램이 띄우는 구글 프레임에 한해서만 그 헤더를 지웁니다. (세션 규칙: 브라우저를 닫으면 사라짐)
import { h } from './dom.ts';

const RULE_ID = 1;

/** 이 확장 페이지가 띄우는 www.google.com 프레임만 띄울 수 있게 합니다. */
export const allowGoogleFrame = async () => {
    const dnr = globalThis.chrome?.declarativeNetRequest;
    if (!dnr?.updateSessionRules) return;
    try {
        await dnr.updateSessionRules({
            removeRuleIds: [RULE_ID],
            addRules: [
                {
                    id: RULE_ID,
                    priority: 1,
                    action: {
                        type: 'modifyHeaders' as chrome.declarativeNetRequest.RuleActionType,
                        responseHeaders: [
                            {
                                header: 'x-frame-options',
                                operation: 'remove' as chrome.declarativeNetRequest.HeaderOperation,
                            },
                            {
                                header: 'content-security-policy',
                                operation: 'remove' as chrome.declarativeNetRequest.HeaderOperation,
                            },
                        ],
                    },
                    condition: {
                        requestDomains: ['www.google.com'],
                        initiatorDomains: [chrome.runtime.id],
                        resourceTypes: ['sub_frame' as chrome.declarativeNetRequest.ResourceType],
                    },
                },
            ],
        });
    } catch (err) {
        console.warn('[web-coder] 구글 프레임 규칙을 넣지 못했습니다', err);
    }
};

/**
 * 결과 패널 안의 AI 답 창. 열려 있는 동안 예제 목록 대신 보입니다.
 * 닫기: 검색 칸을 비우거나(✕·Esc), 예제를 실행하면 닫힙니다.
 */
export const createAiPanel = (pane: HTMLElement) => {
    const frame = h('iframe', {
        class: 'ai-frame',
        title: '구글 AI 모드',
        referrerpolicy: 'no-referrer',
        allow: 'clipboard-write',
    });
    const panel = h('div', { class: 'ai-panel', hidden: true }, frame);
    pane.append(panel);

    return {
        open(url: string) {
            frame.src = url;
            panel.hidden = false;
            pane.classList.add('ai-open');
        },
        close() {
            panel.hidden = true;
            pane.classList.remove('ai-open');
        },
    };
};
