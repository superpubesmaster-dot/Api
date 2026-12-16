import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Gift,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Webhook,
} from 'lucide-react';
import {
  CREDIT_PACKS,
  PLAN_CATALOG,
  formatUsdFromMicrodollars,
  type BillingTransactionRecord,
  type PlanId,
  type PromoOfferRecord,
  type UserProfile,
} from '../types';
import type { BillingConfigInfo } from '../hooks/useKeyloomData';

interface BillingViewProps {
  profile: UserProfile | null;
  userEmail?: string | null;
  userUid?: string | null;
  billingTransactions: BillingTransactionRecord[];
  billingConfig: BillingConfigInfo | null;
  promoOffer: PromoOfferRecord | null;
  onClaimPromo: () => Promise<void>;
  onResetPromo: () => Promise<void>;
  onStartCheckout: (input: {
    kind: 'credit_pack' | 'subscription';
    itemId: string;
  }) => Promise<{ checkoutId: string; orderId: string; checkoutUrl: string }>;
  onVerifyCheckout: (checkoutId: string) => Promise<'completed' | 'pending'>;
  pendingCheckoutNotice: string | null;
}

export function BillingView({
  profile,
  userEmail,
  userUid,
  billingTransactions,
  billingConfig,
  promoOffer,
  onClaimPromo,
  onResetPromo,
  onStartCheckout,
  onVerifyCheckout,
  pendingCheckoutNotice,
}: BillingViewProps) {
  const [busyItem, setBusyItem] = useState<string | null>(null);
  const [promoBusy, setPromoBusy] = useState<'claim' | 'reset' | null>(null);
  const [activeCheckout, setActiveCheckout] = useState<{
    checkoutId: string;
    checkoutUrl: string;
    label: string;
  } | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(pendingCheckoutNotice);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const currentPlanId: PlanId = profile?.plan || 'developer';
  const currentPlan = PLAN_CATALOG[currentPlanId];
  const creditBalance = profile?.creditBalanceMicrodollars ?? 0;
  const allowance = profile?.monthlyTokenAllowance ?? currentPlan.monthlyTokenAllowance;
  const used = profile?.monthlyTokensUsed ?? 0;
  const usagePct = allowance > 0 ? Math.min(100, Math.round((used / allowance) * 100)) : 0;

  const isAdmin = userEmail === 'superpubesmaster@gmail.com';
  const userHasPromo = profile?.promoCode === 'FIRST_YEAR_FREE';
  const isPromoClaimed = promoOffer?.status === 'claimed';
  const claimedByCurrentUser = userHasPromo || (isPromoClaimed && promoOffer?.claimedByUid === userUid);
  const promoExpiresSeconds =
    profile?.promoExpiresAt?.seconds ?? promoOffer?.expiresAt?.seconds ?? null;
  const promoExpiresLabel = promoExpiresSeconds
    ? new Date(promoExpiresSeconds * 1000).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : null;
  const promoExpired = Boolean(promoExpiresSeconds && promoExpiresSeconds * 1000 <= Date.now());

  const handleCheckout = async (
    kind: 'credit_pack' | 'subscription',
    itemId: string,
    label: string
  ) => {
    setBusyItem(itemId);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const result = await onStartCheckout({ kind, itemId });
      setActiveCheckout({
        checkoutId: result.checkoutId,
        checkoutUrl: result.checkoutUrl,
        label,
      });
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to start Square checkout.');
    } finally {
      setBusyItem(null);
    }
  };

  const handleVerifyNow = async () => {
    if (!activeCheckout) return;
    setVerifying(true);
    setErrorMessage(null);
    try {
      const status = await onVerifyCheckout(activeCheckout.checkoutId);
      if (status === 'completed') {
        setStatusMessage(`Square payment verified for ${activeCheckout.label}. Your balance has been updated.`);
        setActiveCheckout(null);
      } else {
        setStatusMessage('Payment is still pending in Square. Complete checkout and check again.');
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setVerifying(false);
    }
  };

  const handleClaimPromo = async () => {
    setPromoBusy('claim');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await onClaimPromo();
      setStatusMessage(
        'Founding Customer Offer activated: your workspace is now on the Pro tier free for 365 days.'
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to claim founding offer.');
    } finally {
      setPromoBusy(null);
    }
  };

  const handleResetPromo = async () => {
    setPromoBusy('reset');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await onResetPromo();
      setStatusMessage(
        'Founding Customer Testrun reset: 1 spot is now open again for your first customer.'
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to reset testrun promo.');
    } finally {
      setPromoBusy(null);
    }
  };

  const handleCopyWebhook = async () => {
    if (!billingConfig?.webhookUrl) return;
    await navigator.clipboard.writeText(billingConfig.webhookUrl);
    setCopiedWebhook(true);
    setTimeout(() => setCopiedWebhook(false), 1800);
  };

  return (
    <div className="space-y-8">
      {/* Wallet & Plan Summary Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-1">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Current Tier</div>
          <div className="text-2xl font-display font-bold">
            {userHasPromo && !promoExpired ? `${currentPlan.name} · Founding` : currentPlan.name}
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
            Up to {currentPlan.maxRpmPerKey} RPM per key
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-1">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Prepaid Credit Wallet
          </div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums">
            {formatUsdFromMicrodollars(creditBalance)}
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            Used automatically after monthly tokens
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-500 dark:text-zinc-400">
            <span>Monthly Token Allowance</span>
            <span className="font-mono tabular-nums">{usagePct}%</span>
          </div>
          <div className="text-lg font-display font-bold font-mono tabular-nums">
            {new Intl.NumberFormat('en-US').format(used)} /{' '}
            {new Intl.NumberFormat('en-US').format(allowance)}
          </div>
          <div className="w-full h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
            <div
              className="h-full bg-blue-600 dark:bg-blue-500 transition-all"
              style={{ width: `${usagePct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Status & Active Square Checkout Banner */}
      {statusMessage && (
        <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 flex items-center gap-3 text-sm text-emerald-900 dark:text-emerald-200">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="p-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 flex items-start gap-3 text-sm text-red-900 dark:text-red-200">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      {activeCheckout && (
        <div className="p-5 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50 dark:bg-blue-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
              Square Checkout Ready: {activeCheckout.label}
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Complete payment in Square, then return here or click Verify Payment to apply credits
              immediately.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={activeCheckout.checkoutUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 whitespace-nowrap"
            >
              <span>Open Square Checkout</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <button
              type="button"
              onClick={() => void handleVerifyNow()}
              disabled={verifying}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
              <span>{verifying ? 'Verifying...' : 'Verify Payment'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Founding Customer Offer (1 Year Free Pro — Single-Claim Testrun) */}
      <section
        className={`rounded-xl border p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6 ${
          claimedByCurrentUser || !isPromoClaimed
            ? 'border-blue-600/40 dark:border-blue-500/40 bg-white dark:bg-zinc-900'
            : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900'
        }`}
      >
        <div className="space-y-2 max-w-2xl">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium">
            <span className="inline-flex items-center gap-1.5 text-blue-600 dark:text-blue-400">
              <Gift className="w-3.5 h-3.5" />
              <span>Founding Customer Testrun</span>
            </span>
            <span className="text-zinc-400 dark:text-zinc-600" aria-hidden="true">
              ·
            </span>
            <span className="font-mono text-zinc-600 dark:text-zinc-400">
              {isPromoClaimed ? '0 of 1 spots remaining' : '1 of 1 spot remaining'}
            </span>
          </div>

          <h2 className="font-display text-lg font-semibold text-zinc-950 dark:text-zinc-50">
            1 Year Free Pro Plan ($348 value · $0.00 today)
          </h2>

          <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
            Includes 2,000,000 monthly tokens, up to 300 RPM per API key, and 25 project
            workspaces for 365 days—reserved exclusively for our first customer.
          </p>

          <div className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
            {claimedByCurrentUser
              ? promoExpired
                ? `Promo term ended on ${promoExpiresLabel || 'schedule'}`
                : `Active on your account${promoExpiresLabel ? ` · Valid until ${promoExpiresLabel}` : ''}`
              : isPromoClaimed
                ? 'Offer claimed by founding customer'
                : 'Promo code: FIRST_YEAR_FREE · No credit card required'}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {claimedByCurrentUser ? (
            <div className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-sm font-medium text-emerald-800 dark:text-emerald-200 whitespace-nowrap">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{promoExpired ? 'Promo Completed' : '1 Year Pro Active'}</span>
            </div>
          ) : isPromoClaimed ? (
            <button
              type="button"
              disabled
              className="px-4 py-2.5 text-sm font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-800/60 text-zinc-500 dark:text-zinc-400 whitespace-nowrap cursor-not-allowed"
            >
              Claimed by Founding Customer
            </button>
          ) : (
            <button
              type="button"
              disabled={promoBusy !== null}
              onClick={() => void handleClaimPromo()}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              <Gift className="w-4 h-4" />
              <span>
                {promoBusy === 'claim' ? 'Activating 1-Year Pro...' : 'Claim 1 Year Free Pro ($0)'}
              </span>
            </button>
          )}

          {isAdmin && isPromoClaimed && (
            <button
              type="button"
              disabled={promoBusy !== null}
              onClick={() => void handleResetPromo()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{promoBusy === 'reset' ? 'Resetting...' : 'Reset Testrun'}</span>
            </button>
          )}
        </div>
      </section>

      {/* Prepaid Credit Packs */}
      <section className="space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-semibold">Prepaid Credit Packs</h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Add pay-as-you-go balance via Square. Credits never expire and act as a hard spend cap.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {CREDIT_PACKS.map((pack) => (
            <div
              key={pack.id}
              className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 flex flex-col justify-between space-y-5"
            >
              <div className="space-y-2">
                <div className="text-sm font-medium text-zinc-600 dark:text-zinc-400">
                  {pack.label}
                </div>
                <div className="text-3xl font-display font-bold font-mono tabular-nums">
                  ${(pack.priceCents / 100).toFixed(0)}
                </div>
                <div className="text-xs text-zinc-600 dark:text-zinc-400">{pack.bonusLabel}</div>
              </div>

              <button
                type="button"
                disabled={busyItem === pack.id}
                onClick={() => void handleCheckout('credit_pack', pack.id, pack.label)}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-60"
              >
                <CreditCard className="w-4 h-4" />
                <span>{busyItem === pack.id ? 'Creating link...' : 'Buy with Square'}</span>
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Monthly Subscription Tiers */}
      <section className="space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-semibold">Monthly Subscription Tiers</h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Scale per-key RPM caps and included monthly token allowances.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(Object.values(PLAN_CATALOG) as (typeof PLAN_CATALOG)[PlanId][]).map((plan) => {
            const isCurrent = plan.id === currentPlanId;
            return (
              <div
                key={plan.id}
                className={`rounded-xl border p-6 flex flex-col justify-between space-y-5 ${
                  isCurrent
                    ? 'border-blue-600 dark:border-blue-500 bg-white dark:bg-zinc-900'
                    : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900'
                }`}
              >
                <div className="space-y-4">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-base font-semibold">{plan.name}</h3>
                      {isCurrent && (
                        <span className="text-xs font-medium text-blue-600 dark:text-blue-400">
                          Current Plan
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">{plan.audience}</p>
                  </div>

                  <div className="font-display text-3xl font-bold font-mono tabular-nums">
                    ${(plan.priceCentsMonthly / 100).toFixed(0)}
                    <span className="text-xs font-sans font-normal text-zinc-500 dark:text-zinc-400">
                      {' '}
                      / month
                    </span>
                  </div>

                  <ul className="space-y-2 text-xs text-zinc-600 dark:text-zinc-400">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {plan.id === 'developer' ? (
                  <div className="py-2 text-center text-xs font-medium text-zinc-500 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-800 rounded-lg">
                    Default Starter Tier
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isCurrent || busyItem === plan.id}
                    onClick={() =>
                      void handleCheckout('subscription', plan.id, `${plan.name} Monthly Plan`)
                    }
                    className={`w-full px-4 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer disabled:opacity-60 ${
                      isCurrent
                        ? 'border border-zinc-300 dark:border-zinc-700 text-zinc-500'
                        : 'bg-blue-600 text-white hover:bg-blue-700'
                    }`}
                  >
                    {isCurrent
                      ? 'Active'
                      : busyItem === plan.id
                        ? 'Creating link...'
                        : `Upgrade to ${plan.name}`}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Square Webhook & Configuration Status */}
      <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Webhook className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="font-display text-base font-semibold">Square Webhook Endpoint</h2>
          </div>
          <div className="text-xs text-zinc-600 dark:text-zinc-400">
            Checkout:{' '}
            <span
              className={
                billingConfig?.squareConfigured
                  ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                  : 'text-amber-600 dark:text-amber-400 font-medium'
              }
            >
              {billingConfig?.squareConfigured ? 'Configured' : 'Secrets required'}
            </span>
            {' · '}
            Webhooks:{' '}
            <span
              className={
                billingConfig?.webhookConfigured
                  ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                  : 'text-amber-600 dark:text-amber-400 font-medium'
              }
            >
              {billingConfig?.webhookConfigured ? 'Signature verified' : 'Signature key required'}
            </span>
          </div>
        </div>

        <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
          Register this endpoint in your Square Developer Dashboard for{' '}
          <span className="font-mono">payment.updated</span> and{' '}
          <span className="font-mono">order.updated</span> events, and set{' '}
          <span className="font-mono">SQUARE_ACCESS_TOKEN</span>,{' '}
          <span className="font-mono">SQUARE_LOCATION_ID</span>, and{' '}
          <span className="font-mono">SQUARE_WEBHOOK_SIGNATURE_KEY</span> in{' '}
          <strong>Settings &gt; Secrets</strong>.
        </p>

        <div className="flex items-center gap-2">
          <input
            type="text"
            readOnly
            value={billingConfig?.webhookUrl || '/api/webhooks/square'}
            className="flex-1 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 font-mono text-xs select-all"
          />
          <button
            type="button"
            onClick={() => void handleCopyWebhook()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copiedWebhook ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedWebhook ? 'Copied' : 'Copy URL'}</span>
          </button>
        </div>
      </section>

      {/* Billing Ledger Table */}
      <section className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
        <div className="px-6 py-4 border-b border-zinc-200 dark:border-zinc-800">
          <h2 className="font-display text-base font-semibold">Billing &amp; Credit Ledger</h2>
        </div>
        {billingTransactions.length === 0 ? (
          <div className="p-8 text-center text-sm text-zinc-500 dark:text-zinc-400">
            No Square purchases recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  <th className="py-3 px-6">Date</th>
                  <th className="py-3 px-4">Description</th>
                  <th className="py-3 px-4">Square Order</th>
                  <th className="py-3 px-4 text-right">Paid</th>
                  <th className="py-3 px-4 text-right">Credits Added</th>
                  <th className="py-3 px-6">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800 text-sm">
                {billingTransactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                    <td className="py-3 px-6 text-xs font-mono tabular-nums text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                      {tx.createdAt?.seconds
                        ? new Date(tx.createdAt.seconds * 1000).toLocaleString()
                        : 'Just now'}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium">{tx.description}</td>
                    <td className="py-3 px-4 font-mono text-xs text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                      {tx.squareOrderId || '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                      ${(tx.amountCents / 100).toFixed(2)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                      {tx.creditsDeltaMicrodollars > 0
                        ? `+${formatUsdFromMicrodollars(tx.creditsDeltaMicrodollars)}`
                        : tx.kind === 'promo'
                          ? '1 Year Pro'
                          : 'Plan Tier'}
                    </td>
                    <td className="py-3 px-6 text-xs capitalize text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                      {tx.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
