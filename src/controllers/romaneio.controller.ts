import type { FastifyRequest, FastifyReply } from 'fastify';
import { romaneioService } from '../services/romaneio.service';
import {
  createRomaneioSchema,
  updateRomaneioSchema,
  listRomaneiosQuerySchema,
  updateStatusSchema,
  updatePagamentoSchema,
} from '../schemas/romaneio.schema';
import { renderRomaneioHTML } from '../templates/romaneio.template';
import { htmlToPDF } from '../utils/pdfGenerator';
import { criarTokenPdf } from '../utils/pdfLink';
import { filtrarRomaneio, podeVerPagamento } from '../utils/romaneioAcesso';

export class RomaneioController {
  /**
   * POST /api/admin/romaneios
   */
  async create(req: FastifyRequest, reply: FastifyReply) {
    const parsed = createRomaneioSchema.safeParse(req.body);

    if (!parsed.success) {
      return reply.status(400).send({
        error: 'Dados inválidos',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    // Vencimento é dado de pagamento: só o ADMIN define
    if (!podeVerPagamento(req.user.role)) delete parsed.data.vencimento;

    try {
      const romaneio = await romaneioService.create(parsed.data);
      return reply.status(201).send({
        message: 'Romaneio criado com sucesso',
        data: filtrarRomaneio(romaneio, req.user.role),
      });
    } catch (err) {
      req.log.error(err);
      return reply.status(500).send({
        error: 'Erro ao criar romaneio',
      });
    }
  }

  /**
   * GET /api/admin/romaneios
   */
  async list(req: FastifyRequest, reply: FastifyReply) {
    const parsed = listRomaneiosQuerySchema.safeParse(req.query);

    if (!parsed.success) {
      return reply.status(400).send({
        error: 'Parâmetros inválidos',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    // Filtro por pagamento revela quem pagou: só para quem pode ver pagamento
    const filtros = podeVerPagamento(req.user.role)
      ? parsed.data
      : { ...parsed.data, pagamento: undefined, vencidos: false };

    try {
      const result = await romaneioService.findAll(filtros);
      return reply.send({
        ...result,
        data: result.data.map((r) => filtrarRomaneio(r, req.user.role)),
      });
    } catch (err) {
      req.log.error(err);
      return reply.status(500).send({
        error: 'Erro ao listar romaneios',
      });
    }
  }

  /**
   * GET /api/admin/romaneios/stats
   */
  async stats(_: FastifyRequest, reply: FastifyReply) {
    try {
      const stats = await romaneioService.stats();
      return reply.send({ data: stats });
    } catch (err) {
      reply.log.error(err);
      return reply.status(500).send({
        error: 'Erro ao buscar estatísticas',
      });
    }
  }

  /**
   * GET /api/admin/romaneios/:id
   */
  async show(
    req: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) {
    try {
      const romaneio = await romaneioService.findById(req.params.id);

      if (!romaneio) {
        return reply.status(404).send({ error: 'Romaneio não encontrado' });
      }

      return reply.send({ data: filtrarRomaneio(romaneio, req.user.role) });
    } catch (err) {
      req.log.error(err);
      return reply.status(500).send({
        error: 'Erro ao buscar romaneio',
      });
    }
  }

  /**
   * PATCH /api/admin/romaneios/:id
   */
  async update(
    req: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) {
    const parsed = updateRomaneioSchema.safeParse(req.body);

    if (!parsed.success) {
      return reply.status(400).send({
        error: 'Dados inválidos',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    if (!podeVerPagamento(req.user.role)) delete parsed.data.vencimento;

    try {
      const romaneio = await romaneioService.update(req.params.id, parsed.data);
      return reply.send({
        message: 'Romaneio atualizado com sucesso',
        data: filtrarRomaneio(romaneio, req.user.role),
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'Romaneio não encontrado') {
        return reply.status(404).send({ error: 'Romaneio não encontrado' });
      }
      req.log.error(err);
      return reply.status(500).send({
        error: 'Erro ao atualizar romaneio',
      });
    }
  }

  /**
   * PATCH /api/admin/romaneios/:id/status
   */
  async updateStatus(
    req: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) {
    const parsed = updateStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'Dados inválidos',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    try {
      const romaneio = await romaneioService.updateStatus(req.params.id, parsed.data);
      return reply.send({
        message: 'Status atualizado',
        data: filtrarRomaneio(romaneio, req.user.role),
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'Romaneio não encontrado') {
        return reply.status(404).send({ error: 'Romaneio não encontrado' });
      }
      req.log.error(err);
      return reply.status(500).send({ error: 'Erro ao atualizar status' });
    }
  }

  /**
   * PATCH /api/admin/romaneios/:id/pagamento
   */
  async updatePagamento(
    req: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) {
    const parsed = updatePagamentoSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'Dados inválidos',
        details: parsed.error.flatten().fieldErrors,
      });
    }

    try {
      const romaneio = await romaneioService.updatePagamento(req.params.id, parsed.data);
      return reply.send({ message: 'Pagamento atualizado', data: romaneio });
    } catch (err) {
      if (err instanceof Error && err.message === 'Romaneio não encontrado') {
        return reply.status(404).send({ error: 'Romaneio não encontrado' });
      }
      req.log.error(err);
      return reply.status(500).send({ error: 'Erro ao atualizar pagamento' });
    }
  }

  /**
   * GET /api/admin/romaneios/recebiveis
   */
  async recebiveis(req: FastifyRequest, reply: FastifyReply) {
    try {
      const data = await romaneioService.recebiveis();
      return reply.send({ data });
    } catch (err) {
      req.log.error(err);
      return reply.status(500).send({ error: 'Erro ao buscar contas a receber' });
    }
  }

  /**
   * DELETE /api/admin/romaneios/:id
   */
  async delete(
    req: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) {
    try {
      await romaneioService.delete(req.params.id);
      return reply.status(204).send();
    } catch (err) {
      if (err instanceof Error && err.message === 'Romaneio não encontrado') {
        return reply.status(404).send({ error: 'Romaneio não encontrado' });
      }
      req.log.error(err);
      return reply.status(500).send({
        error: 'Erro ao deletar romaneio',
      });
    }
  }
    /**
   * POST /api/admin/romaneios/:id/link
   * Gera um link público e temporário do PDF. Devolve só o caminho:
   * o painel completa com o próprio domínio (CloudFront ou localhost).
   */
  async createPdfLink(
    req: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) {
    try {
      const romaneio = await romaneioService.findById(req.params.id);
      if (!romaneio) {
        return reply.status(404).send({ error: 'Romaneio não encontrado' });
      }

      const { token, expiresAt } = criarTokenPdf(romaneio.id);
      return reply.send({
        data: { path: `/api/public/romaneios/${token}/pdf`, expiresAt },
      });
    } catch (err) {
      req.log.error(err);
      return reply.status(500).send({ error: 'Erro ao gerar link do PDF' });
    }
  }

  /**
   * GET /api/admin/romaneios/:id/pdf
   * Gera o PDF do romaneio e retorna como download.
   */
  async generatePDF(
    req: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) {
    try {
      // Busca o romaneio
      const romaneio = await romaneioService.findById(req.params.id);

      if (!romaneio) {
        return reply.status(404).send({ error: 'Romaneio não encontrado' });
      }

      // Gera o HTML
      const html = await renderRomaneioHTML(romaneio);

      // Gera o PDF
      const pdf = await htmlToPDF(html);

      // Retorna como download
      return reply
        .header('Content-Type', 'application/pdf')
        .header(
          'Content-Disposition',
          `inline; filename="romaneio-${romaneio.numero}.pdf"`
        )
        .send(pdf);
    } catch (err) {
      req.log.error(err);
      return reply.status(500).send({
        error: 'Erro ao gerar PDF do romaneio',
      });
    }
  }
}

export const romaneioController = new RomaneioController();
