import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import type { AuthResponse, PublicUser } from '@krikbuzz/shared';
import { Auth, CurrentUser } from './auth.decorators.js';
import { type LoginDto, LoginSchema, type SignupDto, SignupSchema } from './auth.schemas.js';
import { AuthService } from './auth.service.js';
import type { AuthUser } from './auth.types.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /** 201 { token, user } — 400 invalid body, 409 email taken. */
  @Post('signup')
  signup(@Body({ schema: SignupSchema }) dto: SignupDto): Promise<AuthResponse> {
    return this.auth.signup(dto);
  }

  /** 200 { token, user } — 401 wrong email or password (same message for both). */
  @Post('login')
  @HttpCode(200)
  login(@Body({ schema: LoginSchema }) dto: LoginDto): Promise<AuthResponse> {
    return this.auth.login(dto);
  }

  /** The signed-in user (lets the web app restore a session from a stored token). */
  @Get('me')
  @Auth()
  me(@CurrentUser() user: AuthUser): Promise<PublicUser> {
    return this.auth.me(user.id);
  }
}
