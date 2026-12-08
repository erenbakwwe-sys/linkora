import { Body, Controller, ForbiddenException, Get, Param, Patch, Post, Put, Query, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant, CurrentUser } from '../../common/guards/user.decorator.js';
import { isPlatformTenant } from '../../common/security/secrets.js';
import { assertPlatformAdmin } from '../tenants/platform.service.js';
import { HanseMode, HanseSaleInput, HanseService } from './hanse.service.js';
import { AdvisorInput, HanseCalendarService } from './hanse-calendar.service.js';
import { BillingData, HanseBillingService } from './hanse-billing.service.js';

const isAdmin = (user: any) => ['COMPANY_ADMIN', 'SUPER_ADMIN'].includes(String(user?.role));

/** Users of the platform company (calendar, own leads). */
function assertPlatformStaff(user: any, adminOnly = false) {
  if (!isPlatformTenant(user?.tenantId)) throw new ForbiddenException('Nur für Calendra.');
  if (adminOnly && !isAdmin(user)) throw new ForbiddenException('Nur für Administratoren.');
}

@ApiTags('Hanse Wasserfilter')
@Controller('hanse')
export class HanseController {
  constructor(
    private readonly hanse: HanseService,
    private readonly calendar: HanseCalendarService,
    private readonly billing: HanseBillingService,
  ) {}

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
  @ApiOperation({ summary: 'Firma (selbst nachtelefoniert): Verkauf mit Modell und Preis melden – Calendra bestätigt' })
  reportSale(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() body: { note?: string; sale?: HanseSaleInput },
  ) {
    return this.hanse.reportSale(tenantId, id, String(body?.note || ''), user, body?.sale);
  }

  @Post('leads/:id/outcome')
  @ApiOperation({ summary: 'Calendra: Ergebnis eines Leads (Analyse erledigt, verkauft mit Modell/Preis, kein Interesse)' })
  outcome(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() body: { outcome?: 'ANALYSIS_DONE' | 'SOLD' | 'NO_INTEREST'; note?: string; followUpDays?: number; sale?: HanseSaleInput },
  ) {
    assertPlatformStaff(user);
    return this.hanse.platformOutcome(id, body?.outcome as any, { note: body?.note, followUpDays: body?.followUpDays, actor: user, sale: body?.sale });
  }

  @Post('leads/:id/stage')
  @ApiOperation({ summary: 'Verkaufsschritt erfassen (Analyse, Ergebnis, Angebot, Ratenkauf) – optional Rückruf in N Tagen' })
  setStage(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() body: { stage?: string; note?: string; followUpDays?: number },
  ) {
    return this.hanse.setStage(tenantId, id, String(body?.stage || ''), { note: body?.note, followUpDays: body?.followUpDays, actor: user });
  }

  @Post('leads/:id/widerruf')
  @ApiOperation({ summary: 'Widerruf des Kunden erfassen (Storno, offene Provision entfällt)' })
  widerruf(@CurrentTenant() tenantId: string, @CurrentUser() user: any, @Param('id') id: string, @Body() body: { note?: string }) {
    return this.hanse.recordWiderruf(tenantId, id, String(body?.note || ''), user);
  }

  @Get('funnel')
  @ApiOperation({ summary: 'Verkaufsweg: Quoten von der Wasseranalyse bis zum Verkauf (letzte N Tage)' })
  funnel(@CurrentTenant() tenantId: string, @Query('days') days?: string) {
    return this.hanse.funnel(tenantId, Number(days) || 90);
  }

  // ---------------------------------------------------------------- filter models & revenue

  @Get('models')
  @ApiOperation({ summary: 'Aktive Filtermodelle (für die Verkaufsmeldung)' })
  models() {
    return this.hanse.filterModels(false);
  }

  @Get('platform/models')
  platformModels(@CurrentUser() user: any) {
    assertPlatformStaff(user, true);
    return this.hanse.filterModels(true);
  }

  @Post('platform/models')
  @ApiOperation({ summary: 'Calendra: Filtermodell anlegen' })
  createModel(@CurrentUser() user: any, @Body() body: { name?: string; listPrice?: number | null }) {
    assertPlatformStaff(user, true);
    return this.hanse.saveFilterModel(null, body || {});
  }

  @Patch('platform/models/:id')
  updateModel(@CurrentUser() user: any, @Param('id') id: string, @Body() body: { name?: string; listPrice?: number | null; isActive?: boolean }) {
    assertPlatformStaff(user, true);
    return this.hanse.saveFilterModel(id, body || {});
  }

  @Get('platform/revenue')
  @ApiOperation({ summary: 'Calendra: Filterverkäufe und Umsatz je Monat, Modell und Quelle' })
  revenue(@CurrentUser() user: any, @Query('from') from?: string, @Query('to') to?: string) {
    assertPlatformAdmin(user);
    return this.hanse.revenueReport(from, to);
  }

  // ---------------------------------------------------------------- calendar

  @Get('calendar')
  @ApiOperation({ summary: 'Calendra: Termine der Wasseranalyse (Woche)' })
  calendarView(@CurrentUser() user: any, @Query('from') from?: string, @Query('days') days?: string) {
    assertPlatformStaff(user);
    return this.calendar.calendar(from, Number(days) || 7);
  }

  @Get('calendar/slots')
  @ApiOperation({ summary: 'Calendra: freie Termine eines Tages je Berater' })
  slots(@CurrentUser() user: any, @Query('date') date: string, @Query('postalCode') postalCode?: string) {
    assertPlatformStaff(user);
    return this.calendar.freeSlots(date, postalCode);
  }

  @Get('leads/:id/appointments')
  leadAppointments(@CurrentUser() user: any, @Param('id') id: string) {
    assertPlatformStaff(user);
    return this.calendar.leadAppointments(id);
  }

  @Post('leads/:id/appointments')
  @ApiOperation({ summary: 'Calendra: Wasseranalyse buchen (optional SMS an den Kunden)' })
  book(@CurrentUser() user: any, @Param('id') id: string, @Body() body: { advisorId?: string; startsAt?: string; note?: string; sendSms?: boolean }) {
    assertPlatformStaff(user);
    return this.calendar.book(id, body || {}, user);
  }

  @Patch('appointments/:id')
  @ApiOperation({ summary: 'Calendra: Termin erledigt (startet Nachfass), nicht angetroffen oder abgesagt' })
  appointmentStatus(@CurrentUser() user: any, @Param('id') id: string, @Body() body: { status?: string; followUpDays?: number; note?: string }) {
    assertPlatformStaff(user);
    return this.calendar.setStatus(id, String(body?.status || ''), { followUpDays: body?.followUpDays, note: body?.note, actor: user });
  }

  @Get('advisors')
  advisors(@CurrentUser() user: any) {
    assertPlatformStaff(user);
    return this.calendar.advisors(true);
  }

  @Post('advisors')
  @ApiOperation({ summary: 'Calendra: Berater für die Wasseranalyse anlegen' })
  createAdvisor(@CurrentUser() user: any, @Body() body: AdvisorInput) {
    assertPlatformStaff(user, true);
    return this.calendar.createAdvisor(body || {});
  }

  @Patch('advisors/:id')
  updateAdvisor(@CurrentUser() user: any, @Param('id') id: string, @Body() body: AdvisorInput) {
    assertPlatformStaff(user, true);
    return this.calendar.updateAdvisor(id, body || {});
  }

  // ---------------------------------------------------------------- commissions & credit notes

  @Get('commissions')
  @ApiOperation({ summary: 'Firma: eigene Provisionen' })
  commissions(@CurrentTenant() tenantId: string) {
    return this.hanse.companyCommissions(tenantId);
  }

  @Get('billing')
  @ApiOperation({ summary: 'Eigene Rechnungsdaten (Firma: Empfänger der Gutschrift, Calendra: Aussteller)' })
  getBilling(@CurrentTenant() tenantId: string) {
    return this.billing.billing(tenantId);
  }

  @Put('billing')
  saveBilling(@CurrentTenant() tenantId: string, @CurrentUser() user: any, @Body() body: BillingData) {
    if (!isAdmin(user)) throw new ForbiddenException('Nur Administratoren können die Rechnungsdaten ändern.');
    return this.billing.saveBilling(tenantId, body || {});
  }

  @Get('payouts')
  @ApiOperation({ summary: 'Firma: Gutschriften der ausgezahlten Provisionen' })
  payouts(@CurrentTenant() tenantId: string) {
    return this.billing.companyPayouts(tenantId);
  }

  @Get('payouts/:id/pdf')
  @ApiOperation({ summary: 'Gutschrift als PDF' })
  async payoutPdf(@CurrentTenant() tenantId: string, @CurrentUser() user: any, @Param('id') id: string, @Res() res: any) {
    if (isPlatformTenant(tenantId)) assertPlatformAdmin(user);
    const { filename, bytes } = await this.billing.pdf(id, tenantId);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.end(Buffer.from(bytes));
  }

  @Get('platform/commissions')
  @ApiOperation({ summary: 'Calendra: Provisionen je Firma' })
  platformCommissions(@CurrentUser() user: any) {
    assertPlatformAdmin(user);
    return this.hanse.platformCommissions();
  }

  @Get('platform/payouts')
  @ApiOperation({ summary: 'Calendra: alle Gutschriften' })
  platformPayouts(@CurrentUser() user: any) {
    assertPlatformAdmin(user);
    return this.billing.allPayouts();
  }

  @Get('platform/companies/:tenantId/billing')
  companyBilling(@CurrentUser() user: any, @Param('tenantId') tenantId: string) {
    assertPlatformAdmin(user);
    return this.billing.billing(tenantId);
  }

  @Put('platform/companies/:tenantId/billing')
  @ApiOperation({ summary: 'Calendra: Rechnungsdaten einer Firma hinterlegen' })
  saveCompanyBilling(@CurrentUser() user: any, @Param('tenantId') tenantId: string, @Body() body: BillingData) {
    assertPlatformAdmin(user);
    return this.billing.saveBilling(tenantId, body || {});
  }

  @Post('platform/commissions/:tenantId/payout')
  @ApiOperation({ summary: 'Calendra: offene Provisionen auszahlen und Gutschrift erstellen' })
  payout(@CurrentUser() user: any, @Param('tenantId') tenantId: string) {
    assertPlatformAdmin(user);
    return this.billing.payout(tenantId, user);
  }
}
