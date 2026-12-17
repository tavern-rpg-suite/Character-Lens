import { DEFAULT_TAG_TEMPLATE, TAG_STYLE_PRESETS, SOLO_TAGS, COUNT_TAGS } from './constants.js';
import { settings } from './state.js';
import { cleanTags } from './api.js';

export { cleanTags };

export function castTags(charTags, partnerTags) {
    const split = (text) => {
        let girls = 0, boys = 0, others = 0;
        const rest = [];
        for (const tag of String(text || '').split(',').map(t => t.trim()).filter(Boolean)) {
            if (SOLO_TAGS.test(tag)) continue;
            if (COUNT_TAGS.test(tag)) {
                const t = tag.toLowerCase();
                if (t === '1girl') girls++;
                else if (t === '1boy') boys++;
                else if (t === '1other') others++;
                continue;
            }
            rest.push(tag);
        }
        return { girls, boys, others, rest: rest.join(', ') };
    };
    const tally = ({ girls, boys, others }) => {
        const out = [];
        if (girls === 1) out.push('1girl'); else if (girls === 2) out.push('2girls'); else if (girls > 2) out.push('multiple girls');
        if (boys === 1) out.push('1boy'); else if (boys === 2) out.push('2boys'); else if (boys > 2) out.push('multiple boys');
        if (others === 1) out.push('1other'); else if (others > 1) out.push('multiple others');
        return out.join(', ');
    };
    const a = split(charTags), b = split(partnerTags);
    const total = { girls: a.girls + b.girls, boys: a.boys + b.boys, others: a.others + b.others };
    return {
        count: tally(total),          // the whole cast, e.g. "2boys" or "1girl, 1boy"
        countChar: tally(a),          // this character alone, e.g. "1boy"
        countPartner: tally(b),
        char: a.rest,
        partner: b.rest,
    };
}

export function castBlocks(cast) {
    const sameKind = cast.countChar && cast.countChar === cast.countPartner;
    return {
        char: [sameKind ? cast.count : '', cast.countChar, cast.char].filter(Boolean).join(', '),
        partner: [cast.countPartner, cast.partner].filter(Boolean).join(', '),
    };
}

export function parseTagWriter(text) {
    const raw = String(text ?? '');
    const grab = (label) => raw.match(new RegExp(`${label}\\s*:\\s*([^\\n]*)`, 'i'))?.[1] ?? '';
    const description = cleanTags(grab('DESCRIPTION'));
    const pose = cleanTags(grab('POSE'));
    // absent, or anything that is not a clear yes, means no — a partner added by
    // accident is far more disruptive than one left out
    const partner = /^\s*(yes|true|y)\b/i.test(grab('PARTNER'));
    if (!description && !pose) return { description: cleanTags(raw), pose: '', partner };
    return { description, pose, partner };
}

export function tagStyleText() {
    const s = settings();
    const edited = String(s.comfy.style || '').trim();
    if (edited) return edited;
    return TAG_STYLE_PRESETS[s.comfy.stylePreset]?.text ?? '';
}

export function buildTagPrompt({ style, char, description, pose, partner }) {
    const tpl = String(settings().comfy.template || DEFAULT_TAG_TEMPLATE);
    const hasSlot = tpl.includes('{partner}');
    const map = {
        style,
        char: hasSlot ? char : [char, partner].map(t => String(t || '').trim()).filter(Boolean).join(', '),
        partner: hasSlot ? partner : '',
        description,
        pose,
    };
    return tpl
        .replace(/\{(style|char|partner|description|pose)\}/g, (_, k) => String(map[k] ?? '').trim())
        .replace(/,[ \t]*(,[ \t]*)+/g, ', ')
        .split('\n')
        .map(line => line.replace(/^[\s,]+/, '').replace(/[\s,]+$/, ''))
        .filter(Boolean)
        .join(',\n');
}

export function referenceForRequest(prof, isComfy, sprite) {
    if (!sprite) return null;
    if (isComfy) return (prof?.identity === 'auto' || prof?.identity === 'reference') ? sprite : null;
    return prof?.mode !== 'text' ? sprite : null;
}
