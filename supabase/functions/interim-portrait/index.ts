// Interim portraits: a real photograph or an AI illustration shown until the
// student artwork is ready. Every write goes through this function so that
// own-school admin access and recorded consent are enforced in one place.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors'
import { z } from 'npm:zod@3'
import { editImage, GatewayError } from 'npm:@lovable.dev/ai-gateway@0.3.7'
import type {} from '../_shared/ai-gateway/models.d.ts'

const PRIVATE_BUCKET = 'interim-portrait-private'
const PUBLIC_BUCKET = 'profile-images'
const INTERIM_TYPES = ['interim_photo', 'interim_illustration']
const EXT_BY_TYPE: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

// The style is fixed here so every interim illustration looks the same and
// the browser cannot change it.
const ILLUSTRATION_PROMPT = [
  'Repaint the person in the reference photograph as a hand-painted watercolor portrait illustration with only lightly suggested facial features. The result must read clearly as a painting on paper, never as a photograph or a filtered photo.',
  'Style: traditional watercolor on cold-pressed paper with visible paper grain, confident loose brushstrokes, layered translucent washes, soft bleeding edges, pigment pooling and a few dry-brush marks. Simplify hair, clothing and accessories into a small number of painted shapes with tonal variation instead of photographic detail; no photographic texture, lens blur, noise or realistic fabric detail.',
  'Palette: calm, slightly muted colors taken from the reference, on a plain warm ivory paper background with no scenery, text, border or signature. Let the washes fade softly into the paper at the shoulders and lower edge.',
  'The face is a smooth painted wash in the person\'s skin tone with gentle shading. Suggest the eyes, nose and lips only loosely, with a few soft, minimal brush marks in a slightly deeper tone of the skin color, placed where they are in the reference and following its expression: understated and impressionistic, never detailed, outlined or realistic. No eyelashes, irises, teeth, wrinkles or fine detail.',
  'Keep the person recognizable through everything else: the same hairstyle and hair color, skin tone, glasses if they wear them (painted as simple outlines), clothing colors and shapes, pose and general silhouette.',
  'Head-and-shoulders composition, centered, in a vertical 4:5 frame, with ivory space around the figure.',
].join(' ')

const json = (data: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })

const consent = z.literal(true, {
  errorMap: () => ({ message: 'Consent must be confirmed' }),
})
const storagePath = z.string().min(1).max(300).regex(/^[A-Za-z0-9/_.-]+$/)

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('status'), profileId: z.string().uuid() }),
  z.object({
    action: z.literal('create-upload'),
    profileId: z.string().uuid(),
    contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  }),
  z.object({
    action: z.literal('use-existing-image'),
    profileId: z.string().uuid(),
    imageId: z.string().uuid(),
  }),
  z.object({
    action: z.literal('generate'),
    profileId: z.string().uuid(),
    referencePath: storagePath,
    consentConfirmed: consent,
  }),
  z.object({
    action: z.literal('save-illustration'),
    profileId: z.string().uuid(),
    generationId: z.string().uuid(),
    consentConfirmed: consent,
  }),
  z.object({
    action: z.literal('save-photo'),
    profileId: z.string().uuid(),
    referencePath: storagePath,
    consentConfirmed: consent,
    publicDisplayApproved: consent,
  }),
  z.object({
    action: z.literal('discard-preview'),
    profileId: z.string().uuid(),
    generationId: z.string().uuid(),
  }),
  z.object({ action: z.literal('remove'), profileId: z.string().uuid() }),
])

const publicPathFromUrl = (url: string) => {
  const marker = `/storage/v1/object/public/${PUBLIC_BUCKET}/`
  const index = url.indexOf(marker)
  return index === -1 ? null : decodeURIComponent(url.slice(index + marker.length).split('?')[0])
}

const signed = async (admin: SupabaseClient, path: string | null) => {
  if (!path) return null
  const { data } = await admin.storage.from(PRIVATE_BUCKET).createSignedUrl(path, 600)
  return data?.signedUrl ?? null
}

// Removes interim rows (except keepId) and the public files this function made for them.
async function clearInterimImages(admin: SupabaseClient, profileId: string, keepId?: string) {
  const { data: rows, error } = await admin
    .from('profile_images')
    .select('id, image_url')
    .eq('profile_id', profileId)
    .in('image_type', INTERIM_TYPES)
  if (error) throw error
  const stale = (rows ?? []).filter((row) => row.id !== keepId)
  if (stale.length === 0) return
  const { error: deleteError } = await admin
    .from('profile_images')
    .delete()
    .in('id', stale.map((row) => row.id))
  if (deleteError) throw deleteError
  const paths = stale
    .map((row) => publicPathFromUrl(row.image_url))
    .filter((path): path is string => Boolean(path) && /\/interim-(photo|illustration)-/.test(path!))
  if (paths.length) await admin.storage.from(PUBLIC_BUCKET).remove(paths)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  if (!supabaseUrl || !serviceRoleKey || !anonKey) return json({ error: 'Server configuration error' }, 500)

  const authorization = req.headers.get('Authorization')
  if (!authorization) return json({ error: 'Authentication required' }, 401)
  const caller = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authorization } } })
  const { data: { user }, error: userError } = await caller.auth.getUser()
  if (userError || !user?.email) return json({ error: 'Authentication required' }, 401)
  const adminEmail = user.email.toLowerCase()

  let raw: unknown
  try { raw = await req.json() } catch { return json({ error: 'Invalid JSON body' }, 400) }
  const parsed = Body.safeParse(raw)
  if (!parsed.success) {
    const fields = parsed.error.flatten().fieldErrors
    const needsConsent = 'consentConfirmed' in fields || 'publicDisplayApproved' in fields
    return json({ error: needsConsent ? 'Confirm the featured person\'s consent first.' : 'Invalid request', fields }, 400)
  }
  const body = parsed.data

  const admin = createClient(supabaseUrl, serviceRoleKey)

  const [{ data: adminRows, error: adminError }, { data: profile, error: profileError }] = await Promise.all([
    admin.from('school_admins').select('school_id, is_global_admin').eq('email', adminEmail),
    admin.from('profiles').select('id, slug, name, school_id, interim_portrait_mode').eq('id', body.profileId).maybeSingle(),
  ])
  if (adminError || profileError) return json({ error: 'Could not check access' }, 500)
  if (!adminRows?.length) return json({ error: 'Administrator access required' }, 403)
  if (!profile) return json({ error: 'Profile not found' }, 404)
  // School administrators may only work on profiles in their own school.
  const allowed = adminRows.some((row) =>
    row.is_global_admin || (profile.school_id !== null && row.school_id === profile.school_id))
  if (!allowed) return json({ error: 'Only administrators of this profile\'s school can manage its interim portrait.' }, 403)

  const profileId = profile.id
  const ownsPath = (path: string) => path.startsWith(`${profileId}/`) && !path.includes('..')
  const publicFolder = (profile.slug || profileId).replace(/[^A-Za-z0-9-]/g, '-')
  const consentFields = () => ({
    consent_confirmed_by: user.id,
    consent_confirmed_email: adminEmail,
    consent_confirmed_at: new Date().toISOString(),
  })

  try {
    if (body.action === 'status') {
      const [{ data: images, error: imagesError }, { data: preview, error: previewError }] = await Promise.all([
        admin.from('profile_images').select('id, image_url, image_type, created_at').eq('profile_id', profileId)
          .in('image_type', ['portrait', ...INTERIM_TYPES]).order('created_at', { ascending: false }),
        admin.from('interim_portrait_generations').select('id, reference_path, preview_path')
          .eq('profile_id', profileId).eq('kind', 'illustration').eq('status', 'preview')
          .not('preview_path', 'is', null).order('created_at', { ascending: false }).limit(1).maybeSingle(),
      ])
      if (imagesError || previewError) throw imagesError ?? previewError
      const interim = (images ?? []).find((image) => INTERIM_TYPES.includes(image.image_type)) ?? null
      return json({
        mode: profile.interim_portrait_mode,
        hasOriginalPortrait: (images ?? []).some((image) => image.image_type === 'portrait'),
        interimImage: interim ? { url: interim.image_url, type: interim.image_type } : null,
        preview: preview
          ? { generationId: preview.id, referencePath: preview.reference_path, previewUrl: await signed(admin, preview.preview_path) }
          : null,
      })
    }

    if (body.action === 'create-upload') {
      const path = `${profileId}/${crypto.randomUUID()}/reference.${EXT_BY_TYPE[body.contentType]}`
      const { data, error } = await admin.storage.from(PRIVATE_BUCKET).createSignedUploadUrl(path)
      if (error || !data) throw error ?? new Error('No upload link')
      return json({ path, token: data.token })
    }

    // Copies an image already uploaded to this profile into the private
    // bucket, so it can be used as the reference like a fresh upload.
    if (body.action === 'use-existing-image') {
      const { data: image, error: imageError } = await admin.from('profile_images')
        .select('id, image_url, image_type').eq('id', body.imageId).eq('profile_id', profileId).maybeSingle()
      if (imageError) throw imageError
      const sourcePath = image && image.image_type === 'additional' ? publicPathFromUrl(image.image_url) : null
      if (!sourcePath) return json({ error: 'That image is not available for this profile.' }, 400)
      const { data: source, error: sourceError } = await admin.storage.from(PUBLIC_BUCKET).download(sourcePath)
      if (sourceError || !source) return json({ error: 'That image could not be read. Upload the photograph instead.' }, 400)
      const extension = EXT_BY_TYPE[source.type]
      if (!extension) return json({ error: 'That image is not a JPG, PNG or WebP. Upload a converted copy instead.' }, 400)
      const path = `${profileId}/${crypto.randomUUID()}/reference.${extension}`
      const { error: copyError } = await admin.storage.from(PRIVATE_BUCKET).upload(path, source, { contentType: source.type })
      if (copyError) return json({ error: 'That image is too large to use. Upload a smaller copy instead.' }, 400)
      return json({ path })
    }

    if (body.action === 'generate') {
      if (!ownsPath(body.referencePath)) return json({ error: 'Reference photograph not found' }, 400)
      const { data: reference, error: downloadError } = await admin.storage.from(PRIVATE_BUCKET).download(body.referencePath)
      if (downloadError || !reference) return json({ error: 'Reference photograph not found. Upload it again.' }, 400)

      let imageBytes: Uint8Array
      try {
        const result = await editImage({
          model: 'openai/gpt-image-2.5-sunburst',
          image: new File([reference], 'reference.' + (body.referencePath.split('.').pop() ?? 'jpg'), { type: reference.type || 'image/jpeg' }),
          prompt: ILLUSTRATION_PROMPT,
          size: '1024x1280',
          quality: 'xhigh',
          output_format: 'webp',
          n: 1,
        })
        const image = result.data?.[0]
        if (image?.b64_json) {
          imageBytes = Uint8Array.from(atob(image.b64_json), (c) => c.charCodeAt(0))
        } else if (image?.url) {
          imageBytes = new Uint8Array(await (await fetch(image.url)).arrayBuffer())
        } else {
          return json({ error: 'The illustration could not be created from this photograph. Try a different photograph.' }, 422)
        }
      } catch (error) {
        if (error instanceof GatewayError) {
          console.error('Interim illustration generation failed', { code: error.code, status: error.httpStatus, ids: error.ids })
          if (error.httpStatus === 402) return json({ error: 'The workspace has run out of AI credits. Add credits, then try again.' }, 402)
          if (error.httpStatus === 429) return json({ error: 'Too many illustrations are being made right now. Wait a minute and try again.' }, 429)
          if (error.httpStatus === 400) return json({ error: 'The illustration service could not use this photograph. Try a different photograph.' }, 422)
          return json({ error: 'The illustration could not be created. It may still have used credits; please try again later.' }, 502)
        }
        throw error
      }

      const generationId = crypto.randomUUID()
      const previewPath = `${profileId}/${generationId}/preview.webp`
      const { error: uploadError } = await admin.storage.from(PRIVATE_BUCKET)
        .upload(previewPath, imageBytes, { contentType: 'image/webp' })
      if (uploadError) throw uploadError

      // Only one unsaved preview is kept per profile.
      const { data: oldPreviews } = await admin.from('interim_portrait_generations').select('id, preview_path')
        .eq('profile_id', profileId).eq('status', 'preview')
      const { error: insertError } = await admin.from('interim_portrait_generations').insert({
        id: generationId, profile_id: profileId, kind: 'illustration', reference_path: body.referencePath,
        preview_path: previewPath, status: 'preview', ...consentFields(),
      })
      if (insertError) throw insertError
      if (oldPreviews?.length) {
        await admin.from('interim_portrait_generations').update({ status: 'discarded' }).in('id', oldPreviews.map((row) => row.id))
        const oldPaths = oldPreviews.map((row) => row.preview_path).filter((path): path is string => Boolean(path))
        if (oldPaths.length) await admin.storage.from(PRIVATE_BUCKET).remove(oldPaths)
      }
      return json({ generationId, referencePath: body.referencePath, previewUrl: await signed(admin, previewPath) })
    }

    if (body.action === 'save-illustration') {
      const { data: generation, error } = await admin.from('interim_portrait_generations')
        .select('id, preview_path, status').eq('id', body.generationId).eq('profile_id', profileId)
        .eq('kind', 'illustration').maybeSingle()
      if (error) throw error
      if (!generation?.preview_path || generation.status !== 'preview') return json({ error: 'This preview is no longer available. Generate a new one.' }, 409)
      const { data: preview, error: downloadError } = await admin.storage.from(PRIVATE_BUCKET).download(generation.preview_path)
      if (downloadError || !preview) return json({ error: 'This preview is no longer available. Generate a new one.' }, 409)

      const publicPath = `${publicFolder}/interim-illustration-${generation.id}.webp`
      const { error: uploadError } = await admin.storage.from(PUBLIC_BUCKET)
        .upload(publicPath, preview, { contentType: 'image/webp', upsert: true })
      if (uploadError) throw uploadError
      const publicUrl = admin.storage.from(PUBLIC_BUCKET).getPublicUrl(publicPath).data.publicUrl

      const { data: row, error: insertError } = await admin.from('profile_images')
        .insert({ profile_id: profileId, image_url: publicUrl, image_type: 'interim_illustration', sort_order: 0 })
        .select('id').single()
      if (insertError) throw insertError
      await clearInterimImages(admin, profileId, row.id)
      const { error: modeError } = await admin.from('profiles').update({ interim_portrait_mode: 'illustration' }).eq('id', profileId)
      if (modeError) throw modeError
      await admin.from('interim_portrait_generations').update({ status: 'discarded' })
        .eq('profile_id', profileId).eq('status', 'saved')
      await admin.from('interim_portrait_generations')
        .update({ status: 'saved', public_image_url: publicUrl, ...consentFields() }).eq('id', generation.id)
      return json({ mode: 'illustration', interimImage: { url: publicUrl, type: 'interim_illustration' } })
    }

    if (body.action === 'save-photo') {
      if (!ownsPath(body.referencePath)) return json({ error: 'Photograph not found' }, 400)
      const { data: photo, error: downloadError } = await admin.storage.from(PRIVATE_BUCKET).download(body.referencePath)
      if (downloadError || !photo) return json({ error: 'Photograph not found. Upload it again.' }, 400)
      const generationId = crypto.randomUUID()
      const ext = body.referencePath.split('.').pop() ?? 'jpg'
      const publicPath = `${publicFolder}/interim-photo-${generationId}.${ext}`
      const { error: uploadError } = await admin.storage.from(PUBLIC_BUCKET)
        .upload(publicPath, photo, { contentType: photo.type || 'image/jpeg', upsert: true })
      if (uploadError) throw uploadError
      const publicUrl = admin.storage.from(PUBLIC_BUCKET).getPublicUrl(publicPath).data.publicUrl

      const { data: row, error: insertError } = await admin.from('profile_images')
        .insert({ profile_id: profileId, image_url: publicUrl, image_type: 'interim_photo', sort_order: 0 })
        .select('id').single()
      if (insertError) throw insertError
      await clearInterimImages(admin, profileId, row.id)
      const { error: modeError } = await admin.from('profiles').update({ interim_portrait_mode: 'photo' }).eq('id', profileId)
      if (modeError) throw modeError
      await admin.from('interim_portrait_generations').update({ status: 'discarded' })
        .eq('profile_id', profileId).eq('status', 'saved')
      const { error: recordError } = await admin.from('interim_portrait_generations').insert({
        id: generationId, profile_id: profileId, kind: 'photo', reference_path: body.referencePath,
        public_image_url: publicUrl, status: 'saved', ...consentFields(),
      })
      if (recordError) throw recordError
      return json({ mode: 'photo', interimImage: { url: publicUrl, type: 'interim_photo' } })
    }

    if (body.action === 'discard-preview') {
      const { data: generation } = await admin.from('interim_portrait_generations').select('id, preview_path')
        .eq('id', body.generationId).eq('profile_id', profileId).eq('status', 'preview').maybeSingle()
      if (generation) {
        await admin.from('interim_portrait_generations').update({ status: 'discarded' }).eq('id', generation.id)
        if (generation.preview_path) await admin.storage.from(PRIVATE_BUCKET).remove([generation.preview_path])
      }
      return json({ success: true })
    }

    // remove: back to the default placeholder. Private reference photographs and
    // previews for this profile are deleted too; original artwork is never touched.
    await clearInterimImages(admin, profileId)
    const { error: modeError } = await admin.from('profiles').update({ interim_portrait_mode: 'placeholder' }).eq('id', profileId)
    if (modeError) throw modeError
    const { data: generations } = await admin.from('interim_portrait_generations')
      .select('id, reference_path, preview_path').eq('profile_id', profileId)
    if (generations?.length) {
      await admin.from('interim_portrait_generations').update({ status: 'discarded' })
        .eq('profile_id', profileId).neq('status', 'discarded')
      const paths = Array.from(new Set(generations.flatMap((row) => [row.reference_path, row.preview_path])
        .filter((path): path is string => Boolean(path))))
      if (paths.length) await admin.storage.from(PRIVATE_BUCKET).remove(paths)
    }
    return json({ mode: 'placeholder', interimImage: null })
  } catch (error) {
    console.error('interim-portrait failed', { action: body.action, profileId, error })
    return json({ error: 'Something went wrong. Please try again.' }, 500)
  }
})
