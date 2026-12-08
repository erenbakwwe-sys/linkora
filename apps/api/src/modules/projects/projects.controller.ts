import { Roles, RolesGuard } from '../../common/guards/roles.guard.js';
import { Controller, Get, Post, Delete, Body, Param, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { CurrentTenant } from '../../common/guards/user.decorator.js';
import { ProjectsService } from './projects.service.js';

@ApiTags('Projects & Questionnaires')
@Controller('projects')
export class ProjectsController {
  constructor(private readonly projectsService: ProjectsService) {}

  @Get('management-data')
  @ApiOperation({ summary: 'Get full project management state matching UI' })
  getManagementData(@CurrentTenant() tenantId: string) {
    return this.projectsService.getProjectManagementData(tenantId);
  }

  @UseGuards(RolesGuard)

  @Roles('COMPANY_ADMIN', 'SUPER_ADMIN')

  @Post('add-custom-type')
  @ApiOperation({ summary: 'Add a new firmeneigenen Projekttyp' })
  addCustomType(@Body() body: { name: string }, @CurrentTenant() tenantId: string) {
    return this.projectsService.addCustomProjectType(tenantId, body?.name);
  }

  @UseGuards(RolesGuard)

  @Roles('COMPANY_ADMIN', 'SUPER_ADMIN')

  @Post('activate-global-types')
  @ApiOperation({ summary: 'Activate selected global project types' })
  activateGlobalTypes(@Body() body: { names: string[] }, @CurrentTenant() tenantId: string) {
    return this.projectsService.activateGlobalProjectTypes(tenantId, body?.names);
  }

  @UseGuards(RolesGuard)

  @Roles('COMPANY_ADMIN', 'SUPER_ADMIN')

  @Delete('types/:id')
  @ApiOperation({ summary: 'Deactivate a project type' })
  async deactivateType(@Param('id') id: string, @CurrentTenant() tenantId: string) {
    return { success: await this.projectsService.removeProjectType(tenantId, id) };
  }

  @UseGuards(RolesGuard)

  @Roles('COMPANY_ADMIN', 'SUPER_ADMIN', 'TEAM_LEAD')

  @Post('assign-team')
  @ApiOperation({ summary: 'Assign project types to a specific team' })
  assignTeam(@Body() body: { teamName: string; projectIds: string[] }, @CurrentTenant() tenantId: string) {
    return this.projectsService.assignTeamProjectTypes(tenantId, body?.teamName, body?.projectIds);
  }

  @Get()
  @ApiOperation({ summary: 'List all active projects for the tenant' })
  async listProjects(@CurrentTenant() tenantId?: string) {
    return this.projectsService.listProjects(tenantId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get project details and active questionnaire with questions' })
  async getProject(@Param('id') id: string, @CurrentTenant() tenantId?: string) {
    return this.projectsService.getProjectWithQuestionnaire(id, tenantId);
  }
}
