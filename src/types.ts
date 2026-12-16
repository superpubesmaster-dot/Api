export type AllowedModel = 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';
export type EnvironmentType = 'production' | 'development';
export type KeyStatus = 'active' | 'paused' | 'revoked';
export type PlanId = 'developer' | 'pro' | 'team';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  plan: PlanId;
  creditBalanceMicrodollars: number;
  monthlyTokenAllowance: number;
  monthlyTokensUsed: number;
  promoCode?: string | null;
  promoExpiresAt?: { seconds: number; nanoseconds: number } | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PromoOfferRecord {
  id: string;
  plan: 'pro' | 'team';
  durationDays: number;
  maxClaims: number;
  claimedCount: number;
  claimedByUid: string;
  status: 'open' | 'claimed';
  claimedAt?: { seconds: number; nanoseconds: number } | null;
  expiresAt?: { seconds: number; nanoseconds: number } | null;
  createdAt?: { seconds: number; nanoseconds: number } | null;
  updatedAt?: { seconds: number; nanoseconds: number } | null;
}

export interface ProjectRecord {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  environment: EnvironmentType;
  createdAt?: { seconds: number; nanoseconds: number } | null;
  updatedAt?: { seconds: number; nanoseconds: number } | null;
}

export interface ApiKeyRecord {
  id: string;
  ownerId: string;
  projectId: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
  environment: EnvironmentType;
  allowedModels: AllowedModel[];
  rpmLimit: number;
  status: KeyStatus;
  requestCount: number;
  totalTokens: number;
  lastUsedAt?: { seconds: number; nanoseconds: number } | null;
  createdAt?: { seconds: number; nanoseconds: number } | null;
  updatedAt?: { seconds: number; nanoseconds: number } | null;
}

export interface UsageLogRecord {
  id: string;
  ownerId: string;
  projectId: string;
  keyId: string;
  keyPrefix: string;
  model: AllowedModel;
  statusCode: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costMicrodollars: number;
  latencyMs: number;
  createdAt?: { seconds: number; nanoseconds: number } | null;
}

export interface BillingTransactionRecord {
  id: string;
  ownerId: string;
  kind: 'credit_pack' | 'subscription' | 'promo' | 'usage_debit';
  itemId: string;
  description: string;
  amountCents: number;
  creditsDeltaMicrodollars: number;
  squareOrderId: string;
  squarePaymentId: string;
  status: 'completed' | 'pending' | 'failed';
  createdAt?: { seconds: number; nanoseconds: number } | null;
}

export const MODEL_CATALOG: Record<
  AllowedModel,
  {
    id: AllowedModel;
    label: string;
    tier: string;
    contextWindow: string;
    inputRateMicrodollarsPer1M: number;
    outputRateMicrodollarsPer1M: number;
    summary: string;
  }
> = {
  'gemini-4-hydrogen': {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    tier: 'Balanced',
    contextWindow: '1M tokens',
    inputRateMicrodollarsPer1M: 750_000,
    outputRateMicrodollarsPer1M: 3_000_000,
    summary: 'Primary general-purpose model for chat, structured JSON, code generation, and reasoning.',
  },
  'gemini-3.1-flash-lite': {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash Lite',
    tier: 'Low-Latency',
    contextWindow: '1M tokens',
    inputRateMicrodollarsPer1M: 250_000,
    outputRateMicrodollarsPer1M: 1_000_000,
    summary: 'High-throughput model optimized for classification, extraction, and ultra-fast responses.',
  },
};

export const PLAN_CATALOG: Record<
  PlanId,
  {
    id: PlanId;
    name: string;
    audience: string;
    priceCentsMonthly: number;
    maxRpmPerKey: number;
    monthlyTokenAllowance: number;
    maxProjects: number;
    features: string[];
  }
> = {
  developer: {
    id: 'developer',
    name: 'Developer',
    audience: 'For prototyping & side projects',
    priceCentsMonthly: 0,
    maxRpmPerKey: 30,
    monthlyTokenAllowance: 50_000,
    maxProjects: 3,
    features: [
      '50,000 included tokens / month',
      'Up to 30 RPM per API key',
      'Up to 3 project workspaces',
      'Top up anytime with prepaid credits',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    audience: 'For production applications',
    priceCentsMonthly: 2900,
    maxRpmPerKey: 300,
    monthlyTokenAllowance: 2_000_000,
    maxProjects: 25,
    features: [
      '2,000,000 included tokens / month',
      'Up to 300 RPM per API key',
      'Up to 25 project workspaces',
      'Priority gateway throughput & streaming',
    ],
  },
  team: {
    id: 'team',
    name: 'Team',
    audience: 'For scaling engineering teams',
    priceCentsMonthly: 9900,
    maxRpmPerKey: 1000,
    monthlyTokenAllowance: 10_000_000,
    maxProjects: 100,
    features: [
      '10,000,000 included tokens / month',
      'Up to 1,000 RPM per API key',
      'Up to 100 project workspaces',
      'Full request telemetry & audit history',
    ],
  },
};

export const CREDIT_PACKS: {
  id: 'pack_10' | 'pack_50' | 'pack_200';
  label: string;
  priceCents: number;
  creditMicrodollars: number;
  bonusLabel: string;
}[] = [
  {
    id: 'pack_10',
    label: '$10 Starter Credits',
    priceCents: 1000,
    creditMicrodollars: 10_000_000,
    bonusLabel: 'Standard pay-as-you-go rate',
  },
  {
    id: 'pack_50',
    label: '$50 Growth Credits',
    priceCents: 5000,
    creditMicrodollars: 55_000_000,
    bonusLabel: 'Includes $5.00 bonus credit (+10%)',
  },
  {
    id: 'pack_200',
    label: '$200 Scale Credits',
    priceCents: 20000,
    creditMicrodollars: 230_000_000,
    bonusLabel: 'Includes $30.00 bonus credit (+15%)',
  },
];

export function computeRequestCostMicrodollars(
  model: AllowedModel,
  promptTokens: number,
  completionTokens: number
): number {
  const rates = MODEL_CATALOG[model];
  const raw =
    (promptTokens * rates.inputRateMicrodollarsPer1M +
      completionTokens * rates.outputRateMicrodollarsPer1M) /
    1_000_000;
  return Math.max(1, Math.ceil(raw));
}

export function formatUsdFromMicrodollars(microdollars: number): string {
  const dollars = microdollars / 1_000_000;
  if (dollars > 0 && dollars < 0.01) {
    return `$${dollars.toFixed(4)}`;
  }
  return `$${dollars.toFixed(2)}`;
}
