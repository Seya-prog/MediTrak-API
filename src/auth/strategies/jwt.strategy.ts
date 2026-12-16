import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { AuthenticatedUser, JwtPayload } from '../../common/types/auth.types.js';
import { UsersService } from '../../users/users.service.js';

export function resolveAccessSecret(configService: ConfigService): string {
  const accessSecret = configService.get<string>('JWT_ACCESS_SECRET')?.trim();
  if (accessSecret) {
    return accessSecret;
  }
  return configService.getOrThrow<string>('JWT_SECRET');
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    configService: ConfigService,
    private readonly usersService: UsersService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: resolveAccessSecret(configService),
    });
  }

  validate(payload: JwtPayload): AuthenticatedUser {
    if (payload.tokenType !== 'access') {
      throw new UnauthorizedException('Invalid access token');
    }

    const user = this.usersService.findById(payload.sub);
    if (!user) {
      throw new UnauthorizedException('User session is no longer valid');
    }

    return this.usersService.toSafeUser(user);
  }
}
