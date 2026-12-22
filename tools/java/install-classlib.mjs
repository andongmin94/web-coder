// 컴파일한 클래스를 public/java/의 클래스 라이브러리에 넣습니다. (tools/java/build.sh가 실행)
//
// 사용: node tools/java/install-classlib.mjs <런타임 클래스 폴더> <java.* 클래스 폴더> <JDK의 lib/ct.sym>
//   - 런타임 클래스(org.teavm.*의 T*)는 runtime-classlib.bin에 넣고, 거기에 새로 생긴 공개 멤버의 시그니처를
//     ct.sym에서 찾아 javac SDK(compile-classlib.bin)의 같은 클래스에 추가합니다.
//   - TeaVM에 없는 java.* 클래스(patch/java)는 두 아카이브에 이름 그대로 넣습니다.
//     TeaVM은 T* 클래스가 없으면 원래 이름의 클래스를 쓰므로, 같은 이름의 T* 클래스는 뺍니다.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { readArchive, writeArchive } from './classlib-archive.mjs';
import { filterMembers, parseClass, readZip, releaseIndex } from './release-sdk.mjs';

const [runtimeDir, javaDir, ctSym] = process.argv.slice(2);
if (!ctSym) {
    console.error(
        '사용: node tools/java/install-classlib.mjs <런타임 클래스> <java.* 클래스> <ct.sym>'
    );
    process.exit(1);
}
const RUNTIME = 'public/java/runtime-classlib.bin';
const SDK = 'public/java/compile-classlib.bin';
const PREFIX = 'org/teavm/classlib/java/';

const classFiles = (dir) =>
    readdirSync(dir, { recursive: true })
        .map((name) => name.replaceAll('\\', '/'))
        .filter((name) => name.endsWith('.class'))
        .sort()
        .map((name) => ({ name, data: readFileSync(`${dir}/${name}`) }));
const load = (file) => {
    const { entries, trailer } = readArchive(readFileSync(file));
    return { map: new Map(entries.map((e) => [e.name, e.data])), trailer };
};
const save = (file, { map, trailer }) => {
    const entries = [...map].map(([name, data]) => ({ name, data }));
    writeFileSync(file, writeArchive({ entries, trailer }));
    console.log(file, entries.length, '클래스');
};

/** T* 클래스 이름 → java.* 이름 (org/teavm/classlib/java/util/TArrays → java/util/Arrays) */
const publicName = (name) => name.replace(/^org\/teavm\/classlib\/(java\/(?:\w+\/)*)T/, '$1');
const publicKey = (key) =>
    key.replace(/Lorg\/teavm\/classlib\/[\w/$]+;/g, (type) => 'L' + publicName(type.slice(1)));

const runtime = load(RUNTIME);
const sdk = load(SDK);
const runtimeClasses = classFiles(runtimeDir);
const javaClasses = classFiles(javaDir);
const signatures = releaseIndex(readZip(readFileSync(ctSym)), 'H'); // Java 17

for (const { name, data } of runtimeClasses) runtime.map.set(name, data);

/** 고친 클래스와 이전 빌드에서 남은 안쪽 클래스까지 뺍니다. */
const drop = (map, prefix) => {
    for (const name of map.keys())
        if (name === `${prefix}.class` || name.startsWith(`${prefix}$`)) map.delete(name);
};
for (const { name } of javaClasses) {
    if (name.includes('$')) continue;
    const base = name.slice(0, -'.class'.length);
    drop(runtime.map, base.replace(/^java\/(.*\/)?/, `${PREFIX}$1T`));
    drop(runtime.map, base);
    drop(sdk.map, base);
}
for (const { name, data } of javaClasses) {
    runtime.map.set(name, data);
    sdk.map.set(name, data);
}

/** 상속받는 것까지 SDK에서 보이는 멤버 */
const visible = (name, keys = new Set()) => {
    const data = sdk.map.get(`${name}.class`);
    if (!data) return keys;
    const cls = parseClass(data);
    for (const m of [...cls.fields, ...cls.methods]) keys.add(m.key);
    for (const parent of [cls.superName, ...cls.interfaces]) if (parent) visible(parent, keys);
    return keys;
};
const PUBLIC = 1;
for (const { name, data } of runtimeClasses) {
    const target = publicName(name.slice(0, -'.class'.length));
    const old = sdk.map.get(`${target}.class`);
    const signature = signatures.get(target);
    if (!old || !signature) continue;
    const mine = parseClass(data);
    const keysOf = (list) =>
        new Set(list.filter((m) => m.access & PUBLIC).map((m) => publicKey(m.key)));
    const fields = keysOf(mine.fields);
    const methods = keysOf(mine.methods);
    const has = visible(target);
    const official = parseClass(signature());
    const missing = (list, keys) => list.filter((m) => keys.has(m.key) && !has.has(m.key));
    const newFields = missing(official.fields, fields);
    const newMethods = missing(official.methods, methods);
    if (newFields.length + newMethods.length === 0) continue;
    sdk.map.set(`${target}.class`, filterMembers(parseClass(old), null, newMethods, newFields));
    console.log(target, [...newFields, ...newMethods].map((m) => m.key).join(' '));
}

/** java.base의 module-info에 없는 패키지를 exports에 추가합니다. (없으면 javac가 패키지를 못 찾음) */
const exportPackages = (data, packages) => {
    const { b, cpCount, cpEnd, attributes, membersEnd } = parseClass(data);
    const u16 = (v) => Buffer.from([v >> 8, v & 255]);
    const module = attributes.find((a) => a.name === 'Module').raw;
    let p = 6 + 6; // 속성 머리, 모듈 이름·플래그·버전
    p += 2 + module.readUInt16BE(p) * 6; // requires
    const countAt = p;
    const count = module.readUInt16BE(countAt);
    p += 2;
    for (let i = 0; i < count; i++) p += 6 + module.readUInt16BE(p + 4) * 2;
    const pool = [];
    const added = packages.map((name, i) => {
        const text = Buffer.from(name, 'utf8');
        pool.push(Buffer.from([1]), u16(text.length), text);
        pool.push(Buffer.from([20]), u16(cpCount + i * 2)); // CONSTANT_Package
        return Buffer.concat([u16(cpCount + i * 2 + 1), u16(0), u16(0)]);
    });
    const size = Buffer.alloc(4);
    size.writeUInt32BE(module.length - 6 + added.length * 6);
    const patched = Buffer.concat([
        module.subarray(0, 2),
        size,
        module.subarray(6, countAt),
        u16(count + added.length),
        ...added,
        module.subarray(countAt + 2),
    ]);
    return Buffer.concat([
        b.subarray(0, 8),
        u16(cpCount + packages.length * 2),
        b.subarray(10, cpEnd),
        ...pool,
        b.subarray(cpEnd, membersEnd + 2),
        ...attributes.map((a) => (a.name === 'Module' ? patched : a.raw)),
    ]);
};
const moduleInfo = sdk.map.get('module-info.class');
const packages = new Set(javaClasses.map(({ name }) => name.slice(0, name.lastIndexOf('/'))));
/** 상수 풀의 UTF-8 항목(태그, 길이, 글자)으로 들어 있는지 */
const hasText = (name) =>
    moduleInfo.includes(Buffer.concat([Buffer.from([1, 0, name.length]), Buffer.from(name)]));
const unexported = [...packages].filter((name) => !hasText(name));
if (unexported.length) sdk.map.set('module-info.class', exportPackages(moduleInfo, unexported));
console.log('exports 추가:', unexported.join(' ') || '없음');

save(RUNTIME, runtime);
save(SDK, sdk);
