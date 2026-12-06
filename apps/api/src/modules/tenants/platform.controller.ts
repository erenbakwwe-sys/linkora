import { Body, Controller, Get, Optional, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { SecurityService } from '../security/security.service.js';
import { requestInfo } from '../security/security.controller.js';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/guards/user.decorator.js';
import { Public } from '../../common/guards/public.decorator.js';
import { PlatformService, assertPlatformAdmin } from './platform.service.js';
import { PartnerApplicationInput, PartnerApplicationsService } from './partner-applications.service.js';
import { AuthService } from '../auth/auth.service.js';
import { runAsSystem } from '../../common/services/request-context.js';

@ApiTags('Plattform-Kunden')
@Controller('platform')
export class PlatformController {
  constructor(
    private readonly platform: PlatformService,
    private readonly auth: AuthService,
    @Optional() private readonly security?: SecurityService,
    @Optional() private readonly applications?: PartnerApplicationsService,
  ) {}

  // ---------------------------------------------------------------- "Partner werden"

  @Public()
  @Post('partner-applications')
  @ApiOperation({ summary: 'Öffentlich: Bewerbung eines Callcenters als Partner' })
  apply(@Body() body: PartnerApplicationInput, @Req() req: any) {
    return this.applications!.apply(body || {}, requestInfo(req).ip);
  }

  @Get('partner-applications')
  @ApiOperation({ summary: 'Calendra: Bewerbungen' })
  applicationsList(@CurrentUser() user: any) {
    assertPlatformAdmin(user);
    return this.applications!.list();
  }

  @Post('partner-applications/:id/accept')
  @ApiOperation({ summary: 'Calendra: Bewerbung annehmen – Firma anlegen und Einladungslink erzeugen' })
  acceptApplication(@CurrentUser() user: any, @Param('id') id: string) {
    assertPlatformAdmin(user);
    return this.applications!.accept(id, user);
  }

  @Post('partner-applications/:id/reject')
  rejectApplication(@CurrentUser() user: any, @Param('id') id: string) {
    assertPlatformAdmin(user);
    return this.applications!.reject(id, user);
  }

  /** Every access to a company's data is written to its access log. */
  private async track(user: any, req: any, tenantId: string | undefined, action: any, entityId: string | undefined, details: any = {}) {
    if (!this.security || !tenantId || !entityId) return;
    await this.security.recordPlatformAccess(user, tenantId, action, entityId, details, requestInfo(req));
  }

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
  async leads(
    @CurrentUser() user: any,
    @Query('tenantId') tenantId?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('review') review?: string,
    @Req() req?: any,
  ) {
    assertPlatformAdmin(user);
    const res = await this.platform.listCustomerLeads({ tenantId, status, search, review, page: Number(page), limit: Number(limit) });
    const perCompany: Record<string, number> = {};
    for (const r of res.data as any[]) perCompany[r.tenant_id] = (perCompany[r.tenant_id] || 0) + 1;
    for (const [t, count] of Object.entries(perCompany)) {
      await this.track(user, req, t, 'PLATFORM_LIST_LEADS', t, { count, filter: { status, search, review } });
    }
    return res;
  }

  @Get('leads/export')
  @ApiOperation({ summary: 'Leads aller Firmen als CSV (Excel)' })
  async exportLeads(
    @CurrentUser() user: any,
    @Query('tenantId') tenantId?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Req() req?: any,
  ) {
    assertPlatformAdmin(user);
    const res = await this.platform.exportCustomerLeads({ tenantId, status, search });
    for (const [t, count] of Object.entries(res.companies || {})) {
      await this.track(user, req, t, 'PLATFORM_EXPORT_LEADS', t, { count, filter: { status, search } });
    }
    return res;
  }

  @Post('leads/review')
  @ApiOperation({ summary: 'Status von Firmen-Leads festlegen (Bestätigt, Verkauft, Storno, Rückfrage)' })
  async review(@CurrentUser() user: any, @Body() body: { leadIds?: string[]; decision?: string; reason?: string }, @Req() req: any) {
    assertPlatformAdmin(user);
    const res = await this.platform.reviewLeads(body?.leadIds || [], String(body?.decision || ''), body?.reason, user);
    for (const it of res.items || []) {
      await this.track(user, req, it.tenantId, 'PLATFORM_REVIEW_LEAD', it.leadId, { decision: res.decision, reason: body?.reason || null });
    }
    return res;
  }

  @Post('leads/forward')
  @ApiOperation({ summary: 'Firmen-Leads mit dem Vertrag der Plattform an Aroundhome / Leadnodes senden' })
  async forward(@CurrentUser() user: any, @Body() body: { leadIds?: string[]; target?: 'aroundhome' | 'leadnodes' }, @Req() req: any) {
    assertPlatformAdmin(user);
    const res = await this.platform.forwardLeads(body?.leadIds || [], body?.target as any, user?.id);
    for (const r of res.results) {
      if (r.ok && !r.skipped) await this.track(user, req, r.tenantId, 'PLATFORM_FORWARD_LEAD', r.leadId, { target: body?.target });
    }
    return res;
  }

  @Get('leads/:id')
  @ApiOperation({ summary: 'Lead-Akte eines Leads einer Firma (nur Plattform-Admins, nur lesen)' })
  async leadDetail(@CurrentUser() user: any, @Param('id') id: string, @Req() req: any) {
    assertPlatformAdmin(user);
    const res = await this.platform.customerLeadDetail(id);
    await this.track(user, req, res.company?.id, 'PLATFORM_VIEW_LEAD', id);
    return res;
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
  async acceptInvite(@Body() body: { token?: string; password?: string; acceptAgb?: boolean; acceptAvv?: boolean }, @Req() req: any) {
    const { email } = await this.platform.acceptInvite(String(body?.token || ''), String(body?.password || ''), {
      agb: body?.acceptAgb === true,
      avv: body?.acceptAvv === true,
      ...requestInfo(req),
    });
    return runAsSystem(() => this.auth.login(email, String(body?.password || '')));
  }
}
