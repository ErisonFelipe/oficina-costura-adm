import type { FastifyInstance } from 'fastify';
import { quoteController } from '../controllers/quote.controller';
import { authenticate, requireRoles } from '../middlewares/auth.middleware';

export async function quoteRoutes(app: FastifyInstance) {
  // Todas as rotas exigem autenticação
  app.addHook('preHandler', authenticate);
  app.addHook('preHandler', requireRoles);

  app.get('/', {
    schema: { tags: ['Orçamentos (Admin)'], summary: 'Listar orçamentos' },
    handler: quoteController.list.bind(quoteController),
  });

  app.get('/stats', {
    schema: { tags: ['Orçamentos (Admin)'], summary: 'Estatísticas' },
    handler: quoteController.stats.bind(quoteController),
  });

  app.get('/:id', {
    schema: { tags: ['Orçamentos (Admin)'], summary: 'Buscar orçamento' },
    handler: quoteController.show.bind(quoteController),
  });

  app.patch('/:id/status', {
    config: { roles: ['ADMIN', 'MANAGER'] },
    schema: { tags: ['Orçamentos (Admin)'], summary: 'Atualizar status' },
    handler: quoteController.updateStatus.bind(quoteController),
  });

  app.delete('/:id', {
    config: { roles: ['ADMIN'] },
    schema: { tags: ['Orçamentos (Admin)'], summary: 'Deletar orçamento' },
    handler: quoteController.delete.bind(quoteController),
  });
}
