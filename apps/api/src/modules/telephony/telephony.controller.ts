import { Body, Controller, Delete, ForbiddenException, Get, Param, Patch, Post, Put, Query, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant, CurrentUser } from '../../common/guards/user.decorator.js';
import { isPlatformTenant } from '../../common/security/secrets.js';
import { assertPlatformAdmin } from '../tenants/platform.service.js';
import { TelephonyShopService } from './telephony-shop.service.js';
import { TelephonySipService } from './telephony-sip.service.js';
import { Public } from '../../common/guards/public.decorator.js';

@ApiTags('Rufnummern & Minutenpreise')
@Controller('telephony')
export class TelephonyController {
  constructor(
    private readonly shop: TelephonyShopService,
    private readonly sip: TelephonySipService,
  ) {}

  // ---------------------------------------------------------------- SIP access of the company

  @Get('sip')
  @ApiOperation({ summary: 'SIP-Zugang der Firma (ohne Passwort)' })
  sipAccount(@CurrentTenant() tenantId: string, @CurrentUser() user: any) {
    this.shop.assertCompanyAdmin(user);
    this.sip.syncSoon();
    return this.sip.account(tenantId);
  }

  @Post('sip')
  @ApiOperation({ summary: 'SIP-Zugang anlegen (Softphones der Agenten, Abrechnung über das Guthaben)' })
  createSip(@CurrentTenant() tenantId: string, @CurrentUser() user: any) {
    this.shop.assertCompanyAdmin(user);
    return this.sip.create(tenantId);
  }

  @Get('sip/password')
  @ApiOperation({ summary: 'SIP-Passwort anzeigen (nur Administratoren)' })
  sipPassword(@CurrentTenant() tenantId: string, @CurrentUser() user: any) {
    this.shop.assertCompanyAdmin(user);
    return this.sip.password(tenantId);
  }

  @Get('prices')
  @ApiOperation({ summary: 'Preise der eigenen Firma (Rufnummer, Minute Festnetz/Mobil)' })
  prices(@CurrentTenant() tenantId: string) {
    return this.shop.pricesFor(tenantId);
  }

  @Get('numbers')
  @ApiOperation({ summary: 'Eigene Rufnummern' })
  numbers(@CurrentTenant() tenantId: string, @CurrentUser() user: any) {
    this.shop.assertCompanyAdmin(user);
    return this.shop.list(tenantId);
  }

  @Get('shop/search')
  @ApiOperation({ summary: 'Freie Rufnummern suchen (Vorwahl, Art) – mit Verkaufspreis' })
  search(@CurrentTenant() tenantId: string, @CurrentUser() user: any, @Query('ndc') ndc?: string, @Query('type') type?: string, @Query('contains') contains?: string) {
    this.shop.assertCompanyAdmin(user);
    return this.shop.search(tenantId, { ndc, type, contains });
  }

  @Get('shop/requirements')
  @ApiOperation({ summary: 'Angaben, die die Bundesnetzagentur für die Nummernart verlangt' })
  requirements(@CurrentTenant() tenantId: string, @CurrentUser() user: any, @Query('type') type?: string) {
    this.shop.assertCompanyAdmin(user);
    return this.shop.requirementFields(tenantId, String(type || 'local'));
  }

  @Get('shop/declaration')
  @ApiOperation({ summary: 'Erklärung zum Ortsbezug als PDF (vorausgefüllt, zum Unterschreiben)' })
  async declaration(@CurrentTenant() tenantId: string, @CurrentUser() user: any, @Query('ndc') ndc: string, @Query('number') number: string, @Res() res: any) {
    this.shop.assertCompanyAdmin(user);
    const bytes = await this.shop.declarationPdf(tenantId, { ndc, number });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="Erklaerung-Ortsbezug.pdf"');
    res.setHeader('Cache-Control', 'no-store');
    res.end(Buffer.from(bytes));
  }

  @Post('shop/purchase')
  @ApiOperation({ summary: 'Rufnummer kaufen (Einrichtung + erster Monat werden vom Guthaben abgebucht)' })
  purchase(@CurrentTenant() tenantId: string, @CurrentUser() user: any, @Body() body: { phoneNumber?: string; type?: string; answers?: any }) {
    this.shop.assertCompanyAdmin(user);
    return this.shop.purchase(tenantId, user, body || {});
  }

  @Patch('numbers/:id/assign')
  @ApiOperation({ summary: 'Rufnummer einem Agenten als Anrufer-ID zuweisen (userId null = niemand)' })
  assign(@CurrentTenant() tenantId: string, @CurrentUser() user: any, @Param('id') id: string, @Body() body: { userId?: string | null }) {
    this.shop.assertCompanyAdmin(user);
    return this.shop.assign(tenantId, id, body?.userId || null);
  }

  @Delete('numbers/:id')
  @ApiOperation({ summary: 'Rufnummer kündigen (keine Erstattung des laufenden Monats)' })
  release(@CurrentTenant() tenantId: string, @CurrentUser() user: any, @Param('id') id: string) {
    this.shop.assertCompanyAdmin(user);
    return this.shop.release(tenantId, id);
  }

  // ---------------------------------------------------------------- platform

  private assertPlatformStaffAdmin(user: any) {
    if (!isPlatformTenant(user?.tenantId)) throw new ForbiddenException('Nur für Calendra.');
    this.shop.assertCompanyAdmin(user);
  }

  @Get('platform/settings')
  settings(@CurrentUser() user: any) {
    this.assertPlatformStaffAdmin(user);
    return this.shop.settings();
  }

  @Put('platform/settings')
  @ApiOperation({ summary: 'Calendra: Verkaufs- und Einkaufspreise (Nummer, Minute)' })
  saveSettings(@CurrentUser() user: any, @Body() body: any) {
    this.assertPlatformStaffAdmin(user);
    return this.shop.saveSettings(body || {}, user);
  }

  @Get('platform/report')
  @ApiOperation({ summary: 'Calendra: Umsatz, Einkauf und Marge (Nummern und Minuten) je Firma' })
  report(@CurrentUser() user: any, @Query('month') month?: string) {
    assertPlatformAdmin(user);
    return this.shop.report(month);
  }

  @Get('platform/numbers')
  allNumbers(@CurrentUser() user: any) {
    assertPlatformAdmin(user);
    return this.shop.allNumbers();
  }

  @Get('platform/companies/:tenantId/prices')
  companyPrices(@CurrentUser() user: any, @Param('tenantId') tenantId: string) {
    assertPlatformAdmin(user);
    return this.shop.pricesFor(tenantId);
  }

  @Patch('platform/companies/:tenantId/prices')
  @ApiOperation({ summary: 'Calendra: eigene Preise für eine Firma (leer = Standard)' })
  setCompanyPrices(@CurrentUser() user: any, @Param('tenantId') tenantId: string, @Body() body: any) {
    assertPlatformAdmin(user);
    return this.shop.setCompanyRates(tenantId, body || {});
  }

  @Get('platform/sip')
  @ApiOperation({ summary: 'Calendra: SIP-Zugänge aller Firmen' })
  allSip(@CurrentUser() user: any) {
    assertPlatformAdmin(user);
    this.sip.syncSoon();
    return this.sip.all();
  }

  @Post('platform/calls/sync')
  @ApiOperation({ summary: 'Calendra: Gespräche jetzt vom Anbieter abrufen und abrechnen' })
  syncCalls(@CurrentUser() user: any) {
    this.assertPlatformStaffAdmin(user);
    return this.sip.syncCalls();
  }

  @Post('platform/billing/run')
  @ApiOperation({ summary: 'Calendra: fällige Monatsgebühren der Rufnummern jetzt abbuchen' })
  runBilling(@CurrentUser() user: any) {
    this.assertPlatformStaffAdmin(user);
    return this.shop.chargeDue();
  }
}

/** Call events of the carrier: only a trigger to read the (authenticated) call records. */
@ApiTags('Rufnummern & Minutenpreise')
@Controller(['webhooks', 'v1/webhooks'])
export class TelnyxWebhookController {
  constructor(private readonly sip: TelephonySipService) {}

  @Public()
  @Post('telnyx')
  event() {
    this.sip.syncSoon();
    return { received: true };
  }
}
