import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env';

/**
 * Links públicos do PDF do romaneio (para mandar ao cliente pelo WhatsApp).
 *
 * Token = "<id>.<expira_em_segundos>.<assinatura>"
 * A assinatura é um HMAC-SHA256 com uma chave derivada do JWT_SECRET:
 * sem a chave ninguém consegue gerar link para outro romaneio nem
 * esticar a validade. Trocar o JWT_SECRET invalida todos os links.
 *
 * O token vai no caminho da URL (não em query string) para passar
 * pelo CloudFront sem depender da política de cache.
 */

export const PDF_LINK_DIAS = 30;

const chave = createHmac('sha256', env.JWT_SECRET).update('romaneio-pdf-link:v1').digest();

function assinar(payload: string): string {
  return createHmac('sha256', chave).update(payload).digest('base64url');
}

export function criarTokenPdf(romaneioId: string, dias = PDF_LINK_DIAS) {
  const expiraEm = Math.floor(Date.now() / 1000) + dias * 24 * 60 * 60;
  const payload = `${romaneioId}.${expiraEm}`;
  return {
    token: `${payload}.${assinar(payload)}`,
    expiresAt: new Date(expiraEm * 1000).toISOString(),
  };
}

export type VerificacaoPdf =
  | { ok: true; romaneioId: string }
  | { ok: false; motivo: 'invalido' | 'expirado' };

export function verificarTokenPdf(token: string): VerificacaoPdf {
  const partes = token.split('.');
  if (partes.length !== 3) return { ok: false, motivo: 'invalido' };

  const [romaneioId, expStr, assinatura] = partes;
  if (!/^[a-z0-9]{10,40}$/i.test(romaneioId) || !/^\d{9,11}$/.test(expStr)) {
    return { ok: false, motivo: 'invalido' };
  }

  const esperado = Buffer.from(assinar(`${romaneioId}.${expStr}`));
  const recebido = Buffer.from(assinatura);
  if (esperado.length !== recebido.length || !timingSafeEqual(esperado, recebido)) {
    return { ok: false, motivo: 'invalido' };
  }

  if (Number(expStr) * 1000 < Date.now()) return { ok: false, motivo: 'expirado' };

  return { ok: true, romaneioId };
}
