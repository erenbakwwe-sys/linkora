import { Controller, Get, Post, Patch, Body, Param, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { CurrentTenant, CurrentUser } from '../../common/guards/user.decorator.js';
import { Roles, RolesGuard } from '../../common/guards/roles.guard.js';
import { OperationsService } from './operations.service.js';

const MANAGERS = ['COMPANY_ADMIN', 'SUPER_ADMIN', 'TEAM_LEAD'];
const displayName = (user: any) => user?.name || user?.email || 'Mitarbeiter';

@ApiTags('Operations, HR-Zeit, Rota & Collaboration')
@Controller('operations')
@UseGuards(RolesGuard)
export class OperationsController {
  constructor(private readonly operationsService: OperationsService) {}

  // --- Shifts / Rota ---
  @Get('shifts')
  @ApiOperation({ summary: 'Schichtplan (Rota-Tafel) mit Urlaubskonflikten' })
  getShifts(@CurrentTenant() tenantId: string) {
    return this.operationsService.getShifts(tenantId);
  }

  @Post('shifts')
  @Roles(...MANAGERS)
  @ApiOperation({ summary: 'Schicht anlegen (mit Urlaubskonflikt-Prüfung)' })
  createShift(@Body() body: any, @CurrentTenant() tenantId: string) {
    return this.operationsService.createShift({
      tenantId,
      teamName: body?.teamName || '—',
      userId: body?.userId,
      userName: body?.userName || '',
      date: body?.date,
      startTime: body?.startTime,
      endTime: body?.endTime,
    });
  }

  // --- HR-Zeit Tracking ---
  @Get('hr-time')
  @ApiOperation({ summary: 'Zeiteinträge' })
  getTimeEntries(@CurrentTenant() tenantId: string) {
    return this.operationsService.getTimeEntries(tenantId);
  }

  @Post('hr-time/clock-in')
  @ApiOperation({ summary: 'Einstempeln (angemeldeter Benutzer)' })
  clockIn(@CurrentUser() user: any, @CurrentTenant() tenantId: string) {
    return this.operationsService.clockIn(tenantId, user.id, displayName(user));
  }

  @Post('hr-time/clock-out')
  @ApiOperation({ summary: 'Ausstempeln mit Pausendauer (angemeldeter Benutzer)' })
  clockOut(@Body('breakMinutes') breakMinutes: number, @CurrentUser() user: any, @CurrentTenant() tenantId: string) {
    return this.operationsService.clockOut(tenantId, user.id, breakMinutes);
  }

  @Post('hr-time/:id/approve')
  @Roles(...MANAGERS)
  @ApiOperation({ summary: 'Zeiteintrag freigeben' })
  approveTimeEntry(@Param('id') id: string, @CurrentUser() user: any, @CurrentTenant() tenantId: string) {
    return this.operationsService.approveTimeEntry(tenantId, id, user.id);
  }

  // --- Leaves / Vacation ---
  @Get('vacation')
  @ApiOperation({ summary: 'Urlaubs- und Abwesenheitsanträge' })
  getLeaves(@CurrentTenant() tenantId: string) {
    return this.operationsService.getLeaves(tenantId);
  }

  @Post('vacation')
  @ApiOperation({ summary: 'Urlaubsantrag stellen (angemeldeter Benutzer)' })
  requestLeave(@Body() body: any, @CurrentUser() user: any, @CurrentTenant() tenantId: string) {
    return this.operationsService.requestLeave({
      tenantId,
      userId: user.id,
      userName: displayName(user),
      startDate: body?.startDate,
      endDate: body?.endDate,
      leaveType: body?.leaveType || 'URLAUB',
      reason: body?.reason,
    });
  }

  @Patch('vacation/:id/status')
  @Roles(...MANAGERS)
  @ApiOperation({ summary: 'Urlaubsantrag genehmigen oder ablehnen' })
  updateLeaveStatus(
    @Param('id') id: string,
    @Body('status') status: 'APPROVED' | 'REJECTED',
    @CurrentUser() user: any,
    @CurrentTenant() tenantId: string,
  ) {
    return this.operationsService.updateLeaveStatus(tenantId, id, status, user.id);
  }

  // --- Bonuses ---
  @Get('bonuses')
  @ApiOperation({ summary: 'Prämien' })
  getBonuses(@CurrentTenant() tenantId: string) {
    return this.operationsService.getBonusAwards(tenantId);
  }

  @Post('bonuses')
  @Roles(...MANAGERS)
  @ApiOperation({ summary: 'Prämie vergeben' })
  awardBonus(@Body() body: any, @CurrentTenant() tenantId: string) {
    return this.operationsService.awardBonus({
      tenantId,
      userId: body?.userId,
      userName: body?.userName || '',
      ruleName: body?.ruleName,
      amount: body?.amount,
      referenceId: body?.referenceId,
    });
  }

  // --- Announcements ---
  @Get('announcements')
  @ApiOperation({ summary: 'Ankündigungen' })
  getAnnouncements(@CurrentTenant() tenantId: string) {
    return this.operationsService.getAnnouncements(tenantId);
  }

  @Post('announcements')
  @Roles(...MANAGERS)
  @ApiOperation({ summary: 'Ankündigung veröffentlichen' })
  createAnnouncement(@Body() body: any, @CurrentUser() user: any, @CurrentTenant() tenantId: string) {
    return this.operationsService.createAnnouncement({
      tenantId,
      title: body?.title,
      content: body?.content,
      isPinned: body?.isPinned ?? false,
      authorName: displayName(user),
      authorId: user.id,
    });
  }

  // --- Chat ---
  @Get('chat')
  @ApiOperation({ summary: 'Chat-Nachrichten eines Kanals' })
  getChatMessages(@Query('channelId') channelId: string, @CurrentTenant() tenantId: string) {
    return this.operationsService.getMessages(tenantId, channelId || 'general');
  }

  @Post('chat')
  @ApiOperation({ summary: 'Chat-Nachricht senden (angemeldeter Benutzer)' })
  sendMessage(@Body() body: any, @CurrentUser() user: any, @CurrentTenant() tenantId: string) {
    return this.operationsService.sendMessage({
      tenantId,
      channelId: body?.channelId || 'general',
      senderId: user.id,
      senderName: displayName(user),
      message: body?.message,
    });
  }
}
