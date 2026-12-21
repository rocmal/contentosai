import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
} from '@nestjs/common';
import { MetaApiError } from '../infrastructure/meta-marketing-api.client';

/** Shown when the person's Facebook sign-in for ads no longer works; the Ads page offers Reconnect. */
export const ADS_LOGIN_EXPIRED =
  'Your Facebook sign-in for ads has run out or was removed. Press Reconnect on the Ads page.';

/**
 * Words for the person when Facebook refuses something. Meta's developer text stays in the server log (the client
 * logs it), as for every vendor. Meta's error_user_msg is the exception: Meta writes it for advertisers (for
 * example why a budget is too low), so it is passed on.
 */
export function adsHttpError(error: unknown, action: string): HttpException {
  if (error instanceof HttpException) return error;
  if (!(error instanceof MetaApiError)) {
    return new ServiceUnavailableException(
      `Facebook did not ${action} just now. Please try again in a minute.`,
    );
  }
  if (error.isExpiredLogin) return new ConflictException(ADS_LOGIN_EXPIRED);
  if (error.isRateLimited) {
    return new HttpException(
      'Facebook is limiting how often Lumora can ask right now. Please try again in a few minutes.',
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
  if (error.userMessage) {
    const title = error.userTitle ? `${error.userTitle.replace(/[.:]\s*$/, '')}: ` : '';
    return new BadRequestException(`Facebook did not ${action}. ${title}${error.userMessage}`);
  }
  if (error.isPermission) {
    return new ForbiddenException(
      `Facebook did not let Lumora ${action}. Make sure you are an admin or advertiser on this ad account and Page, then press Reconnect and allow every permission Lumora asks for.`,
    );
  }
  return new ServiceUnavailableException(
    `Facebook did not ${action} just now. Please try again in a minute.`,
  );
}
