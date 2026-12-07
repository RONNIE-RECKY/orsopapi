import { pushTokenSchema, updateMeSchema, vehicleInputSchema } from '@okoa/shared';
import { and, asc, desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { pushTokens, users, vehicles } from '../../db/schema';
import { notFound, parse } from '../../lib/errors';
import { toUserDTO, toVehicleDTO } from './mappers';

export default async function meRoutes(app: FastifyInstance) {
  const { db } = app.ctx;
  app.addHook('preHandler', app.requireUser);

  app.get('/', async (req) => {
    const user = await db.query.users.findFirst({ where: eq(users.id, req.user.sub) });
    if (!user) throw notFound('Account');
    return toUserDTO(user);
  });

  app.patch('/', async (req) => {
    const body = parse(updateMeSchema, req.body);
    const [user] = await db.update(users).set(body).where(eq(users.id, req.user.sub)).returning();
    if (!user) throw notFound('Account');
    return toUserDTO(user);
  });

  app.post('/push-token', async (req, reply) => {
    const body = parse(pushTokenSchema, req.body);
    await db
      .insert(pushTokens)
      .values({ userId: req.user.sub, token: body.token, platform: body.platform })
      .onConflictDoUpdate({ target: pushTokens.token, set: { userId: req.user.sub, platform: body.platform } });
    return reply.code(204).send();
  });

  app.get('/vehicles', async (req) => {
    const rows = await db
      .select()
      .from(vehicles)
      .where(eq(vehicles.userId, req.user.sub))
      .orderBy(desc(vehicles.isDefault), asc(vehicles.createdAt));
    return rows.map(toVehicleDTO);
  });

  app.post('/vehicles', async (req, reply) => {
    const body = parse(vehicleInputSchema, req.body);
    const userId = req.user.sub;
    const vehicle = await db.transaction(async (tx) => {
      const existing = await tx.select({ id: vehicles.id }).from(vehicles).where(eq(vehicles.userId, userId));
      const isDefault = body.isDefault ?? existing.length === 0;
      if (isDefault) await tx.update(vehicles).set({ isDefault: false }).where(eq(vehicles.userId, userId));
      const [row] = await tx
        .insert(vehicles)
        .values({ ...body, year: body.year ?? null, userId, isDefault })
        .returning();
      return row!;
    });
    return reply.code(201).send(toVehicleDTO(vehicle));
  });

  app.delete<{ Params: { id: string } }>('/vehicles/:id', async (req, reply) => {
    const deleted = await db
      .delete(vehicles)
      .where(and(eq(vehicles.id, req.params.id), eq(vehicles.userId, req.user.sub)))
      .returning({ id: vehicles.id });
    if (deleted.length === 0) throw notFound('Vehicle');
    return reply.code(204).send();
  });
}
