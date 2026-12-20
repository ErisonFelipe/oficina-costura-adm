import type { FastifyInstance } from 'fastify';
import { romaneioController } from '../controllers/romaneio.controller';
import { authenticate, requireRoles } from '../middlewares/auth.middleware';

export async function romaneioRoutes(app: FastifyInstance) {
  // Todas as rotas exigem autenticação (JWT)
  app.addHook('preHandler', authenticate);
  app.addHook('preHandler', requireRoles);

  // Listar com filtros e paginação
  app.get('/', {
    schema: {
      tags: ['Romaneios'],
      summary: 'Listar romaneios',
      security: [{ bearerAuth: [] }],
    },
    handler: romaneioController.list.bind(romaneioController),
  });

    // Gerar PDF (precisa vir antes de /:id)
  app.get('/:id/pdf', {
    config: { roles: ['ADMIN', 'MANAGER'] },
    schema: {
      tags: ['Romaneios'],
      summary: 'Gerar PDF do romaneio',
      security: [{ bearerAuth: [] }],
    },
    handler: romaneioController.generatePDF.bind(romaneioController),
  });

  // Link público e temporário do PDF (para enviar ao cliente)
  app.post('/:id/link', {
    config: { roles: ['ADMIN', 'MANAGER'] },
    schema: {
      tags: ['Romaneios'],
      summary: 'Gerar link público (assinado, 30 dias) do PDF',
      security: [{ bearerAuth: [] }],
    },
    handler: romaneioController.createPdfLink.bind(romaneioController),
  });

  // Contas a receber (financeiro: só ADMIN/MANAGER; antes de /:id)
  app.get('/recebiveis', {
    config: { roles: ['ADMIN'] },
    schema: {
      tags: ['Romaneios'],
      summary: 'Contas a receber agrupadas por cliente',
      security: [{ bearerAuth: [] }],
    },
    handler: romaneioController.recebiveis.bind(romaneioController),
  });

  // Estatísticas (PRECISA vir antes de /:id)
  app.get('/stats', {
    schema: {
      tags: ['Romaneios'],
      summary: 'Estatísticas dos romaneios',
      security: [{ bearerAuth: [] }],
    },
    handler: romaneioController.stats.bind(romaneioController),
  });

  // Buscar por ID
  app.get('/:id', {
    schema: {
      tags: ['Romaneios'],
      summary: 'Buscar romaneio por ID',
      security: [{ bearerAuth: [] }],
    },
    handler: romaneioController.show.bind(romaneioController),
  });

  // Criar novo romaneio
  app.post('/', {
    config: { roles: ['ADMIN', 'MANAGER'] },
    schema: {
      tags: ['Romaneios'],
      summary: 'Criar romaneio',
      security: [{ bearerAuth: [] }],
    },
    handler: romaneioController.create.bind(romaneioController),
  });

  // Atualizar romaneio
  app.patch('/:id', {
    config: { roles: ['ADMIN', 'MANAGER'] },
    schema: {
      tags: ['Romaneios'],
      summary: 'Atualizar romaneio',
      security: [{ bearerAuth: [] }],
    },
    handler: romaneioController.update.bind(romaneioController),
  });

  // Mudar status de produção
  app.patch('/:id/status', {
    schema: {
      tags: ['Romaneios'],
      summary: 'Mudar status de produção do romaneio',
      security: [{ bearerAuth: [] }],
    },
    handler: romaneioController.updateStatus.bind(romaneioController),
  });

  // Registrar pagamento (financeiro: só ADMIN/MANAGER)
  app.patch<{ Params: { id: string } }>('/:id/pagamento', {
    config: { roles: ['ADMIN'] },
    schema: {
      tags: ['Romaneios'],
      summary: 'Registrar pagamento do romaneio',
      security: [{ bearerAuth: [] }],
    },
    handler: romaneioController.updatePagamento.bind(romaneioController),
  });

  // Deletar romaneio
  app.delete('/:id', {
    config: { roles: ['ADMIN'] },
    schema: {
      tags: ['Romaneios'],
      summary: 'Deletar romaneio',
      security: [{ bearerAuth: [] }],
    },
    handler: romaneioController.delete.bind(romaneioController),
  });
}
