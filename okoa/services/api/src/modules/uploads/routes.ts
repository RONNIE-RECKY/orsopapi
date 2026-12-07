import path from 'node:path';
import { MAX_UPLOAD_BYTES } from '@okoa/shared';
import type { FastifyInstance } from 'fastify';
import { AppError, forbidden, notFound } from '../../lib/errors';
import { LocalStorage } from '../../lib/storage';

const CONTENT_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.heic': 'image/heic',
  '.pdf': 'application/pdf',
};

type SignedQuery = { Querystring: { key?: string; expires?: string; sig?: string } };

/**
 * Stand-in for S3 presigned URLs when running locally. Never registered when
 * the S3 driver is active.
 */
export default async function localUploadRoutes(app: FastifyInstance) {
  const storage = app.ctx.storage;
  if (!(storage instanceof LocalStorage)) return;

  app.addContentTypeParser(
    ['image/jpeg', 'image/png', 'image/heic', 'application/pdf', 'application/octet-stream'],
    { parseAs: 'buffer', bodyLimit: MAX_UPLOAD_BYTES },
    (_req, body, done) => done(null, body),
  );

  const check = (op: 'put' | 'get', q: SignedQuery['Querystring']) => {
    if (!q.key || !q.expires || !q.sig || !storage.verify(op, q.key, Number(q.expires), q.sig)) {
      throw forbidden('This link is invalid or has expired');
    }
    return q.key;
  };

  app.put<SignedQuery>('/', async (req, reply) => {
    const key = check('put', req.query);
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      throw new AppError(400, 'empty_upload', 'The uploaded file is empty');
    }
    await storage.write(key, req.body);
    return reply.code(200).send({ ok: true });
  });

  app.get<SignedQuery>('/', async (req, reply) => {
    const key = check('get', req.query);
    if (!(await storage.exists(key))) throw notFound('File');
    const type = CONTENT_TYPES[path.extname(key).toLowerCase()] ?? 'application/octet-stream';
    return reply
      .header('Content-Type', type)
      .header('Cache-Control', 'private, max-age=300')
      .send(await storage.read(key));
  });
}
