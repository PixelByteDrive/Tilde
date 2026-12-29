import { Rejected } from '@tilde/core';
import { addUpload } from '@tilde/db';
import { MAX_FILE_BYTES, safeContentType, safeFilename } from '@tilde/shared/files';
import { strings } from '@tilde/shared/strings';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { type Deps, uploaderOf, WRITERS } from './http';

const about = z.object({ filename: z.string().max(1000).optional() });

/**
 * The body is the file itself, whatever its type, and goes to storage as it arrives, so that
 * large ones are never held in memory.
 */
export function uploadRoutes(app: FastifyInstance, { db, storage }: Deps) {
  void app.register(async (scope) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser('*', (_request, body, done) => done(null, body));

    scope.post(
      '/uploads',
      {
        config: { access: WRITERS },
        schema: { summary: 'The request body is the file', querystring: about },
      },
      async (request, reply) => {
        const said = request.headers['content-length'];
        const expected = said === undefined ? undefined : Number(said);
        const tooLarge = () => new Rejected(strings.files.tooLarge, 413);
        if (expected && expected > MAX_FILE_BYTES) throw tooLarge();

        let size = 0;
        async function* counted() {
          for await (const chunk of (request.body ?? []) as AsyncIterable<Buffer>) {
            size += chunk.length;
            // The rest is read and thrown away, because refusing while it is still arriving can
            // leave the connection stuck. Anything far past the limit is cut off.
            if (size > 2 * MAX_FILE_BYTES) break;
            if (size <= MAX_FILE_BYTES) yield chunk;
          }
          if (size > MAX_FILE_BYTES) throw tooLarge();
          // A connection that breaks off can look like the end of the file.
          if (expected !== undefined && size !== expected) {
            throw new Rejected(strings.files.interrupted, 400);
          }
        }
        const storageKey = await storage.putStream('attachments', counted());
        const { filename } = request.query as z.infer<typeof about>;
        const type = (request.headers['content-type'] ?? '').split(';')[0]!.trim();
        const file = {
          filename: safeFilename(filename),
          contentType: safeContentType(type),
          size,
          storageKey,
        };
        const upload = await addUpload(db, uploaderOf(request), file).catch(async (error) => {
          // Without its row, nothing would ever remove it.
          await storage.remove(storageKey);
          throw error;
        });
        return reply.code(201).send(upload);
      },
    );
  });
}
