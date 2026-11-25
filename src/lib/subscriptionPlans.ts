import type { UserPlanId } from '../types/catalog';

export type SubscriptionChoice = 'trial' | 'monthly' | 'quarterly' | 'semiannual' | 'annual';

export interface SubscriptionOption {
  label: string;
  price: string;
  description: string;
  plan: UserPlanId;
  durationMonths: number;
  isTrial: boolean;
}

export const SUBSCRIPTION_OPTIONS: Record<SubscriptionChoice, SubscriptionOption> = {
  trial: {
    label: 'Prueba gratuita',
    price: '$0',
    description: '8 días para probar WhatsShop',
    plan: 'free',
    durationMonths: 0,
    isTrial: true,
  },
  monthly: {
    label: 'Mensual',
    price: '$1',
    description: '1 mes de servicio',
    plan: 'free',
    durationMonths: 1,
    isTrial: false,
  },
  quarterly: {
    label: 'Trimestral',
    price: '$5',
    description: '3 meses de servicio',
    plan: 'pro',
    durationMonths: 3,
    isTrial: false,
  },
  semiannual: {
    label: 'Semestral',
    price: '$10',
    description: '6 meses de servicio',
    plan: 'business',
    durationMonths: 6,
    isTrial: false,
  },
  annual: {
    label: 'Anual',
    price: '$20',
    description: '12 meses de servicio',
    plan: 'enterprise',
    durationMonths: 12,
    isTrial: false,
  },
};
