// BOJ 페이지의 MAIN world에서 실행됩니다.
// 페이지의 CodeMirror 인스턴스/jQuery는 격리 world에서 보이지 않으므로 여기서 다룹니다.
import {
    MAIN_REPLY_EVENT,
    MAIN_REQUEST_EVENT,
    type MainReply,
    type MainRequest,
} from '../shared/protocol.ts';

type CodeMirrorHost = HTMLElement & {
    CodeMirror?: {
        getValue(): string;
        setValue(v: string): void;
        save?(): void;
        refresh?(): void;
    };
};
type JQueryLike = (el: Element) => { val(v: string): unknown; trigger(name: string): unknown };

const form = () => document.querySelector<HTMLFormElement>('#submit_form');
const codeMirror = () => form()?.querySelector<CodeMirrorHost>('.CodeMirror')?.CodeMirror ?? null;
const sourceArea = () =>
    form()?.querySelector<HTMLTextAreaElement>('textarea[name="source"]') ?? null;

const readSource = (): string => codeMirror()?.getValue() ?? sourceArea()?.value ?? '';

const setLanguage = (languageId: string) => {
    const select = form()?.querySelector<HTMLSelectElement>('select[name="language"]');
    if (select) {
        select.value = languageId;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        const $ = (window as unknown as { jQuery?: JQueryLike }).jQuery;
        if ($) {
            const wrapped = $(select);
            wrapped.val(languageId);
            wrapped.trigger('chosen:updated');
        }
        return select.value === languageId;
    }
    const radio = form()?.querySelector<HTMLInputElement>(
        `input[name="language"][value="${CSS.escape(languageId)}"]`
    );
    if (radio) {
        radio.checked = true;
        radio.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
    }
    return false;
};

const setCodeOpen = (value: string | null) => {
    if (!value) return;
    const radio = document.querySelector<HTMLInputElement>(
        `input[name="code_open"][value="${CSS.escape(value)}"]`
    );
    if (radio) {
        radio.checked = true;
        radio.dispatchEvent(new Event('change', { bubbles: true }));
    }
};

const setSource = (source: string) => {
    const cm = codeMirror();
    if (cm) cm.setValue(source);
    const area = sourceArea();
    if (area) area.value = source;
};

const fill = (req: Extract<MainRequest, { type: 'fill' }>): MainReply => {
    const ok = setLanguage(req.languageId);
    setCodeOpen(req.codeOpen);
    setSource(req.source);
    return { id: req.id, ok };
};

type SubmitPageWindow = { recaptcha_required?: number };

/**
 * BOJ 제출 버튼을 눌러도 되는지. BOJ는 보안 확인(reCAPTCHA)이 준비될 때까지 진짜 제출 버튼(#submit_button)을
 * 숨겨 둡니다. 그 전에 누르면 토큰 없이 폼이 그대로 전송되거나(페이지 스크립트가 아직 안 붙은 경우)
 * 아무 일도 일어나지 않아, BOJ가 거절하고 제출 화면을 다시 엽니다.
 */
const submitReady = () => {
    if (document.readyState !== 'complete') return false;
    if (!(window as unknown as SubmitPageWindow).recaptcha_required) return true;
    const button = document.querySelector<HTMLElement>('#submit_button');
    // 폼은 웹 코더가 숨겨 두므로 화면 표시 여부가 아니라 버튼 자신의 display를 봅니다.
    return !button || getComputedStyle(button).display !== 'none';
};

/** 제출 버튼이 준비될 때까지 기다립니다. (보통 페이지를 연 뒤 1~2초) */
const SUBMIT_READY_WAIT_MS = 15000;
const waitSubmitReady = async () => {
    const until = Date.now() + SUBMIT_READY_WAIT_MS;
    while (!submitReady()) {
        if (Date.now() > until) return false;
        await new Promise((r) => setTimeout(r, 100));
    }
    return true;
};

const submit = async (req: Extract<MainRequest, { type: 'submit' }>): Promise<MainReply> => {
    if (!(await waitSubmitReady())) {
        return {
            id: req.id,
            ok: false,
            message: 'BOJ 보안 확인이 아직 준비되지 않았습니다. 잠시 뒤 다시 제출해 주세요.',
        };
    }
    const f = form();
    if (!f) return { id: req.id, ok: false, message: '제출 폼을 찾지 못했습니다.' };

    if (!setLanguage(req.languageId)) {
        return { id: req.id, ok: false, message: '제출 폼에서 이 언어를 선택할 수 없습니다.' };
    }
    setCodeOpen(req.codeOpen);
    setSource(req.source);

    // Cloudflare Turnstile 토큰이 아직 없으면 사용자가 원래 폼에서 인증해야 합니다.
    const turnstile = document.querySelector<HTMLInputElement>(
        'input[name="cf-turnstile-response"]'
    );
    if (turnstile && !turnstile.value) {
        return {
            id: req.id,
            ok: false,
            needsVerification: true,
            message: '봇 확인을 완료한 뒤 제출해 주세요.',
        };
    }

    const button = f.querySelector<HTMLElement>(
        '#submit_button, button[type="submit"], input[type="submit"]'
    );
    if (button) button.click();
    else f.requestSubmit();
    return { id: req.id, ok: true };
};

window.addEventListener(MAIN_REQUEST_EVENT, async (event) => {
    let req: MainRequest;
    try {
        req = JSON.parse(String((event as CustomEvent).detail)) as MainRequest;
    } catch {
        return;
    }
    let reply: MainReply;
    try {
        reply =
            req.type === 'read-source'
                ? { id: req.id, ok: true, source: readSource() }
                : req.type === 'refresh-editor'
                  ? (codeMirror()?.refresh?.(), { id: req.id, ok: true })
                  : req.type === 'fill'
                    ? fill(req)
                    : await submit(req);
    } catch (error) {
        reply = {
            id: req.id,
            ok: false,
            message: error instanceof Error ? error.message : String(error),
        };
    }
    window.dispatchEvent(new CustomEvent(MAIN_REPLY_EVENT, { detail: JSON.stringify(reply) }));
});
