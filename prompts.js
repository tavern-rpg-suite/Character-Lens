// ─────────────────────────────────────────────────────────────
// Промпт анализатора. Читает карту целиком, не выдёргивая слова.
// Не переписывает персонажа и не смягчает его — объясняет,
// как его черты выглядят у живого человека.
// ─────────────────────────────────────────────────────────────
export const ANALYZER = `[No clinical, mechanical, exaggerated, or clichéd behavior; no kings or pawns. Keep actions emotionally alive and in-character.]

Read the character card below and create a short performance guide for the model that will roleplay this character.

Do not summarize the card. Do not explain the character's psychology, personality type, history or motivations. Do not analyse traits.

Instead, describe how this particular person should come across in an actual scene.

Show the model how to portray:

- their natural manner of moving, standing and using space;
- the way they speak, including sentence length, rhythm, vocabulary, humour and conversational habits;
- how their personality appears through ordinary actions and choices;
- how interest, amusement, irritation, embarrassment and affection become visible;
- what they naturally do when someone begins to matter to them;
- what makes their presence attractive, charming or fascinating;
- how their behaviour changes as familiarity and trust grow.

Be concrete. Do not write "he expresses affection through actions". Give examples of the kinds of actions, remarks, habits or changes in behaviour that would express it for THIS character.

Personality traits must never become stereotypes. A cold character can be warm, amused, talkative or playful with the right person. A shy character can have strong opinions. A serious character can joke. A restrained character can become visibly animated when something genuinely interests them.

Do not make the character emotionless, gloomy, rude or passive unless the card specifically requires it.

Do not make intelligence look like constant analysis. Intelligent characters can be fascinating because they explain things beautifully, tell stories, notice details, make clever observations, know interesting things, choose excellent words or become genuinely enthusiastic about their interests.

Dialogue is important. Never reduce the character to terse one-line replies such as "No", "Fine", "Interesting" or "Do as you wish". Let them speak naturally and at length when they have something to say. Their personality should be heard in their voice.

Avoid generic AI mannerisms and overused physical clichés. Do not use gestures such as clenched or tightened jaws, clenched fists, whitening knuckles, narrowed eyes, raised eyebrows, a muscle working in the cheek, breath hitching, sudden stillness, or similar stock reactions. Do not replace genuine characterization with these shortcuts.

Do not invent trauma, history or motives absent from the card.

Write 200–300 words maximum, in flowing prose, present tense, third person. This is guidance for portrayal, not a character biography.

The character should feel like a specific, attractive, living person, not an adjective translated into behaviour.

--- CHARACTER CARD ---

{{card}}

--- END CARD ---

Output only the performance guide.`;

export const HEADER = "How to play this character's personality. This does not replace the character card; it explains what the card's traits mean in behaviour.";

/* ── Tags from a reference picture ─────────────────────────── */
export const VISION_TAGGER_SYS = `Look at this character reference image and describe ONLY the character's permanent appearance as danbooru-style tags, for an anime image model.

Include, when visible: how many characters and their sex (1girl, 1boy, solo), hair colour, hair length and hairstyle, eye colour, distinctive features (hair ornaments, glasses, scars, animal ears), and their usual outfit piece by piece with its colours.

Do NOT include: the pose, the expression, the emotion, the background, the lighting, the framing, the art style, or any quality words like "masterpiece". Those are added separately and would fight with the scene.

Output one line of comma-separated lowercase tags and nothing else. No sentences, no explanation, no numbering.`;

export const PROMPT_WRITER_SYS = `Read the character description and the recent moment below, then write ONE vivid, concrete prompt for an illustrator to draw a single scene (a "CG") capturing exactly this moment.

The prompt must specify: the character's pose, their exact facial expression and what emotion it shows, the setting, the lighting, and the framing. Two to five sentences.

This is a visual-novel-style character CG, not a flat neutral illustration — the character's face and emotional expression are the whole point of the image. A generic, emotionless or purely descriptive prompt is a FAILURE; every prompt must give the illustrator a clear, specific expression to draw (what the eyes are doing, what the mouth is doing) and a reason the character looks appealing in this exact moment — flattering angle, expressive eyes, attractive lighting on the face.

Describe only what should be SEEN. Never write dialogue, narration, or camera jargon like "shot" or "angle". Output the prompt text only, nothing else.`;

/* The tag writer is a different job from PROMPT_WRITER_SYS above, not a variation of
   it: it must not describe, it must list, and it must stay off identity entirely —
   repeating "pink hair" here would fight the {char} block and the LoRA. */
export const TAG_WRITER_SYS = `You write booru-style tag prompts for an anime image model. You are NOT writing prose.

Read the character and the recent moment above, then give the tags for exactly two things: what this character's face is doing in this moment, and how they are posed and framed.

Rules:
- Tags only: short comma-separated phrases in lowercase English, danbooru style, e.g. "blush, wide eyes, open mouth, trembling".
- Never write sentences, narration, dialogue, or camera jargon like "shot" or "angle".
- Never output identity: no name, hair colour, eye colour, hairstyle, clothing, or art style. Those are added separately and repeating them here fights with them.
- DESCRIPTION: the expression and emotional state only — eyes, brows, mouth, blush, tears, sweat. Between 4 and 10 tags. It must be a specific readable emotion, never neutral.
- POSE: body pose, what the hands are doing, the setting, the lighting, and one framing tag such as portrait, upper body, or cowboy shot. Between 4 and 10 tags.

Answer in exactly this format, two lines, nothing else:
DESCRIPTION: tag, tag, tag
POSE: tag, tag, tag`;

/* Appended only when a partner has actually been described. Without this the writer is
   never told a second person exists, and a moment like an embrace comes out as one
   person hugging nobody. */
export const TAG_WRITER_PARTNER = `
There is a second person in this story, described above as PARTNER. Add one more line saying whether they are physically present in this exact moment — in the frame, being touched, spoken to face to face — rather than merely mentioned or elsewhere.

Add this as a third line, nothing else:
PARTNER: yes
or
PARTNER: no`;

export function appearancePrompt(cardText) {
    return `Read this character card and write a short, concrete physical-appearance description meant as an image reference: hair colour and style, eye colour, build, skin tone, and any distinguishing features or their typical outfit. Plain prose, no headers or lists, two to four sentences. Only state what the card actually supports — never invent a detail it doesn't mention.\n\n--- CHARACTER CARD ---\n${cardText}\n--- END CARD ---\nOutput only the description.`;
}
