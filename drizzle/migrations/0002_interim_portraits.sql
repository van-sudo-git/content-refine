ALTER TABLE public.profiles
  ADD COLUMN interim_portrait_mode text NOT NULL DEFAULT 'placeholder'
  CONSTRAINT profiles_interim_portrait_mode_check
  CHECK (interim_portrait_mode IN ('placeholder', 'photo', 'illustration'));

CREATE TABLE public.interim_portrait_generations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('photo', 'illustration')),
  reference_path text NOT NULL,
  preview_path text,
  public_image_url text,
  status text NOT NULL DEFAULT 'preview' CHECK (status IN ('preview', 'saved', 'discarded')),
  consent_confirmed_by uuid NOT NULL,
  consent_confirmed_email text NOT NULL,
  consent_confirmed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX interim_portrait_generations_profile_idx
  ON public.interim_portrait_generations (profile_id, created_at DESC);

REVOKE ALL ON public.interim_portrait_generations FROM anon, authenticated;
GRANT ALL ON public.interim_portrait_generations TO service_role;
ALTER TABLE public.interim_portrait_generations ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER update_interim_portrait_generations_updated_at
  BEFORE UPDATE ON public.interim_portrait_generations
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Interim images and the interim mode are written only by the backend function,
-- which enforces own-school admin access and recorded consent.
CREATE FUNCTION private.guard_interim_profile_image()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  IF NEW.image_type IN ('interim_photo', 'interim_illustration')
     AND coalesce(auth.role(), '') IN ('anon', 'authenticated')
     AND (TG_OP = 'INSERT'
          OR NEW.image_type IS DISTINCT FROM OLD.image_type
          OR NEW.image_url IS DISTINCT FROM OLD.image_url
          OR NEW.profile_id IS DISTINCT FROM OLD.profile_id) THEN
    RAISE EXCEPTION 'Interim portraits must be saved from the Interim portrait section of the profile editor.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER guard_interim_profile_image
  BEFORE INSERT OR UPDATE ON public.profile_images
  FOR EACH ROW EXECUTE FUNCTION private.guard_interim_profile_image();

CREATE FUNCTION private.guard_interim_portrait_mode()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  IF coalesce(auth.role(), '') IN ('anon', 'authenticated')
     AND (
       (TG_OP = 'INSERT' AND NEW.interim_portrait_mode <> 'placeholder')
       OR (TG_OP = 'UPDATE' AND NEW.interim_portrait_mode IS DISTINCT FROM OLD.interim_portrait_mode)
     ) THEN
    RAISE EXCEPTION 'The interim portrait choice must be changed from the Interim portrait section of the profile editor.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER guard_interim_portrait_mode
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION private.guard_interim_portrait_mode();