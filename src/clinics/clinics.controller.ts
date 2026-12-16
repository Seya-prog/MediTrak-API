import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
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
import { Public } from '../common/decorators/public.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import { OptionalJwtAuthGuard } from '../common/guards/optional-jwt-auth.guard.js';
import type { AuthenticatedUser } from '../common/types/auth.types.js';
import type { Clinic, ClinicWithSlots, Slot } from '../common/types/domain.types.js';
import { createMulterOptions } from '../uploads/multer-options.factory.js';
import { ClinicsService } from './clinics.service.js';
import { CreateClinicDto } from './dto/create-clinic.dto.js';
import { QueryClinicsDto } from './dto/query-clinics.dto.js';
import { UpdateClinicDto } from './dto/update-clinic.dto.js';
import { UpdateSlotDto } from './dto/update-slot.dto.js';
import { ClinicOwnershipGuard } from './guards/clinic-ownership.guard.js';

@ApiTags('Clinics')
@Controller('clinics')
export class ClinicsController {
  constructor(private readonly clinicsService: ClinicsService) {}

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get()
  @ApiOperation({ summary: 'Browse outpatient clinics with filtering, sorting, and pagination' })
  @ApiResponse({ status: 200, description: 'Returns paginated clinic list with X-Total-Count header' })
  findAll(
    @Query() query: QueryClinicsDto,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Clinic[] {
    const result = this.clinicsService.findAll(query, user);
    res.setHeader('X-Total-Count', String(result.total));
    return result.items;
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get('published')
  @ApiOperation({ summary: 'List all published clinics' })
  findPublished(@CurrentUser() user: AuthenticatedUser | undefined): Clinic[] {
    return this.clinicsService.findPublished(user);
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get('upcoming')
  @ApiOperation({ summary: 'List published clinics with upcoming availability' })
  findUpcoming(@CurrentUser() user: AuthenticatedUser | undefined): Clinic[] {
    return this.clinicsService.findUpcoming(user);
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get(':id/banner')
  @ApiOperation({ summary: 'Stream clinic banner image (respects draft visibility)' })
  @ApiResponse({ status: 200, description: 'Banner image stream' })
  @ApiResponse({ status: 404, description: 'Clinic or banner not found' })
  async getBanner(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const { stream, mimeType, filename } = await this.clinicsService.getBannerStream(id, user);
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    return new StreamableFile(stream);
  }

  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Get(':id')
  @ApiOperation({ summary: 'Get clinic details and slots (404 for unauthorized drafts)' })
  @ApiResponse({ status: 200, description: 'Clinic details with slots' })
  @ApiResponse({ status: 404, description: 'Clinic not found' })
  findOne(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ): ClinicWithSlots {
    return this.clinicsService.findOne(id, user);
  }

  @Post()
  @ApiBearerAuth()
  @Roles('staff', 'doctor')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({ summary: 'Create a new clinic department listing' })
  @ApiResponse({ status: 201, description: 'Clinic created' })
  @ApiResponse({ status: 403, description: 'Forbidden for patients' })
  create(@Body() dto: CreateClinicDto, @CurrentUser() user: AuthenticatedUser): Clinic {
    return this.clinicsService.create(dto, user);
  }

  @Patch(':id')
  @ApiBearerAuth()
  @Roles('staff', 'doctor')
  @UseGuards(ClinicOwnershipGuard)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({ summary: 'Update clinic listing (staff or owning lead doctor)' })
  @ApiResponse({ status: 200, description: 'Clinic updated' })
  @ApiResponse({ status: 403, description: 'Forbidden for patients' })
  @ApiResponse({ status: 404, description: 'Clinic not found or not owned by doctor' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateClinicDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Clinic {
    return this.clinicsService.update(id, dto, user);
  }

  @Patch(':id/slots/:slotId')
  @ApiBearerAuth()
  @Roles('staff', 'doctor')
  @UseGuards(ClinicOwnershipGuard)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({ summary: 'Update a clinic schedule slot with parent ownership check' })
  @ApiResponse({ status: 200, description: 'Slot updated' })
  @ApiResponse({ status: 403, description: 'Forbidden for patients' })
  @ApiResponse({ status: 404, description: 'Clinic or slot not found' })
  updateSlot(
    @Param('id') id: string,
    @Param('slotId') slotId: string,
    @Body() dto: UpdateSlotDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Slot {
    return this.clinicsService.updateSlot(id, slotId, dto, user);
  }

  @Post(':id/banner')
  @ApiBearerAuth()
  @Roles('staff', 'doctor')
  @UseGuards(ClinicOwnershipGuard)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @UseInterceptors(FileInterceptor('file', createMulterOptions('banner')))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
      required: ['file'],
    },
  })
  @ApiOperation({ summary: 'Upload and process clinic banner image with Sharp (JPEG/PNG <= 5 MB)' })
  @ApiResponse({ status: 201, description: 'Banner uploaded and processed' })
  @ApiResponse({ status: 400, description: 'Invalid image type or corrupted file' })
  @ApiResponse({ status: 403, description: 'Forbidden for patients' })
  @ApiResponse({ status: 404, description: 'Clinic not found' })
  @ApiResponse({ status: 413, description: 'File exceeds 5 MB limit' })
  uploadBanner(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<Clinic> {
    return this.clinicsService.setBanner(id, file, user);
  }

  @Delete(':id')
  @ApiBearerAuth()
  @Roles('staff', 'doctor')
  @UseGuards(ClinicOwnershipGuard)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({ summary: 'Delete a clinic listing and its banner file' })
  @ApiResponse({ status: 200, description: 'Clinic deleted' })
  @ApiResponse({ status: 404, description: 'Clinic not found' })
  remove(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ deleted: true; id: string }> {
    return this.clinicsService.remove(id, user);
  }
}
