import { extension_settings, getContext } from '../../../extensions.js';
import { saveSettingsDebounced, saveSettings as stSaveSettings } from '../../../../script.js';
import { selected_group, groups } from '../../../group-chats.js';
import {
    MODULE, defaults, BLANK_PROFILE, TAG_STYLE_PRESETS,
    DEFAULT_TAG_TEMPLATE, CG_PRESETS,
} from './constants.js';
import { translate } from './locales/i18n.js';

// Runtime mutable state container
export const rt = {
    selectedAvatar: null,
    draftedAvatar: null,
    running: false,
    comfyLoraCache: null,
    batchRunning: false,
    selectedCgAvatar: null,
    cgPinnedAvatar: null,
};

export const spriteCache = new Map();
export const cgRunning = new Set();
export const cgHealing = new Set();

export const hooks = {
    renderProfile: null,
    renderCG: null,
    setBusy: null,
    setCgAnalyzeBusy: null,
};

export function setHooks(next) {
    Object.assign(hooks, next);
}

export function t(key, vars) {
    return translate(settings().language, key, vars);
}

export function esc(str) {
    return String(str ?? '').replace(/[&<>"']/g, c => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
}

/* Extension settings are plain-text JSON saved on every change — a full-resolution
   phone photo in there is how a "small" settings.json becomes multiple megabytes
   per character. Downscaled and re-encoded client-side before it ever touches
   extension_settings; still plenty for a model to recognise a face and outfit. */
export function resizeImageFile(file, maxDim = 640, quality = 0.85) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error(t('err_read_file')));
        reader.onload = () => {
            const img = new Image();
            img.onerror = () => reject(new Error(t('err_not_image')));
            img.onload = () => {
                const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
                const w = Math.max(1, Math.round(img.width * scale));
                const h = Math.max(1, Math.round(img.height * scale));
                const canvas = document.createElement('canvas');
                canvas.width = w; canvas.height = h;
                canvas.getContext('2d').drawImage(img, 0, 0, w, h);
                resolve(canvas.toDataURL('image/jpeg', quality));
            };
            img.src = String(reader.result);
        };
        reader.readAsDataURL(file);
    });
}

export function flashSaved(sel) {
    const $el = $(sel);
    $el.addClass('on');
    setTimeout(() => $el.removeClass('on'), 1400);
}

export async function saveNow() {
    try {
        if (typeof stSaveSettings === 'function') { await stSaveSettings(); return; }
    } catch (e) { console.warn('[Character Lens] immediate save failed, falling back', e); }
    saveSettingsDebounced();
}

export function settings() {
    if (!extension_settings[MODULE]) extension_settings[MODULE] = structuredClone(defaults);
    const s = extension_settings[MODULE];
    for (const k of Object.keys(defaults)) {
        if (s[k] === undefined) s[k] = defaults[k];
    }
    // img is nested — an older save missing just one sub-field must not lose the rest
    if (!s.img || typeof s.img !== 'object') s.img = structuredClone(defaults.img);
    for (const k of Object.keys(defaults.img)) {
        if (s.img[k] === undefined) s.img[k] = defaults.img[k];
    }
    if (!s.cgProfiles || typeof s.cgProfiles !== 'object') s.cgProfiles = {};
    if (!s.cgPresetOverrides || typeof s.cgPresetOverrides !== 'object') s.cgPresetOverrides = {};
    // comfy is nested for the same reason img is — repair it the same way
    if (!s.comfy || typeof s.comfy !== 'object') s.comfy = structuredClone(defaults.comfy);
    for (const k of Object.keys(defaults.comfy)) {
        if (s.comfy[k] === undefined) s.comfy[k] = defaults.comfy[k];
    }
    // лечим уже сохранённые NaN/мусор из числовых полей
    const num = (v, def, lo, hi) => Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : def;
    s.maxTokens = num(s.maxTokens, defaults.maxTokens, 200, 4000);
    s.detail = num(s.detail, defaults.detail, 80, 600);
    s.depth = num(s.depth, defaults.depth, 0, 99);
    s.position = num(s.position, defaults.position, 0, 2);
    s.role = num(s.role, defaults.role, 0, 2);
    s.comfy.timeout = num(s.comfy.timeout, defaults.comfy.timeout, 30, 1200);
    // a preset id that no longer exists would silently yield an empty style block
    if (!TAG_STYLE_PRESETS[s.comfy.stylePreset]) s.comfy.stylePreset = defaults.comfy.stylePreset;
    if (typeof s.comfy.template !== 'string' || !s.comfy.template.trim()) s.comfy.template = DEFAULT_TAG_TEMPLATE;
    if (typeof s.comfy.style !== 'string') s.comfy.style = '';

    /* Migration: a single saved workflow becomes the first entry of the list. Done
       here rather than at load so it also repairs a half-written save. The old field
       is emptied afterwards so this cannot run twice and duplicate the entry. */
    if (!Array.isArray(s.comfy.workflows)) s.comfy.workflows = [];
    s.comfy.workflows = s.comfy.workflows.filter(w => w && typeof w === 'object' && typeof w.id === 'string');
    for (const w of s.comfy.workflows) {
        w.name = typeof w.name === 'string' && w.name.trim() ? w.name : 'Untitled';
        w.text = typeof w.text === 'string' ? w.text : '';
    }
    if (typeof s.comfy.workflow === 'string' && s.comfy.workflow.trim()) {
        s.comfy.workflows.unshift({ id: newWorkflowId(), name: 'Default', text: s.comfy.workflow });
        s.comfy.workflow = '';
    }
    if (!s.comfy.workflows.some(w => w.id === s.comfy.activeWorkflow)) {
        s.comfy.activeWorkflow = s.comfy.workflows[0]?.id ?? '';
    }
    return s;
}

export function cardStamp(text) {
    let h = 2166136261;
    const t = String(text || '');
    for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36) + ':' + t.length;
}

export function isStale(prof, card) {
    if (!prof || !card) return false;
    if (!prof.stamp) return false;          // written before stamps existed: unknown, not stale
    return prof.stamp !== cardStamp(card.text);
}

export function cardOf(avatar) {
    try { return avatar ? buildCard(avatar) : null; } catch (e) { return null; }
}

export function charByAvatar(avatar) {
    return getContext().characters?.find(c => c.avatar === avatar) ?? null;
}

export function groupId() {
    return selected_group ?? getContext().groupId ?? null;
}

export function groupMembers() {
    const id = groupId();
    if (!id) return [];
    const src = groups ?? getContext().groups ?? [];
    const g = src.find(x => x.id === id);
    return (g?.members ?? []).map(charByAvatar).filter(Boolean);
}

export function buildCard(avatar) {
    const ch = avatar ? charByAvatar(avatar) : getContext().characters?.[getContext().characterId];
    if (!ch) return null;

    const parts = [];
    const add = (label, v) => { if (v && String(v).trim()) parts.push(`${label}:\n${String(v).trim()}`); };
    add('Name', ch.name);
    add('Description', ch.description);
    add('Personality', ch.personality);
    add('Scenario', ch.scenario);
    add('First message', ch.first_mes);
    add('Example dialogue', ch.mes_example);
    const cc = ch.data?.extensions?.depth_prompt?.prompt;
    add('Author note', cc);
    return { avatar: ch.avatar, name: ch.name, text: parts.join('\n\n') };
}

export function usable(av) {
    if (!av) return null;
    try { return charByAvatar(av) ? av : null; } catch (e) { return null; }
}

export function panelAvatar() {
    const ctx = getContext();
    if (groupId()) {
        const members = groupMembers();
        if (!members.length) return null;
        if (rt.selectedAvatar && members.some(m => m.avatar === rt.selectedAvatar)) return rt.selectedAvatar;
        return members[0].avatar;
    }
    const chars = ctx.characters || [];

    // 1. the index SillyTavern reports, string or number
    const id = ctx.characterId;
    if (id !== undefined && id !== null && id !== '') {
        const byId = chars[Number(id)] ?? chars[id];
        if (usable(byId?.avatar)) return byId.avatar;
    }
    // 2. the same index under its older name
    try {
        const chid = window.this_chid;
        if (chid !== undefined && chid !== null && chid !== '') {
            const byChid = chars[Number(chid)] ?? chars[chid];
            if (usable(byChid?.avatar)) return byChid.avatar;
        }
    } catch (e) { }
    // 3. by the name the chat is addressed to
    if (ctx.name2) {
        const byName = chars.find(c => c && c.name === ctx.name2);
        if (usable(byName?.avatar)) return byName.avatar;
    }
    // 4. by whoever spoke last
    const chat = ctx.chat || [];
    for (let i = chat.length - 1; i >= 0; i--) {
        const m = chat[i];
        if (m && !m.is_user && !m.is_system && m.name) {
            const byMsg = chars.find(c => c && c.name === m.name);
            if (usable(byMsg?.avatar)) return byMsg.avatar;
        }
    }
    return null;
}

export function getProfile(avatar = panelAvatar()) {
    if (!avatar) return null;
    return settings().profiles[avatar] ?? null;
}

export function activeText(avatar) {
    const p = settings().profiles[avatar];
    return (p && !p.off && p.text?.trim()) ? p.text.trim() : null;
}

export function cgProfile(avatar) {
    const s = settings();
    if (!avatar) return structuredClone(BLANK_PROFILE);
    if (!s.cgProfiles[avatar]) s.cgProfiles[avatar] = structuredClone(BLANK_PROFILE);
    const p = s.cgProfiles[avatar];
    // a profile saved before these fields existed must not lose the ones it does have
    for (const k of Object.keys(BLANK_PROFILE)) if (p[k] === undefined) p[k] = BLANK_PROFILE[k];
    const n = Number(p.loraStrength);
    p.loraStrength = Number.isFinite(n) ? Math.max(-2, Math.min(3, n)) : 1;
    const w = Number(p.ipWeight);
    p.ipWeight = Number.isFinite(w) ? Math.max(0, Math.min(2, w)) : 0.65;
    if (!['auto', 'lora', 'reference', 'tags'].includes(p.identity)) p.identity = 'auto';
    return p;
}

export function newWorkflowId() {
    return 'wf_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

export function workflowList() { return settings().comfy.workflows; }

export function workflowById(id) {
    return workflowList().find(w => w.id === id) ?? null;
}

export function workflowForProfile(prof) {
    return workflowById(prof?.workflowId) ?? workflowList()[0] ?? null;
}

export function activeWorkflow() {
    return workflowById(settings().comfy.activeWorkflow) ?? workflowList()[0] ?? null;
}

export function createWorkflow(name, text = '') {
    const wf = { id: newWorkflowId(), name: String(name || 'Untitled').trim() || 'Untitled', text: String(text || '') };
    workflowList().push(wf);
    settings().comfy.activeWorkflow = wf.id;
    return wf;
}

export function deleteWorkflow(id) {
    const s = settings();
    const i = s.comfy.workflows.findIndex(w => w.id === id);
    if (i < 0) return 0;
    s.comfy.workflows.splice(i, 1);
    let orphans = 0;
    for (const prof of Object.values(s.cgProfiles)) {
        if (prof?.workflowId === id) { prof.workflowId = ''; orphans++; }
    }
    if (s.comfy.activeWorkflow === id) s.comfy.activeWorkflow = s.comfy.workflows[0]?.id ?? '';
    return orphans;
}

export function avatarForMessage(mesId) {
    const ctx = getContext();
    const msg = ctx.chat?.[mesId];
    if (!msg || msg.is_user || msg.is_system) return null;
    const chars = ctx.characters || [];
    const byName = chars.find(c => c && c.name === msg.name);
    return byName?.avatar ?? null;
}

export function contextAround(mesId, span = 2) {
    const ctx = getContext();
    const chat = ctx.chat || [];
    const from = Math.max(0, mesId - span);
    return chat.slice(from, mesId + 1)
        .map(m => `${m.is_user ? (ctx.name1 || 'User') : (m.name || '')}: ${String(m.mes || '').replace(/<[^>]+>/g, '').slice(0, 500)}`)
        .join('\n');
}

export function lastSpeakerAvatar() {
    const ctx = getContext();
    const chat = ctx.chat;
    if (!Array.isArray(chat)) return null;
    for (let i = chat.length - 1; i >= 0; i--) {
        const msg = chat[i];
        if (!msg || msg.is_user || msg.is_system) continue;
        const found = avatarForMessage(i);
        if (found) return found;
    }
    return null;
}

export function cgSelectedAvatar() {
    const ctx = getContext();
    const chars = (ctx.characters || []).filter(c => c && c.avatar);
    if (!chars.length) return null;
    const known = (a) => a && chars.some(c => c.avatar === a);
    if (known(rt.cgPinnedAvatar)) return rt.cgPinnedAvatar;
    // follow the chat
    const speaker = lastSpeakerAvatar();
    if (known(speaker)) return speaker;
    if (known(rt.selectedCgAvatar)) return rt.selectedCgAvatar;
    // default to whoever the main panel is already showing, if that is resolvable
    const fallback = panelAvatar();
    return known(fallback) ? fallback : chars[0].avatar;
}

export function cgPresetText(id) {
    const s = settings();
    const override = s.cgPresetOverrides?.[id];
    if (typeof override === 'string' && override.trim()) return override;
    return CG_PRESETS[id]?.text || '';
}

export function cgPresetDefaultText(id) { return CG_PRESETS[id]?.text || ''; }
