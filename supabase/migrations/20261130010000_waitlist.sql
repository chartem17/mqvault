-- Early-access list (ADR 0027): while sign-up is by invitation, the landing collects e-mails here.
-- New table only. Nobody but the server (service key) can read or write it: no grants for anon/authenticated.
CREATE TABLE public.waitlist (
  email text PRIMARY KEY CHECK (email = lower(btrim(email)) AND char_length(email) BETWEEN 3 AND 254),
  locale text CHECK (locale IN ('en', 'uk')),
  source text CHECK (char_length(source) <= 40),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Set when the owner sends this person an invite link from the admin page.
  invited_at timestamptz,
  invite_token text REFERENCES public.invite_links (token) ON DELETE SET NULL
);
CREATE INDEX waitlist_created_idx ON public.waitlist (created_at DESC);
ALTER TABLE public.waitlist ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.waitlist FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.waitlist TO service_role;
