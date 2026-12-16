import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import type { AuthenticatedUser } from '../common/types/auth.types.js';
import type { Appointment } from '../common/types/domain.types.js';
import { createMulterOptions } from '../uploads/multer-options.factory.js';
import { AppointmentsService } from './appointments.service.js';
import { RequireAppointmentAction } from './decorators/appointment-action.decorator.js';
import { CreateAppointmentDto } from './dto/create-appointment.dto.js';
import { UpdateAppointmentStatusDto } from './dto/update-appointment-status.dto.js';
import { AppointmentPolicyGuard } from './guards/appointment-policy.guard.js';

@ApiTags('Appointments')
@ApiBearerAuth()
@Controller('appointments')
export class AppointmentsController {
  constructor(private readonly appointmentsService: AppointmentsService) {}

  @Get()
  @ApiOperation({ summary: 'List appointments filtered strictly by caller role' })
  @ApiResponse({ status: 200, description: 'Role-scoped appointment list' })
  findAll(@CurrentUser() user: AuthenticatedUser): Appointment[] {
    return this.appointmentsService.findAllForUser(user);
  }

  @Post()
  @Roles('patient')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({ summary: 'Book a new outpatient appointment (patientId taken from JWT)' })
  @ApiResponse({ status: 201, description: 'Appointment booked' })
  @ApiResponse({ status: 403, description: 'Forbidden for doctors and staff' })
  book(
    @Body() dto: CreateAppointmentDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Appointment {
    return this.appointmentsService.book(dto, user);
  }

  @Get(':id')
  @RequireAppointmentAction('view')
  @UseGuards(AppointmentPolicyGuard)
  @ApiOperation({ summary: 'Get a single appointment (404 if not owner/assigned/staff)' })
  @ApiResponse({ status: 200, description: 'Appointment details' })
  @ApiResponse({ status: 404, description: 'Appointment not found' })
  findOne(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Appointment {
    return this.appointmentsService.findOneForUser(id, user);
  }

  @Patch(':id/status')
  @Roles('doctor', 'staff')
  @RequireAppointmentAction('updateStatus')
  @UseGuards(AppointmentPolicyGuard)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({ summary: 'Advance appointment status along valid state machine transitions' })
  @ApiResponse({ status: 200, description: 'Status updated and patient notified' })
  @ApiResponse({ status: 403, description: 'Forbidden for patients' })
  @ApiResponse({ status: 404, description: 'Appointment not found or not assigned to doctor' })
  @ApiResponse({ status: 409, description: 'Invalid state transition' })
  updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateAppointmentStatusDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<Appointment> {
    return this.appointmentsService.updateStatus(id, dto, user);
  }

  @Delete(':id')
  @RequireAppointmentAction('cancel')
  @UseGuards(AppointmentPolicyGuard)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({ summary: 'Cancel an appointment (owner patient if BOOKED, or staff)' })
  @ApiResponse({ status: 200, description: 'Appointment cancelled' })
  @ApiResponse({ status: 404, description: 'Appointment not found or caller cannot cancel' })
  @ApiResponse({ status: 409, description: 'Appointment already completed or cannot be cancelled' })
  cancel(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<Appointment> {
    return this.appointmentsService.cancel(id, user);
  }

  @Post(':id/report')
  @Roles('doctor', 'staff')
  @RequireAppointmentAction('uploadReport')
  @UseGuards(AppointmentPolicyGuard)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @UseInterceptors(FileInterceptor('file', createMulterOptions('report')))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
      required: ['file'],
    },
  })
  @ApiOperation({ summary: 'Upload private diagnostic lab report (PDF/JPEG/PNG <= 5 MB)' })
  @ApiResponse({ status: 201, description: 'Lab report uploaded and validated' })
  @ApiResponse({ status: 400, description: 'Invalid file type or signature' })
  @ApiResponse({ status: 403, description: 'Forbidden for patients' })
  @ApiResponse({ status: 404, description: 'Appointment not found or not assigned to doctor' })
  @ApiResponse({ status: 413, description: 'File exceeds 5 MB limit' })
  uploadReport(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<Appointment> {
    return this.appointmentsService.attachReport(id, file, user);
  }

  @Get(':id/report')
  @RequireAppointmentAction('downloadReport')
  @UseGuards(AppointmentPolicyGuard)
  @ApiOperation({ summary: 'Download private diagnostic lab report' })
  @ApiResponse({ status: 200, description: 'Lab report file stream' })
  @ApiResponse({ status: 404, description: 'Appointment or lab report not found' })
  async downloadReport(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const { stream, mimeType, filename } = await this.appointmentsService.getReportStream(
      id,
      user,
    );
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return new StreamableFile(stream);
  }
}
