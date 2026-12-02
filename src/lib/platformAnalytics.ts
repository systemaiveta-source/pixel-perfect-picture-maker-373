import { supabase } from './supabase';

const SESSION_KEY = 'whatsshop:visitor-session';

function getVisitorId(): string | null {
  try {
    const existing = window.sessionStorage.getItem(SESSION_KEY);
    if (existing) return existing;
    const created = crypto.randomUUID();
    window.sessionStorage.setItem(SESSION_KEY, created);
    return created;
  } catch {
    return null;
  }
}

/** Send only anonymous session ID, event type, route and an optional dial code. */
export async function trackPlatformEvent(
  eventType: 'membership_plan_selected' | 'membership_checkout_started' | 'membership_payment_submitted',
  route: string,
  countryCode?: string | null,
  actorUid?: string | null,
): Promise<void> {
  const visitorId = typeof window === 'undefined' ? null : getVisitorId();
  const { error } = await supabase.from('platform_activity').insert({
    event_type: eventType,
    route: route.slice(0, 240),
    visitor_id: visitorId,
    actor_uid: actorUid || null,
    country_code: countryCode && /^\\+[0-9]{1,4}$/.test(countryCode) ? countryCode : null,
  });
  if (error) console.warn('WhatsShop analytics event could not be recorded:', error.message);
}
