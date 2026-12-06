import { Controller, Get, Query, Req } from '@nestjs/common';
import { DashboardService } from './dashboard.service.js';
import { isPlatformTenant } from '../../common/security/secrets.js';

@Controller('v1/dashboard')
export class DashboardController {
  constructor(private dashboardService: DashboardService) {}

  @Get('stats')
  async getStats(@Req() req: any) {
    return this.dashboardService.getStats(req.user.tenantId);
  }

  @Get('agents')
  async getActiveAgents(@Req() req: any, @Query('company') companyFilter?: string) {
    return this.dashboardService.getActiveAgents(req.user.tenantId, companyFilter);
  }

  @Get('leaderboard')
  getLeaderboard(@Req() req: any) {
    return this.dashboardService.getLeaderboard(req.user.tenantId, req.user.sub);
  }

  @Get('notifications')
  async getNotifications(@Req() req: any, @Query('since') since?: string) {
    const own = await this.dashboardService.getNotifications(req.user.tenantId, since);
    // Platform administrators are also told about new leads of the companies on the platform
    const u = req.user || {};
    if (!isPlatformTenant(u.tenantId) || !['COMPANY_ADMIN', 'SUPER_ADMIN'].includes(String(u.role)) || !u.mfa) return own;
    const firms = await this.dashboardService.getCustomerLeadNotifications(since);
    const items = [...own.items, ...firms.items].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 30);
    return { unread: Math.min(own.unread + firms.unread, 100), items };
  }

  @Get('partner-stats')
  getPartnerStats(@Req() req: any) {
    return this.dashboardService.getPartnerStats(req.user.tenantId);
  }

  @Get('wallboard')
  getWallboard(@Req() req: any) {
    return this.dashboardService.getWallboard(req.user.tenantId);
  }
}
