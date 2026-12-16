// 테스트 전용: 시계를 멈춰 CodeMirror의 문법 분석이 시간 제한(20ms)에 걸려 끊기지 않게 합니다.
// (컴퓨터가 바쁠 때만 테스트가 실패하는 일을 막음) 실제 시계는 node:test가 따로 씁니다.
import { mock } from 'node:test';

const now = Date.now();
export const clock = mock.method(Date, 'now', () => now);
