// 확장 안에서 fetch로 받는 public/의 파일을 테스트에서는 디스크에서 읽습니다.
import { readFileSync } from 'node:fs';

export const readPublic = (path: string) =>
    new Uint8Array(readFileSync(new URL(`../../public/${path}`, import.meta.url)));

const ORIGIN = 'http://webcoder.test';
const scope = globalThis as unknown as { self: unknown; location: unknown };
scope.self ??= globalThis;
scope.location ??= { origin: ORIGIN, href: `${ORIGIN}/` };

const original = globalThis.fetch;
globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.startsWith(`${ORIGIN}/`)) return original(input, init);
    const type = url.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream';
    return new Response(readPublic(url.slice(ORIGIN.length + 1)), {
        headers: { 'content-type': type },
    });
};
