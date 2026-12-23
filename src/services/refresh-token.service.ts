import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { prisma } from '../config/database';
import { env } from '../config/env';

const HORA = 60 * 60 * 1000;

// Dois pedidos de refresh quase juntos (duas abas) apresentam o mesmo token.
// Dentro dessa janela, o segundo só leva 401; fora dela, é tratado como roubo.
const JANELA_CORRIDA_MS = 30 * 1000;

const userSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  active: true,
} as const;

export class RefreshTokenService {
  /**
   * Gera um novo refresh token (string aleatória) e o hash para salvar no banco.
   * Nunca salvamos o token em texto puro — só o hash (segurança).
   */
  private generateToken(): { token: string; hash: string } {
    const token = randomBytes(48).toString('hex'); // 96 caracteres
    const hash = this.hashToken(token);
    return { token, hash };
  }

  /**
   * Cria um hash SHA-256 do token.
   * Por que hash e não bcrypt? Porque o refresh token é muito longo e aleatório
   * (não precisa de salt bcrypt), e queremos buscar por ele rápido no banco.
   */
  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  /** Validade de um token: SESSION_IDLE_HOURS, sem passar do limite da sessão. */
  private proximoVencimento(familyExpiresAt: Date): Date {
    const idle = new Date(Date.now() + env.SESSION_IDLE_HOURS * HORA);
    return idle < familyExpiresAt ? idle : familyExpiresAt;
  }

  /**
   * Abre uma sessão nova (login). Retorna o token em texto puro (vai para o
   * cookie) e o id da sessão (vai no access token como `sid`).
   */
  async create(data: { userId: string; userAgent?: string; ipAddress?: string }) {
    const familyId = randomUUID();
    const familyExpiresAt = new Date(Date.now() + env.SESSION_MAX_DAYS * 24 * HORA);
    const { token, hash } = this.generateToken();
    const expiresAt = this.proximoVencimento(familyExpiresAt);

    await prisma.refreshToken.create({
      data: {
        token: hash,
        userId: data.userId,
        familyId,
        familyExpiresAt,
        expiresAt,
        userAgent: data.userAgent || null,
        ipAddress: data.ipAddress || null,
      },
    });

    return { token, expiresAt, familyId };
  }

  /**
   * Rotação: troca o token atual por um novo da mesma sessão.
   * Retorna null se o token for inválido, expirado, revogado ou o usuário
   * estiver inativo. Se um token JÁ ROTACIONADO aparecer de novo (fora da
   * janela de corrida), alguém copiou o cookie: a sessão inteira cai.
   */
  async rotate(oldToken: string, userAgent?: string, ipAddress?: string) {
    const hash = this.hashToken(oldToken);
    const agora = new Date();

    const record = await prisma.refreshToken.findUnique({
      where: { token: hash },
      include: { user: { select: userSelect } },
    });
    if (!record) return null;

    if (record.revokedAt) {
      if (agora.getTime() - record.revokedAt.getTime() > JANELA_CORRIDA_MS) {
        await this.revokeFamily(record.familyId);
      }
      return null;
    }
    if (record.expiresAt < agora || !record.user.active) return null;

    // Revoga o antigo de forma atômica: se outro pedido levou antes, desiste.
    const { count } = await prisma.refreshToken.updateMany({
      where: { id: record.id, revokedAt: null },
      data: { revokedAt: agora },
    });
    if (count === 0) return null;

    // Tokens de antes desta versão não têm limite próprio: ganham o de agora
    // (SESSION_MAX_DAYS a partir desta renovação, sem passar do vencimento antigo).
    const familyExpiresAt =
      record.familyExpiresAt ??
      new Date(Math.min(record.expiresAt.getTime(), agora.getTime() + env.SESSION_MAX_DAYS * 24 * HORA));
    const { token, hash: novoHash } = this.generateToken();
    const expiresAt = this.proximoVencimento(familyExpiresAt);

    await prisma.refreshToken.create({
      data: {
        token: novoHash,
        userId: record.userId,
        familyId: record.familyId,
        familyExpiresAt,
        expiresAt,
        userAgent: userAgent || null,
        ipAddress: ipAddress || null,
      },
    });

    return { token, expiresAt, familyId: record.familyId, user: record.user };
  }

  /**
   * A sessão está viva? (algum token ativo e não vencido, usuário ativo)
   * Chamado a cada requisição autenticada; devolve o perfil ATUAL do usuário.
   */
  async sessaoAtiva(familyId: string) {
    const record = await prisma.refreshToken.findFirst({
      where: {
        familyId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { active: true },
      },
      select: { user: { select: { role: true } } },
    });
    return record?.user ?? null;
  }

  /** Logout: derruba a sessão do token informado (todas as rotações dela). */
  async revoke(token: string) {
    const record = await prisma.refreshToken.findUnique({
      where: { token: this.hashToken(token) },
      select: { familyId: true },
    });
    if (record) await this.revokeFamily(record.familyId);
  }

  async revokeFamily(familyId: string) {
    await prisma.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /**
   * Revoga TODOS os refresh tokens de um usuário.
   * Útil para "logout de todos os dispositivos" ou ao trocar a senha.
   */
  async revokeAllForUser(userId: string) {
    await prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /**
   * Limpeza: apaga tokens expirados há mais de 7 dias.
   * Pode ser chamado periodicamente (ex: cron job).
   */
  async cleanupExpired() {
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

    const result = await prisma.refreshToken.deleteMany({
      where: {
        OR: [
          { expiresAt: { lt: sevenDaysAgo } },
          { revokedAt: { lt: sevenDaysAgo } },
        ],
      },
    });

    return result.count;
  }
}

export const refreshTokenService = new RefreshTokenService();
