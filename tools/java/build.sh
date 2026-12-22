#!/usr/bin/env bash
# public/java/의 Java 컴파일러 wasm과 클래스 라이브러리를 소스에서 다시 만듭니다.
#
# 필요: JDK 25 (JAVA_HOME), git, node, bash, curl, unzip
# 사용: JAVA_HOME=/path/to/jdk-25 WORK_DIR=/tmp/webcoder-java tools/java/build.sh
#
# 1) teavm-javac(OpenJDK javac + TeaVM을 wasm-gc로 빌드한 것)를 고정 커밋으로 빌드
# 2) 웹 코더 패치 적용
#    - System.in: TeaVM 원본은 항상 EOF → webcoderStdin import로 입력을 읽도록 교체
#    - java.util.Scanner / InputMismatchException 추가 (TeaVM에 없음)
#    - Thread(ThreadGroup, Runnable, String, long) 생성자 추가 (patch-thread.mjs)
#    - String.format/printf의 실수 형식(%f, %e, %g)을 OpenJDK와 같게 (TFormatter)
#    - HashMap/HashSet 순회 순서, Random 수열, float/double 출력과 읽기, split, StreamTokenizer 등을
#      BOJ의 Java 11과 같게 (patch/org/teavm/classlib, README 참고)
#    - Java 8/11/15용으로 그 버전의 API만 남긴 javac SDK (release-sdk.mjs)
# 3) public/java/에 복사
set -euo pipefail

TEAVM_JAVAC_REPO="https://github.com/konsoletyper/teavm-javac.git"
TEAVM_JAVAC_COMMIT="0340fab28da146d283ba94df8a36d66a4c635084"
# 이 커밋은 로컬 빌드한 TeaVM 0.17.0-SNAPSHOT을 기대하므로, 공개된 개발 릴리스로 고정합니다.
TEAVM_VERSION="0.17.0-dev-7"

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
WORK_DIR="${WORK_DIR:-$ROOT/.cache/java-build}"
: "${JAVA_HOME:?JDK 25 경로를 JAVA_HOME으로 지정하세요}"
export GRADLE_USER_HOME="${GRADLE_USER_HOME:-$WORK_DIR/gradle-home}"

# Windows(Git Bash)에서는 JDK 도구에 Windows 경로를 넘겨야 합니다.
winpath() { if command -v cygpath >/dev/null; then cygpath -w "$1"; else echo "$1"; fi; }
exe() { if [ -x "$JAVA_HOME/bin/$1.exe" ]; then echo "$JAVA_HOME/bin/$1.exe"; else echo "$JAVA_HOME/bin/$1"; fi; }
SEP=":"; command -v cygpath >/dev/null && SEP=";"

mkdir -p "$WORK_DIR"
SRC="$WORK_DIR/teavm-javac"
if [ ! -d "$SRC/.git" ]; then
    git -c core.autocrlf=false clone "$TEAVM_JAVAC_REPO" "$SRC"
fi
git -C "$SRC" fetch --depth 1 origin "$TEAVM_JAVAC_COMMIT" 2>/dev/null || true
git -C "$SRC" checkout -q "$TEAVM_JAVAC_COMMIT"
sed -i "s/^teavm = \".*\"/teavm = \"$TEAVM_VERSION\"/" "$SRC/gradle/libs.versions.toml"

# TeaVM의 코드 생성기와 런타임을 같은 버전의 소스에서 함께 패치합니다.
# 빌드용 복제본에서 매번 원본을 꺼내 덧씌우므로 패치가 누적되지 않습니다.
git -C "$SRC" show HEAD:compiler/build.gradle > "$SRC/compiler/build.gradle"
git -C "$SRC" show HEAD:javac/build.gradle > "$SRC/javac/build.gradle"
compiler_src=compiler/src/main/java
for lib in core classlib; do
    jar="teavm-$lib-$TEAVM_VERSION-sources.jar"
    if [ ! -f "$WORK_DIR/$jar" ]; then
        curl -fsSL "https://teavm.org/maven/repository/org/teavm/teavm-$lib/$TEAVM_VERSION/$jar" -o "$WORK_DIR/$jar"
    fi
done
core="$WORK_DIR/teavm-core-$TEAVM_VERSION-sources.jar"
unzip -qo "$core" org/teavm/backend/wasm/{generate/methods/WasmCodeGenerator,dependencies/WasmGCDependencies}.java -d "$SRC/$compiler_src"
unzip -qo "$core" org/teavm/{model/transformation/BoundCheckInsertion,flow/FlowReconstruction}.java org/teavm/backend/wasm/{runtime/WasmGCSupport,transformation/CoroutineTransformation}.java -d "$SRC/$compiler_src"
# teavm.patch가 고치는 클래스 라이브러리 소스 (webcoder-rt/...)
RT_PATCHED=()
while IFS= read -r f; do RT_PATCHED+=("$f"); done < <(tr -d '\r' < "$HERE/teavm.patch" | sed -n 's|^--- a/webcoder-rt/||p')
rm -rf "$SRC/webcoder-rt"
unzip -qo "$WORK_DIR/teavm-classlib-$TEAVM_VERSION-sources.jar" "${RT_PATCHED[@]}" -d "$SRC/webcoder-rt"
compiler="$compiler_src/org/teavm/javac/Compiler.java"
git -C "$SRC" show "HEAD:$compiler" > "$SRC/$compiler"
cp "$HERE/patch/UserReflection.java" "$SRC/$compiler_src/org/teavm/javac/"
tr -d '\r' < "$HERE/teavm.patch" | git -C "$SRC" -c core.autocrlf=false apply -

sed -i 's/\r$//' "$SRC/gradlew"
(cd "$SRC" && ./gradlew --no-daemon :compiler:createDist -x test)

DIST="$WORK_DIR/dist"
rm -rf "$DIST" && mkdir -p "$DIST"
unzip -q -o "$SRC/compiler/build/distributions/dist.zip" -d "$DIST"

# ── 패치 ─────────────────────────────────────────────────────────────
CL=$(find "$GRADLE_USER_HOME/caches/modules-2" -name "teavm-classlib-$TEAVM_VERSION.jar" | head -1)
IO=$(find "$GRADLE_USER_HOME/caches/modules-2" -name "teavm-interop-$TEAVM_VERSION.jar" | head -1)
# @Rename, @JSBody 등 클래스 라이브러리 소스가 쓰는 애너테이션
CORE=$(find "$GRADLE_USER_HOME/caches/modules-2" -name "teavm-core-$TEAVM_VERSION.jar" | head -1)
JSO=$(find "$GRADLE_USER_HOME/caches/modules-2" -name "teavm-jso-$TEAVM_VERSION.jar" | head -1)
JSO_APIS=$(find "$GRADLE_USER_HOME/caches/modules-2" -name "teavm-jso-apis-$TEAVM_VERSION.jar" | head -1)
PLATFORM=$(find "$GRADLE_USER_HOME/caches/modules-2" -name "teavm-platform-$TEAVM_VERSION.jar" | head -1)
GEN="$WORK_DIR/patch-gen"
OUT="$WORK_DIR/patch-out"
rm -rf "$GEN" "$OUT"
mkdir -p "$GEN/rt/org/teavm/classlib/java/util" "$GEN/sdk/java/util" "$OUT/rt" "$OUT/sdk" "$OUT/java"

gen() { # template package scanner exception out
    sed -e "s/__PACKAGE__/$2/g" -e "s/__SCANNER__/$3/g" -e "s/__EXCEPTION__/$4/g" "$HERE/patch/templates/$1.java.tmpl" >"$5"
}
gen Scanner org.teavm.classlib.java.util TScanner TInputMismatchException "$GEN/rt/org/teavm/classlib/java/util/TScanner.java"
gen InputMismatchException org.teavm.classlib.java.util TScanner TInputMismatchException "$GEN/rt/org/teavm/classlib/java/util/TInputMismatchException.java"
gen Scanner java.util Scanner InputMismatchException "$GEN/sdk/java/util/Scanner.java"
gen InputMismatchException java.util Scanner InputMismatchException "$GEN/sdk/java/util/InputMismatchException.java"

# TeaVM 런타임용: patch/org/teavm/classlib 아래의 모든 소스와 Scanner. java.* 참조는 TeaVM이 T* 클래스로 바꿔 연결합니다.
# (원본과 같은 Java 17 바이트코드)
RT_SOURCES=(
    "$(winpath "$SRC/$compiler_src/org/teavm/backend/wasm/runtime/WasmGCSupport.java")"
)
for f in "${RT_PATCHED[@]}"; do RT_SOURCES+=("$(winpath "$SRC/webcoder-rt/$f")"); done
while IFS= read -r f; do RT_SOURCES+=("$(winpath "$HERE/patch/$f")"); done < <(cd "$HERE/patch" && find org -name '*.java' | sort)
"$(exe javac)" --release 17 -nowarn -encoding UTF-8 \
    -cp "$(winpath "$CL")$SEP$(winpath "$IO")$SEP$(winpath "$CORE")$SEP$(winpath "$JSO")$SEP$(winpath "$JSO_APIS")$SEP$(winpath "$PLATFORM")" -d "$(winpath "$OUT/rt")" \
    "${RT_SOURCES[@]}" \
    "$(winpath "$GEN/rt/org/teavm/classlib/java/util/TScanner.java")" \
    "$(winpath "$GEN/rt/org/teavm/classlib/java/util/TInputMismatchException.java")"

# javac SDK용: java.base 패치로 컴파일 (시그니처만 사용)
"$(exe javac)" -source 17 -target 17 -nowarn -Xlint:-options --patch-module "java.base=$(winpath "$GEN/sdk")" -d "$(winpath "$OUT/sdk")" \
    "$(winpath "$GEN/sdk/java/util/Scanner.java")" \
    "$(winpath "$GEN/sdk/java/util/InputMismatchException.java")"

# 컴파일된 클래스(안쪽 클래스 포함)를 모두 교체합니다.
RT_CLASSES=()
while IFS= read -r f; do RT_CLASSES+=("$f=$OUT/rt/$f"); done < <(cd "$OUT/rt" && find org -name '*.class' | sort)
node "$HERE/classlib-archive.mjs" put "$DIST/runtime-classlib-teavm.bin" "$ROOT/public/java/runtime-classlib.bin" "${RT_CLASSES[@]}"
node "$HERE/classlib-archive.mjs" put "$DIST/compile-classlib-teavm.bin" "$ROOT/public/java/compile-classlib.bin" \
    "java/util/Scanner.class=$OUT/sdk/java/util/Scanner.class" \
    "java/util/InputMismatchException.class=$OUT/sdk/java/util/InputMismatchException.class"

# TeaVM에 없는 java.* 클래스(java.util.concurrent 등)와, 고친 런타임 클래스에 새로 생긴 공개 멤버의 시그니처
JAVA_SOURCES=()
while IFS= read -r f; do JAVA_SOURCES+=("$(winpath "$HERE/patch/$f")"); done < <(cd "$HERE/patch" && find java -name '*.java' | sort)
"$(exe javac)" -source 17 -target 17 -nowarn -Xlint:-options -encoding UTF-8 --patch-module "java.base=$(winpath "$HERE/patch")" \
    -d "$(winpath "$OUT/java")" "${JAVA_SOURCES[@]}"
(cd "$ROOT" && node "$HERE/install-classlib.mjs" "$OUT/rt" "$OUT/java" "$JAVA_HOME/lib/ct.sym")

# ThreadGroup을 받는 Thread 생성자 추가 (클래스 파일을 직접 고침)
node "$HERE/patch-thread.mjs"

# BOJ의 Java 8/11/15(javac -release N)처럼 버전별 표준 API만 남긴 javac SDK (compile-classlib-N.bin)
(cd "$ROOT" && node "$HERE/release-sdk.mjs" "$JAVA_HOME/lib/ct.sym")

cp "$DIST/compiler.wasm" "$ROOT/public/java/compiler.wasm"
cp "$DIST/compiler.wasm-runtime.js" "$ROOT/vendor/teavm/wasm-runtime.js"
echo "완료: public/java/, vendor/teavm/wasm-runtime.js"
