import type { OrderRecord, UserProfile } from '../types/catalog';
import type { OrderCustomerDetails } from './catalogHelpers';

export interface CustomerProfileContactInput {
  name: string;
  phone: string;
}

export interface SavedCustomerContact {
  name: string;
  phone: string;
}

export function normalizeCustomerProfileContact(input: CustomerProfileContactInput): {
  ownerName: string;
  whatsappNumber: string | null;
} {
  const name = input.name.trim();
  const phone = input.phone.trim();

  if (name.length > 100) throw new Error('El nombre no puede superar 100 caracteres.');
  if (phone.length > 25) throw new Error('El teléfono no puede superar 25 caracteres.');
  const digits = phone.replace(/\D/g, '');
  if (phone && (digits.length < 7 || digits.length > 20)) {
    throw new Error('Escribe un teléfono válido o deja el campo vacío.');
  }

  // owner_name is NOT NULL in the existing schema. A generic display name keeps
  // the field optional for the buyer without weakening that database constraint.
  return { ownerName: name || 'Usuario', whatsappNumber: phone || null };
}

export function getSavedCustomerContact(
  profile: Pick<UserProfile, 'ownerName' | 'whatsappNumber'> | null | undefined,
): SavedCustomerContact {
  return {
    name: profile?.ownerName?.trim() || '',
    phone: profile?.whatsappNumber?.trim() || '',
  };
}

export function resolveCheckoutContact(
  current: OrderCustomerDetails,
  savedProfile: SavedCustomerContact | null | undefined,
  localContact: Partial<SavedCustomerContact> | null | undefined,
): OrderCustomerDetails {
  return {
    ...current,
    // The authenticated profile is authoritative. Device data is only a guest
    // fallback, and whatever the buyer already typed remains the final fallback.
    name: savedProfile?.name.trim() || localContact?.name?.trim() || current.name,
    phone: savedProfile?.phone.trim() || localContact?.phone?.trim() || current.phone,
  };
}

export interface ProfilePurchaseActivity {
  orderCount: number;
  lastOrderAt: string | null;
}

export function getProfilePurchaseActivity(
  profile: Pick<UserProfile, 'whatsappNumber' | 'countryCode'>,
  orders: Array<Pick<OrderRecord, 'customerPhone' | 'createdAt'>>,
): ProfilePurchaseActivity {
  const localDigits = (profile.whatsappNumber || '').replace(/\D/g, '');
  if (localDigits.length < 5) return { orderCount: 0, lastOrderAt: null };

  const countryDigits = (profile.countryCode || '').replace(/\D/g, '');
  const fullDigits = countryDigits && !localDigits.startsWith(countryDigits)
    ? `${countryDigits}${localDigits}`
    : localDigits;
  const matchingOrders = orders.filter((order) => {
    const orderDigits = (order.customerPhone || '').replace(/\D/g, '');
    return orderDigits === localDigits || orderDigits === fullDigits;
  });

  let latestTime = Number.NEGATIVE_INFINITY;
  let lastOrderAt: string | null = null;
  for (const order of matchingOrders) {
    if (!order.createdAt) continue;
    const value = String(order.createdAt);
    const time = Date.parse(value);
    if (Number.isFinite(time) && time > latestTime) {
      latestTime = time;
      lastOrderAt = value;
    }
  }

  return { orderCount: matchingOrders.length, lastOrderAt };
}
