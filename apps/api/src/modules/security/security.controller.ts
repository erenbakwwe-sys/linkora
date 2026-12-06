import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant, CurrentUser } from '../../common/guards/user.decorator.js';
import { assertPlatformAdmin } from '../tenants/platform.service.js';
import { SecurityService } from './security.service.js';

export const requestInfo = (req: any) => ({
  ip: req?.headers?.['x-forwarded-for'] || req?.ip || null,
  userAgent: req?.headers?.['user-agent'] || null,
});

@ApiTags('Sicherheit, AGB/AVV, Zugriffsprotokoll')
@Controller()
export class SecurityController {
  constructor(private readonly security: SecurityService) {}

  // two-factor sign-in (every user can switch it on; platform administration requires it)
  @Get('security/2fa')
  status(@CurrentUser() user: any) {
    return this.security.twoFactorStatus(user.id);
  }

  @Post('security/2fa/setup')
  @ApiOperation({ summary: 'Zwei-Faktor-Anmeldung: neuen Schlüssel für die Authenticator-App erzeugen' })
  setup(@CurrentUser() user: any) {
    return this.security.twoFactorSetup(user.id);
  }

  @Post('security/2fa/enable')
  @ApiOperation({ summary: 'Zwei-Faktor-Anmeldung mit dem ersten Code aktivieren (liefert Wiederherstellungscodes)' })
  enable(@CurrentUser() user: any, @Body() body: { code?: string }) {
    return this.security.twoFactorEnable(user.id, String(body?.code || ''));
  }

  @Post('security/2fa/disable')
  @ApiOperation({ summary: 'Zwei-Faktor-Anmeldung abschalten (aktueller Code nötig)' })
  disable(@CurrentUser() user: any, @Body() body: { code?: string }) {
    return this.security.twoFactorDisable(user.id, String(body?.code || ''));
  }

  // AGB / AVV
  @Get('legal/status')
  legalStatus(@CurrentTenant() tenantId: string, @CurrentUser() user: any) {
    return this.security.legalStatus(tenantId, user?.role);
  }

  @Post('legal/accept')
  @ApiOperation({ summary: 'AGB und/oder AVV in der aktuellen Fassung annehmen (Firmen-Admin)' })
  async acceptLegal(@CurrentTenant() tenantId: string, @CurrentUser() user: any, @Body() body: { documents?: string[] }, @Req() req: any) {
    if (!['COMPANY_ADMIN', 'SUPER_ADMIN'].includes(String(user?.role))) {
      return { required: true, canAccept: false, message: 'Nur Firmen-Admins können die Verträge annehmen.' };
    }
    return this.security.acceptLegal(tenantId, user, body?.documents || [], requestInfo(req));
  }

  @Get('platform/legal')
  @ApiOperation({ summary: 'Calendra: AGB/AVV-Annahme je Firma' })
  platformLegal(@CurrentUser() user: any) {
    assertPlatformAdmin(user);
    return this.security.legalOverview();
  }

  // access log
  @Get('access-log')
  @ApiOperation({ summary: 'Firma: Zugriffe von Calendra auf die eigenen Daten' })
  companyAccessLog(@CurrentTenant() tenantId: string) {
    return this.security.companyAccessLog(tenantId);
  }

  @Get('platform/access-log')
  @ApiOperation({ summary: 'Calendra: alle Zugriffe auf Daten der Firmen' })
  platformAccessLog(@CurrentUser() user: any) {
    assertPlatformAdmin(user);
    return this.security.platformAccessLog();
  }
}
