import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, type JwtSignOptions } from '@nestjs/jwt';
import bcrypt from 'bcrypt';
import { createHash } from 'node:crypto';
import type { AuthenticatedUser, JwtPayload } from '../../common/types/auth.types.js';
import { MailService } from '../../mail/mail.service.js';
import type { UserRecord } from '../../users/user.entity.js';
import { UsersService } from '../../users/users.service.js';
import type { LoginDto } from './dto/login.dto.js';
import type { RefreshDto } from './dto/refresh.dto.js';
import type { RegisterDto } from './dto/register.dto.js';
import { resolveAccessSecret } from './strategies/jwt.strategy.js';

export interface AuthTokensResponse {
  accessToken: string;
  refreshToken: string;
}

export interface LoginResponse extends AuthTokensResponse {
  user: AuthenticatedUser;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly accessSecret: string;
  private readonly refreshSecret: string;
  private readonly accessExpiresIn: JwtSignOptions['expiresIn'];
  private readonly refreshExpiresIn: JwtSignOptions['expiresIn'];

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly mailService: MailService,
  ) {
    this.accessSecret = resolveAccessSecret(this.configService);
    this.refreshSecret = this.configService.getOrThrow<string>('JWT_REFRESH_SECRET');
    this.accessExpiresIn = (this.configService.get<string>('JWT_EXPIRES_IN') ??
      '15m') as JwtSignOptions['expiresIn'];
    this.refreshExpiresIn = (this.configService.get<string>('JWT_REFRESH_EXPIRES_IN') ??
      '7d') as JwtSignOptions['expiresIn'];
  }

  async register(dto: RegisterDto): Promise<AuthenticatedUser> {
    const user = await this.usersService.createPatient({
      name: dto.name,
      email: dto.email,
      password: dto.password,
    });

    try {
      await this.mailService.sendWelcomeEmail(user.email, user.name);
    } catch (error: unknown) {
      const details = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Welcome email failed for ${user.email}: ${details}`);
    }

    return this.usersService.toSafeUser(user);
  }

  async login(dto: LoginDto): Promise<LoginResponse> {
    const user = this.usersService.findByEmail(dto.email);
    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const passwordMatches = await bcrypt.compare(dto.password, user.passwordHash);
    if (!passwordMatches) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const tokens = await this.issueAndStoreTokens(user);
    return {
      ...tokens,
      user: this.usersService.toSafeUser(user),
    };
  }

  async refresh(dto: RefreshDto): Promise<AuthTokensResponse> {
    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(dto.refreshToken, {
        secret: this.refreshSecret,
      });
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }

    if (payload.tokenType !== 'refresh') {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const user = this.usersService.findById(payload.sub);
    if (!user || !user.refreshHash) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const tokenMatches = await bcrypt.compare(
      this.digestToken(dto.refreshToken),
      user.refreshHash,
    );
    if (!tokenMatches) {
      this.usersService.setRefreshHash(user.id, null);
      throw new UnauthorizedException('Invalid refresh token');
    }

    return this.issueAndStoreTokens(user);
  }

  logout(userId: string): { message: string } {
    this.usersService.setRefreshHash(userId, null);
    return { message: 'Logged out successfully' };
  }

  me(userId: string): AuthenticatedUser {
    return this.usersService.getSafeProfile(userId);
  }

  private async issueAndStoreTokens(user: UserRecord): Promise<AuthTokensResponse> {
    const accessPayload: JwtPayload = {
      sub: user.id,
      email: user.email,
      roles: [...user.roles],
      tokenType: 'access',
    };

    const refreshPayload: JwtPayload = {
      sub: user.id,
      email: user.email,
      roles: [...user.roles],
      tokenType: 'refresh',
    };

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(accessPayload, {
        secret: this.accessSecret,
        expiresIn: this.accessExpiresIn,
      }),
      this.jwtService.signAsync(refreshPayload, {
        secret: this.refreshSecret,
        expiresIn: this.refreshExpiresIn,
      }),
    ]);

    const refreshHash = await bcrypt.hash(
      this.digestToken(refreshToken),
      this.usersService.getBcryptRounds(),
    );
    this.usersService.setRefreshHash(user.id, refreshHash);

    return { accessToken, refreshToken };
  }

  private digestToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
