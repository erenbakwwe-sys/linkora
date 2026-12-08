import { Controller, Post, Get, Body, Req, BadRequestException } from '@nestjs/common';
import { runAsSystem } from '../../common/services/request-context.js';
import { AuthService } from './auth.service.js';
import { Public } from '../../common/guards/public.decorator.js';
import { attemptKey, clientIp } from '../../common/security/login-limiter.js';

@Controller(['v1/auth', 'auth'])
export class AuthController {
  constructor(private authService: AuthService) {}

  @Public()
  @Post('login')
  async login(
    @Body() body: { email?: string; username?: string; identifier?: string; password: string; tenantSlug?: string },
    @Req() req: any,
  ) {
    const id = body.email || body.username || body.identifier || '';
    const account = attemptKey('login', id);
    const ip = attemptKey('ip', clientIp(req));
    // The user's tenant is not known yet: look the account up across tenants
    return runAsSystem(async () => {
      const limiter = this.authService.limiter;
      await limiter.check([
        { key: account, max: 10 },
        { key: ip, max: 40 },
      ]);
      try {
        const res = await this.authService.login(id, body.password, body.tenantSlug);
        await limiter.clear(account);
        return res;
      } catch (e: any) {
        if (e?.status === 401 || e?.status === 403) await limiter.fail([account, ip]);
        throw e;
      }
    });
  }

  @Public()
  @Post('mfa/verify')
  async verifyMfa(@Body() body: { mfaToken?: string; code?: string }, @Req() req: any) {
    const token = attemptKey('mfa', String(body?.mfaToken || ''));
    const ip = attemptKey('ip', clientIp(req));
    return runAsSystem(async () => {
      const limiter = this.authService.limiter;
      // a 6-digit code must not be guessable: 5 tries per sign-in
      await limiter.check([
        { key: token, max: 5 },
        { key: ip, max: 40 },
      ]);
      try {
        return await this.authService.verifyMfa(String(body?.mfaToken || ''), String(body?.code || ''));
      } catch (e: any) {
        if (e?.status === 401 || e?.status === 403) await limiter.fail([token, ip]);
        throw e;
      }
    });
  }

  @Public()
  @Post('refresh')
  async refresh(@Body() body: { refreshToken: string }) {
    return runAsSystem(() => this.authService.refreshToken(body?.refreshToken));
  }

  @Post('switch-mode')
  async switchMode(@Req() req: any, @Body() body: { mode: 'MANAGER' | 'AGENT' }) {
    if (body?.mode !== 'MANAGER' && body?.mode !== 'AGENT') {
      throw new BadRequestException('mode must be MANAGER or AGENT');
    }
    return this.authService.switchMode(req.user.sub, body.mode, req.user.role, req.user.tenantId, !!req.user.mfa);
  }

  @Post('switch-tenant')
  async switchTenant(@Req() req: any, @Body() body: { tenantId: string }) {
    if (!body?.tenantId || typeof body.tenantId !== 'string') {
      throw new BadRequestException('tenantId is required');
    }
    return this.authService.switchTenant(req.user.sub, req.user.tenantId, body.tenantId, req.user.role, !!req.user.mfa);
  }

  @Get('me')
  async getMe(@Req() req: any) {
    return this.authService.getMe(req.user.sub, req.user.tenantId);
  }
}
