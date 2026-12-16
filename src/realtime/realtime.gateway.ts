import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { resolveAccessSecret } from '../auth/strategies/jwt.strategy.js';
import type { AuthenticatedUser, JwtPayload } from '../common/types/auth.types.js';
import type { Appointment } from '../common/types/domain.types.js';
import { UsersService } from '../users/users.service.js';

export type AppointmentRealtimeEvent =
  | 'appointment.created'
  | 'appointment.updated'
  | 'appointment.cancelled'
  | 'appointment.reportUploaded';

interface AuthenticatedSocket extends Socket {
  data: {
    user?: AuthenticatedUser;
  };
}

@WebSocketGateway({
  namespace: '/notifications',
  cors: {
    origin: true,
    credentials: true,
  },
})
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(RealtimeGateway.name);
  private readonly accessSecret: string;

  @WebSocketServer()
  server?: Server;

  constructor(
    private readonly jwtService: JwtService,
    private readonly usersService: UsersService,
    configService: ConfigService,
  ) {
    this.accessSecret = resolveAccessSecret(configService);
  }

  async handleConnection(client: AuthenticatedSocket): Promise<void> {
    const token = this.extractToken(client);
    if (!token) {
      this.logger.warn(`Rejected unauthenticated WebSocket client ${client.id}`);
      client.emit('error', { message: 'Authentication token is required' });
      client.disconnect(true);
      return;
    }

    try {
      const payload = await this.jwtService.verifyAsync<JwtPayload>(token, {
        secret: this.accessSecret,
      });

      if (payload.tokenType !== 'access') {
        throw new Error('Invalid token type');
      }

      const userRecord = this.usersService.findById(payload.sub);
      if (!userRecord) {
        throw new Error('User not found');
      }

      const user = this.usersService.toSafeUser(userRecord);
      client.data.user = user;

      await client.join(`user:${user.id}`);
      if (user.roles.includes('staff')) {
        await client.join('role:staff');
      }

      this.logger.log(`WebSocket connected: ${client.id} (${user.email})`);
      client.emit('connected', { userId: user.id, roles: user.roles });
    } catch {
      this.logger.warn(`Rejected WebSocket client ${client.id}: invalid JWT`);
      client.emit('error', { message: 'Invalid or expired token' });
      client.disconnect(true);
    }
  }

  handleDisconnect(client: AuthenticatedSocket): void {
    const email = client.data.user?.email ?? 'anonymous';
    this.logger.log(`WebSocket disconnected: ${client.id} (${email})`);
  }

  @SubscribeMessage('ping')
  handlePing(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload?: { message?: string },
  ): { event: 'pong'; data: { userId?: string; echo?: string; timestamp: string } } {
    return {
      event: 'pong',
      data: {
        userId: client.data.user?.id,
        echo: payload?.message,
        timestamp: new Date().toISOString(),
      },
    };
  }

  emitAppointmentEvent(event: AppointmentRealtimeEvent, appointment: Appointment): void {
    if (!this.server) {
      return;
    }

    const payload = {
      event,
      appointmentId: appointment.id,
      clinicId: appointment.clinicId,
      status: appointment.status,
      hasReport: Boolean(appointment.reportFile),
      updatedAt: appointment.updatedAt,
    };

    this.server
      .to(`user:${appointment.patientId}`)
      .to(`user:${appointment.doctorId}`)
      .to('role:staff')
      .emit(event, payload);
  }

  private extractToken(client: AuthenticatedSocket): string | undefined {
    const authToken = client.handshake.auth?.token;
    if (typeof authToken === 'string' && authToken.trim()) {
      return authToken.replace(/^Bearer\s+/i, '').trim();
    }

    const header = client.handshake.headers.authorization;
    if (typeof header === 'string' && header.startsWith('Bearer ')) {
      return header.slice(7).trim();
    }

    return undefined;
  }
}
