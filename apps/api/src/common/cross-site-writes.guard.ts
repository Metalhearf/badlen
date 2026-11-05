import {
  ForbiddenException,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import type { AppConfig } from '../config/configuration';
import { msg } from './errors';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Whether the browser says this request left a page of another site. `Sec-Fetch-Site`
 * when it is sent; otherwise an `Origin` that is neither the app's nor this host's. A
 * script or API client sends neither, and passes.
 */
export function fromAnotherSite(headers: Request['headers'], webOrigin: string): boolean {
  const origin = headers.origin;
  if (origin === webOrigin) return false;
  const site = headers['sec-fetch-site'];
  if (site) return site !== 'same-origin' && site !== 'none';
  return origin !== undefined && URL.parse(origin)?.host !== headers.host;
}

/** Refuses a write a page on another site made the reader's browser send: login CSRF, and the rest. */
@Injectable()
export class CrossSiteWritesGuard implements CanActivate {
  constructor(private readonly config: ConfigService<AppConfig, true>) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(req.method)) return true;
    if (fromAnotherSite(req.headers, this.config.get('WEB_ORIGIN', { infer: true }))) {
      throw new ForbiddenException(msg('request.crossSite'));
    }
    return true;
  }
}
