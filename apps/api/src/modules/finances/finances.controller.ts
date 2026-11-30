import { Controller, Get, Post, Body, Param, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { CurrentTenant, CurrentUser } from '../../common/guards/user.decorator.js';
import { Roles, RolesGuard } from '../../common/guards/roles.guard.js';
import { FinancesService } from './finances.service.js';

const ADMINS = ['COMPANY_ADMIN', 'SUPER_ADMIN'];

@ApiTags('Finanzen, Kasa, Guthaben & CDR')
@Controller('finances')
@UseGuards(RolesGuard)
export class FinancesController {
  constructor(private readonly financesService: FinancesService) {}

  @Get('kasa')
  @Roles(...ADMINS, 'TEAM_LEAD')
  @ApiOperation({ summary: 'Kasse: realisierte Einnahmen, fällig, nächster Monat' })
  getKasaIncome(@CurrentTenant() tenantId: string) {
    return this.financesService.getKasaIncome(tenantId);
  }

  @Get('balance')
  @ApiOperation({ summary: 'Guthaben, Kreditlimit und Minutenkosten' })
  getBalanceCosts(@CurrentTenant() tenantId: string) {
    return this.financesService.getBalanceCosts(tenantId);
  }

  @Get('bank-info')
  @ApiOperation({ summary: 'Bankverbindung für Aufladungen per Überweisung' })
  getBankInfo() {
    return this.financesService.getBankInfo();
  }

  @Get('topup-requests')
  @ApiOperation({ summary: 'Aufladeanträge per Überweisung' })
  getTopupRequests(@CurrentTenant() tenantId: string) {
    return this.financesService.getTopupRequests(tenantId);
  }

  @Post('topup-requests')
  @ApiOperation({ summary: 'Überweisung melden (Havale bildirimi)' })
  createTopupRequest(
    @Body() body: { amountEur: number; senderName: string; notes?: string },
    @CurrentUser() user: any,
    @CurrentTenant() tenantId: string,
  ) {
    return this.financesService.createTopupRequest(tenantId, body, user?.id);
  }

  @Post('topup-requests/:id/approve')
  @Roles(...ADMINS)
  @ApiOperation({ summary: 'Aufladeantrag genehmigen und Guthaben gutschreiben' })
  approveTopupRequest(@Param('id') id: string, @CurrentUser() user: any, @CurrentTenant() tenantId: string) {
    return this.financesService.approveTopupRequest(tenantId, id, user?.id);
  }

  @Post('topup-requests/:id/reject')
  @Roles(...ADMINS)
  @ApiOperation({ summary: 'Aufladeantrag ablehnen' })
  rejectTopupRequest(@Param('id') id: string, @CurrentTenant() tenantId: string) {
    return this.financesService.rejectTopupRequest(tenantId, id);
  }

  @Post('topup')
  @Roles(...ADMINS)
  @ApiOperation({ summary: 'Guthaben manuell aufladen' })
  topUpWallet(@Body('amount') amount: number, @CurrentUser() user: any, @CurrentTenant() tenantId: string) {
    return this.financesService.topUpWallet(tenantId, amount, user?.id);
  }

  @Get('cdr')
  @ApiOperation({ summary: 'Anrufdatensätze (CDR)' })
  getCdrList(@CurrentTenant() tenantId: string) {
    return this.financesService.getCdrList(tenantId);
  }
}
