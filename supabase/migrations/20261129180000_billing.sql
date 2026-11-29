-- Billing foundation (ADR 0025): plans, trial, founding price, promo codes, invite links, referrals.
-- New tables only, plus one nullable column on beta_invites. Nothing changes for existing data.
-- Payment providers are NOT here yet: a payment later becomes one more row in billing_events.
--
-- Trust model: users may only READ their own billing rows. Every write goes through the server
-- with the service key (ADR 0018 list extended in ADR 0025), so nobody can grant themselves a plan.

-- 1. Global settings: one row. `enforce = false` → nobody is limited (safe default until launch).
CREATE TABLE public.billing_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enforce boolean NOT NULL DEFAULT false,
  -- Trials of users created before launch start at launch, not at their sign-up.
  launched_at timestamptz,
  trial_days integer NOT NULL DEFAULT 30 CHECK (trial_days BETWEEN 0 AND 365),
  founding_limit integer NOT NULL DEFAULT 50 CHECK (founding_limit BETWEEN 0 AND 10000),
  referral_reward_days integer NOT NULL DEFAULT 30 CHECK (referral_reward_days BETWEEN 0 AND 365),
  referral_yearly_cap integer NOT NULL DEFAULT 12 CHECK (referral_yearly_cap BETWEEN 0 AND 120),
  referral_friend_percent integer NOT NULL DEFAULT 20 CHECK (referral_friend_percent BETWEEN 0 AND 100),
  -- A referral pays out only this many days after the friend's first payment (refund window).
  referral_hold_days integer NOT NULL DEFAULT 14 CHECK (referral_hold_days BETWEEN 0 AND 90),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.billing_settings (id) VALUES (true);

-- 2. Current plan of a user. No row = trial from sign-up (or launch), see src/lib/billing/entitlement.ts.
CREATE TABLE public.subscriptions (
  user_id uuid PRIMARY KEY REFERENCES public.app_users (id) ON DELETE CASCADE,
  plan text NOT NULL DEFAULT 'pro' CHECK (plan IN ('core', 'pro')),
  -- Paid (or granted) access lasts until this moment.
  paid_until timestamptz,
  -- Overrides the computed trial end (an invite link can give a longer trial).
  trial_ends_at timestamptz,
  -- Founding member: Pro at the Core price, for life.
  founding boolean NOT NULL DEFAULT false,
  -- Promo discount agreed for the next payments (applied at checkout).
  promo_code text,
  promo_percent integer CHECK (promo_percent BETWEEN 1 AND 100),
  promo_until timestamptz,
  note text CHECK (char_length(note) <= 500),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX subscriptions_founding_idx ON public.subscriptions (founding) WHERE founding;

-- 3. Ledger of every change of access: payments, manual grants, referral rewards. Never edited.
CREATE TABLE public.billing_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.app_users (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('payment', 'manual', 'referral_reward', 'invite', 'refund', 'founding')),
  plan text CHECK (plan IN ('core', 'pro')),
  days integer CHECK (days BETWEEN -3660 AND 3660),
  amount numeric CHECK (amount >= 0),
  currency text CHECK (currency IN ('USD', 'USDT')),
  provider text CHECK (char_length(provider) <= 40),
  -- A provider's payment id: the same payment can never be counted twice.
  provider_ref text UNIQUE CHECK (char_length(provider_ref) <= 200),
  note text CHECK (char_length(note) <= 500),
  created_by uuid REFERENCES public.app_users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX billing_events_user_idx ON public.billing_events (user_id, created_at DESC);

-- 4. Promo codes: a % discount for a limited time.
CREATE TABLE public.promo_codes (
  code text PRIMARY KEY CHECK (code ~ '^[A-Z0-9_-]{3,32}$'),
  percent_off integer NOT NULL CHECK (percent_off BETWEEN 1 AND 100),
  plans text[] NOT NULL DEFAULT ARRAY['core', 'pro'] CHECK (plans <@ ARRAY['core', 'pro'] AND cardinality(plans) > 0),
  -- How long the discount applies once redeemed.
  duration_months integer NOT NULL DEFAULT 1 CHECK (duration_months BETWEEN 1 AND 24),
  valid_from timestamptz NOT NULL DEFAULT now(),
  valid_until timestamptz,
  max_redemptions integer CHECK (max_redemptions > 0),
  redemptions integer NOT NULL DEFAULT 0 CHECK (redemptions >= 0),
  active boolean NOT NULL DEFAULT true,
  note text CHECK (char_length(note) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_until IS NULL OR valid_until > valid_from),
  CHECK (max_redemptions IS NULL OR redemptions <= max_redemptions)
);
CREATE TABLE public.promo_redemptions (
  code text NOT NULL REFERENCES public.promo_codes (code) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.app_users (id) ON DELETE CASCADE,
  redeemed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (code, user_id)
);

-- 5. Invite links for early users: a link instead of an e-mail on the beta list.
CREATE TABLE public.invite_links (
  token text PRIMARY KEY CHECK (token ~ '^[A-Za-z0-9_-]{12,64}$'),
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 100),
  max_uses integer CHECK (max_uses > 0),
  uses integer NOT NULL DEFAULT 0 CHECK (uses >= 0),
  trial_days integer CHECK (trial_days BETWEEN 1 AND 365),
  -- A user who joined through this link may take the founding price while places are left.
  founding_eligible boolean NOT NULL DEFAULT true,
  expires_at timestamptz,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (max_uses IS NULL OR uses <= max_uses)
);
ALTER TABLE public.beta_invites ADD COLUMN invite_token text REFERENCES public.invite_links (token) ON DELETE SET NULL;

-- 6. Referrals: one code per user; a referral is rewarded only after the friend pays (anti-abuse, ADR 0025).
CREATE TABLE public.referral_codes (
  user_id uuid PRIMARY KEY REFERENCES public.app_users (id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{6,16}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.referrals (
  referred_user_id uuid PRIMARY KEY REFERENCES public.app_users (id) ON DELETE CASCADE,
  referrer_user_id uuid NOT NULL REFERENCES public.app_users (id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'signed_up' CHECK (status IN ('signed_up', 'paid', 'rewarded', 'rejected')),
  first_paid_at timestamptz,
  rewarded_at timestamptz,
  -- Why the server or the owner flagged it (same wallet, burst of sign-ups, …).
  flags text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (referred_user_id <> referrer_user_id)
);
CREATE INDEX referrals_referrer_idx ON public.referrals (referrer_user_id, created_at DESC);

-- RLS: read own rows only; no writes for signed-in users at all.
ALTER TABLE public.billing_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promo_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promo_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invite_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.billing_settings, public.subscriptions, public.billing_events, public.promo_codes,
  public.promo_redemptions, public.invite_links, public.referral_codes, public.referrals FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.billing_settings, public.subscriptions, public.billing_events, public.promo_codes,
  public.promo_redemptions, public.invite_links, public.referral_codes, public.referrals TO service_role;
GRANT SELECT ON public.subscriptions, public.billing_events, public.promo_redemptions, public.referral_codes, public.referrals TO authenticated;

CREATE POLICY subscriptions_select_own ON public.subscriptions FOR SELECT TO authenticated
  USING (user_id = (SELECT private.current_app_user_id()));
CREATE POLICY billing_events_select_own ON public.billing_events FOR SELECT TO authenticated
  USING (user_id = (SELECT private.current_app_user_id()));
CREATE POLICY promo_redemptions_select_own ON public.promo_redemptions FOR SELECT TO authenticated
  USING (user_id = (SELECT private.current_app_user_id()));
CREATE POLICY referral_codes_select_own ON public.referral_codes FOR SELECT TO authenticated
  USING (user_id = (SELECT private.current_app_user_id()));
-- A referrer sees their referrals (the API shows them without the friend's e-mail).
CREATE POLICY referrals_select_referrer ON public.referrals FOR SELECT TO authenticated
  USING (referrer_user_id = (SELECT private.current_app_user_id()));

-- Atomic counters (no lost update when two people use the last place at once). Server only.
CREATE FUNCTION public.claim_invite_link(p_token text) RETURNS public.invite_links
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  UPDATE public.invite_links SET uses = uses + 1
  WHERE token = p_token AND active AND (expires_at IS NULL OR expires_at > now()) AND (max_uses IS NULL OR uses < max_uses)
  RETURNING *;
$$;
CREATE FUNCTION public.redeem_promo_code(p_code text, p_user uuid) RETURNS public.promo_codes
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE result public.promo_codes;
BEGIN
  UPDATE public.promo_codes SET redemptions = redemptions + 1
  WHERE code = p_code AND active AND valid_from <= now() AND (valid_until IS NULL OR valid_until > now())
    AND (max_redemptions IS NULL OR redemptions < max_redemptions)
  RETURNING * INTO result;
  IF result.code IS NULL THEN RETURN NULL; END IF;
  INSERT INTO public.promo_redemptions (code, user_id) VALUES (p_code, p_user);
  RETURN result;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'already redeemed' USING ERRCODE = 'P0001';
END;
$$;
-- Takes a founding place only while places are left (serialised by a row lock on the settings row).
CREATE FUNCTION public.take_founding_place(p_user uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE limit_count integer; taken integer;
BEGIN
  SELECT founding_limit INTO limit_count FROM public.billing_settings WHERE id FOR UPDATE;
  SELECT count(*) INTO taken FROM public.subscriptions WHERE founding;
  IF taken >= limit_count THEN RETURN false; END IF;
  INSERT INTO public.subscriptions (user_id, founding) VALUES (p_user, true)
  ON CONFLICT (user_id) DO UPDATE SET founding = true, updated_at = now() WHERE NOT public.subscriptions.founding;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_invite_link(text), public.redeem_promo_code(text, uuid), public.take_founding_place(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_invite_link(text), public.redeem_promo_code(text, uuid), public.take_founding_place(uuid) TO service_role;
