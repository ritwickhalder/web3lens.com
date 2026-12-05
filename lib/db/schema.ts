/**
 * Neon Postgres schema (Drizzle). Migrations are generated from this file into drizzle/ (`npm run db:generate`)
 * and applied with `npm run db:migrate`. scripts/test/db.test.ts applies them to an in-process Postgres (PGlite).
 *
 * Privacy rule: Web3Lens never stores wallet secrets. No column holds a private key, seed or mnemonic (tested), and
 * Google's OAuth tokens are encrypted at rest by Better Auth (lib/server/auth.ts).
 */
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

/* ---- Better Auth core tables (Google sign-in only) ---- */

export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const session = pgTable(
  'session',
  {
    id: text('id').primaryKey(),
    expiresAt: ts('expires_at').notNull(),
    token: text('token').notNull().unique(),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  (t) => [index('session_user_idx').on(t.userId), index('session_expires_idx').on(t.expiresAt)],
);

/** Google identities linked to a user (one row per provider account). */
export const account = pgTable(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: ts('access_token_expires_at'),
    refreshTokenExpiresAt: ts('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('account_provider_uq').on(t.providerId, t.accountId), index('account_user_idx').on(t.userId)],
);

export const verification = pgTable(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: ts('expires_at').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [index('verification_identifier_idx').on(t.identifier)],
);

/* ---- Account state ---- */

export const PLAN_OVERRIDES = ['free', 'pro', 'lifetime'] as const;

/** One per user: admin overrides and suspension. */
export const userProfiles = pgTable(
  'user_profiles',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => user.id, { onDelete: 'cascade' }),
    planOverride: text('plan_override', { enum: PLAN_OVERRIDES }),
    overrideUntil: ts('override_until'),
    suspendedAt: ts('suspended_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [check('user_profiles_override_ck', sql`${t.planOverride} is null or ${t.planOverride} in ('free','pro','lifetime')`)],
);

/* ---- Billing (Paddle) ---- */

export const SUBSCRIPTION_PLANS = ['monthly', 'yearly', 'lifetime'] as const;
export const SUBSCRIPTION_STATUSES = ['active', 'trialing', 'past_due', 'paused', 'canceled'] as const;

/**
 * One row per Paddle subscription (`sub_…`) or lifetime purchase (`txn:txn_…`). Rows outlive account deletion
 * (user_id set null) because they are billing records; webhooks write them, nothing else does.
 */
export const subscriptions = pgTable(
  'subscriptions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    plan: text('plan', { enum: SUBSCRIPTION_PLANS }).notNull(),
    status: text('status', { enum: SUBSCRIPTION_STATUSES }).notNull(),
    priceId: text('price_id'),
    /** End of the current paid period, or the date a scheduled cancellation takes effect. Null for lifetime. */
    endsAt: ts('ends_at'),
    /**
     * Set by an approved full refund or chargeback, never by subscription events (so a late event can't undo it).
     * Lifetime: the row grants nothing. Subscription: the refunded period grants nothing; a later renewal does.
     */
    refundedAt: ts('refunded_at'),
    refundedPeriodEnd: ts('refunded_period_end'),
    paddleCustomerId: text('paddle_customer_id'),
    manageUrl: text('manage_url'),
    cancelUrl: text('cancel_url'),
    /** occurred_at of the last applied event: older events are ignored. */
    paddleUpdatedAt: ts('paddle_updated_at').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('subscriptions_user_status_idx').on(t.userId, t.status),
    check('subscriptions_plan_ck', sql`${t.plan} in ('monthly','yearly','lifetime')`),
    check('subscriptions_status_ck', sql`${t.status} in ('active','trialing','past_due','paused','canceled')`),
  ],
);

/** Every applied webhook event id: Paddle's retries and duplicates are no-ops. */
export const webhookEvents = pgTable('webhook_events', {
  eventId: text('event_id').primaryKey(),
  eventType: text('event_type').notNull(),
  occurredAt: ts('occurred_at').notNull(),
  outcome: text('outcome'),
  receivedAt: ts('received_at').notNull().defaultNow(),
});

/** The 7-day Pro trial, once per email, ever. Keyed by email so deleting the account doesn't reset it. */
export const trialClaims = pgTable('trial_claims', {
  email: text('email').primaryKey(),
  userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
  startedAt: ts('started_at').notNull().defaultNow(),
  endsAt: ts('ends_at').notNull(),
});

/* ---- Quotas ---- */

/**
 * Fixed-window counters. `subject` is `u:<userId>` (or `k:<apiKeyId>` in Phase 2); `window_start` is the start of
 * the UTC day. Consumed with one conditional upsert (lib/server/quota.ts), so concurrent requests can't overshoot.
 */
export const usageCounters = pgTable(
  'usage_counters',
  {
    subject: text('subject').notNull(),
    metric: text('metric').notNull(),
    windowStart: ts('window_start').notNull(),
    count: integer('count').notNull().default(0),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.subject, t.metric, t.windowStart] }), index('usage_window_idx').on(t.windowStart), check('usage_count_ck', sql`${t.count} >= 0`)],
);

/* ---- Extension pairing ---- */

/**
 * Pairing an extension with an account without externally_connectable or content scripts: the extension makes a
 * code and a secret verifier, opens /extension/connect?code=…, the signed-in user approves, and the extension
 * claims a session with the verifier. Only hashes are stored; a code works once and for five minutes.
 */
export const extensionPairings = pgTable(
  'extension_pairings',
  {
    codeHash: text('code_hash').primaryKey(),
    verifierHash: text('verifier_hash').notNull(),
    userId: text('user_id').references(() => user.id, { onDelete: 'cascade' }),
    browser: text('browser'),
    createdAt: ts('created_at').notNull().defaultNow(),
    expiresAt: ts('expires_at').notNull(),
    approvedAt: ts('approved_at'),
    claimedAt: ts('claimed_at'),
  },
  (t) => [index('pairings_expires_idx').on(t.expiresAt)],
);

/* ---- Pro: cloud data (Phase 2) ---- */

/**
 * Saved addresses synced across devices (Pro). One row per item per user; deletions are tombstones (`deleted_at`) so
 * they reach the user's other devices. `updated_at` is the client's edit time (newest edit wins); `synced_at` is the
 * server's write time, used as the pull cursor so device clock skew can't hide changes.
 */
export const savedItems = pgTable(
  'saved_items',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    itemKey: text('item_key').notNull(),
    query: text('query').notNull(),
    chainId: text('chain_id'),
    label: text('label').notNull().default(''),
    note: text('note').notNull().default(''),
    favourite: boolean('favourite').notNull().default(false),
    addedAt: ts('added_at').notNull(),
    updatedAt: ts('updated_at').notNull(),
    deletedAt: ts('deleted_at'),
    syncedAt: ts('synced_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.itemKey] }),
    index('saved_items_user_synced_idx').on(t.userId, t.syncedAt),
    check('saved_items_len_ck', sql`length(${t.itemKey}) <= 300 and length(${t.query}) <= 200 and length(${t.label}) <= 80 and length(${t.note}) <= 1000`),
  ],
);

/** Named groups of saved items (Pro). */
export const collections = pgTable(
  'collections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('collections_user_name_uq').on(t.userId, sql`lower(${t.name})`), check('collections_name_ck', sql`length(${t.name}) between 1 and 60`)],
);

export const collectionItems = pgTable(
  'collection_items',
  {
    collectionId: uuid('collection_id')
      .notNull()
      .references(() => collections.id, { onDelete: 'cascade' }),
    itemKey: text('item_key').notNull(),
    addedAt: ts('added_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.collectionId, t.itemKey] }), check('collection_items_key_ck', sql`length(${t.itemKey}) <= 300`)],
);

/** Investigations stored in the account (Pro). The body is lib/investigation.ts's shape, sanitised before writing. */
export const investigations = pgTable(
  'investigations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    title: text('title').notNull().default(''),
    body: jsonb('body').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('investigations_user_updated_idx').on(t.userId, t.updatedAt),
    check('investigations_size_ck', sql`length(${t.title}) <= 120 and octet_length(${t.body}::text) <= 65536`),
  ],
);

/**
 * API keys (Pro). Only the SHA-256 of the key is stored; the full key is shown once at creation. `prefix` is the
 * public part users see in lists (w3l_<prefix>_…).
 */
export const apiKeys = pgTable(
  'api_keys',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull().default(''),
    prefix: text('prefix').notNull(),
    keyHash: text('key_hash').notNull().unique(),
    createdAt: ts('created_at').notNull().defaultNow(),
    lastUsedAt: ts('last_used_at'),
    revokedAt: ts('revoked_at'),
  },
  (t) => [index('api_keys_user_idx').on(t.userId), check('api_keys_name_ck', sql`length(${t.name}) <= 40`)],
);

/* ---- Pro: watchlist, alerts (Phase 3) and admin audit ---- */

/**
 * Addresses a Pro user watches for activity. Checked by the cron (/api/cron/watches) against free public sources:
 * EVM accounts (nonce and balance) and Bitcoin/Litecoin (transaction count and balance). The first check only
 * records a baseline; a provider error is stored in `last_error` and never turned into an alert.
 */
export const watches = pgTable(
  'watches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    chainId: text('chain_id').notNull(),
    address: text('address').notNull(),
    label: text('label').notNull().default(''),
    notifyEmail: boolean('notify_email').notNull().default(true),
    createdAt: ts('created_at').notNull().defaultNow(),
    lastCheckedAt: ts('last_checked_at'),
    lastCount: integer('last_count'),
    lastBalance: text('last_balance'),
    lastError: text('last_error'),
    nextCheckAt: ts('next_check_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('watches_user_chain_address_uq').on(t.userId, t.chainId, sql`lower(${t.address})`),
    index('watches_next_check_idx').on(t.nextCheckAt),
    check('watches_len_ck', sql`length(${t.chainId}) <= 60 and length(${t.address}) <= 120 and length(${t.label}) <= 80`),
  ],
);

export const ALERT_KINDS = ['sent', 'received', 'balance_changed'] as const;

/** Activity found on a watched address. Pruned after 90 days. */
export const alerts = pgTable(
  'alerts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    watchId: uuid('watch_id')
      .notNull()
      .references(() => watches.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ALERT_KINDS }).notNull(),
    detail: jsonb('detail').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
    readAt: ts('read_at'),
    emailedAt: ts('emailed_at'),
  },
  (t) => [index('alerts_user_created_idx').on(t.userId, t.createdAt), check('alerts_kind_ck', sql`${t.kind} in ('sent','received','balance_changed')`)],
);

/** Every admin action (plan overrides, suspensions, session revokes). */
export const adminActions = pgTable(
  'admin_actions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    adminUserId: text('admin_user_id').notNull(),
    targetUserId: text('target_user_id').notNull(),
    action: text('action').notNull(),
    detail: jsonb('detail').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('admin_actions_target_idx').on(t.targetUserId, t.createdAt)],
);

/**
 * Anonymous uninstall survey answers (web3lens.com/uninstall, lib/uninstall.ts). No user id, email, address or IP:
 * only the reason, the optional answer, the extension version and browser family. `visit_key` is a random id made
 * by the page so a double submit is stored once.
 */
export const uninstallFeedback = pgTable(
  'uninstall_feedback',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reason: text('reason').notNull(),
    details: text('details'),
    competitor: text('competitor'),
    extensionVersion: text('extension_version'),
    browser: text('browser').notNull().default('other'),
    visitKey: uuid('visit_key'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('uninstall_feedback_created_idx').on(t.createdAt),
    uniqueIndex('uninstall_feedback_visit_uq').on(t.visitKey),
    check(
      'uninstall_feedback_len_ck',
      sql`length(${t.reason}) <= 40 and (${t.details} is null or length(${t.details}) <= 500) and (${t.competitor} is null or length(${t.competitor}) <= 80) and (${t.extensionVersion} is null or length(${t.extensionVersion}) <= 20) and length(${t.browser}) <= 10`,
    ),
  ],
);

/**
 * Unsubscribed from product emails (upgrade nudge, checkout reminder). A table of its own rather than a user_profiles
 * column, so existing profile reads keep working before the migration has run. Watch alerts have their own switch.
 */
export const emailOptOuts = pgTable('email_opt_outs', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  createdAt: ts('created_at').notNull().defaultNow(),
});

/**
 * One row per new purchase the owner is emailed about (lib/server/payment-notify.ts), keyed by the Paddle
 * transaction id. Claimed ('pending') before SMTP so webhook retries can't send twice; 'failed' and 'skipped' rows
 * are resent by the daily email cron, so a sale is never missed because SMTP was down for a moment.
 */
export const paymentNotifications = pgTable(
  'payment_notifications',
  {
    paddleId: text('paddle_id').primaryKey(),
    // Display only (no foreign key): an unknown or deleted account must not stop the email.
    userId: text('user_id'),
    customerId: text('customer_id'),
    plan: text('plan').notNull(),
    amount: text('amount'),
    occurredAt: ts('occurred_at').notNull(),
    status: text('status', { enum: ['pending', 'sent', 'failed', 'skipped'] }).notNull().default('pending'),
    error: text('error'),
    createdAt: ts('created_at').notNull().defaultNow(),
    sentAt: ts('sent_at'),
  },
  (t) => [
    index('payment_notifications_created_idx').on(t.createdAt),
    check('payment_notifications_status_ck', sql`${t.status} in ('pending','sent','failed','skipped')`),
  ],
);

export const LIFECYCLE_EMAIL_KINDS = ['nudge', 'trial_ended', 'checkout_recovery', 'test'] as const;

/**
 * Product emails (lib/server/lifecycle-mail.ts): the upgrade nudge, its after-trial version and the abandoned-checkout
 * reminder. A row is claimed ('pending') before SMTP so overlapping runs can't send twice; it also drives the daily cap
 * and the resend windows. `test` rows never suppress anything.
 */
export const lifecycleEmails = pgTable(
  'lifecycle_emails',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    email: text('email').notNull(),
    kind: text('kind', { enum: LIFECYCLE_EMAIL_KINDS }).notNull(),
    status: text('status', { enum: ['pending', 'sent', 'failed'] }).notNull().default('pending'),
    error: text('error'),
    createdAt: ts('created_at').notNull().defaultNow(),
    sentAt: ts('sent_at'),
  },
  (t) => [
    index('lifecycle_emails_user_idx').on(t.userId, t.createdAt),
    index('lifecycle_emails_created_idx').on(t.createdAt),
    check('lifecycle_emails_kind_ck', sql`${t.kind} in ('nudge','trial_ended','checkout_recovery','test')`),
    check('lifecycle_emails_status_ck', sql`${t.status} in ('pending','sent','failed')`),
  ],
);

/**
 * A signed-in user asked for a Paddle checkout (POST /api/billing/prepare). The abandoned-checkout reminder reads these;
 * whether they paid is the plan itself. Pruned after 30 days by the reminder run.
 */
export const checkoutIntents = pgTable(
  'checkout_intents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    plan: text('plan', { enum: SUBSCRIPTION_PLANS }).notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('checkout_intents_created_idx').on(t.createdAt), check('checkout_intents_plan_ck', sql`${t.plan} in ('monthly','yearly','lifetime')`)],
);
