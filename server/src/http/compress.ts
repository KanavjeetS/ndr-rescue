// Smaller answers. The screens are packed once, when they are built (vite.config.ts). What we answer from the database is packed here.
import { promisify } from 'node:util';
import { brotliCompress, constants } from 'node:zlib';
import type { FastifyInstance } from 'fastify';

const pack = promisify(brotliCompress);
/** Below this, packing saves less than one network packet. The answers of the test hooks stay under it. */
const WORTH_IT = 1400;

export function compressAnswers(app: FastifyInstance): void {
  app.addHook('onSend', async (req, reply, payload) => {
    if (typeof payload !== 'string' || payload.length < WORTH_IT || reply.hasHeader('content-encoding')) return payload;
    if (!/\bbr\b/.test(String(req.headers['accept-encoding'] ?? ''))) return payload;
    reply.header('content-encoding', 'br').header('vary', 'accept-encoding').removeHeader('content-length');
    // 4 of 11: a list of 100 shipments in about a millisecond. The higher steps take far longer and save little.
    return pack(payload, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } });
  });
}
