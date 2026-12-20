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
  trial: { label: 'Mes de prueba', price: '$1', description: 'Primer mes de prueba por un dólar · 30 días', plan: 'free', durationMonths: 1, isTrial: false, configId: 'trial-month', introductory: true },
  monthly: { label: 'Inicial', price: '$5', description: 'Plan Inicial · facturación mensual', plan: 'free', durationMonths: 1, isTrial: false, configId: 'initial' },
  quarterly: { label: 'Pro', price: '$15', description: 'Plan Pro · facturación mensual', plan: 'pro', durationMonths: 1, isTrial: false, configId: 'gold' },
  semiannual: { label: 'Empresarial', price: '$25', description: 'Plan Empresarial · facturación mensual', plan: 'business', durationMonths: 1, isTrial: false, configId: 'business' },
  multistore: { label: 'Multitiendas', price: '$30', description: 'Plan Multitiendas · facturación mensual', plan: 'enterprise', durationMonths: 1, isTrial: false, configId: 'multistore' },
  annual: { label: 'Empresarial completo', price: '$35', description: 'Plan Corporativo · facturación mensual', plan: 'enterprise', durationMonths: 1, isTrial: false, configId: 'corporate' },
};
