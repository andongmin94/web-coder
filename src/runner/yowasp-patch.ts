// 빌드할 때 YoWASP clang 번들(@yowasp/clang/gen/bundle.js)에 하는 수정 (build.ts가 씀)
//
// 이 번들의 메모리 파일 시스템은 파일에 쓸 때마다 파일 전체를 새 배열로 복사합니다. clang은 4KB씩 나눠 쓰므로
// 걸리는 시간이 파일 크기의 제곱으로 늘어나, 21MB인 bits/stdc++.h PCH는 쓰는 데만 10초 넘게 걸렸습니다.
// 배열을 두 배씩 키워 가며 이어 쓰게 바꿉니다.
const ORIGINAL = `    const offset = Number(this.offset);
    const newData = new Uint8Array(Math.max(this.file.data.length, offset + contents.length));
    newData.set(this.file.data);
    newData.subarray(offset).set(contents);
    this.file.data = newData;
    this.offset += BigInt(contents.length);`;

// owned: 이 파일이 직접 만든(남는 자리가 있는) 버퍼. 밖에서 받은 배열은 고치지 않고 처음에 복사합니다.
const PATCHED = `    const file = this.file;
    const offset = Number(this.offset);
    const size = file.data.length;
    const end = Math.max(size, offset + contents.length);
    if (file.owned !== file.data.buffer || end > file.owned.byteLength) {
      const grown = new Uint8Array(Math.max(end, size * 2, 4096));
      grown.set(file.data);
      file.owned = grown.buffer;
    }
    file.data = new Uint8Array(file.owned, 0, end);
    if (offset > size) file.data.fill(0, size, offset);
    file.data.set(contents, offset);
    this.offset += BigInt(contents.length);`;

export const patchYowasp = (source: string) => {
    const text = source.replaceAll('\r\n', '\n');
    if (text.split(ORIGINAL).length !== 2)
        throw new Error(
            'YoWASP 번들에서 고칠 곳(WriteStream.write)을 찾지 못했습니다. src/runner/yowasp-patch.ts를 확인하세요.'
        );
    return text.replace(ORIGINAL, () => PATCHED);
};
