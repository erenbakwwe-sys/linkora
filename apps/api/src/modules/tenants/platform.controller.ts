import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/guards/user.decorator.js';
import { Public } from '../../common/guards/public.decorator.js';
import { PlatformService, assertPlatformAdmin } from './platform.service.js';
import { AuthService } from '../auth/auth.service.js';
import { runAsSystem } from '../../common/services/request-context.js';

@ApiTags('Plattform-Kunden')
@Controller('platform')
export class PlatformController {
  constructor(
    private readonly platform: PlatformService,
    private readonly auth: AuthService,
  ) {}

  @Get('customers')
  @ApiOperation({ summary: 'Firmen, die Linkora für ihr eigenes Callcenter nutzen (nur Plattform-Admins)' })
  list(@CurrentUser() user: any) {
    assertPlatformAdmin(user);
    return this.platform.listCustomers();
  }

  @Post('customers')
  @ApiOperation({ summary: 'Neue Firma anlegen und Firmen-Admin einladen' })
  create(@CurrentUser() user: any, @Body() body: { name?: string; adminName?: string; adminEmail?: string }) {
    assertPlatformAdmin(user);
    return this.platform.createCustomer(body || {}, user?.id);
  }

  @Post('customers/:id/invite')
  @ApiOperation({ summary: 'Neuen Einladungslink für den Firmen-Admin erzeugen' })
  reinvite(@CurrentUser() user: any, @Param('id') id: string) {
    assertPlatformAdmin(user);
    return this.platform.reinvite(id, user?.id);
  }

  @Patch('customers/:id')
  @ApiOperation({ summary: 'Firma aktivieren / deaktivieren, Direktversand an Abnehmer erlauben' })
  update(@CurrentUser() user: any, @Param('id') id: string, @Body() body: { isActive?: boolean; directDeliveryAllowed?: boolean }) {
    assertPlatformAdmin(user);
    return this.platform.updateCustomer(id, body || {});
  }

  @Get('leads')
  @ApiOperation({ summary: 'Leads aller Firmen auf der Plattform (nur Plattform-Admins, nur lesen)' })
  leads(
    @CurrentUser() user: any,
    @Query('tenantId') tenantId?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('review') review?: string,
  ) {
    assertPlatformAdmin(user);
    return this.platform.listCustomerLeads({ tenantId, status, search, review, page: Number(page), limit: Number(limit) });
  }

  @Get('leads/export')
  @ApiOperation({ summary: 'Leads aller Firmen als CSV (Excel)' })
  exportLeads(
    @CurrentUser() user: any,
    @Query('tenantId') tenantId?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    assertPlatformAdmin(user);
    return this.platform.exportCustomerLeads({ tenantId, status, search });
  }

  @Post('leads/review')
  @ApiOperation({ summary: 'Status von Firmen-Leads festlegen (Bestätigt, Verkauft, Storno, Rückfrage)' })
  review(@CurrentUser() user: any, @Body() body: { leadIds?: string[]; decision?: string; reason?: string }) {
    assertPlatformAdmin(user);
    return this.platform.reviewLeads(body?.leadIds || [], String(body?.decision || ''), body?.reason, user);
  }

  @Post('leads/forward')
  @ApiOperation({ summary: 'Firmen-Leads mit dem Vertrag der Plattform an Aroundhome / Leadnodes senden' })
  forward(@CurrentUser() user: any, @Body() body: { leadIds?: string[]; target?: 'aroundhome' | 'leadnodes' }) {
    assertPlatformAdmin(user);
    return this.platform.forwardLeads(body?.leadIds || [], body?.target as any, user?.id);
  }

  @Get('leads/:id')
  @ApiOperation({ summary: 'Lead-Akte eines Leads einer Firma (nur Plattform-Admins, nur lesen)' })
  leadDetail(@CurrentUser() user: any, @Param('id') id: string) {
    assertPlatformAdmin(user);
    return this.platform.customerLeadDetail(id);
  }

  @Public()
  @Get('invite')
  @ApiOperation({ summary: 'Einladungslink prüfen (öffentlich)' })
  describeInvite(@Query('token') token: string) {
    return this.platform.describeInvite(String(token || ''));
  }

  @Public()
  @Post('invite/accept')
  @ApiOperation({ summary: 'Einladung annehmen: Passwort setzen und anmelden (öffentlich)' })
  async acceptInvite(@Body() body: { token?: string; password?: string }) {
    const { email } = await this.platform.acceptInvite(String(body?.token || ''), String(body?.password || ''));
    return runAsSystem(() => this.auth.login(email, String(body?.password || '')));
  }
}
