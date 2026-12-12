import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { initialize, compile, check } from '../../src/sandbox/java-compiler.ts';
import { loadJava } from '../../src/runner/java.ts';

const read = (name) => {
    const data = readFileSync(new URL('../../public/java/' + name, import.meta.url));
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
};

await initialize({
    wasm: read('compiler.wasm'),
    classlib: read('runtime-classlib.bin'),
    sdks: {
        8: read('compile-classlib-8.bin'),
        11: read('compile-classlib-11.bin'),
    },
});

test('OpenJDK와 TeaVM의 실제 실행 결과 비교', async (t) => {
    const file = fileURLToPath(new URL('./test/Main.java', import.meta.url));
    const dir = mkdtempSync(join(tmpdir(), 'webcoder-java-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    execFileSync('javac', ['--release', '11', '-encoding', 'UTF-8', '-d', dir, file]);
    const input = '3\n';
    const expected = execFileSync('java', ['-cp', dir, 'Main'], { input, encoding: 'utf8' });

    const result = await compile(readFileSync(file, 'utf8'), '11');
    assert.ok(result.ok, result.diagnostics);
    // TeaVM의 Node 로더는 System.exit을 process.exit으로 넘깁니다.
    // 실패한 풀이가 테스트 프로세스를 종료하기 전에 Java 스택 트레이스를 남깁니다.
    t.mock.method(process, 'exit', (code) => {
        throw new Error('System.exit(' + code + ')');
    });
    const run = await loadJava(result.artifact, input);
    const output = await run();
    assert.equal(output.stderr, '');
    assert.equal(output.exitCode, 0);
    assert.equal(output.stdout, expected.replaceAll('\r\n', '\n'));
});

test('Java 11 → 8 → 11 SDK 전환 시 API가 섞이지 않음', async () => {
    const source = 'class Main { java.lang.ref.Cleaner cleaner; }';
    for (const release of ['11', '8', '11']) {
        const errors = (await check(source, release)).filter((d) => d.severity === 'error');
        assert.equal(errors.length > 0, release === '8');
    }
});
