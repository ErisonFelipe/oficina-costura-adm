import type { UserRole } from '@prisma/client';

export interface JwtPayload {
  sub: string;       // user id
  email: string;
  role: UserRole;
  name: string;
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: JwtPayload;
    user: JwtPayload;
  }
}

// Perfis permitidos por rota: `config: { roles: [...] }` (checado em requireRoles)
declare module 'fastify' {
  interface FastifyContextConfig {
    roles?: UserRole[];
  }
}
