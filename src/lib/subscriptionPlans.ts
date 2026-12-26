import type { UserPlanId } from '../types/catalog';

export type SubscriptionChoice = 'trial' | 'monthly' | 'quarterly' | 'semiannual' | 'multistore' | 'annual';

export interface SubscriptionOption {
  label: string;
  price: string;
  description: string;
  plan: UserPlanId;
  durationMonths: number;
  isTrial: boolean;
  configId: string;
  introductory?: boolean;
}

// These keys are kept stable for saved onboarding drafts. Commercial names and
// prices are loaded from platform_settings.subscription_plans at runtime.
export const SUBSCRIPTION_OPTIONS: Record<SubscriptionChoice, SubscriptionOption> = {
  // Retained only to migrate old saved drafts; this retired choice is never offered because its plan is absent from the active catalog.
  trial: { label: 'Plan retirado', price: '', description: 'Esta opción ya no está disponible.', plan: 'free', durationMonths: 1, isTrial: false, configId: 'trial-month', introductory: true },
  monthly: { label: 'Tienda', price: '$5', description: 'Tienda · facturación mensual', plan: 'free', durationMonths: 1, isTrial: false, configId: 'initial' },
  quarterly: { label: 'Tienda + POS', price: '$15', description: 'Tienda + POS · facturación mensual', plan: 'pro', durationMonths: 1, isTrial: false, configId: 'gold' },
  semiannual: { label: 'Tienda + POS + Contabilidad', price: '$25', description: 'Tienda + POS + Contabilidad · facturación mensual', plan: 'business', durationMonths: 1, isTrial: false, configId: 'business' },
  multistore: { label: 'Multitiendas', price: '$0', description: 'Plan Multitiendas · facturación mensual', plan: 'enterprise', durationMonths: 1, isTrial: false, configId: 'multistore' },
  annual: { label: 'Empresarial completo', price: '$35', description: 'Empresarial completo · facturación mensual', plan: 'enterprise', durationMonths: 1, isTrial: false, configId: 'corporate' },
};
