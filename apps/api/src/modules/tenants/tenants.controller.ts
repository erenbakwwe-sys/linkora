import { Controller, Get, Put, Post, Delete, Body, Param, UseGuards } from '@nestjs/common';
import { TenantsService } from './tenants.service.js';
import { CurrentTenant } from '../../common/guards/user.decorator.js';
import { Roles, RolesGuard } from '../../common/guards/roles.guard.js';

@Controller('tenants')
@UseGuards(RolesGuard)
export class TenantsController {
  constructor(private tenantsService: TenantsService) {}

  @Get('sub-companies')
  @Roles('COMPANY_ADMIN', 'SUPER_ADMIN')
  getSubCompanies(@CurrentTenant() tenantId: string) {
    return this.tenantsService.getSubCompanies(tenantId);
  }

  @Post('sub-companies')
  @Roles('COMPANY_ADMIN', 'SUPER_ADMIN')
  createSubCompany(
    @CurrentTenant() tenantId: string,
    @Body() body: { name: string; revenueSharePercent?: number; adminUsername: string; password?: string },
  ) {
    return this.tenantsService.createSubCompany(tenantId, body);
  }

  @Put('sub-companies/:id')
  @Roles('COMPANY_ADMIN', 'SUPER_ADMIN')
  updateSubCompany(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() body: { name?: string; revenueSharePercent?: number; adminUsername?: string; status?: 'Aktiv' | 'Deaktiviert' },
  ) {
    return this.tenantsService.updateSubCompany(tenantId, id, body);
  }

  @Delete('sub-companies/:id')
  @Roles('COMPANY_ADMIN', 'SUPER_ADMIN')
  async deleteSubCompany(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return { success: await this.tenantsService.deleteSubCompany(tenantId, id) };
  }

  @Get('accessible')
  getAccessible(@CurrentTenant() tenantId: string) {
    return this.tenantsService.getAccessibleTenants(tenantId);
  }

  @Put('branding')
  @Roles('COMPANY_ADMIN', 'SUPER_ADMIN')
  updateBranding(
    @Body() body: { brand_name: string; primary_color: string; logo_url: string | null },
    @CurrentTenant() tenantId: string,
  ) {
    return this.tenantsService.updateBranding(tenantId, body);
  }

  @Post('provision-subcompany')
  @Roles('COMPANY_ADMIN', 'SUPER_ADMIN')
  provisionSubCompany(@Body() body: any, @CurrentTenant() tenantId: string) {
    return this.tenantsService.provisionSubCompany(tenantId, body);
  }
}
