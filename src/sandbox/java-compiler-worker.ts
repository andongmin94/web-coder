import type { CompilerRequest, CompilerResponse } from '../runner/types.ts';
import { check, compile, initialize, type Assets } from './java-compiler.ts';

const reply = (message: CompilerResponse, transfer: Transferable[] = []) =>
    (self as unknown as Worker).postMessage(message, transfer);

self.addEventListener(
    'message',
    async (
        event: MessageEvent<
            | CompilerRequest
            | ({ type: 'assets' } & Assets)
            | { type: 'check'; id: number; source: string; release: string }
        >
    ) => {
        const req = event.data;
        if (req.type === 'assets') {
            void initialize(req).catch(() => {});
            return;
        }
        if (req.type === 'check') {
            try {
                (self as unknown as Worker).postMessage({
                    type: 'check',
                    id: req.id,
                    diagnostics: await check(req.source, req.release ?? ''),
                });
            } catch {
                (self as unknown as Worker).postMessage({
                    type: 'check',
                    id: req.id,
                    diagnostics: [],
                });
            }
            return;
        }
        try {
            if (req.type !== 'compile') return;
            const res = await compile(req.source, req.std);
            reply(
                { ...res, id: req.id },
                res.type === 'compile' && res.artifact ? [res.artifact.buffer] : []
            );
        } catch (error) {
            reply({
                type: 'error',
                id: 'id' in req ? req.id : 0,
                message: error instanceof Error ? error.message : String(error),
            });
        }
    }
);
