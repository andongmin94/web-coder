// node.js 실행기의 내장 모듈(crypto, stream, string_decoder)과 console.table을 진짜 Node와 비교합니다.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const prelude = readFileSync(
    fileURLToPath(new URL('./node-prelude.js.txt', import.meta.url)),
    'utf8'
);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 로컬 실행기의 순서대로 실행 (node-prelude.test.ts와 같음) */
const local = async (source: string, stdin: string) => {
    let stdout = '';
    const context = vm.createContext({
        __stdin: stdin,
        __write: (fd: number, text: string) => {
            if (fd !== 2) stdout += text;
        },
        TextEncoder,
        TextDecoder,
        performance,
        atob,
        btoa,
        setTimeout,
        clearTimeout,
    });
    vm.runInContext(prelude, context);
    const g = context as unknown as {
        require: unknown;
        module: { exports: object };
        __drainInput: () => void;
    };
    const main = vm.runInContext(`(function (exports, require, module) {${source}\n})`, context);
    main(g.module.exports, g.require, g.module);
    await sleep(0);
    g.__drainInput();
    await sleep(40);
    return stdout;
};

const real = (source: string, stdin: string) =>
    new Promise<string>((resolve, reject) => {
        const child = execFile(process.execPath, ['-e', source], (error, stdout) =>
            error ? reject(error) : resolve(stdout)
        );
        child.stdin!.end(stdin);
    });

const CASES: Record<string, string> = {
    'crypto 해시': `const c = require('crypto');
for (const name of ['md5', 'sha1', 'sha224', 'sha256', 'sha384', 'sha512'])
    for (const n of [0, 3, 55, 56, 64, 111, 112, 119, 128, 300])
        console.log(name, n, c.createHash(name).update('a'.repeat(n)).update('가').digest('hex'));
console.log(c.createHash('SHA-256').update(Buffer.from([1, 2])).digest('base64'));
console.log(c.createHmac('sha256', 'key').update('msg').digest('hex'));
console.log(c.createHmac('sha512', 'k'.repeat(200)).update('msg').digest('hex'));
console.log(c.randomBytes(5).length, c.randomUUID().length, c.randomInt(3) < 3);`,
    'console.table': `console.table([{ a: 1, b: 'x' }, { a: 22, c: true }]);
console.table([1, 'two', null, undefined, 3.5]);
console.table([[1, 2], [3, 4, 5]]);
console.table({ x: { v: 1 }, y: { v: '한글' } });
console.table([{ a: 1, b: 2 }], ['b']);
console.table(new Map([['k', 1], ['m', { q: 1 }]]));
console.table(new Set([5, 6]));
console.table([{ o: { p: 1 }, l: [1, 2] }, 7]);
console.table([]);
console.table(5);`,
    string_decoder: `const { StringDecoder } = require('string_decoder');
const d = new StringDecoder('utf8');
const b = Buffer.from('가나');
console.log([d.write(b.subarray(0, 2)), d.write(b.subarray(2, 4)), d.write(b.subarray(4)), d.end()]);
const e = new StringDecoder('base64');
console.log(e.write(Buffer.from('ab')) + e.write(Buffer.from('cde')) + e.end());`,
    'process.stdin.pipe(Transform)': `const { Transform, pipeline } = require('stream');
class Upper extends Transform {
    _transform(chunk, encoding, callback) { this.push(chunk.toString().toUpperCase()); callback(); }
    _flush(callback) { callback(null, 'END\\n'); }
}
process.stdin.pipe(new Upper()).pipe(process.stdout);`,
    'Readable.from, Writable, pipeline': `const { Readable, Writable, Transform, PassThrough, pipeline } = require('node:stream');
const got = [];
const sink = new Writable({ objectMode: true, write(chunk, encoding, callback) { got.push(chunk); setTimeout(callback, 1); } });
pipeline(Readable.from([1, 2, 3]), new Transform({ objectMode: true, transform(x, e, cb) { cb(null, x * 2); } }), sink, (error) => console.log('done', error, got));
(async () => {
    let sum = 0;
    for await (const x of Readable.from([4, 5])) sum += x;
    const p = new PassThrough();
    p.write('ab'); p.end('cd');
    let text = '';
    for await (const chunk of p) text += chunk;
    console.log(sum, text);
})();`,
    'Readable read()': `const { Readable } = require('stream');
let n = 0;
const r = new Readable({ read() { this.push(n < 3 ? String(n++) : null); } });
r.setEncoding('utf8');
r.on('data', (x) => console.log('data', x)).on('end', () => console.log('end'));`,
    'for await (chunk of process.stdin)': `(async () => {
    let text = '';
    for await (const chunk of process.stdin) text += chunk;
    console.log(text.split('\\n').length);
    await require('timers/promises').setTimeout(1);
    console.log('끝');
})();`,
    'fs.createReadStream': `const rl = require('readline').createInterface({ input: process.stdin });
rl.on('line', (line) => console.log(line.length)).on('close', () => console.log('close'));`,
};

for (const [name, source] of Object.entries(CASES))
    test(name, async () => {
        const stdin = 'ab c\n12\n';
        const [mine, node] = await Promise.all([local(source, stdin), real(source, stdin)]);
        assert.equal(mine, node);
    });

test("readFileSync('dev/stdin')도 표준 입력", async () => {
    const source = `const fs = require('fs');
console.log(fs.readFileSync('dev/stdin', 'utf8') + fs.readFileSync('./dev/stdin') + fs.existsSync('dev/stdin'));
fs.writeFileSync('/dev/stdout', 'x');`;
    assert.equal(await local(source, 'a\n'), 'a\na\ntrue\nx');
});
