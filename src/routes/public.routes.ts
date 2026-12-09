import type { FastifyInstance } from 'fastify';
import { romaneioService } from '../services/romaneio.service';
import { renderRomaneioHTML } from '../templates/romaneio.template';
import { htmlToPDF } from '../utils/pdfGenerator';
import { verificarTokenPdf } from '../utils/pdfLink';

/** Página simples para link inválido/expirado (o cliente abre no celular). */
function paginaAviso(titulo: string, texto: string) {
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${titulo}</title>
<style>body{font-family:system-ui,sans-serif;background:#f8f5f0;color:#3a2e28;display:flex;
min-height:100vh;align-items:center;justify-content:center;margin:0;padding:24px;text-align:center}
div{max-width:360px}h1{font-size:20px}p{color:#6b5b52;line-height:1.5}</style></head>
<body><div><h1>${titulo}</h1><p>${texto}</p></div></body></html>`;
}

/**
 * Rotas PÚBLICAS (sem login). Plugin separado: o hook de autenticação
 * das rotas de admin não se aplica aqui, e nada além disto fica aberto.
 */
export async function publicRoutes(app: FastifyInstance) {
  // GET /api/public/romaneios/:token/pdf
  app.get<{ Params: { token: string } }>('/romaneios/:token/pdf', {
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    schema: { tags: ['Público'], summary: 'PDF do romaneio por link assinado' },
    handler: async (req, reply) => {
      const v = verificarTokenPdf(req.params.token);

      // 410 (e não 403/404): o CloudFront do painel pode trocar 403/404 pela SPA
      if (!v.ok) {
        const [titulo, texto] =
          v.motivo === 'expirado'
            ? ['Link expirado', 'Este link do romaneio expirou. Peça um novo link para a oficina.']
            : ['Link inválido', 'Este link não é válido. Confira se ele foi copiado inteiro.'];
        return reply.status(410).type('text/html; charset=utf-8').send(paginaAviso(titulo, texto));
      }

      const romaneio = await romaneioService.findById(v.romaneioId);
      if (!romaneio) {
        return reply
          .status(410)
          .type('text/html; charset=utf-8')
          .send(paginaAviso('Romaneio não encontrado', 'Este romaneio não está mais disponível.'));
      }

      try {
        const pdf = await htmlToPDF(await renderRomaneioHTML(romaneio));
        return reply
          .header('Content-Type', 'application/pdf')
          .header('Content-Disposition', `inline; filename="romaneio-${romaneio.numero}.pdf"`)
          .header('Cache-Control', 'private, no-store')
          .header('X-Robots-Tag', 'noindex')
          .send(pdf);
      } catch (err) {
        req.log.error(err);
        return reply
          .status(500)
          .type('text/html; charset=utf-8')
          .send(paginaAviso('Erro ao gerar o PDF', 'Tente novamente em alguns instantes.'));
      }
    },
  });
}
