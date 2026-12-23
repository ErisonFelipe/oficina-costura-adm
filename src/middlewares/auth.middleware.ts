import type { FastifyRequest, FastifyReply } from 'fastify';
import { refreshTokenService } from '../services/refresh-token.service';

function naoAutenticado(reply: FastifyReply) {
  return reply.status(401).send({
    error: 'Não autenticado',
    message: 'Token inválido ou expirado',
  });
}

/**
 * Valida o JWT E a sessão dele no banco: logout, troca de senha, usuário
 * desativado ou removido derrubam o acesso na hora, sem esperar o JWT vencer.
 * O perfil (role) usado nas permissões é o atual do banco, não o do token.
 */
export async function authenticate(req: FastifyRequest, reply: FastifyReply) {
  try {
    await req.jwtVerify();
  } catch {
    return naoAutenticado(reply);
  }

  // Token emitido antes das sessões revogáveis: o painel renova e ganha um sid
  if (!req.user.sid) return naoAutenticado(reply);

  const sessao = await refreshTokenService.sessaoAtiva(req.user.sid);
  if (!sessao) return naoAutenticado(reply);

  req.user.role = sessao.role;
}

export function authorize(...roles: string[]) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    await authenticate(req, reply);
    if (reply.sent) return;

    if (roles.length > 0 && !roles.includes(req.user.role)) {
      return reply.status(403).send({
        error: 'Acesso negado',
        message: 'Você não tem permissão para acessar este recurso',
      });
    }
  };
}

/**
 * Hook de plugin (registrar DEPOIS do authenticate): bloqueia a rota se o
 * perfil não estiver em `config.roles`. Rota sem `roles` = qualquer logado.
 */
export async function requireRoles(req: FastifyRequest, reply: FastifyReply) {
  if (reply.sent) return;
  const roles = req.routeOptions.config?.roles;
  if (roles && roles.length > 0 && !roles.includes(req.user?.role)) {
    return reply.status(403).send({
      error: 'Acesso negado',
      message: 'Você não tem permissão para acessar este recurso',
    });
  }
}
