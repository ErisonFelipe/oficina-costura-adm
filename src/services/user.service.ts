import { prisma } from '../config/database';
import { authService } from './auth.service';
import type { CreateUserInput, UpdateUserInput } from '../schemas/auth.schema';

export class UserService {
  async create(data: CreateUserInput) {
    const hash = await authService.hashPassword(data.password);

    return prisma.user.create({
      data: {
        name: data.name,
        email: data.email.toLowerCase(),
        password: hash,
        role: data.role,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        active: true,
        createdAt: true,
      },
    });
  }

  async findAll() {
    return prisma.user.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        active: true,
        lastLogin: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async update(id: string, data: UpdateUserInput) {
    const updateData: any = { ...data };

    if (data.password) {
      updateData.password = await authService.hashPassword(data.password);
    }

    if (data.email) {
      updateData.email = data.email.toLowerCase();
    }

    const select = {
      id: true,
      name: true,
      email: true,
      role: true,
      active: true,
      updatedAt: true,
    } as const;

    // Sem troca de senha: update simples, sessões continuam válidas.
    if (!data.password) {
      return prisma.user.update({ where: { id }, data: updateData, select });
    }

    // Troca de senha: atualiza e derruba todas as sessões (refresh tokens)
    // na mesma transação. Se a revogação falhar, a senha também não muda.
    // O access token também para de valer na hora (authenticate checa a sessão).
    return prisma.$transaction(async (tx) => {
      const user = await tx.user.update({ where: { id }, data: updateData, select });
      await tx.refreshToken.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return user;
    });
  }

  async delete(id: string) {
    return prisma.user.delete({ where: { id } });
  }
}

export const userService = new UserService();
