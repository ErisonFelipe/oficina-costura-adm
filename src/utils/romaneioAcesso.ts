import type { UserRole } from '@prisma/client';

/**
 * O que cada perfil vê do romaneio:
 * - ADMIN:   tudo.
 * - MANAGER: cobrança do romaneio (precisa para criar, PDF e envio),
 *            mas nada de pagamento (quanto foi pago, quando, como).
 * - VIEWER:  nada de dinheiro (nem cobrança, nem pagamento).
 * Os campos somem da resposta; não é só a tela que esconde.
 */
const CAMPOS_PAGAMENTO = [
  'valorPago',
  'pagoEm',
  'formaPagamento',
  'pagamentoStatus',
  'vencimento',
] as const;

export function podeVerCobranca(role: UserRole | undefined) {
  return role === 'ADMIN' || role === 'MANAGER';
}

export function podeVerPagamento(role: UserRole | undefined) {
  return role === 'ADMIN';
}

export function filtrarRomaneio<T extends Record<string, any> | null>(
  romaneio: T,
  role: UserRole | undefined
): T {
  if (!romaneio || role === 'ADMIN') return romaneio;
  const copia: Record<string, any> = { ...romaneio };
  for (const campo of CAMPOS_PAGAMENTO) delete copia[campo];
  if (!podeVerCobranca(role)) delete copia.cobranca;
  return copia as T;
}
