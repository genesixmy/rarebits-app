-- Public catalog contact details are served through the existing code-checked
-- SECURITY DEFINER functions. Direct profile reads are only for the owner.
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public profiles are viewable by everyone." ON public.profiles;
DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT TO authenticated USING (id = (SELECT auth.uid()));
REVOKE SELECT ON public.profiles FROM PUBLIC, anon;
GRANT SELECT ON public.profiles TO authenticated;

DO $$
BEGIN
  IF EXISTS (
    SELECT FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles'
      AND cmd IN ('SELECT', 'ALL') AND permissive = 'PERMISSIVE'
      AND policyname <> 'profiles_select_own'
      AND roles && ARRAY['public', 'anon', 'authenticated']::name[]
  ) THEN
    RAISE EXCEPTION 'Review unexpected profile read policy before deployment';
  END IF;
END $$;
