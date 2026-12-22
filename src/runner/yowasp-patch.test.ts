import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { patchYowasp } from './yowasp-patch.ts';

const bundle = readFileSync(
    new URL('../../node_modules/@yowasp/clang/gen/bundle.js', import.meta.url),
    'utf8'
);

/** 고친 write를 꺼내 원래 동작(파일 끝에 이어 쓰기, 중간 덮어쓰기, 빈 곳 0으로 채우기)과 같은지 봅니다. */
const createWriter = (source: string, data: Uint8Array) => {
    const text = source.replaceAll('\r\n', '\n');
    const end = 'this.offset += BigInt(contents.length);';
    const to = text.indexOf(end);
    const start = 'write(contents) {';
    const from = text.lastIndexOf(start, to);
    assert.ok(from >= 0 && to > from, 'write를 찾지 못함');
    const write = new Function('contents', text.slice(from + start.length, to + end.length)) as (
        this: object,
        c: Uint8Array
    ) => void;
    const stream = { file: { data }, offset: 0n };
    return {
        stream,
        write: (at: number, c: number[]) => {
            stream.offset = BigInt(at);
            write.call(stream, new Uint8Array(c));
        },
    };
};

test('YoWASP 번들의 파일 쓰기를 고쳐도 결과는 원본과 같음', () => {
    const patched = patchYowasp(bundle);
    assert.notEqual(patched, bundle);
    const initial = new Uint8Array([1, 2, 3]);
    const a = createWriter(bundle, initial.slice());
    const b = createWriter(patched, initial);
    let end = 3;
    for (let i = 0; i < 400; i++) {
        const at = i % 7 === 0 ? (i * 13) % end : i % 11 === 0 ? end + 5 : end;
        const contents = Array.from({ length: (i * 31) % 97 }, (_, k) => (i + k) & 255);
        a.write(at, contents);
        b.write(at, contents);
        end = Math.max(end, at + contents.length);
        assert.deepEqual(b.stream.file.data, a.stream.file.data);
        assert.equal(b.stream.offset, a.stream.offset);
    }
    assert.deepEqual([...initial], [1, 2, 3], '밖에서 받은 배열은 그대로');
});

test('고칠 곳이 없으면 빌드가 멈춤', () => {
    assert.throws(() => patchYowasp('export {}'), /WriteStream/);
});
