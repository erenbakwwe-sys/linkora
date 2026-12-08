import { Roles, RolesGuard } from '../../common/guards/roles.guard.js';
import { Controller, Get, Post, Body, Param, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { CurrentTenant, CurrentUser } from '../../common/guards/user.decorator.js';
import { AiService } from './ai.service.js';

@ApiTags('AI Intelligence & Scoring')
@Controller('ai')
export class AiController {
  constructor(private readonly aiService: AiService) {}

  @Post('score/:leadId')
  @ApiOperation({ summary: 'Calculate AI score for a lead with guaranteed fallback ruleset' })
  async scoreLead(
    @Param('leadId') leadId: string,
    @Body() leadDataOverride?: Record<string, any>,
    @CurrentTenant() tenantId?: string,
  ) {
    const tId = tenantId;
    return this.aiService.scoreLead(tId, leadId, leadDataOverride);
  }

  @Get('scores/:leadId')
  @ApiOperation({ summary: 'Get score history for a lead' })
  async getScoresForLead(@Param('leadId') leadId: string, @CurrentTenant() tenantId: string) {
    return this.aiService.getScoresForLead(tenantId, leadId);
  }

  @Post('analyze-call')
  @ApiOperation({ summary: 'Run conversational QC & legal compliance analysis on transcript turns' })
  async analyzeCall(@Body('turns') turns: any[]) {
    return this.aiService.analyzeCallTranscript(turns || []);
  }

  @Get('qc-queue')
  @ApiOperation({ summary: 'List low-confidence leads (<0.65) and compliance warning calls for QC reviewer' })
  async getQcQueue(@CurrentTenant() tenantId?: string) {
    const tId = tenantId;
    return this.aiService.getQcQueue(tId);
  }

  @UseGuards(RolesGuard)

  @Roles('COMPANY_ADMIN', 'SUPER_ADMIN', 'TEAM_LEAD', 'QC_REVIEWER')

  @Post('qc-review/:id')
  @ApiOperation({ summary: 'QC Review action: APPROVE, REJECT, or RE_CALL' })
  async reviewQcItem(
    @Param('id') qcId: string,
    @Body('action') action: 'APPROVE' | 'REJECT' | 'RE_CALL',
    @Body('notes') notes: string,
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: any,
  ) {
    return this.aiService.reviewQcItem(tenantId, qcId, action, notes, user?.id);
  }

  @Get('calibration-report')
  @ApiOperation({ summary: 'Conversion calibration report: Predicted vs Actual per Score Band (A, B, C, D) & Model Drift' })
  async getCalibrationReport(@CurrentTenant() tenantId: string) {
    return this.aiService.getCalibrationReport(tenantId);
  }

  @Get('tr-assist/:leadId')
  @ApiOperation({ summary: 'Get tactical Turkish call brief, objection responses, and calling window' })
  async getTrBrief(@Param('leadId') leadId: string, @CurrentTenant() tenantId: string) {
    return this.aiService.getTrBrief(tenantId, leadId);
  }

  @Get('tr-call-list')
  @ApiOperation({ summary: 'Get AI-prioritized call list for Turkish call center agents' })
  async getPrioritizedTrCallList(@CurrentTenant() tenantId: string) {
    return this.aiService.getPrioritizedTrCallList(tenantId);
  }
}
