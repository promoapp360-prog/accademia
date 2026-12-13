function selected(ctx, category) {
  const value = ctx.cookies?.[`mb_${category}`];
  return value === 'yes' || (ctx.cookies?.mb_consent === 'all' && value === undefined);
}

export function hasGoogleConsent(ctx) {
  return Boolean(ctx.settings?.tracking?.google_tag_id && selected(ctx, 'google'));
}

export function hasMetaConsent(ctx) {
  return Boolean(ctx.settings?.tracking?.meta_pixel_id && selected(ctx, 'meta'));
}

export function hasInternalStatsConsent(ctx) {
  return selected(ctx, 'stats');
}

export function hasExternalTrackingConsent(ctx) {
  return hasGoogleConsent(ctx) || hasMetaConsent(ctx);
}
