/**
 * Meta object ids arrive from the browser and go into Graph API paths, so they must be plain ids: digits only
 * ("act_" + digits for ad accounts). Anything else ("123/adcreatives", "me") would reach another Graph object.
 */
export const META_OBJECT_ID = /^\d{1,30}$/;
export const META_AD_ACCOUNT_ID = /^act_\d{1,30}$/;

export function isMetaObjectId(value: string): boolean {
  return META_OBJECT_ID.test(value);
}

export function isMetaAdAccountId(value: string): boolean {
  return META_AD_ACCOUNT_ID.test(value);
}
