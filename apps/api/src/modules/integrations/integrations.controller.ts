import { BadRequestException, Body, Controller, Delete, Get, Param, Put, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles, RolesGuard } from '../../common/guards/roles.guard.js';
import { CurrentTenant, CurrentUser } from '../../common/guards/user.decorator.js';
import { IntegrationProvider, PROVIDERS, TenantIntegrationsService } from './tenant-integrations.service.js';

const provider = (p: string): IntegrationProvider => {
  if (!PROVIDERS.includes(p as IntegrationProvider)) throw new BadRequestException('Unbekannte Integration.');
  return p as IntegrationProvider;
};

/** The company's own access data for buyers (VIP Call / Aroundhome, Leadnodes) and its SIP line. */
@ApiTags('Integrationen der Firma')
@Controller('integrations')
@UseGuards(RolesGuard)
@Roles('COMPANY_ADMIN', 'SUPER_ADMIN')
export class IntegrationsController {
  constructor(private readonly integrations: TenantIntegrationsService) {}

  @Get()
  @ApiOperation({ summary: 'Übersicht (ohne Geheimnisse, nur „…ab12“)' })
  overview(@CurrentTenant() tenantId: string) {
    return this.integrations.describe(tenantId);
  }

  @Put(':provider')
  @ApiOperation({ summary: 'Zugangsdaten speichern (leere geheime Felder behalten den gespeicherten Wert)' })
  save(@CurrentTenant() tenantId: string, @CurrentUser() user: any, @Param('provider') p: string, @Body() body: Record<string, any>) {
    return this.integrations.save(tenantId, provider(p), body || {}, user?.id);
  }

  @Delete(':provider')
  @ApiOperation({ summary: 'Zugangsdaten löschen' })
  remove(@CurrentTenant() tenantId: string, @Param('provider') p: string) {
    return this.integrations.remove(tenantId, provider(p));
  }
}
