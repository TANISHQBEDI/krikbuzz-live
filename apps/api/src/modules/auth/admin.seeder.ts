import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { AppConfig } from '../../config/app-config.js';
import { isUniqueViolation } from '../../infra/prisma/prisma-errors.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { PasswordHasher } from './password-hasher.js';

/**
 * Makes sure the admin from ADMIN_EMAIL / ADMIN_PASSWORD exists, on every API boot.
 * The env is the source of truth: the password and role are re-applied each time.
 * Admins can only come from here; signup always creates fans.
 */
@Injectable()
export class AdminSeeder implements OnApplicationBootstrap {
  private readonly log = new Logger(AdminSeeder.name);

  constructor(
    private readonly config: AppConfig,
    private readonly prisma: PrismaService,
    private readonly hasher: PasswordHasher,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const admin = this.config.admin;
    if (!admin) {
      this.log.warn('ADMIN_EMAIL/ADMIN_PASSWORD not set: no admin account');
      return;
    }
    const passwordHash = await this.hasher.hash(admin.password);
    try {
      await this.prisma.user.upsert({
        where: { email: admin.email },
        create: { email: admin.email, name: admin.name, passwordHash, role: 'admin' },
        update: { passwordHash, role: 'admin' },
      });
      this.log.log(`Admin account ready: ${admin.email}`);
    } catch (e) {
      // Two API instances booting at once can race on the insert; the other one created it.
      if (!isUniqueViolation(e)) throw e;
    }
  }
}
