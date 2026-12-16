import { useCallback, useEffect, useRef, useState } from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  PLAN_CATALOG,
  type AllowedModel,
  type ApiKeyRecord,
  type BillingTransactionRecord,
  type EnvironmentType,
  type KeyStatus,
  type PlanId,
  type ProjectRecord,
  type PromoOfferRecord,
  type UsageLogRecord,
  type UserProfile,
} from '../types';

function makeSafeId(prefix: string): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

export interface BillingConfigInfo {
  squareConfigured: boolean;
  webhookConfigured: boolean;
  environment: 'sandbox' | 'production';
  webhookUrl: string;
}

interface SettledPurchaseFromServer {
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

export function useKeyloomData() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [dataLoading, setDataLoading] = useState(true);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeyRecord[]>([]);
  const [usageLogs, setUsageLogs] = useState<UsageLogRecord[]>([]);
  const [billingTransactions, setBillingTransactions] = useState<BillingTransactionRecord[]>([]);
  const [billingConfig, setBillingConfig] = useState<BillingConfigInfo | null>(null);
  const [promoOffer, setPromoOffer] = useState<PromoOfferRecord | null>(null);
  const [publicPromoAvailable, setPublicPromoAvailable] = useState(true);

  // Raw keys created during the current browser session (kept strictly in React memory)
  const [sessionRawKeys, setSessionRawKeys] = useState<Record<string, string>>({});
  const bootstrappedUserRef = useRef<string | null>(null);
  const settlingOrderIdsRef = useRef<Set<string>>(new Set());

  // Load public billing config and founding promo availability once
  useEffect(() => {
    fetch('/api/billing/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) setBillingConfig(data as BillingConfigInfo);
      })
      .catch(() => {
        // Ignore network error on config fetch
      });

    fetch('/api/promos/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { available?: boolean } | null) => {
        if (data && typeof data.available === 'boolean') {
          setPublicPromoAvailable(data.available);
        }
      })
      .catch(() => {
        // Ignore network error on promo status fetch
      });
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);

      if (!nextUser) {
        setProfile(null);
        setProjects([]);
        setApiKeys([]);
        setUsageLogs([]);
        setBillingTransactions([]);
        setPromoOffer(null);
        setSessionRawKeys({});
        setDataLoading(false);
        bootstrappedUserRef.current = null;
        return;
      }

      setDataLoading(true);
      try {
        const userRef = doc(db, 'users', nextUser.uid);
        const snap = await getDoc(userRef);
        const safeName = (
          nextUser.displayName ||
          nextUser.email?.split('@')[0] ||
          'Developer'
        ).slice(0, 100);
        const safeEmail = (nextUser.email || '').slice(0, 254);

        if (!snap.exists()) {
          const newProfile: Record<string, unknown> = {
            uid: nextUser.uid,
            email: safeEmail,
            displayName: safeName,
            plan: 'developer',
            creditBalanceMicrodollars: 0,
            monthlyTokenAllowance: PLAN_CATALOG.developer.monthlyTokenAllowance,
            monthlyTokensUsed: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (nextUser.photoURL && nextUser.photoURL.length <= 500) {
            newProfile.photoURL = nextUser.photoURL;
          }
          await setDoc(userRef, newProfile);
        } else {
          const data = snap.data() as Partial<UserProfile>;
          // Ensure existing profiles from before billing rollout have initialized wallet fields
          if (
            typeof data.creditBalanceMicrodollars !== 'number' ||
            typeof data.monthlyTokenAllowance !== 'number' ||
            typeof data.monthlyTokensUsed !== 'number'
          ) {
            const planId: PlanId =
              data.plan === 'pro' || data.plan === 'team' ? data.plan : 'developer';
            await updateDoc(userRef, {
              plan: planId,
              creditBalanceMicrodollars: data.creditBalanceMicrodollars ?? 0,
              monthlyTokenAllowance:
                data.monthlyTokenAllowance ?? PLAN_CATALOG[planId].monthlyTokenAllowance,
              monthlyTokensUsed: data.monthlyTokensUsed ?? 0,
              updatedAt: serverTimestamp(),
            });
          }
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${nextUser.uid}`);
      }
    });

    return () => unsubscribe();
  }, []);

  const persistServerSettlements = useCallback(
    async (
      currentUser: User,
      currentProfile: UserProfile,
      settlements: SettledPurchaseFromServer[]
    ) => {
      if (settlements.length === 0) return;
      const settledTxIds: string[] = [];
      let nextPlan: PlanId = currentProfile.plan;
      let nextAllowance = currentProfile.monthlyTokenAllowance;
      let nextBalance = currentProfile.creditBalanceMicrodollars;

      for (const item of settlements) {
        if (settlingOrderIdsRef.current.has(item.squareOrderId)) continue;
        settlingOrderIdsRef.current.add(item.squareOrderId);

        const txDocId = makeSafeId('btx');
        try {
          await setDoc(doc(db, 'billingTransactions', txDocId), {
            id: txDocId,
            ownerId: currentUser.uid,
            kind: item.kind,
            itemId: item.itemId,
            description: item.description.slice(0, 160),
            amountCents: Math.max(0, Math.round(item.amountCents)),
            creditsDeltaMicrodollars: Math.round(item.creditsDeltaMicrodollars),
            squareOrderId: item.squareOrderId.slice(0, 128),
            squarePaymentId: item.squarePaymentId.slice(0, 128),
            status: 'completed',
            createdAt: serverTimestamp(),
          });

          nextBalance += item.creditsDeltaMicrodollars;
          if (item.newPlan && item.newMonthlyAllowance) {
            nextPlan = item.newPlan;
            nextAllowance = item.newMonthlyAllowance;
          }
          settledTxIds.push(item.txId);
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `billingTransactions/${txDocId}`);
        }
      }

      if (settledTxIds.length > 0) {
        try {
          await updateDoc(doc(db, 'users', currentUser.uid), {
            plan: nextPlan,
            creditBalanceMicrodollars: Math.max(0, nextBalance),
            monthlyTokenAllowance: nextAllowance,
            monthlyTokensUsed: currentProfile.monthlyTokensUsed,
            updatedAt: serverTimestamp(),
          });

          const idToken = await currentUser.getIdToken();
          await fetch('/api/billing/ack-settlements', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({ txIds: settledTxIds }),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${currentUser.uid}`);
        }
      }
    },
    []
  );

  // Subscribe to user doc, projects, apiKeys, usageLogs, and billingTransactions
  useEffect(() => {
    if (!authReady || !user) return;

    let userLoaded = false;
    let projectsLoaded = false;
    let keysLoaded = false;
    let logsLoaded = false;
    let billingLoaded = false;

    const finishIfReady = () => {
      if (userLoaded && projectsLoaded && keysLoaded && logsLoaded && billingLoaded) {
        setDataLoading(false);
      }
    };

    const unsubUser = onSnapshot(
      doc(db, 'users', user.uid),
      (snapshot) => {
        if (snapshot.exists()) {
          const data = snapshot.data() as UserProfile;
          setProfile({
            ...data,
            plan: data.plan || 'developer',
            creditBalanceMicrodollars: data.creditBalanceMicrodollars ?? 0,
            monthlyTokenAllowance:
              data.monthlyTokenAllowance ?? PLAN_CATALOG.developer.monthlyTokenAllowance,
            monthlyTokensUsed: data.monthlyTokensUsed ?? 0,
          });
        }
        userLoaded = true;
        finishIfReady();
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
      }
    );

    const projectsQuery = query(collection(db, 'projects'), where('ownerId', '==', user.uid));
    const unsubProjects = onSnapshot(
      projectsQuery,
      async (snapshot) => {
        const list = snapshot.docs
          .map((d) => d.data() as ProjectRecord)
          .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));

        setProjects(list);
        projectsLoaded = true;
        finishIfReady();

        if (list.length === 0 && bootstrappedUserRef.current !== user.uid) {
          bootstrappedUserRef.current = user.uid;
          const defaultProjectId = makeSafeId('proj');
          try {
            await setDoc(doc(db, 'projects', defaultProjectId), {
              id: defaultProjectId,
              ownerId: user.uid,
              name: 'Default Application',
              description: 'Primary LLM integration workspace for production and staging keys.',
              environment: 'production',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, `projects/${defaultProjectId}`);
          }
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'projects');
      }
    );

    const keysQuery = query(collection(db, 'apiKeys'), where('ownerId', '==', user.uid));
    const unsubKeys = onSnapshot(
      keysQuery,
      async (snapshot) => {
        const list = snapshot.docs
          .map((d) => d.data() as ApiKeyRecord)
          .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));

        setApiKeys(list);
        keysLoaded = true;
        finishIfReady();

        try {
          const idToken = await user.getIdToken();
          await fetch('/api/keys/sync', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              keys: list.map((k) => ({
                id: k.id,
                projectId: k.projectId,
                keyHash: k.keyHash,
                keyPrefix: k.keyPrefix,
                environment: k.environment,
                allowedModels: k.allowedModels,
                rpmLimit: k.rpmLimit,
                status: k.status,
              })),
            }),
          });
        } catch {
          // Non-fatal background sync error
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'apiKeys');
      }
    );

    const logsQuery = query(
      collection(db, 'usageLogs'),
      where('ownerId', '==', user.uid),
      limit(120)
    );
    const unsubLogs = onSnapshot(
      logsQuery,
      (snapshot) => {
        const list = snapshot.docs
          .map((d) => d.data() as UsageLogRecord)
          .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));

        setUsageLogs(list);
        logsLoaded = true;
        finishIfReady();
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'usageLogs');
      }
    );

    const billingQuery = query(
      collection(db, 'billingTransactions'),
      where('ownerId', '==', user.uid),
      limit(100)
    );
    const unsubBilling = onSnapshot(
      billingQuery,
      (snapshot) => {
        const list = snapshot.docs
          .map((d) => d.data() as BillingTransactionRecord)
          .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));

        setBillingTransactions(list);
        billingLoaded = true;
        finishIfReady();
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'billingTransactions');
      }
    );

    const unsubPromo = onSnapshot(
      doc(db, 'promos', 'first_year_free'),
      async (snapshot) => {
        const nextPromo = snapshot.exists() ? (snapshot.data() as PromoOfferRecord) : null;
        setPromoOffer(nextPromo);
        const promoStatus = nextPromo?.status === 'claimed' ? 'claimed' : 'open';
        setPublicPromoAvailable(promoStatus === 'open');

        try {
          const idToken = await user.getIdToken();
          await fetch('/api/promos/sync', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({ status: promoStatus }),
          });
        } catch {
          // Non-fatal background promo sync
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, 'promos/first_year_free');
      }
    );

    return () => {
      unsubUser();
      unsubProjects();
      unsubKeys();
      unsubLogs();
      unsubBilling();
      unsubPromo();
    };
  }, [authReady, user]);

  // Synchronize Firestore billing state with server gateway & settle webhook purchases
  useEffect(() => {
    if (!user || !profile) return;

    let cancelled = false;
    (async () => {
      try {
        const idToken = await user.getIdToken();
        const knownSquareOrderIds = billingTransactions
          .map((t) => t.squareOrderId)
          .filter(Boolean);
        const promoExpiresAtMs = profile.promoExpiresAt?.seconds
          ? profile.promoExpiresAt.seconds * 1000
          : null;

        const res = await fetch('/api/billing/sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            plan: profile.plan,
            creditBalanceMicrodollars: profile.creditBalanceMicrodollars,
            monthlyTokensUsed: profile.monthlyTokensUsed,
            promoCode: profile.promoCode ?? null,
            promoExpiresAtMs,
            knownSquareOrderIds,
          }),
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          pendingSettlements?: SettledPurchaseFromServer[];
        };
        if (data.pendingSettlements && data.pendingSettlements.length > 0 && !cancelled) {
          const freshSettlements = data.pendingSettlements.filter(
            (s) => !knownSquareOrderIds.includes(s.squareOrderId)
          );
          if (freshSettlements.length > 0) {
            await persistServerSettlements(user, profile, freshSettlements);
          }
        }
      } catch {
        // Non-fatal background billing sync
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user, profile, billingTransactions, persistServerSettlements]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in with Google.';
      setAuthError(msg);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    await signOut(auth);
  }, []);

  const createProject = useCallback(
    async (input: { name: string; description: string; environment: EnvironmentType }) => {
      if (!user) throw new Error('Sign in required.');
      const projectId = makeSafeId('proj');
      const cleanName = input.name.trim().slice(0, 64);
      const cleanDesc = input.description.trim().slice(0, 240);
      if (!cleanName) throw new Error('Project name is required.');

      try {
        await setDoc(doc(db, 'projects', projectId), {
          id: projectId,
          ownerId: user.uid,
          name: cleanName,
          description: cleanDesc,
          environment: input.environment,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return projectId;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `projects/${projectId}`);
      }
    },
    [user]
  );

  const updateProject = useCallback(
    async (
      projectId: string,
      input: { name: string; description: string; environment: EnvironmentType }
    ) => {
      if (!user) throw new Error('Sign in required.');
      const cleanName = input.name.trim().slice(0, 64);
      const cleanDesc = input.description.trim().slice(0, 240);
      if (!cleanName) throw new Error('Project name is required.');

      try {
        await updateDoc(doc(db, 'projects', projectId), {
          name: cleanName,
          description: cleanDesc,
          environment: input.environment,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `projects/${projectId}`);
      }
    },
    [user]
  );

  const deleteProject = useCallback(
    async (projectId: string) => {
      if (!user) throw new Error('Sign in required.');
      try {
        await deleteDoc(doc(db, 'projects', projectId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `projects/${projectId}`);
      }
    },
    [user]
  );

  const createApiKey = useCallback(
    async (input: {
      projectId: string;
      name: string;
      environment: EnvironmentType;
      allowedModels: AllowedModel[];
      rpmLimit: number;
    }): Promise<{ keyId: string; rawKey: string; keyPrefix: string }> => {
      if (!user) throw new Error('Sign in required.');
      const cleanName = input.name.trim().slice(0, 64);
      if (!cleanName) throw new Error('Key name is required.');
      if (input.allowedModels.length === 0) {
        throw new Error('Select at least one allowed model.');
      }

      const maxPlanRpm = PLAN_CATALOG[profile?.plan || 'developer'].maxRpmPerKey;
      const clampedRpm = Math.min(maxPlanRpm, Math.max(1, Math.round(input.rpmLimit)));

      const idToken = await user.getIdToken();
      const mintResponse = await fetch('/api/keys/mint', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          projectId: input.projectId,
          environment: input.environment,
          allowedModels: input.allowedModels,
          rpmLimit: clampedRpm,
        }),
      });

      const mintJson = (await mintResponse.json()) as {
        keyId?: string;
        rawKey?: string;
        keyPrefix?: string;
        keyHash?: string;
        error?: string;
      };

      if (
        !mintResponse.ok ||
        !mintJson.keyId ||
        !mintJson.rawKey ||
        !mintJson.keyPrefix ||
        !mintJson.keyHash
      ) {
        throw new Error(mintJson.error || 'Failed to generate API key.');
      }

      const { keyId, rawKey, keyPrefix, keyHash } = mintJson;

      try {
        await setDoc(doc(db, 'apiKeys', keyId), {
          id: keyId,
          ownerId: user.uid,
          projectId: input.projectId,
          name: cleanName,
          keyPrefix,
          keyHash,
          environment: input.environment,
          allowedModels: input.allowedModels,
          rpmLimit: clampedRpm,
          status: 'active',
          requestCount: 0,
          totalTokens: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `apiKeys/${keyId}`);
      }

      setSessionRawKeys((prev) => ({ ...prev, [keyId]: rawKey }));
      return { keyId, rawKey, keyPrefix };
    },
    [user, profile]
  );

  const updateApiKeyPolicy = useCallback(
    async (
      keyId: string,
      input: {
        name: string;
        allowedModels: AllowedModel[];
        rpmLimit: number;
        status: KeyStatus;
      }
    ) => {
      if (!user) throw new Error('Sign in required.');
      const cleanName = input.name.trim().slice(0, 64);
      if (!cleanName) throw new Error('Key name is required.');
      const maxPlanRpm = PLAN_CATALOG[profile?.plan || 'developer'].maxRpmPerKey;

      try {
        await updateDoc(doc(db, 'apiKeys', keyId), {
          name: cleanName,
          allowedModels: input.allowedModels,
          rpmLimit: Math.min(maxPlanRpm, Math.max(1, Math.round(input.rpmLimit))),
          status: input.status,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `apiKeys/${keyId}`);
      }
    },
    [user, profile]
  );

  const deleteApiKey = useCallback(
    async (keyId: string) => {
      if (!user) throw new Error('Sign in required.');
      try {
        await deleteDoc(doc(db, 'apiKeys', keyId));
        setSessionRawKeys((prev) => {
          const next = { ...prev };
          delete next[keyId];
          return next;
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `apiKeys/${keyId}`);
      }
    },
    [user]
  );

  const recordGatewayUsage = useCallback(
    async (entry: {
      keyRecord: ApiKeyRecord;
      model: AllowedModel;
      statusCode: number;
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
      costMicrodollars: number;
      latencyMs: number;
      remainingCreditsMicrodollars?: number;
      monthlyTokensUsed?: number;
    }) => {
      if (!user) return;
      const logId = makeSafeId('log');

      try {
        await setDoc(doc(db, 'usageLogs', logId), {
          id: logId,
          ownerId: user.uid,
          projectId: entry.keyRecord.projectId,
          keyId: entry.keyRecord.id,
          keyPrefix: entry.keyRecord.keyPrefix,
          model: entry.model,
          statusCode: Math.min(599, Math.max(100, Math.round(entry.statusCode))),
          promptTokens: Math.max(0, Math.round(entry.promptTokens)),
          completionTokens: Math.max(0, Math.round(entry.completionTokens)),
          totalTokens: Math.max(0, Math.round(entry.totalTokens)),
          costMicrodollars: Math.max(0, Math.round(entry.costMicrodollars)),
          latencyMs: Math.max(0, Math.round(entry.latencyMs)),
          createdAt: serverTimestamp(),
        });

        if (entry.keyRecord.status !== 'revoked') {
          await updateDoc(doc(db, 'apiKeys', entry.keyRecord.id), {
            requestCount: entry.keyRecord.requestCount + 1,
            totalTokens: entry.keyRecord.totalTokens + Math.max(0, Math.round(entry.totalTokens)),
            lastUsedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        if (
          profile &&
          typeof entry.remainingCreditsMicrodollars === 'number' &&
          typeof entry.monthlyTokensUsed === 'number'
        ) {
          await updateDoc(doc(db, 'users', user.uid), {
            plan: profile.plan,
            creditBalanceMicrodollars: Math.max(0, Math.round(entry.remainingCreditsMicrodollars)),
            monthlyTokenAllowance: profile.monthlyTokenAllowance,
            monthlyTokensUsed: Math.max(0, Math.round(entry.monthlyTokensUsed)),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `usageLogs/${logId}`);
      }
    },
    [user, profile]
  );

  const startSquareCheckout = useCallback(
    async (input: { kind: 'credit_pack' | 'subscription'; itemId: string }) => {
      if (!user) throw new Error('Sign in required.');
      const idToken = await user.getIdToken();
      const res = await fetch('/api/billing/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(input),
      });
      const json = (await res.json()) as {
        checkoutId?: string;
        orderId?: string;
        checkoutUrl?: string;
        error?: { message?: string; code?: string };
      };
      if (!res.ok || !json.checkoutUrl || !json.checkoutId) {
        throw new Error(json.error?.message || 'Unable to create Square checkout link.');
      }
      return {
        checkoutId: json.checkoutId,
        orderId: json.orderId || '',
        checkoutUrl: json.checkoutUrl,
      };
    },
    [user]
  );

  const verifySquareCheckout = useCallback(
    async (checkoutId: string) => {
      if (!user || !profile) throw new Error('Sign in required.');
      const idToken = await user.getIdToken();
      const res = await fetch('/api/billing/verify-checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ checkoutId }),
      });
      const json = (await res.json()) as {
        status?: 'completed' | 'pending';
        pendingSettlements?: SettledPurchaseFromServer[];
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(json.error?.message || 'Unable to verify Square checkout.');
      }
      if (json.status === 'completed' && json.pendingSettlements?.length) {
        await persistServerSettlements(user, profile, json.pendingSettlements);
      }
      return json.status || 'pending';
    },
    [user, profile, persistServerSettlements]
  );

  const claimFirstYearFreePromo = useCallback(async () => {
    if (!user) throw new Error('Sign in required.');
    const promoRef = doc(db, 'promos', 'first_year_free');
    const userRef = doc(db, 'users', user.uid);
    const txId = makeSafeId('btx');
    const txRef = doc(db, 'billingTransactions', txId);
    const expiresAt = Timestamp.fromDate(new Date(Date.now() + 365 * 24 * 60 * 60 * 1000));

    try {
      await runTransaction(db, async (tx) => {
        const promoSnap = await tx.get(promoRef);
        const userSnap = await tx.get(userRef);

        if (!userSnap.exists()) {
          throw new Error('User profile is still initializing. Please try again in a moment.');
        }

        if (promoSnap.exists()) {
          const promoData = promoSnap.data() as Partial<PromoOfferRecord>;
          if (promoData.status === 'claimed') {
            throw new Error('This founding customer offer has already been claimed.');
          }
          tx.update(promoRef, {
            status: 'claimed',
            claimedCount: 1,
            claimedByUid: user.uid,
            claimedAt: serverTimestamp(),
            expiresAt,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(promoRef, {
            id: 'first_year_free',
            plan: 'pro',
            durationDays: 365,
            maxClaims: 1,
            claimedCount: 1,
            claimedByUid: user.uid,
            status: 'claimed',
            claimedAt: serverTimestamp(),
            expiresAt,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        tx.update(userRef, {
          plan: 'pro',
          monthlyTokenAllowance: PLAN_CATALOG.pro.monthlyTokenAllowance,
          promoCode: 'FIRST_YEAR_FREE',
          promoExpiresAt: expiresAt,
          updatedAt: serverTimestamp(),
        });

        tx.set(txRef, {
          id: txId,
          ownerId: user.uid,
          kind: 'promo',
          itemId: 'first_year_free',
          description: 'Founding Customer Promo — 1 Year Free Pro ($348 value)',
          amountCents: 0,
          creditsDeltaMicrodollars: 0,
          squareOrderId: 'promo_first_year_free',
          squarePaymentId: 'promo_comp_100',
          status: 'completed',
          createdAt: serverTimestamp(),
        });
      });

      const idToken = await user.getIdToken();
      await fetch('/api/promos/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ status: 'claimed' }),
      });
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes('already been claimed') || err.message.includes('still initializing'))
      ) {
        throw err;
      }
      handleFirestoreError(err, OperationType.WRITE, 'promos/first_year_free');
    }
  }, [user]);

  const resetFirstYearPromoTestrun = useCallback(async () => {
    if (!user) throw new Error('Sign in required.');
    try {
      if (profile?.promoCode === 'FIRST_YEAR_FREE') {
        await updateDoc(doc(db, 'users', user.uid), {
          plan: 'developer',
          monthlyTokenAllowance: PLAN_CATALOG.developer.monthlyTokenAllowance,
          promoCode: null,
          promoExpiresAt: null,
          updatedAt: serverTimestamp(),
        });
      }

      await deleteDoc(doc(db, 'promos', 'first_year_free'));
      setPublicPromoAvailable(true);

      const idToken = await user.getIdToken();
      await fetch('/api/promos/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ status: 'open' }),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, 'promos/first_year_free');
    }
  }, [user, profile]);

  return {
    user,
    authReady,
    authError,
    dataLoading,
    profile,
    projects,
    apiKeys,
    usageLogs,
    billingTransactions,
    billingConfig,
    promoOffer,
    publicPromoAvailable,
    sessionRawKeys,
    signInWithGoogle,
    signOutUser,
    createProject,
    updateProject,
    deleteProject,
    createApiKey,
    updateApiKeyPolicy,
    deleteApiKey,
    recordGatewayUsage,
    startSquareCheckout,
    verifySquareCheckout,
    claimFirstYearFreePromo,
    resetFirstYearPromoTestrun,
  };
}
