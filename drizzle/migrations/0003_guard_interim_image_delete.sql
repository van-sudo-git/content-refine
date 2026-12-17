CREATE OR REPLACE FUNCTION private.guard_interim_profile_image()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- pg_trigger_depth() > 1 means the delete comes from a cascade (the profile itself is being deleted).
    IF OLD.image_type IN ('interim_photo', 'interim_illustration')
       AND coalesce(auth.role(), '') IN ('anon', 'authenticated')
       AND pg_trigger_depth() <= 1 THEN
      RAISE EXCEPTION 'Interim portraits must be removed from the Interim portrait section of the profile editor.';
    END IF;
    RETURN OLD;
  END IF;

  IF coalesce(auth.role(), '') IN ('anon', 'authenticated')
     AND (
       (NEW.image_type IN ('interim_photo', 'interim_illustration')
        AND (TG_OP = 'INSERT'
             OR NEW.image_type IS DISTINCT FROM OLD.image_type
             OR NEW.image_url IS DISTINCT FROM OLD.image_url
             OR NEW.profile_id IS DISTINCT FROM OLD.profile_id))
       OR (TG_OP = 'UPDATE'
           AND OLD.image_type IN ('interim_photo', 'interim_illustration')
           AND NEW.image_type IS DISTINCT FROM OLD.image_type)
     ) THEN
    RAISE EXCEPTION 'Interim portraits must be saved from the Interim portrait section of the profile editor.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER guard_interim_profile_image ON public.profile_images;
CREATE TRIGGER guard_interim_profile_image
  BEFORE INSERT OR UPDATE OR DELETE ON public.profile_images
  FOR EACH ROW EXECUTE FUNCTION private.guard_interim_profile_image();