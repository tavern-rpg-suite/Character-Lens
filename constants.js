import { extension_prompt_types, extension_prompt_roles } from '../../../../script.js';

export const MODULE = 'character_lens';

export const KEY_SOURCES = ['tavern_rpg_engine', 'rpg_status_bar', 'tavern_bonds_engine', 'rpg_phone', 'rpg_diary', 'rpg_map_engine', 'rpg_map', 'rpg_dungeons', 'rpg_codex', 'tavern_doors'];

export const SRC_LABEL = {
    en: {
        tavern_rpg_engine: 'Tavern RPG Engine', rpg_status_bar: 'RPG Status Bar',
        tavern_bonds_engine: 'RPG Status Bar + Bonds', rpg_phone: 'RPG Phone',
        rpg_diary: 'RPG Diary', rpg_map_engine: 'RPG Map', rpg_map: 'RPG Map',
        rpg_dungeons: 'RPG Dungeons', rpg_codex: 'RPG Codex', tavern_doors: 'Tavern Doors',
    },
    ru: {
        tavern_rpg_engine: 'Tavern RPG Engine', rpg_status_bar: 'Статус-бар',
        tavern_bonds_engine: 'Отношения', rpg_phone: 'Телефон',
        rpg_diary: 'Дневник', rpg_map_engine: 'Карта', rpg_map: 'Карта',
        rpg_dungeons: 'Кроличья нора', rpg_codex: 'Книга', tavern_doors: 'Двери',
    },
};

export const PROMPT_KEY = 'CHARACTER_LENS';
export const CG_KEY = 'character_lens_cg';
export const PERSONA_KEY = '__persona__';

/* ── Tag mode, for local anime checkpoints only ──────────────
   Illustrious/Pony/SDXL anime models were trained on danbooru tags and handle prose
   badly, which is why a beautifully written sentence comes out as mush. Worse, in
   these models a character's *identity* does not travel in a description at all —
   "pink twin tails, blue eyes" gives you a girl with pink twin tails, not her. That
   comes from a character LoRA plus its trigger tag, both of which the person supplies
   per character. So the prompt is assembled from four blocks, and only two of them
   are written by the language model:

     {style}       — fixed, from the preset below
     {char}        — fixed, the character's identity tags and LoRA trigger
     {description} — written per scene: expression, blush, tears
     {pose}        — written per scene: body, hands, framing, setting

   The shape is borrowed from the ExpressionEngine node, which solves the same problem
   for sprites. Cloud models keep the old prose pipeline untouched. */
export const DEFAULT_TAG_TEMPLATE = '{style},\n{char},\n{description},\n{pose}';

export const TAG_STYLE_PRESETS = {
    illustrious: {
        label: 'Illustrious / anime CG',
        text: 'masterpiece, best quality, newest, absurdres, highres, very awa, anime coloring, detailed background, cinematic lighting, depth of field, soft light, visual novel cg',
    },
    watercolor: {
        label: 'Watercolour, painterly',
        // the background tags from a sprite workflow are deliberately left out here —
        // a scene CG needs a room to happen in, not a flat backdrop
        text: 'masterpiece, best quality, newest, absurdres, highres, very awa, wc_painting, watercolor, traditional media, watercolor \\(medium\\), soft edges, transparent layers, loose brushwork, pastel colors, hand drawn, illustration, painterly, detailed background',
    },
    shoujo: {
        label: 'Soft shoujo, pastel',
        text: 'masterpiece, best quality, absurdres, highres, pastel colors, soft lighting, shoujo manga style, delicate lineart, sparkles, warm colors, gentle shading, detailed background',
    },
    dramatic: {
        label: 'Dramatic, high contrast',
        text: 'masterpiece, best quality, absurdres, highres, dramatic lighting, high contrast, rim lighting, cinematic, chiaroscuro, rich saturated colors, detailed background',
    },
    none: { label: 'No style block', text: '' },
};

/* Quality and anatomy guards, plus the usual watermark/text junk. The sprite-only
   entries from a background-removal workflow (simple background, scenery, interior,
   table, leaning on object, pale skin) are NOT here on purpose: in a scene CG they
   would fight the setting the scene is supposed to have. */
export const RECOMMENDED_NEGATIVE = 'photorealistic, (realistic:1), 3d, cleavage, cleavage cutout, (particles, adversarial_noise:1.2), multiple views, multiple angle, split view, grid view, two shot, outside border, picture frame, framed, border, letterboxed, pillarboxed, 2koma, cartoon, graphic, text, crayon, graphite, abstract, glitch, deformed, mutated, ugly, disfigured, long body, lowres, bad anatomy, bad hands, missing fingers, extra fingers, extra digits, fewer digits, cropped, very displeasing, (worst quality, bad quality:1.2), sketch, jpeg artifacts, signature, watermark, username, (censored, bar_censor, mosaic_censor:1.2), conjoined, bad ai-generated';

export const defaults = {
    enabled: true,
    language: 'en',
    baseUrl: '',
    apiKey: '',
    model: '',
    temperature: 0.6,
    detail: 260,
    maxTokens: 900,
    position: extension_prompt_types.IN_CHAT,
    depth: 3,
    role: extension_prompt_roles.SYSTEM,
    template: '',
    groupMode: 'speaker',   // speaker | all
    profiles: {},           // avatar -> { text, date, name, off }

    // ── Scene Art (CG) ──────────────────────────────────────────
    // A separate, multimodal-capable API — the text analyzer above is not expected
    // to draw. Left empty, it borrows the analyzer's own url/key so one key can cover
    // both if the same provider (e.g. OpenRouter) serves both jobs.
    img: { apiUrl: '', apiKey: '', model: '', mode: 'auto' },   // mode: auto | images | chat | comfy
    cgPromptModel: '',      // small/cheap model that turns context into an image prompt; empty = reuse the analyzer model
    cgStyle: '',            // optional extra style line, on top of the preset below
    cgPreset: 'otome',      // which CG_PRESETS entry shapes the prompt-writer's instructions
    cgPresetOverrides: {},  // preset id -> edited text; unedited presets fall back to the built-in default
    cgProfiles: {},         // avatar -> { sprite: dataURL|null, desc: string, mode: 'both'|'sprite'|'text' }

    /* A local ComfyUI is not an OpenAI-shaped endpoint and cannot be described by the
       fields above: no key, no model name, and the whole graph travels with every
       request. It gets its own corner rather than overloading img.* with meanings
       that only apply to one of the three modes.

       template/stylePreset/style belong here too, and only here: booru tags are what
       Illustrious-style checkpoints were trained on, while the cloud models above read
       prose. Nothing in this block ever touches a cloud request. */
    comfy: {
        workflow: '', negative: '', timeout: 240,
        template: DEFAULT_TAG_TEMPLATE,
        stylePreset: 'illustrious',
        style: '',          // edited style block; empty means "use the preset as-is"
        /* One graph cannot serve everybody: a character with a LoRA needs a LoraLoader,
           an original character with only a reference picture needs an IPAdapter, and
           an empty lora_name is a validation error rather than a "skip this node" —
           the API format has no way to bypass a node without breaking its links. So
           workflows are a named list and each character points at one. */
        workflows: [],      // [{ id, name, text }]
        activeWorkflow: '', // which one the settings panel is currently editing
    },

    /* The other half of a two-person scene. Stored as an ordinary character profile
       under a reserved key, so references, tags and the vision tagger all work for it
       without a second copy of that machinery. */
    partnerMode: 'auto',    // auto (the prompt writer decides) | always | never
};

export const BLANK_PROFILE = {
    sprite: null,        // legacy: only used when IndexedDB is unavailable
    spriteKey: '',       // where the reference actually lives
    desc: '', mode: 'both', tags: '', lora: '', loraStrength: 1,
    workflowId: '',      // '' means "whichever workflow is first in the list"
    identity: 'auto',    // auto | lora | reference | tags
    ipWeight: 0.65,      // IPAdapter weight; 1.0 drags the reference's pose in too
};

/* %prompt_a% / %prompt_b% / %prompt_scene% exist for regional workflows. A flat tag
   list cannot say whose hair is whose — the model reads "blonde hair, brown hair" as
   one pile and gives both people a bit of each. Splitting the two people into separate
   conditioning branches is the only thing that actually assigns ownership. */
export const COMFY_TOKENS = ['%prompt%', '%prompt_a%', '%prompt_b%', '%prompt_scene%', '%negative%', '%seed%', '%image%', '%lora%', '%lora_strength%', '%ipadapter_weight%'];

/* ── Style presets ──────────────────────────────────────────
   Each preset is baked into the PROMPT-WRITER's own instructions, not just
   tacked onto the end of the output — it shapes which pose, expression and
   lighting the writer reaches for, not just which words it decorates them with.
   Kept tasteful throughout: attractive, expressive, romantic — never explicit. */
export const CG_PRESETS = {
    otome: {
        label: 'Otome / Bishounen Romance',
        text: `Genre: otome-game romance CG, aimed at a female player courted by an attractive man.
Character rendering: elegant, refined bishounen features — sharp but soft jawline, long lashes, detailed expressive eyes with a bright catchlight. Hair rendered with individual flowing strands and soft highlights.
Mood and expression: the face carries the emotional weight of the scene — a tender half-smile, a searching gaze, a faint blush at the cheeks when the moment calls for it. Never a blank or neutral expression.
Lighting: warm and soft — golden hour, candlelight, or moonlight through a window. Gentle rim light along hair and shoulder to separate the character from the background.
Framing: an intimate medium close-up, chest-up or waist-up, the character often leaning toward the viewer or reaching a hand into frame. Background softly blurred (bokeh) so the face stays the clear focus.
Rendering: clean anime/manga line art, soft cel-shading with delicate gradients, glossy eye highlights, the overall polish of a commercial otome visual-novel CG.`,
    },
    eroge: {
        label: 'Eroge / Intimate Romance (tasteful, non-explicit)',
        text: `Genre: eroge-style romance CG aimed at a male player, drawn by an attractive woman's presence in the scene — intimate and charged, but tasteful, never explicit or nude.
Character rendering: soft, alluring anime features — large expressive eyes with detailed light reflections, delicate skin shading, hair with glossy highlights.
Mood and expression: charged with romantic tension — a shy glance, a knowing smile, parted lips mid-sentence, a blush. The expression should make the emotional stakes of the moment unmistakable.
Lighting: moody and intimate — dim room light, warm lamplight, or moonlight, with soft shadow gradients across the face. Rim lighting to add a sensual, glowing edge.
Framing: close, intimate — the character near the implied viewer, an inviting or vulnerable pose, but always fully clothed and tasteful. Background dark or softly blurred to hold focus on the character.
Rendering: polished anime CG illustration quality, soft shading, glossy highlights on eyes and lips, comparable to a mainstream commercial visual-novel CG.`,
    },
    shoujo: {
        label: 'Shoujo Soft & Sweet',
        text: `Genre: shoujo-manga-style romance CG — light, sweet, sparkling.
Character rendering: large sparkling eyes with multiple tiny highlight dots, soft rounded facial features, hair with a gentle shine.
Mood and expression: bright and heartfelt — a wide happy smile, wide-eyed surprise, or a soft blush and downcast eyes. Emotion is worn openly on the face.
Lighting: bright and airy, pastel-toned, with floating light particles or soft flower petals drifting through the frame when the scene calls for it.
Framing: a warm medium shot, open and inviting, often with a slight upward or dynamic tilt to the pose.
Rendering: clean, bright cel-shaded anime art, pastel palette, glossy eye highlights, the polish of a shoujo-manga colour illustration.`,
    },
    dark: {
        label: 'Dark Romance / Gothic',
        text: `Genre: dark-fantasy or gothic romance CG — brooding, dramatic, intense.
Character rendering: striking, sharp features with intense, heavy-lidded eyes; dramatic hair rendering with deep shadow and sharp highlights.
Mood and expression: intense and charged — a smouldering gaze, a dangerous half-smile, or quiet vulnerability behind a guarded expression. Never flat or emotionless.
Lighting: high-contrast and moody — deep shadow, a single dramatic light source (candle, moonlight, firelight), rich saturated colour in the shadows (deep red, violet, blue).
Framing: close and imposing, often looking down at or intensely toward the viewer, dramatic negative space in the background.
Rendering: painterly anime illustration with strong contrast, glossy highlights, the polish of a dark-fantasy visual-novel CG.`,
    },
    none: { label: 'No preset (style field only)', text: '' },
};

export const SOLO_TAGS = /^(solo|solo focus)$/i;
export const COUNT_TAGS = /^(1girl|1boy|1other|2girls|2boys|multiple girls|multiple boys)$/i;

export const PHOTO_TILTS = [-3.1, -2.4, -1.7, -1.2, 1.2, 1.7, 2.4, 3.1];
