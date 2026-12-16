import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const ALLOWED_MODELS = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const;
type AllowedModel = (typeof ALLOWED_MODELS)[number];
type PlanId = 'developer' | 'pro' | 'team';

const MODEL_RATES: Record<AllowedModel, { inputPer1M: number; outputPer1M: number }> = {
  'gemini-4-hydrogen': { inputPer1M: 750_000, outputPer1M: 3_000_000 },
  'gemini-3.1-flash-lite': { inputPer1M: 250_000, outputPer1M: 1_000_000 },
};

const PLAN_LIMITS: Record<
  PlanId,
  { name: string; priceCentsMonthly: number; maxRpmPerKey: number; monthlyTokenAllowance: number }
> = {
  developer: {
    name: 'Developer',
    priceCentsMonthly: 0,
    maxRpmPerKey: 30,
    monthlyTokenAllowance: 50_000,
  },
  pro: {
    name: 'Pro',
    priceCentsMonthly: 2900,
    maxRpmPerKey: 300,
    monthlyTokenAllowance: 2_000_000,
  },
  team: {
    name: 'Team',
    priceCentsMonthly: 9900,
    maxRpmPerKey: 1000,
    monthlyTokenAllowance: 10_000_000,
  },
};

const CREDIT_PACK_CATALOG: Record<
  string,
  { id: string; label: string; priceCents: number; creditMicrodollars: number }
> = {
  pack_10: {
    id: 'pack_10',
    label: 'Keyloom $10 Credit Pack',
    priceCents: 1000,
    creditMicrodollars: 10_000_000,
  },
  pack_50: {
    id: 'pack_50',
    label: 'Keyloom $50 Growth Credit Pack ($55 Value)',
    priceCents: 5000,
    creditMicrodollars: 55_000_000,
  },
  pack_200: {
    id: 'pack_200',
    label: 'Keyloom $200 Scale Credit Pack ($230 Value)',
    priceCents: 20000,
    creditMicrodollars: 230_000_000,
  },
};

interface FirebaseConfig {
  projectId: string;
}

function loadFirebaseProjectId(): string {
  try {
    const raw = fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf-8');
    const parsed = JSON.parse(raw) as FirebaseConfig;
    return typeof parsed.projectId === 'string' ? parsed.projectId : '';
  } catch {
    return '';
  }
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();

function getSquareBaseUrl(): string {
  return process.env.SQUARE_ENVIRONMENT === 'production'
    ? 'https://connect.squareup.com'
    : 'https://connect.squareupsandbox.com';
}

function isSquareConfigured(): boolean {
  const token = process.env.SQUARE_ACCESS_TOKEN;
  const locationId = process.env.SQUARE_LOCATION_ID;
  return Boolean(token && token.trim().length > 0 && locationId && locationId.trim().length > 0);
}

// Server-side Gemini client (API key stays strictly on the server)
function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// Cache Google's public X.509 certificates for verifying Firebase ID tokens
let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }

  const res = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase public keys (${res.status})`);
  }

  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSeconds = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  certsExpiresAt = now + maxAgeSeconds * 1000;
  cachedCerts = (await res.json()) as Record<string, string>;
  return cachedCerts;
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

function base64UrlDecode(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLength = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLength), 'base64');
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedFirebaseUser> {
  if (!FIREBASE_PROJECT_ID) {
    throw new Error('Firebase project configuration is unavailable');
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed authentication token');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString('utf-8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf-8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token signature algorithm');
  }

  const certs = await getFirebasePublicCerts();
  const cert = certs[header.kid];
  if (!cert) {
    throw new Error('Unknown token signing key');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();

  const signatureValid = verifier.verify(cert, base64UrlDecode(signatureB64));
  if (!signatureValid) {
    throw new Error('Invalid token signature');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('Invalid token audience');
  }
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
    throw new Error('Invalid token issuer');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Authentication token expired');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Invalid token issue timestamp');
  }
  if (typeof payload.sub !== 'string' || !payload.sub) {
    throw new Error('Missing token subject');
  }
  if (payload.email_verified !== true || typeof payload.email !== 'string') {
    throw new Error('Verified email address required');
  }

  return {
    uid: payload.sub,
    email: payload.email,
    emailVerified: payload.email_verified,
  };
}

interface RawBodyRequest extends Request {
  rawBody?: string;
  firebaseUser?: VerifiedFirebaseUser;
}

async function requireFirebaseAuth(req: RawBodyRequest, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing Bearer authentication token.' });
      return;
    }
    const token = authHeader.slice(7).trim();
    const user = await verifyFirebaseIdToken(token);
    req.firebaseUser = user;
    next();
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unauthorized';
    res.status(401).json({ error: message });
  }
}

interface GatewayKeyRecord {
  id: string;
  ownerId: string;
  projectId: string;
  keyHash: string;
  keyPrefix: string;
  environment: 'production' | 'development';
  allowedModels: AllowedModel[];
  rpmLimit: number;
  status: 'active' | 'paused' | 'revoked';
}

interface UserBillingState {
  plan: PlanId;
  creditBalanceMicrodollars: number;
  monthlyTokenAllowance: number;
  monthlyTokensUsed: number;
  promoCode?: string | null;
  promoExpiresAtMs?: number | null;
}

interface PendingSquareCheckout {
  checkoutId: string;
  uid: string;
  kind: 'credit_pack' | 'subscription';
  itemId: string;
  description: string;
  amountCents: number;
  creditsDeltaMicrodollars: number;
  orderId: string;
  paymentLinkId: string;
  createdAt: number;
}

interface SettledPurchaseRecord {
  txId: string;
  uid: string;
  kind: 'credit_pack' | 'subscription';
  itemId: string;
  description: string;
  amountCents: number;
  creditsDeltaMicrodollars: number;
  squareOrderId: string;
  squarePaymentId: string;
  newPlan?: PlanId;
  newMonthlyAllowance?: number;
}

// In-memory gateway & billing registries
const gatewayKeysByHash = new Map<string, GatewayKeyRecord>();
const rateLimitWindows = new Map<string, number[]>();
const userBillingByUid = new Map<string, UserBillingState>();
const pendingCheckoutsById = new Map<string, PendingSquareCheckout>();
const pendingCheckoutsByOrderId = new Map<string, PendingSquareCheckout>();
const processedSquareOrderIds = new Set<string>();
const unsettledPurchasesByUid = new Map<string, SettledPurchaseRecord[]>();
let promoFirstYearStatus: 'open' | 'claimed' = 'open';

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;

function isAllowedModel(model: unknown): model is AllowedModel {
  return typeof model === 'string' && (ALLOWED_MODELS as readonly string[]).includes(model);
}

function hashRawKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}

function computeCostMicrodollars(
  model: AllowedModel,
  promptTokens: number,
  completionTokens: number
): number {
  const rates = MODEL_RATES[model];
  const raw =
    (promptTokens * rates.inputPer1M + completionTokens * rates.outputPer1M) / 1_000_000;
  return Math.max(1, Math.ceil(raw));
}

function getOrInitUserBilling(uid: string): UserBillingState {
  const existing = userBillingByUid.get(uid);
  if (existing) return existing;
  const fresh: UserBillingState = {
    plan: 'developer',
    creditBalanceMicrodollars: 0,
    monthlyTokenAllowance: PLAN_LIMITS.developer.monthlyTokenAllowance,
    monthlyTokensUsed: 0,
  };
  userBillingByUid.set(uid, fresh);
  return fresh;
}

function applySettledPurchase(
  checkout: PendingSquareCheckout,
  squarePaymentId: string
): SettledPurchaseRecord | null {
  if (processedSquareOrderIds.has(checkout.orderId)) {
    return null;
  }
  processedSquareOrderIds.add(checkout.orderId);

  const billing = getOrInitUserBilling(checkout.uid);
  const settled: SettledPurchaseRecord = {
    txId: `sq_${crypto.randomBytes(8).toString('hex')}`,
    uid: checkout.uid,
    kind: checkout.kind,
    itemId: checkout.itemId,
    description: checkout.description,
    amountCents: checkout.amountCents,
    creditsDeltaMicrodollars: checkout.creditsDeltaMicrodollars,
    squareOrderId: checkout.orderId,
    squarePaymentId,
  };

  if (checkout.kind === 'credit_pack') {
    billing.creditBalanceMicrodollars += checkout.creditsDeltaMicrodollars;
  } else if (checkout.kind === 'subscription' && (checkout.itemId === 'pro' || checkout.itemId === 'team')) {
    const planId = checkout.itemId as PlanId;
    billing.plan = planId;
    billing.monthlyTokenAllowance = PLAN_LIMITS[planId].monthlyTokenAllowance;
    settled.newPlan = planId;
    settled.newMonthlyAllowance = PLAN_LIMITS[planId].monthlyTokenAllowance;
  }

  userBillingByUid.set(checkout.uid, billing);

  const list = unsettledPurchasesByUid.get(checkout.uid) || [];
  list.push(settled);
  unsettledPurchasesByUid.set(checkout.uid, list);

  return settled;
}

function checkRateLimit(keyHash: string, rpmLimit: number): {
  allowed: boolean;
  remaining: number;
  resetSeconds: number;
} {
  const now = Date.now();
  const windowMs = 60_000;
  const recent = (rateLimitWindows.get(keyHash) || []).filter((ts) => now - ts < windowMs);

  if (recent.length >= rpmLimit) {
    const oldest = recent[0] || now;
    const resetSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    rateLimitWindows.set(keyHash, recent);
    return { allowed: false, remaining: 0, resetSeconds };
  }

  recent.push(now);
  rateLimitWindows.set(keyHash, recent);
  return {
    allowed: true,
    remaining: Math.max(0, rpmLimit - recent.length),
    resetSeconds: 60,
  };
}

function extractGatewayKey(req: Request): string | null {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  const xApiKey = req.headers['x-api-key'];
  if (typeof xApiKey === 'string' && xApiKey.trim().length > 0) {
    return xApiKey.trim();
  }
  return null;
}

interface ChatMessageInput {
  role?: unknown;
  content?: unknown;
}

function buildPromptAndSystem(body: Record<string, unknown>): {
  prompt: string;
  systemInstruction?: string;
  error?: string;
} {
  let systemInstruction =
    typeof body.systemInstruction === 'string' && body.systemInstruction.trim().length > 0
      ? body.systemInstruction.trim().slice(0, 4000)
      : undefined;

  if (typeof body.prompt === 'string' && body.prompt.trim().length > 0) {
    return {
      prompt: body.prompt.trim().slice(0, 24000),
      systemInstruction,
    };
  }

  if (Array.isArray(body.messages) && body.messages.length > 0) {
    const parts: string[] = [];
    for (const rawMsg of body.messages as ChatMessageInput[]) {
      if (!rawMsg || typeof rawMsg !== 'object') continue;
      const role = typeof rawMsg.role === 'string' ? rawMsg.role : 'user';
      const content = typeof rawMsg.content === 'string' ? rawMsg.content.trim() : '';
      if (!content) continue;
      if (role === 'system' && !systemInstruction) {
        systemInstruction = content.slice(0, 4000);
      } else {
        parts.push(`${role === 'assistant' ? 'Assistant' : 'User'}: ${content.slice(0, 12000)}`);
      }
    }
    const joined = parts.join('\n\n').trim();
    if (joined.length > 0) {
      return { prompt: joined.slice(0, 24000), systemInstruction };
    }
  }

  return { prompt: '', error: 'Provide either a non-empty "prompt" string or "messages" array.' };
}

function resolveAppOrigin(req: Request): string {
  const envUrl = process.env.APP_URL;
  if (envUrl && envUrl !== 'MY_APP_URL' && /^https?:\/\//i.test(envUrl)) {
    return envUrl.replace(/\/$/, '');
  }
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function verifySquareSignature(
  rawBody: string,
  signatureHeader: string,
  signatureKey: string,
  notificationUrl: string
): boolean {
  const hmac = crypto.createHmac('sha256', signatureKey);
  hmac.update(notificationUrl + rawBody);
  const expected = hmac.digest('base64');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signatureHeader, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function fetchSquareOrderStatus(orderId: string): Promise<{
  completed: boolean;
  paymentId: string;
  state: string;
}> {
  const token = process.env.SQUARE_ACCESS_TOKEN;
  if (!token) {
    throw new Error('SQUARE_ACCESS_TOKEN is not configured.');
  }
  const res = await fetch(`${getSquareBaseUrl()}/v2/orders/${encodeURIComponent(orderId)}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      'Square-Version': '2024-10-17',
    },
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Square order lookup failed (${res.status}): ${errText}`);
  }
  const json = (await res.json()) as {
    order?: {
      state?: string;
      tenders?: Array<{ id?: string; payment_id?: string }>;
    };
  };
  const state = json.order?.state || 'UNKNOWN';
  const tenders = json.order?.tenders || [];
  const paymentId = tenders[0]?.payment_id || tenders[0]?.id || `ord_${orderId}`;
  const completed = state === 'COMPLETED' || tenders.length > 0;
  return { completed, paymentId, state };
}

async function startServer() {
  const app = express();
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as RawBodyRequest).rawBody = buf.toString('utf8');
      },
    })
  );

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'keyloom-gateway' });
  });

  // Billing configuration (never leaks secrets)
  app.get('/api/billing/config', (req, res) => {
    const origin = resolveAppOrigin(req);
    res.json({
      squareConfigured: isSquareConfigured(),
      webhookConfigured: Boolean(process.env.SQUARE_WEBHOOK_SIGNATURE_KEY?.trim()),
      environment: process.env.SQUARE_ENVIRONMENT === 'production' ? 'production' : 'sandbox',
      webhookUrl: `${origin}/api/webhooks/square`,
    });
  });

  // Public promo availability status (no PII exposed)
  app.get('/api/promos/status', (_req, res) => {
    res.json({
      id: 'first_year_free',
      plan: 'pro',
      durationDays: 365,
      maxClaims: 1,
      available: promoFirstYearStatus === 'open',
      status: promoFirstYearStatus,
    });
  });

  // Sync persisted promo claim state from authenticated client
  app.post('/api/promos/sync', requireFirebaseAuth, (req: RawBodyRequest, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    if (body.status === 'claimed') {
      promoFirstYearStatus = 'claimed';
    } else if (body.status === 'open') {
      promoFirstYearStatus = 'open';
    }
    res.json({ status: promoFirstYearStatus, available: promoFirstYearStatus === 'open' });
  });

  // Sync persisted Firestore billing state + collect any webhook-settled purchases
  app.post('/api/billing/sync', requireFirebaseAuth, (req: RawBodyRequest, res: Response) => {
    const user = req.firebaseUser;
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const clientPlan: PlanId =
      body.plan === 'pro' || body.plan === 'team' ? body.plan : 'developer';
    const clientCredits =
      typeof body.creditBalanceMicrodollars === 'number' && Number.isInteger(body.creditBalanceMicrodollars)
        ? Math.max(0, body.creditBalanceMicrodollars)
        : 0;
    const clientUsed =
      typeof body.monthlyTokensUsed === 'number' && Number.isInteger(body.monthlyTokensUsed)
        ? Math.max(0, body.monthlyTokensUsed)
        : 0;
    const promoCode = typeof body.promoCode === 'string' ? body.promoCode : null;
    const promoExpiresAtMs =
      typeof body.promoExpiresAtMs === 'number' ? body.promoExpiresAtMs : null;
    const knownOrderIds = Array.isArray(body.knownSquareOrderIds)
      ? body.knownSquareOrderIds.filter((x): x is string => typeof x === 'string')
      : [];

    for (const ordId of knownOrderIds) {
      processedSquareOrderIds.add(ordId);
    }

    const existing = userBillingByUid.get(user.uid);
    if (!existing) {
      userBillingByUid.set(user.uid, {
        plan: clientPlan,
        creditBalanceMicrodollars: clientCredits,
        monthlyTokenAllowance: PLAN_LIMITS[clientPlan].monthlyTokenAllowance,
        monthlyTokensUsed: clientUsed,
        promoCode,
        promoExpiresAtMs,
      });
    } else if (promoCode || existing.promoCode) {
      // Keep server billing tier aligned if user just claimed or reset promo
      existing.plan = clientPlan;
      existing.monthlyTokenAllowance = PLAN_LIMITS[clientPlan].monthlyTokenAllowance;
      existing.promoCode = promoCode;
      existing.promoExpiresAtMs = promoExpiresAtMs;
      userBillingByUid.set(user.uid, existing);
    }

    const pendingSettlements = unsettledPurchasesByUid.get(user.uid) || [];
    const current = getOrInitUserBilling(user.uid);

    res.json({
      billing: current,
      pendingSettlements,
    });
  });

  // Acknowledge that client persisted settled purchases to Firestore
  app.post('/api/billing/ack-settlements', requireFirebaseAuth, (req: RawBodyRequest, res: Response) => {
    const user = req.firebaseUser;
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const settledTxIds = new Set(
      Array.isArray(body.txIds)
        ? body.txIds.filter((x): x is string => typeof x === 'string')
        : []
    );
    const current = unsettledPurchasesByUid.get(user.uid) || [];
    unsettledPurchasesByUid.set(
      user.uid,
      current.filter((item) => !settledTxIds.has(item.txId))
    );
    res.json({ ok: true });
  });

  // Create a Square Checkout Payment Link for either a credit pack or a monthly subscription tier
  app.post('/api/billing/checkout', requireFirebaseAuth, async (req: RawBodyRequest, res: Response) => {
    const user = req.firebaseUser;
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    if (!isSquareConfigured()) {
      res.status(503).json({
        error: {
          code: 'square_unconfigured',
          message:
            'Square Checkout is not configured yet. Add SQUARE_ACCESS_TOKEN and SQUARE_LOCATION_ID in Settings > Secrets.',
        },
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const kind = body.kind === 'subscription' ? 'subscription' : 'credit_pack';
    const itemId = typeof body.itemId === 'string' ? body.itemId.trim() : '';

    let amountCents = 0;
    let description = '';
    let creditsDeltaMicrodollars = 0;

    if (kind === 'credit_pack') {
      const pack = CREDIT_PACK_CATALOG[itemId];
      if (!pack) {
        res.status(400).json({ error: { message: 'Invalid credit pack selection.' } });
        return;
      }
      amountCents = pack.priceCents;
      description = pack.label;
      creditsDeltaMicrodollars = pack.creditMicrodollars;
    } else {
      if (itemId !== 'pro' && itemId !== 'team') {
        res.status(400).json({ error: { message: 'Invalid monthly subscription plan.' } });
        return;
      }
      const plan = PLAN_LIMITS[itemId];
      amountCents = plan.priceCentsMonthly;
      description = `Keyloom ${plan.name} Plan — Monthly`;
      creditsDeltaMicrodollars = 0;
    }

    const checkoutId = `chk_${crypto.randomBytes(8).toString('hex')}`;
    const origin = resolveAppOrigin(req);
    const redirectUrl = `${origin}/?billing_return=1&checkout_id=${encodeURIComponent(checkoutId)}`;

    try {
      const squareRes = await fetch(`${getSquareBaseUrl()}/v2/online-checkout/payment-links`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.SQUARE_ACCESS_TOKEN}`,
          'Square-Version': '2024-10-17',
        },
        body: JSON.stringify({
          idempotency_key: crypto.randomUUID(),
          order: {
            location_id: process.env.SQUARE_LOCATION_ID,
            reference_id: checkoutId,
            line_items: [
              {
                name: description,
                quantity: '1',
                base_price_money: {
                  amount: amountCents,
                  currency: 'USD',
                },
              },
            ],
            metadata: {
              uid: user.uid,
              kind,
              itemId,
              checkoutId,
            },
          },
          checkout_options: {
            redirect_url: redirectUrl,
            ask_for_shipping_address: false,
          },
          pre_populated_data: {
            buyer_email: user.email,
          },
        }),
      });

      const squareJson = (await squareRes.json()) as {
        payment_link?: {
          id?: string;
          url?: string;
          long_url?: string;
          order_id?: string;
        };
        errors?: Array<{ detail?: string; code?: string }>;
      };

      if (!squareRes.ok || !squareJson.payment_link?.url || !squareJson.payment_link?.order_id) {
        const detail =
          squareJson.errors?.[0]?.detail || `Square returned HTTP ${squareRes.status}`;
        res.status(502).json({
          error: {
            code: 'square_api_error',
            message: detail,
          },
        });
        return;
      }

      const pending: PendingSquareCheckout = {
        checkoutId,
        uid: user.uid,
        kind,
        itemId,
        description,
        amountCents,
        creditsDeltaMicrodollars,
        orderId: squareJson.payment_link.order_id,
        paymentLinkId: squareJson.payment_link.id || '',
        createdAt: Date.now(),
      };

      pendingCheckoutsById.set(checkoutId, pending);
      pendingCheckoutsByOrderId.set(pending.orderId, pending);

      res.status(201).json({
        checkoutId,
        orderId: pending.orderId,
        checkoutUrl: squareJson.payment_link.url,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach Square Checkout API.';
      res.status(502).json({ error: { code: 'square_network_error', message: msg } });
    }
  });

  // Verify a Square Checkout redirect return or manual payment check
  app.post('/api/billing/verify-checkout', requireFirebaseAuth, async (req: RawBodyRequest, res: Response) => {
    const user = req.firebaseUser;
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const checkoutId = typeof body.checkoutId === 'string' ? body.checkoutId.trim() : '';
    const pending = pendingCheckoutsById.get(checkoutId);

    if (!pending || pending.uid !== user.uid) {
      res.status(404).json({ error: { message: 'Pending checkout session not found.' } });
      return;
    }

    if (processedSquareOrderIds.has(pending.orderId)) {
      res.json({
        status: 'completed',
        alreadySettled: true,
        billing: getOrInitUserBilling(user.uid),
        pendingSettlements: unsettledPurchasesByUid.get(user.uid) || [],
      });
      return;
    }

    try {
      const orderStatus = await fetchSquareOrderStatus(pending.orderId);
      if (!orderStatus.completed) {
        res.json({
          status: 'pending',
          squareState: orderStatus.state,
        });
        return;
      }

      const settled = applySettledPurchase(pending, orderStatus.paymentId);
      res.json({
        status: 'completed',
        settled,
        billing: getOrInitUserBilling(user.uid),
        pendingSettlements: unsettledPurchasesByUid.get(user.uid) || [],
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to verify Square order status.';
      res.status(502).json({ error: { message: msg } });
    }
  });

  // Square Webhook listener with HMAC-SHA256 signature verification
  app.post('/api/webhooks/square', async (req: RawBodyRequest, res: Response) => {
    const sigKey = process.env.SQUARE_WEBHOOK_SIGNATURE_KEY?.trim();
    if (!sigKey) {
      res.status(503).json({
        error: 'SQUARE_WEBHOOK_SIGNATURE_KEY is not configured.',
      });
      return;
    }

    const sigHeader = req.headers['x-square-hmacsha256-signature'];
    if (typeof sigHeader !== 'string' || !sigHeader) {
      res.status(401).json({ error: 'Missing Square webhook signature.' });
      return;
    }

    const notificationUrl =
      process.env.SQUARE_WEBHOOK_NOTIFICATION_URL?.trim() ||
      `${resolveAppOrigin(req)}/api/webhooks/square`;
    const rawBody = req.rawBody || '';

    if (!verifySquareSignature(rawBody, sigHeader, sigKey, notificationUrl)) {
      res.status(401).json({ error: 'Invalid Square webhook signature.' });
      return;
    }

    const event = (req.body || {}) as {
      type?: string;
      data?: {
        object?: {
          payment?: {
            id?: string;
            status?: string;
            order_id?: string;
          };
          order_updated?: {
            order_id?: string;
            state?: string;
          };
        };
      };
    };

    try {
      const payment = event.data?.object?.payment;
      const orderUpdated = event.data?.object?.order_updated;

      const orderId = payment?.order_id || orderUpdated?.order_id;
      const paymentCompleted =
        payment?.status === 'COMPLETED' || orderUpdated?.state === 'COMPLETED';

      if (orderId && paymentCompleted) {
        const pending = pendingCheckoutsByOrderId.get(orderId);
        if (pending) {
          applySettledPurchase(pending, payment?.id || `wh_${orderId}`);
        }
      }

      res.json({ received: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Webhook processing failed.';
      res.status(500).json({ error: msg });
    }
  });

  // Mint a cryptographically random scoped API key (raw key returned once)
  app.post('/api/keys/mint', requireFirebaseAuth, (req: RawBodyRequest, res: Response) => {
    const user = req.firebaseUser;
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const billing = getOrInitUserBilling(user.uid);
    const maxPlanRpm = PLAN_LIMITS[billing.plan].maxRpmPerKey;

    const body = (req.body || {}) as Record<string, unknown>;
    const projectId = typeof body.projectId === 'string' ? body.projectId.trim() : '';
    const environment = body.environment === 'development' ? 'development' : 'production';
    const rawModels = Array.isArray(body.allowedModels) ? body.allowedModels : [];
    const allowedModels = rawModels.filter(isAllowedModel);
    const requestedRpm =
      typeof body.rpmLimit === 'number' && Number.isInteger(body.rpmLimit)
        ? Math.min(1000, Math.max(1, body.rpmLimit))
        : Math.min(60, maxPlanRpm);
    const rpmLimit = Math.min(requestedRpm, maxPlanRpm);

    if (!ID_PATTERN.test(projectId)) {
      res.status(400).json({ error: 'Invalid projectId.' });
      return;
    }
    if (allowedModels.length === 0) {
      res.status(400).json({ error: 'At least one allowed model must be selected.' });
      return;
    }

    const keyId = `key_${crypto.randomBytes(9).toString('hex')}`;
    const secretPart = crypto.randomBytes(24).toString('base64url');
    const prefixTag = environment === 'production' ? 'kl_live_' : 'kl_dev_';
    const rawKey = `${prefixTag}${secretPart}`;
    const keyHash = hashRawKey(rawKey);
    const keyPrefix = `${rawKey.slice(0, 14)}...${rawKey.slice(-4)}`;

    gatewayKeysByHash.set(keyHash, {
      id: keyId,
      ownerId: user.uid,
      projectId,
      keyHash,
      keyPrefix,
      environment,
      allowedModels,
      rpmLimit,
      status: 'active',
    });

    res.status(201).json({
      keyId,
      rawKey,
      keyPrefix,
      keyHash,
      appliedRpmLimit: rpmLimit,
    });
  });

  // Synchronize user's persisted key policies from Firestore into the server gateway registry
  app.post('/api/keys/sync', requireFirebaseAuth, (req: RawBodyRequest, res: Response) => {
    const user = req.firebaseUser;
    if (!user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const incomingKeys = Array.isArray(body.keys) ? body.keys : [];
    if (incomingKeys.length > 200) {
      res.status(400).json({ error: 'Too many keys in sync payload.' });
      return;
    }

    const activeHashesForUser = new Set<string>();

    for (const item of incomingKeys) {
      if (!item || typeof item !== 'object') continue;
      const k = item as Record<string, unknown>;
      const id = typeof k.id === 'string' ? k.id : '';
      const projectId = typeof k.projectId === 'string' ? k.projectId : '';
      const keyHash = typeof k.keyHash === 'string' ? k.keyHash : '';
      const keyPrefix = typeof k.keyPrefix === 'string' ? k.keyPrefix : '';
      const environment = k.environment === 'development' ? 'development' : 'production';
      const status =
        k.status === 'paused' || k.status === 'revoked' ? k.status : 'active';
      const allowedModels = Array.isArray(k.allowedModels)
        ? k.allowedModels.filter(isAllowedModel)
        : [];
      const rpmLimit =
        typeof k.rpmLimit === 'number' && Number.isInteger(k.rpmLimit)
          ? Math.min(1000, Math.max(1, k.rpmLimit))
          : 60;

      if (
        !ID_PATTERN.test(id) ||
        !ID_PATTERN.test(projectId) ||
        !SHA256_PATTERN.test(keyHash) ||
        keyPrefix.length < 8 ||
        allowedModels.length === 0
      ) {
        continue;
      }

      activeHashesForUser.add(keyHash);
      gatewayKeysByHash.set(keyHash, {
        id,
        ownerId: user.uid,
        projectId,
        keyHash,
        keyPrefix,
        environment,
        allowedModels,
        rpmLimit,
        status,
      });
    }

    for (const [hash, record] of gatewayKeysByHash.entries()) {
      if (record.ownerId === user.uid && !activeHashesForUser.has(hash)) {
        gatewayKeysByHash.delete(hash);
      }
    }

    res.json({ synced: activeHashesForUser.size });
  });

  // Shared handler for developer LLM gateway calls (/api/v1/generate and /api/v1/chat/completions)
  async function handleGatewayCompletion(req: Request, res: Response) {
    const startedAt = Date.now();
    const rawKey = extractGatewayKey(req);

    if (!rawKey) {
      res.status(401).json({
        error: {
          code: 'missing_api_key',
          message: 'Include your Keyloom API key via "Authorization: Bearer <key>" or "x-api-key".',
        },
      });
      return;
    }

    const keyHash = hashRawKey(rawKey);
    const keyRecord = gatewayKeysByHash.get(keyHash);

    if (!keyRecord) {
      res.status(401).json({
        error: {
          code: 'invalid_api_key',
          message: 'API key not recognized. Ensure the key is active in your Keyloom console.',
        },
      });
      return;
    }

    if (keyRecord.status === 'revoked') {
      res.status(403).json({
        error: {
          code: 'key_revoked',
          message: 'This API key has been permanently revoked.',
        },
      });
      return;
    }

    if (keyRecord.status === 'paused') {
      res.status(403).json({
        error: {
          code: 'key_paused',
          message: 'This API key is currently paused. Re-enable it in Keyloom to resume requests.',
        },
      });
      return;
    }

    const billing = getOrInitUserBilling(keyRecord.ownerId);
    if (
      billing.promoCode === 'FIRST_YEAR_FREE' &&
      typeof billing.promoExpiresAtMs === 'number' &&
      Date.now() > billing.promoExpiresAtMs
    ) {
      billing.plan = 'developer';
      billing.monthlyTokenAllowance = PLAN_LIMITS.developer.monthlyTokenAllowance;
      billing.promoCode = null;
      billing.promoExpiresAtMs = null;
      userBillingByUid.set(keyRecord.ownerId, billing);
    }
    const planMaxRpm = PLAN_LIMITS[billing.plan].maxRpmPerKey;
    const effectiveRpm = Math.min(keyRecord.rpmLimit, planMaxRpm);

    const remainingMonthlyTokens = Math.max(
      0,
      billing.monthlyTokenAllowance - billing.monthlyTokensUsed
    );
    if (remainingMonthlyTokens <= 0 && billing.creditBalanceMicrodollars <= 0) {
      res.status(402).json({
        error: {
          code: 'insufficient_credits',
          message:
            'Monthly token allowance and prepaid credit balance are exhausted. Top up credits or upgrade your plan in Billing.',
        },
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const requestedModel =
      typeof body.model === 'string' && body.model.trim().length > 0
        ? body.model.trim()
        : keyRecord.allowedModels[0];

    if (!isAllowedModel(requestedModel)) {
      res.status(400).json({
        error: {
          code: 'unsupported_model',
          message: `Model "${requestedModel}" is not supported. Supported models: ${ALLOWED_MODELS.join(', ')}.`,
        },
      });
      return;
    }

    if (!keyRecord.allowedModels.includes(requestedModel)) {
      res.status(403).json({
        error: {
          code: 'model_not_permitted',
          message: `API key ${keyRecord.keyPrefix} is not scoped for "${requestedModel}". Allowed: ${keyRecord.allowedModels.join(', ')}.`,
        },
      });
      return;
    }

    const rateCheck = checkRateLimit(keyHash, effectiveRpm);
    res.setHeader('X-RateLimit-Limit', String(effectiveRpm));
    res.setHeader('X-RateLimit-Remaining', String(rateCheck.remaining));
    res.setHeader('X-RateLimit-Reset', String(rateCheck.resetSeconds));

    if (!rateCheck.allowed) {
      res.setHeader('Retry-After', String(rateCheck.resetSeconds));
      res.status(429).json({
        error: {
          code: 'rate_limit_exceeded',
          message: `Rate limit of ${effectiveRpm} RPM exceeded for key ${keyRecord.keyPrefix}. Retry in ${rateCheck.resetSeconds}s.`,
        },
      });
      return;
    }

    const { prompt, systemInstruction, error: promptError } = buildPromptAndSystem(body);
    if (promptError || !prompt) {
      res.status(400).json({
        error: {
          code: 'invalid_request',
          message: promptError || 'Missing prompt.',
        },
      });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: {
          code: 'upstream_unconfigured',
          message:
            'Server Gemini API key is not configured. Add GEMINI_API_KEY in Settings > Secrets.',
        },
      });
      return;
    }

    const stream = body.stream === true;
    const config: {
      systemInstruction?: string;
      thinkingConfig?: { thinkingLevel: ThinkingLevel };
    } = {};

    if (systemInstruction) {
      config.systemInstruction = systemInstruction;
    }
    if (requestedModel === 'gemini-4-hydrogen') {
      config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
    }

    const validatedModel: AllowedModel = requestedModel;
    const keyOwnerId = keyRecord.ownerId;

    function applyMeteredBilling(promptTokens: number, completionTokens: number): number {
      const totalTokens = promptTokens + completionTokens;
      const allowanceLeft = Math.max(0, billing.monthlyTokenAllowance - billing.monthlyTokensUsed);
      const coveredTokens = Math.min(totalTokens, allowanceLeft);
      billing.monthlyTokensUsed += coveredTokens;

      const overageTokens = totalTokens - coveredTokens;
      let debitedMicrodollars = 0;
      if (overageTokens > 0 && totalTokens > 0) {
        const ratio = overageTokens / totalTokens;
        debitedMicrodollars = computeCostMicrodollars(
          validatedModel,
          Math.ceil(promptTokens * ratio),
          Math.ceil(completionTokens * ratio)
        );
        billing.creditBalanceMicrodollars = Math.max(
          0,
          billing.creditBalanceMicrodollars - debitedMicrodollars
        );
      }
      userBillingByUid.set(keyOwnerId, billing);
      return debitedMicrodollars;
    }

    try {
      if (stream) {
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');

        const responseStream = await ai.models.generateContentStream({
          model: requestedModel,
          contents: prompt,
          config,
        });

        let fullText = '';
        let promptTokens = Math.max(1, Math.ceil(prompt.length / 4));
        let completionTokens = 0;

        for await (const chunk of responseStream) {
          const chunkText = chunk.text ?? '';
          if (chunkText) {
            fullText += chunkText;
            res.write(
              `data: ${JSON.stringify({
                id: `req_${crypto.randomBytes(6).toString('hex')}`,
                model: requestedModel,
                delta: chunkText,
                choices: [{ index: 0, delta: { content: chunkText } }],
              })}\n\n`
            );
          }
          if (chunk.usageMetadata) {
            promptTokens = chunk.usageMetadata.promptTokenCount ?? promptTokens;
            completionTokens = chunk.usageMetadata.candidatesTokenCount ?? completionTokens;
          }
        }

        if (completionTokens === 0 && fullText.length > 0) {
          completionTokens = Math.max(1, Math.ceil(fullText.length / 4));
        }
        const latencyMs = Date.now() - startedAt;
        const costMicrodollars = applyMeteredBilling(promptTokens, completionTokens);

        res.write(
          `data: ${JSON.stringify({
            done: true,
            model: requestedModel,
            keyId: keyRecord.id,
            keyPrefix: keyRecord.keyPrefix,
            projectId: keyRecord.projectId,
            latencyMs,
            costMicrodollars,
            remainingCreditsMicrodollars: billing.creditBalanceMicrodollars,
            monthlyTokensUsed: billing.monthlyTokensUsed,
            usage: {
              promptTokens,
              completionTokens,
              totalTokens: promptTokens + completionTokens,
            },
          })}\n\n`
        );
        res.write('data: [DONE]\n\n');
        res.end();
        return;
      }

      const response = await ai.models.generateContent({
        model: requestedModel,
        contents: prompt,
        config,
      });

      const text = response.text ?? '';
      const latencyMs = Date.now() - startedAt;
      const promptTokens =
        response.usageMetadata?.promptTokenCount ?? Math.max(1, Math.ceil(prompt.length / 4));
      const completionTokens =
        response.usageMetadata?.candidatesTokenCount ?? Math.max(1, Math.ceil(text.length / 4));
      const totalTokens =
        response.usageMetadata?.totalTokenCount ?? promptTokens + completionTokens;
      const costMicrodollars = applyMeteredBilling(promptTokens, completionTokens);

      res.setHeader('X-Keyloom-Cost-Microdollars', String(costMicrodollars));
      res.setHeader('X-Keyloom-Remaining-Credits', String(billing.creditBalanceMicrodollars));

      res.json({
        id: `req_${crypto.randomBytes(8).toString('hex')}`,
        object: 'chat.completion',
        model: requestedModel,
        keyId: keyRecord.id,
        keyPrefix: keyRecord.keyPrefix,
        projectId: keyRecord.projectId,
        latencyMs,
        costMicrodollars,
        remainingCreditsMicrodollars: billing.creditBalanceMicrodollars,
        monthlyTokensUsed: billing.monthlyTokensUsed,
        text,
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: text },
            finish_reason: 'stop',
          },
        ],
        usage: {
          promptTokens,
          completionTokens,
          totalTokens,
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Upstream model request failed.';
      const status = message.includes('429') || message.includes('RESOURCE_EXHAUSTED') ? 429 : 502;
      if (stream && res.headersSent) {
        res.write(`data: ${JSON.stringify({ error: { message } })}\n\n`);
        res.end();
        return;
      }
      res.status(status).json({
        error: {
          code: 'upstream_error',
          message,
        },
      });
    }
  }

  app.post('/api/v1/generate', handleGatewayCompletion);
  app.post('/api/v1/chat/completions', handleGatewayCompletion);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Keyloom server running at http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Keyloom server:', err);
  process.exit(1);
});
