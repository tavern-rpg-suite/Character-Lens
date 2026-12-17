import { extension_settings } from '../../../extensions.js';
import { MODULE, KEY_SOURCES, DEFAULT_TAG_TEMPLATE, TAG_STYLE_PRESETS, SOLO_TAGS, COUNT_TAGS } from './constants.js';
import { VISION_TAGGER_SYS } from './prompts.js';
import { settings, t } from './state.js';

export function cleanTags(text) {
    const seen = new Set();
    return String(text ?? '')
        .replace(/[\r\n]+/g, ',')
        .split(',')
        .map(t => t.trim().replace(/^[-*•]\s*/, ''))
        .filter(t => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()))
        .join(', ');
}

export function isLocalEndpoint(url) {
    const u = String(url || '').toLowerCase();
    if (!u) return false;
    return /(^|\/\/)(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|host\.docker\.internal)([:/]|$)/.test(u)
        || /:(5001|5000|8080|8000|1234|11434|5002)(\/|$)/.test(u)
        || /192\.168\.|10\.\d+\.|172\.(1[6-9]|2\d|3[01])\./.test(u);
}

export function borrowedRaw() {
    for (const src of KEY_SOURCES) {
        if (src === MODULE) continue;
        try {
            const x = extension_settings[src];
            if (x && x.apiKey && x.model) return { url: x.baseUrl, key: x.apiKey, model: x.model, from: src };
        } catch (e) { /* сосед со сломанными настройками не должен ломать нас */ }
    }
    return { url: '', key: '', model: '', from: null };
}

export function normalizeBase(url) {
    let u = String(url || '').trim().replace(/\s+/g, '');
    if (!u) return u;
    u = u.replace(/\/+$/, '');
    u = u.replace(/\/(chat\/completions|completions|embeddings)$/i, '');
    if (!/\/v\d+($|\/)/i.test(u)) u += '/v1';
    return u;
}

export function apiConf() {
    const s = settings();
    const own = String(s.baseUrl || '').trim();
    const ownKey = String(s.apiKey || '').trim();
    const ownModel = String(s.model || '').trim();
    if (own) {
        const local = isLocalEndpoint(own);
        const b = (ownKey && ownModel) ? { key: '', model: '', from: null } : borrowedRaw();
        return {
            url: own,
            key: ownKey || (local ? 'local' : b.key),
            model: ownModel || (local ? '' : b.model),
            from: ownKey ? null : (local ? null : b.from),
        };
    }
    if (ownKey && ownModel) return { url: '', key: ownKey, model: ownModel, from: null };
    const b = borrowedRaw();
    return b.key ? b : { url: '', key: ownKey, model: ownModel, from: null };
}

export function apiKeyVal() { return apiConf().key || ''; }
export function apiUrl() { return normalizeBase(apiConf().url) || 'https://openrouter.ai/api/v1'; }
export function apiModel() { return apiConf().model || ''; }
export function borrowedFrom() { return apiConf().from; }

export async function callAnalyzer(prompt) {
    const s = settings();
    const url = apiUrl().replace(/\/$/, '') + '/chat/completions';
    const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${apiKeyVal().trim()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
            model: apiModel(),
            messages: [{ role: 'user', content: prompt }],
            temperature: Number(s.temperature) || 0.6,
            max_tokens: Number(s.maxTokens) || 900,
        }),
    });
    if (!resp.ok) {
        let detail = '';
        try { detail = (await resp.json())?.error?.message || ''; } catch (e) {}
        throw new Error(`HTTP ${resp.status} ${detail}`.trim());
    }
    const data = await resp.json();
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== 'string') throw new Error(t('err_unexpected_api'));
    return content.trim();
}

export async function callVisionTagger(dataUrl) {
    const s = settings();
    const model = s.cgPromptModel?.trim() || apiModel();
    if (!apiKeyVal()) throw new Error(t('err_no_key_vision'));
    if (!model) throw new Error(t('err_no_model_vision'));
    const url = apiUrl().replace(/\/$/, '') + '/chat/completions';
    const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${apiKeyVal().trim()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
            model,
            messages: [{
                role: 'user',
                content: [
                    { type: 'text', text: VISION_TAGGER_SYS },
                    { type: 'image_url', image_url: { url: dataUrl } },
                ],
            }],
            temperature: 0.2,   // this is transcription, not invention
            max_tokens: 300,
        }),
    });
    if (!resp.ok) {
        let detail = '';
        try { detail = (await resp.json())?.error?.message || ''; } catch (e) { }
        throw new Error(`HTTP ${resp.status} ${detail}`.trim() + (resp.status === 400 ? t('err_vision_400_hint') : ''));
    }
    const data = await resp.json();
    const content = data?.choices?.[0]?.message?.content;
    const text = typeof content === 'string' ? content : content?.map?.(c => c?.text ?? '').join(' ');
    if (!text || !text.trim()) throw new Error(t('err_vision_empty'));
    // models like to prefix "Tags:" or wrap the line in backticks
    return cleanTags(String(text).replace(/```/g, '').replace(/^\s*tags\s*:/i, ''));
}

export async function callPromptWriter(prompt) {
    const s = settings();
    const model = s.cgPromptModel?.trim() || apiModel();
    if (!apiKeyVal()) throw new Error(t('err_no_key_pw'));
    if (!model) throw new Error(t('err_no_model_pw'));
    const url = apiUrl().replace(/\/$/, '') + '/chat/completions';
    const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${apiKeyVal().trim()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
            model,
            messages: [{ role: 'user', content: prompt }],
            temperature: 0.85,
            max_tokens: 350,
        }),
    });
    if (!resp.ok) {
        let detail = '';
        try { detail = (await resp.json())?.error?.message || ''; } catch (e) { }
        throw new Error(`HTTP ${resp.status} ${detail}`.trim());
    }
    const data = await resp.json();
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) throw new Error(t('err_empty_pw'));
    return content.trim();
}

export function hubImg() {
    try {
        const h = extension_settings.tavern_rpg_engine && extension_settings.tavern_rpg_engine.images;
        const use = h && h.use && h.use.character_lens;
        const c = h && h.cloud, l = h && h.local;
        if (use === 'cloud' && c && String(c.url || '').trim() && String(c.model || '').trim())
            return { kind: 'cloud', url: String(c.url).trim().replace(/\/+$/, ''), key: String(c.key || '').trim(), model: String(c.model).trim(), mode: c.mode === 'openai' ? 'images' : c.mode === 'openrouter' ? 'chat' : 'auto' };
        if (use === 'local' && l && String(l.url || '').trim()) return { kind: 'local', url: String(l.url).trim().replace(/\/+$/, '') };
    } catch (e) { /* a broken hub must not stop drawing */ }
    return null;
}

export function imgConn() {
    const s = settings();
    const h = hubImg();
    if (h && h.kind === 'local') return { apiUrl: h.url, apiKey: '', model: '', mode: 'comfy', hub: 'local' };
    if (h) return { apiUrl: h.url, apiKey: h.key, model: h.model, mode: h.mode, hub: 'cloud' };
    return { apiUrl: s.img.apiUrl, apiKey: s.img.apiKey, model: s.img.model, mode: s.img.mode, hub: '' };
}

export function imgApiMode() {
    const c = imgConn();
    if (c.mode === 'images' || c.mode === 'chat' || c.mode === 'comfy') return c.mode;
    const url = String(c.apiUrl || apiUrl()).toLowerCase();
    // ComfyUI's own port and name are unmistakable, and neither belongs to a cloud API
    if (/:8188(\/|$)/.test(url) || url.includes('comfyui')) return 'comfy';
    return url.includes('openrouter') ? 'chat' : 'images';
}

export function comfyBase() {
    return String(imgConn().apiUrl || '').trim().replace(/\/+$/, '');
}
