import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import type { AuthResponse, PublicUser } from '@krikbuzz/shared';
import { isUniqueViolation } from '../../infra/prisma/prisma-errors.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import type { LoginDto, SignupDto } from './auth.schemas.js';
import { PasswordHasher } from './password-hasher.js';
import { TokenService } from './token.service.js';

interface UserRow {
  id: string;
  email: string;
  name: string;
  role: 'fan' | 'admin';
}

const INVALID_CREDENTIALS = { error: 'invalid_credentials', message: 'Email or password is incorrect.' };

@Injectable()
export class AuthService {
  /** Compared against when the email doesn't exist, so "no such user" takes as long as "wrong password". */
  private dummyHash: Promise<string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly hasher: PasswordHasher,
    private readonly tokens: TokenService,
  ) {
    this.dummyHash = hasher.hash('timing-equalizer-not-a-real-password');
  }

  /** Always creates a fan: the role is never taken from the request. */
  async signup(dto: SignupDto): Promise<AuthResponse> {
    const passwordHash = await this.hasher.hash(dto.password);
    try {
      const user = await this.prisma.user.create({
        data: { email: dto.email, name: dto.name, passwordHash, role: 'fan' },
      });
      return this.issue(user);
    } catch (e) {
      if (isUniqueViolation(e)) {
        throw new ConflictException({
          error: 'email_taken',
          message: 'An account with this email already exists.',
        });
      }
      throw e;
    }
  }

  async login(dto: LoginDto): Promise<AuthResponse> {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    const ok = await this.hasher.verify(dto.password, user?.passwordHash ?? (await this.dummyHash));
    if (!user || !ok) throw new UnauthorizedException(INVALID_CREDENTIALS);
    return this.issue(user);
  }

  async me(userId: string): Promise<PublicUser> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException({ error: 'unauthorized', message: 'User no longer exists.' });
    return toPublic(user);
  }

  private async issue(user: UserRow): Promise<AuthResponse> {
    return { token: await this.tokens.sign(user), user: toPublic(user) };
  }
}

function toPublic(u: UserRow): PublicUser {
  return { id: u.id, email: u.email, name: u.name, role: u.role };
}
