import Fastify from 'fastify';
import type { FastifyError } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import cookie from '@fastify/cookie';
import { env } from './config/env';
import { prisma } from './config/database';
import { authRoutes } from './routes/auth.routes';
import { quoteRoutes } from './routes/quote.routes';
import { userRoutes } from './routes/user.routes';
import { romaneioRoutes } from './routes/romaneio.routes';
import { clientRoutes } from './routes/client.routes';
import { dashboardRoutes } from './routes/dashboard.routes';
import { publicRoutes } from './routes/public.routes';
import { closeBrowser } from './utils/pdfGenerator';
import { clientIp } from './utils/clientIp';

async function bootstrap() {
  const app = Fastify({
    logger: {
      level: env.NODE_ENV === 'development' ? 'info' : 'warn',
      transport:
        env.NODE_ENV === 'development'
          ? {
              target: 'pino-pretty',
              options: {
                colorize: true,
                translateTime: 'HH:MM:ss',
                ignore: 'pid,hostname',
              },
            }
          : undefined,
    },
  });

  // Swagger só em desenvolvimento/teste, e só se pedido explicitamente.
  const swaggerLigado = env.ENABLE_SWAGGER && env.NODE_ENV !== 'production';

  // ===== PLUGINS =====
// ===== CABEÇALHOS DE SEGURANÇA =====
// API só devolve JSON, PDF e uma página de aviso com <style> inline:
// os padrões do helmet (CSP default-src 'self', style-src com 'unsafe-inline',
// nosniff, X-Frame-Options, HSTS, Referrer-Policy no-referrer) servem.
// CORP fica same-site porque o painel (CloudFront) e a API dividem o domínio.
await app.register(helmet, {
  crossOriginResourcePolicy: { policy: 'same-site' },
  // O Swagger UI (só em dev) usa script inline; em produção a CSP fica inteira.
  contentSecurityPolicy: swaggerLigado ? false : undefined,
});
await app.register(cors, {
  origin: [env.ADMIN_URL, 'http://localhost:5174'],
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
});
// ===== COOKIES =====
await app.register(cookie, {
  secret: env.COOKIE_SECRET,
  hook: 'onRequest',
});
await app.register(jwt, {
    secret: env.JWT_SECRET,
    sign: {
      expiresIn: env.JWT_EXPIRES_IN,
    },
  });

  await app.register(rateLimit,{
    global: false,
    max: 100,
    timeWindow: '1 minute',
    // Conta por visitante, não por borda do CloudFront (ver utils/clientIp.ts)
    keyGenerator: clientIp,
    // O plugin LANÇA o que este builder devolve: sem statusCode vira 500.
    // O painel lê `message` quando não há `error` (src/lib/api.ts).
    errorResponseBuilder: () => ({
      statusCode: 429,
      message: 'Muitas requisições. Tente novamente em breve',
    }),
  });

  // Aceitar body vazio em DELETE (evita 400 em requisições sem body)
app.addContentTypeParser(
  'application/json',
  { parseAs: 'string' },
  (req, body, done) => {
    if (!body || (typeof body === 'string' && body.trim() === '')) {
      return done(null, {});
    }
    try {
      const json = JSON.parse(body as string);
      done(null, json);
    } catch (err) {
      done(err as Error, undefined);
    }
  }
);

// ===== SWAGGER (só fora de produção e se habilitado) =====
if (env.ENABLE_SWAGGER && !swaggerLigado) {
  app.log.warn('ENABLE_SWAGGER ignorado: /docs não sobe com NODE_ENV=production');
}
if (swaggerLigado) {
  await app.register(swagger, {
    openapi: {
      info: {
        title: 'Linha & Ponto — API Admin',
        description: 'API administrativa da oficina de costura Linha & Ponto',
        version: '1.0.0',
      },
      servers: [
        {
          url: `http://localhost:${env.PORT}`,
          description: 'Desenvolvimento',
        },
      ],
      components: {
        securitySchemes: {
          bearerAuth: {
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'JWT',
          },
        },
      },
    },
  });

  await app.register(swaggerUi, {
    routePrefix: '/docs',
    uiConfig: {
      docExpansion: 'list',
      deepLinking: true,
    },
  });
}
  // ===== ROTAS =====
  await app.register(authRoutes, { prefix: '/api/auth' });
  await app.register(quoteRoutes, { prefix: '/api/admin/quotes' });
  await app.register(userRoutes, { prefix: '/api/admin/users' });
  await app.register(romaneioRoutes, { prefix: '/api/admin/romaneios' });
  await app.register(clientRoutes, { prefix: '/api/admin/clients' });
  await app.register(dashboardRoutes, { prefix: '/api/admin/dashboard' });
  await app.register(publicRoutes, { prefix: '/api/public' }); // sem login

  // ===== HEALTH CHECK =====
  app.get('/health', async () => ({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    service: 'oficina-costura-adm',
  }));

  // ===== ERROR HANDLER ====
app.setErrorHandler((error: FastifyError, request, reply) => {
  app.log.error(error);

  if (error.validation) {
    return reply.status(400).send({
      error: 'Erro de validação',
      details: error.validation,
    });
  }

  reply.status(error.statusCode || 500).send({
    error: error.message || 'Erro interno do servidor',
  });
});

  // ===== START =====
  try {
    await prisma.$connect();
    app.log.info('✅ Banco de dados conectado');

    await app.listen({ port: env.PORT, host: env.HOST });
    app.log.info(`🚀 Admin API rodando em http://localhost:${env.PORT}`);
    if (swaggerLigado) {
      app.log.info(`📚 Documentação: http://localhost:${env.PORT}/docs`);
    }
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }

  // ===== GRACEFUL SHUTDOWN =====
  const shutdown = async (signal: string) => {
    app.log.info(`\n${signal} recebido. Encerrando...`);
    await app.close();
    await prisma.$disconnect();
    await closeBrowser();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

bootstrap();
