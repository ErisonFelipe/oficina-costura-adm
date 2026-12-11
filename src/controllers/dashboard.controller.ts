import type { FastifyRequest, FastifyReply } from 'fastify';
import { dashboardService } from '../services/dashboard.service';
import { dashboardQuerySchema } from '../schemas/dashboard.schema';

export class DashboardController {
  /**
   * GET /api/admin/dashboard?meses=12
   */
  async resumo(req: FastifyRequest, reply: FastifyReply) {
    const parsed = dashboardQuerySchema.safeParse(req.query);

    if (!parsed.success) {
      return reply.status(400).send({
        error: 'Parâmetros inválidos',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    try {
      const data = await dashboardService.resumo(parsed.data);
      return reply.send({ data });
    } catch (err) {
      req.log.error(err);
      return reply.status(500).send({ error: 'Erro ao carregar o dashboard' });
    }
  }
}

export const dashboardController = new DashboardController();
