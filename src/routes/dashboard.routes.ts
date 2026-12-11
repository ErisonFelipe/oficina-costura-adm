import type { FastifyInstance } from 'fastify';
import { dashboardController } from '../controllers/dashboard.controller';
import { authorize } from '../middlewares/auth.middleware';

export async function dashboardRoutes(app: FastifyInstance) {
  // Dados financeiros: só ADMIN e MANAGER (VIEWER não vê faturamento)
  app.addHook('preHandler', authorize('ADMIN', 'MANAGER'));

  app.get('/', {
    schema: {
      tags: ['Dashboard'],
      summary: 'Indicadores do dashboard (romaneios, faturamento, clientes)',
      security: [{ bearerAuth: [] }],
      querystring: {
        type: 'object',
        properties: { meses: { type: 'integer', minimum: 1, maximum: 24, default: 12 } },
      },
    },
    handler: dashboardController.resumo.bind(dashboardController),
  });
}
