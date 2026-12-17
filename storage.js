import { getContext } from '../../../extensions.js';
import { CG_KEY } from './constants.js';
import { spriteCache, saveNow, settings, cgProfile } from './state.js';

export function cgStore() {
    try { return globalThis.SillyTavern?.libs?.localforage ?? globalThis.localforage ?? null; }
    catch (e) { return null; }
}

export function spriteKeyFor(avatar) { return `character_lens_sprite:${avatar}`; }

export function spriteFor(avatar) {
    if (!avatar) return null;
    if (spriteCache.has(avatar)) return spriteCache.get(avatar);
    return settings().cgProfiles?.[avatar]?.sprite ?? null;   // the no-IndexedDB fallback
}

export function hasSprite(avatar) {
    if (!avatar) return false;
    const prof = settings().cgProfiles?.[avatar];
    return !!(spriteCache.get(avatar) || prof?.spriteKey || prof?.sprite);
}

export async function loadSprite(avatar) {
    if (!avatar || spriteCache.has(avatar)) return spriteFor(avatar);
    const prof = settings().cgProfiles?.[avatar];
    if (prof?.sprite) return prof.sprite;
    if (!prof?.spriteKey) return null;
    try {
        const data = (await cgStore()?.getItem(prof.spriteKey)) ?? null;
        if (data) spriteCache.set(avatar, data);
        return data;
    } catch (e) {
        console.warn('[Character Lens] could not read a reference image', e);
        return null;
    }
}

export async function setSprite(avatar, dataUrl) {
    const prof = cgProfile(avatar);
    const store = cgStore();
    if (store) {
        const key = spriteKeyFor(avatar);
        await store.setItem(key, dataUrl);
        prof.spriteKey = key;
        prof.sprite = null;          // never let the bytes back into the settings file
    } else {
        prof.sprite = dataUrl;       // no database: better a fat settings file than no reference
        prof.spriteKey = '';
    }
    spriteCache.set(avatar, dataUrl);
}

export async function clearSprite(avatar) {
    const prof = cgProfile(avatar);
    if (prof.spriteKey) {
        try { await cgStore()?.removeItem(prof.spriteKey); }
        catch (e) { console.warn('[Character Lens] could not delete a reference image', e); }
    }
    prof.spriteKey = '';
    prof.sprite = null;
    spriteCache.delete(avatar);
}

/* One-shot move of references saved by older versions. Runs once at start-up; each
   picture is written to IndexedDB and dropped from the profile, and the settings are
   saved once at the end rather than per character. */
export async function migrateSprites() {
    const store = cgStore();
    if (!store) return 0;
    const profiles = settings().cgProfiles || {};
    let moved = 0;
    for (const [avatar, prof] of Object.entries(profiles)) {
        if (typeof prof?.sprite !== 'string' || !prof.sprite.startsWith('data:')) continue;
        try {
            const key = spriteKeyFor(avatar);
            await store.setItem(key, prof.sprite);
            spriteCache.set(avatar, prof.sprite);
            prof.spriteKey = key;
            prof.sprite = null;
            moved++;
        } catch (e) {
            console.warn('[Character Lens] could not move a reference image out of settings', e);
        }
    }
    if (moved) {
        await saveNow();
        console.debug(`[Character Lens] moved ${moved} reference image(s) out of the settings file`);
    }
    return moved;
}

export async function cgForget(record) {
    if (!record?.key) return;
    try { await cgStore()?.removeItem(record.key); }
    catch (e) { console.warn('[Character Lens] could not drop a stored scene', e); }
}

export async function cgResolve(record) {
    if (!record) return null;
    if (record.url) return record.url;
    if (!record.key) return null;
    try { return (await cgStore()?.getItem(record.key)) ?? null; }
    catch (e) { return null; }
}

export function isRemoteUrl(u) { return /^https?:\/\//i.test(String(u || '')); }

export async function urlToDataUrl(url, timeoutMs = 20000) {
    if (!isRemoteUrl(url)) return null;
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
    try {
        const resp = await fetch(url, ctl ? { signal: ctl.signal } : undefined);
        if (!resp.ok) return null;
        const blob = await resp.blob();
        if (!blob || !blob.size || (blob.type && !/^image\//i.test(blob.type))) return null;
        return await new Promise((resolve) => {
            const fr = new FileReader();
            fr.onload = () => resolve(typeof fr.result === 'string' ? fr.result : null);
            fr.onerror = () => resolve(null);
            fr.readAsDataURL(blob);
        });
    } catch (e) {
        return null;   // CORS, network, timeout — the caller keeps the link instead
    } finally { if (timer) clearTimeout(timer); }
}

export async function cgSaveImage(mesId, imgUrl, promptText, name) {
    const ctx = getContext();
    const msg = ctx.chat?.[mesId];
    if (!msg) return;
    if (!msg.extra || typeof msg.extra !== 'object') msg.extra = {};

    const record = { prompt: String(promptText || ''), date: new Date().toISOString(), name: String(name || msg.name || '') };
    if (isRemoteUrl(imgUrl) && cgStore()) {
        const bytes = await urlToDataUrl(imgUrl);
        if (bytes) imgUrl = bytes;          // from here on it is a picture, not a link
        else record.remote = true;          // the service would not let us keep a copy
    }
    if (/^data:/i.test(imgUrl)) {
        const store = cgStore();
        if (store) {
            const key = `${CG_KEY}:${ctx.getCurrentChatId?.() ?? 'chat'}:${mesId}:${Date.now().toString(36)}`;
            await store.setItem(key, imgUrl);
            record.key = key;
        } else {
            // no IndexedDB at all: better a heavy chat file than a picture that vanishes
            record.url = imgUrl;
        }
    } else {
        record.url = imgUrl;
    }

    await cgForget(msg.extra[CG_KEY]);   // redrawing replaces, so the old blob has no owner left
    msg.extra[CG_KEY] = record;
    await ctx.saveChat?.();
}

export async function cgDeleteImage(mesId) {
    const ctx = getContext();
    const msg = ctx.chat?.[mesId];
    const record = msg?.extra?.[CG_KEY];
    if (!record) return;
    await cgForget(record);
    delete msg.extra[CG_KEY];
    await ctx.saveChat?.();
}
