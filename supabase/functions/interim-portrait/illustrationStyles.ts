export type IllustrationStyle = "watercolor" | "charcoal";

const WATERCOLOR_PROMPT = [
  'Repaint the person in the reference photograph as a hand-painted watercolor portrait illustration with only lightly suggested facial features. The result must read clearly as a painting on paper, never as a photograph or a filtered photo.',
  'Style: traditional watercolor on cold-pressed paper with visible paper grain, confident loose brushstrokes, layered translucent washes, soft bleeding edges, pigment pooling and a few dry-brush marks. Simplify hair, clothing and accessories into a small number of painted shapes with tonal variation instead of photographic detail; no photographic texture, lens blur, noise or realistic fabric detail.',
  'Palette: calm, slightly muted colors taken from the reference, on a plain warm ivory paper background with no scenery, text, border or signature. Let the washes fade softly into the paper at the shoulders and lower edge.',
  'The face is a smooth painted wash in the person\'s skin tone with gentle shading. Suggest the eyes, nose and lips only loosely, with a few soft, minimal brush marks in a slightly deeper tone of the skin color, placed where they are in the reference and following its expression: understated and impressionistic, never detailed, outlined or realistic. No eyelashes, irises, teeth, wrinkles or fine detail.',
  'Keep the person recognizable through everything else: the same hairstyle and hair color, skin tone, glasses if they wear them (painted as simple outlines), clothing colors and shapes, pose and general silhouette.',
  'Head-and-shoulders composition, centered, in a vertical 4:5 frame, with ivory space around the figure.',
].join(' ')


const CHARCOAL_PROMPT = [
  "Reinterpret the reference photograph as a hand-drawn charcoal portrait on plain warm ivory paper, never cardboard, a photograph or a filtered photo.",
  "Use monochrome charcoal tones, expressive loose strokes, visible paper grain, soft smudged shading, broken contours and restrained cross-hatching. Simplify hair, clothing and accessories into broad tonal shapes; no photographic textures or fine realistic detail.",
  "Suggest eyes, nose and lips with only a few soft minimal charcoal marks following the reference expression. No detailed irises, eyelashes, teeth, wrinkles or sharply outlined features.",
  "Preserve the hairstyle, glasses if present, clothing shapes, pose and silhouette. Head-and-shoulders composition, centered in a vertical 4:5 frame, with ivory space around the figure and softly fading shoulders.",
  "No scenery, text, border or signature. This must look like a digital interim illustration, not completed student artwork.",
].join(" ");

// Only these server-owned styles are accepted; watercolor remains the default.
export const getIllustrationPrompt = (style: IllustrationStyle = "watercolor") =>
  style === "charcoal" ? CHARCOAL_PROMPT : WATERCOLOR_PROMPT;
