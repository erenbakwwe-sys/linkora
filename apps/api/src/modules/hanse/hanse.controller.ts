import { Body, Controller, ForbiddenException, Get, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant, CurrentUser } from '../../common/guards/user.decorator.js';
import { isPlatformTenant } from '../../common/security/secrets.js';
import { assertPlatformAdmin } from '../tenants/platform.service.js';
import { HanseMode, HanseService } from './hanse.service.js';

@ApiTags('Hanse Wasserfilter')
@Controller('hanse')
export class HanseController {
  constructor(private readonly hanse: HanseService) {}

  @Get('settings')
  @ApiOperation({ summary: 'Projekt-ID und Provisionen je Bearbeitungsart' })
  settings(@CurrentTenant() tenantId: string) {
    return this.hanse.settings(tenantId);
  }

  @Post('leads/:id/mode')
  @ApiOperation({ summary: 'Firma: Lead an Calendra übergeben (HANDOVER) oder selbst nachtelefonieren (SELF)' })
  setMode(@CurrentTenant() tenantId: string, @CurrentUser() user: any, @Param('id') id: string, @Body() body: { mode?: HanseMode }) {
    return this.hanse.setMode(tenantId, id, body?.mode as HanseMode, user);
  }

  @Post('leads/:id/sale-report')
  @ApiOperation({ summary: 'Firma (selbst nachtelefoniert): Verkauf melden – Calendra bestätigt' })
  reportSale(@CurrentTenant() tenantId: string, @CurrentUser() user: any, @Param('id') id: string, @Body() body: { note?: string }) {
    return this.hanse.reportSale(tenantId, id, String(body?.note || ''), user);
  }

  @Post('leads/:id/outcome')
  @ApiOperation({ summary: 'Calendra: Ergebnis eines übergebenen Leads (Analyse erledigt, verkauft, kein Interesse)' })
  outcome(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() body: { outcome?: 'ANALYSIS_DONE' | 'SOLD' | 'NO_INTEREST'; note?: string; followUpDays?: number },
  ) {
    if (!isPlatformTenant(user?.tenantId)) throw new ForbiddenException('Nur für Calendra.');
    return this.hanse.platformOutcome(id, body?.outcome as any, { note: body?.note, followUpDays: body?.followUpDays, actor: user });
  }

  @Get('commissions')
  @ApiOperation({ summary: 'Firma: eigene Provisionen' })
  commissions(@CurrentTenant() tenantId: string) {
    return this.hanse.companyCommissions(tenantId);
  }

  @Get('platform/commissions')
  @ApiOperation({ summary: 'Calendra: Provisionen je Firma' })
  platformCommissions(@CurrentUser() user: any) {
    assertPlatformAdmin(user);
    return this.hanse.platformCommissions();
  }

  @Post('platform/commissions/:tenantId/payout')
  @ApiOperation({ summary: 'Calendra: offene Provisionen einer Firma als ausgezahlt markieren' })
  payout(@CurrentUser() user: any, @Param('tenantId') tenantId: string) {
    assertPlatformAdmin(user);
    return this.hanse.payout(tenantId, user);
  }
}
