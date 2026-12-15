import { timingSafeEqual } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { env } from '../config/env';

const ORIGIN_HEADER = 'x-origin-verify';

function vemDoCloudFront(req: FastifyRequest): boolean {
  const segredo = env.CLOUDFRONT_ORIGIN_SECRET;
  const recebido = req.headers[ORIGIN_HEADER];
  if (!segredo || typeof recebido !== 'string') return false;

  const a = Buffer.from(recebido);
  const b = Buffer.from(segredo);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * IP real de quem fez a requisição.
 *
 * Atrás do CloudFront, req.ip é o IP da borda (compartilhado por todo mundo
 * daquela região). O CloudFront acrescenta o IP do visitante no FINAL do
 * X-Forwarded-For, então só confiamos nesse valor quando a requisição traz o
 * header secreto que o CloudFront injeta na origem. Quem bate direto no EC2
 * não tem o segredo e continua sendo identificado pelo IP do socket, então
 * forjar X-Forwarded-For não adianta.
 *
 * Sem CLOUDFRONT_ORIGIN_SECRET configurado, o comportamento é o de antes (req.ip).
 */
export function clientIp(req: FastifyRequest): string {
  if (!vemDoCloudFront(req)) return req.ip;

  const xff = req.headers['x-forwarded-for'];
  const lista = (Array.isArray(xff) ? xff.join(',') : xff ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return lista.at(-1) ?? req.ip;
}
