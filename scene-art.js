import { getContext } from '../../../extensions.js';
import { CG_KEY, PERSONA_KEY, PHOTO_TILTS } from './constants.js';
import { PROMPT_WRITER_SYS, TAG_WRITER_SYS, TAG_WRITER_PARTNER } from './prompts.js';
import {
    cgRunning, cgHealing, esc, settings, cgProfile, workflowForProfile,
    charByAvatar, buildCard, avatarForMessage, contextAround, cgPresetText, t,
} from './state.js';
import {
    cgStore, loadSprite, cgResolve, isRemoteUrl, urlToDataUrl,
    cgSaveImage, cgDeleteImage,
} from './storage.js';
import { apiUrl, apiKeyVal, imgConn, imgApiMode, callPromptWriter } from './api.js';
import { callComfyUI } from './comfy.js';
import {
    castTags, castBlocks, parseTagWriter, tagStyleText,
    buildTagPrompt, referenceForRequest,
} from './tags.js';

export async function callImageModel(promptText, spriteDataUrl, extras = {}) {
    const mode = imgApiMode();

    if (mode === 'comfy') return callComfyUI(promptText, spriteDataUrl, extras);

    const ic = imgConn();
    const base = String(ic.apiUrl || apiUrl()).replace(/\/$/, '');
    // the hub's cloud brings its own key: the Analyzer's key never goes to the hub's address
    const key = String(ic.apiKey || (ic.hub ? '' : apiKeyVal())).trim();
    const model = String(ic.model || '').trim();
    if (!key) throw new Error(t('err_img_nokey'));
    if (!model) throw new Error(t('err_img_nomodel'));

    if (mode === 'images') {
        const body = { model, prompt: promptText, response_format: 'url', sync: true };
        if (spriteDataUrl) body.image_url = spriteDataUrl;
        const resp = await fetch(`${base}/images/generations`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        if (!resp.ok) {
            let detail = '';
            try { detail = (await resp.json())?.error?.message || ''; } catch (e) { }
            throw new Error(`HTTP ${resp.status} ${detail}`.trim());
        }
        const data = await resp.json();
        const item = Array.isArray(data?.data) ? data.data[0] : null;
        const imgUrl = item?.url || (item?.b64_json ? `data:image/png;base64,${item.b64_json}` : null);
        if (imgUrl) return imgUrl;
        if (data?.id) throw new Error(t('err_img_async'));
        throw new Error(t('err_img_noimg'));
    }

    // mode === 'chat': OpenRouter-style chat/completions + modalities
    const content = [{ type: 'text', text: promptText }];
    if (spriteDataUrl) content.push({ type: 'image_url', image_url: { url: spriteDataUrl } });
    const resp = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages: [{ role: 'user', content }], modalities: ['image', 'text'] }),
    });
    if (!resp.ok) {
        let detail = '';
        try { detail = (await resp.json())?.error?.message || ''; } catch (e) { }
        throw new Error(`HTTP ${resp.status} ${detail}`.trim());
    }
    const data = await resp.json();
    const images = data?.choices?.[0]?.message?.images;
    const found = Array.isArray(images) ? images[0] : null;
    const imgUrl = found?.image_url?.url || found?.url;
    if (typeof imgUrl !== 'string' || !imgUrl) {
        throw new Error(t('err_img_chat_noimg'));
    }
    return imgUrl;
}

export async function generateSceneForMessage(mesId, opts = {}) {
    if (cgRunning.has(mesId)) return null;
    const $mes = $(`.mes[mesid="${mesId}"]`);
    if (!$mes.length && !opts.quiet) { toastr.warning(t('warn_msg_offscreen')); return null; }
    if (!getContext().chat?.[mesId]) return null;
    const chatAtStart = getContext().chatId;

    const avatar = avatarForMessage(mesId);
    const card = avatar ? buildCard(avatar) : null;
    const prof = avatar ? cgProfile(avatar) : { sprite: null, desc: '', mode: 'both' };
    const s = settings();

    cgRunning.add(mesId);
    setSceneBusy($mes, true);
    try {
        const isComfy = imgApiMode() === 'comfy';
        const reference = referenceForRequest(prof, isComfy, await loadSprite(avatar));
        const useDesc = prof.mode !== 'sprite';
        const descBits = [];
        if (useDesc && card?.text) descBits.push(`CHARACTER:\n${card.text}`);
        if (useDesc && prof.desc?.trim()) descBits.push(`APPEARANCE NOTES:\n${prof.desc.trim()}`);

        const persona = cgProfile(PERSONA_KEY);
        const personaName = getContext().name1 || 'the partner';
        const partnerDescribed = !!(persona.desc?.trim() || persona.tags?.trim());
        if (partnerDescribed) {
            const bits = [`PARTNER (${personaName}), the person this character is with:`];
            if (persona.desc?.trim()) bits.push(persona.desc.trim());
            if (isComfy && persona.tags?.trim()) bits.push(`Appearance tags: ${persona.tags.trim()}`);
            descBits.push(bits.join('\n'));
        }
        descBits.push(`MOMENT:\n${contextAround(mesId)}`);
        if (opts.hint && String(opts.hint).trim()) descBits.push(`SCENE TO DRAW:\n${String(opts.hint).trim().slice(0, 600)}`);

        const mode = s.partnerMode || 'auto';
        const askWriter = partnerDescribed && mode === 'auto';

        let scenePrompt;
        let regional = {};
        if (isComfy) {
            const written = await callPromptWriter(
                `${descBits.join('\n\n')}\n\n${TAG_WRITER_SYS}${askWriter ? `\n${TAG_WRITER_PARTNER}` : ''}`);
            const { description, pose, partner } = parseTagWriter(written);
            const withPartner = partnerDescribed && (mode === 'always' || (askWriter && partner));
            const cast = castTags(prof.tags, withPartner ? persona.tags : '');
            const blocks = castBlocks(cast);
            scenePrompt = buildTagPrompt({
                style: tagStyleText(),
                char: blocks.char,
                partner: blocks.partner,
                description,
                pose,
            });
            if (!scenePrompt.trim()) throw new Error(t('err_pw_unusable'));

            regional = {
                promptA: [cast.countChar, cast.char, description].filter(Boolean).join(', '),
                promptB: withPartner ? [cast.countPartner, cast.partner].filter(Boolean).join(', ') : '',
                promptScene: [tagStyleText(), cast.count, pose].filter(Boolean).join(', '),
            };
        } else {
            const presetText = cgPresetText(s.cgPreset);
            const writerPrompt = `${descBits.join('\n\n')}\n\n${PROMPT_WRITER_SYS}` +
                (presetText ? `\n\n${presetText}` : '');
            scenePrompt = (await callPromptWriter(writerPrompt)).trim();
            if (s.cgStyle?.trim()) scenePrompt += `\n\nStyle: ${s.cgStyle.trim()}`;
        }

        const imgUrl = await callImageModel(scenePrompt, reference, {
            lora: String(prof.lora || '').trim(),
            loraStrength: prof.loraStrength,
            ipWeight: prof.ipWeight,
            identity: prof.identity,
            workflow: workflowForProfile(prof),
            ...regional,
        });
        const who = (avatar ? charByAvatar(avatar)?.name : '') || getContext().chat?.[mesId]?.name || '';
        if (getContext().chatId !== chatAtStart) return null;
        const $now = $(`.mes[mesid="${mesId}"]`);
        if ($now.length) insertScene($now, imgUrl, scenePrompt, who, mesId);
        try {
            await cgSaveImage(mesId, imgUrl, scenePrompt, who);
        } catch (e) {
            console.warn('[Character Lens] the scene could not be saved to the chat', e);
            toastr.warning(t('warn_scene_save_fail'), t('ext_title'));
        }
        try { document.dispatchEvent(new CustomEvent('rpg:lens-scene', { detail: { mesId } })); } catch (e) { /* nobody listens */ }
        return imgUrl;
    } catch (err) {
        console.error('[Character Lens] scene art', err);
        toastr.error(esc(err?.message ?? err), t('toast_title_scene'));
        return null;
    } finally {
        cgRunning.delete(mesId);
        setSceneBusy($mes, false);
    }
}

export function setSceneBusy(mes$, on) {
    const $btn = mes$.find('.cl_cg_btn');
    $btn.toggleClass('cl_cg_busy', !!on);
    $btn.attr('title', on ? t('cg_btn_drawing') : t('cg_btn_title'));
    mes$.find('.cl_cg_wrap').toggleClass('cl_cg_loading', !!on);
}

export async function restoreScene(mesId) {
    if (typeof mesId !== 'number' || mesId < 0) return;
    const ctx = getContext();
    const record = ctx.chat?.[mesId]?.extra?.[CG_KEY];
    if (!record) return;
    if ($(`.mes[mesid="${mesId}"]`).find('.cl_cg_wrap').length) return;
    const chatBefore = ctx.getCurrentChatId?.();
    const url = await cgResolve(record);
    if (!url) return;
    if (getContext().getCurrentChatId?.() !== chatBefore) return;
    const $mes = $(`.mes[mesid="${mesId}"]`);
    if (!$mes.length || $mes.find('.cl_cg_wrap').length) return;
    insertScene($mes, url, record.prompt || '', record.name || '', mesId);
    if (record.url && isRemoteUrl(record.url) && !record.key) healScene(mesId, record);
}

export async function healScene(mesId, record) {
    if (cgHealing.has(record.url)) return;
    cgHealing.add(record.url);
    try {
        const store = cgStore();
        if (!store) return;
        const bytes = await urlToDataUrl(record.url);
        if (!bytes) return;
        const ctx = getContext();
        const msg = ctx.chat?.[mesId];
        if (!msg?.extra?.[CG_KEY] || msg.extra[CG_KEY].url !== record.url) return;
        const key = `${CG_KEY}:${ctx.getCurrentChatId?.() ?? 'chat'}:${mesId}:${Date.now().toString(36)}`;
        await store.setItem(key, bytes);
        const fresh = Object.assign({}, msg.extra[CG_KEY], { key });
        delete fresh.url; delete fresh.remote;
        msg.extra[CG_KEY] = fresh;
        await ctx.saveChat?.();
    } catch (e) {
        console.warn('[Character Lens] could not keep a copy of an older scene', e);
    } finally { cgHealing.delete(record.url); }
}

export function photoTilt(seed) {
    let h = 0;
    const t = String(seed || '');
    for (let i = 0; i < t.length; i++) h = (Math.imul(h, 31) + t.charCodeAt(i)) >>> 0;
    return PHOTO_TILTS[h % PHOTO_TILTS.length];
}

export function insertScene(mes$, imgUrl, promptText, name, mesId) {
    let $wrap = mes$.find('.cl_cg_wrap');
    if (!$wrap.length) {
        $wrap = $('<div class="cl_cg_wrap"></div>');
        mes$.find('.mes_text').first().after($wrap);
    }
    const $photo = $('<div class="cl_cg_photo"></div>')
        .css('--cl-tilt', `${photoTilt(promptText || imgUrl)}deg`)
        .append(
            $('<div class="cl_cg_clip" aria-hidden="true"></div>').append(
                $('<i class="fa-solid fa-paperclip"></i>'),
                $('<span></span>').text(String(name || '').trim()
                    ? t('cg_photo_named', { name: String(name).trim() })
                    : t('cg_photo_anon')),
            ),
            $('<div class="cl_cg_print"></div>').append(
                $('<img class="cl_cg_img">').attr('src', imgUrl).attr('title', String(promptText ?? '')).attr('alt', '')
                    .on('error', function () {
                        $(this).replaceWith($('<div class="cl_cg_gone"></div>').append(
                            $('<i class="fa-solid fa-image"></i>'),
                            $('<div></div>').text(t('cg_photo_gone')),
                        ).attr('title', String(promptText ?? '')));
                    }),
            ),
            $('<div class="cl_cg_bar"></div>').append(
                $('<span class="cl_cg_hint"></span>').text(t('cg_hint_brand')),
                $('<span class="cl_icon cl_cg_remove"></span>').attr('title', t('btn_remove')).append($('<i class="fa-solid fa-xmark"></i>'))
                    .on('click', async () => {
                        $wrap.remove();
                        if (typeof mesId === 'number') {
                            try { await cgDeleteImage(mesId); }
                            catch (e) { console.warn('[Character Lens] could not delete a stored scene', e); }
                        }
                    }),
            ),
        );
    $wrap.empty().append($photo);
}

export function injectSceneButton(mesId) {
    if (typeof mesId !== 'number' || mesId < 0) return;
    const $mes = $(`.mes[mesid="${mesId}"]`);
    if (!$mes.length || $mes.find('.cl_cg_btn').length) return;
    const $row = $mes.find('.mes_buttons, .extraMesButtons').first();
    if (!$row.length) return;
    const $btn = $('<div class="mes_button cl_cg_btn fa-solid fa-image"></div>').attr('title', t('cg_btn_title'));
    $btn.on('click', () => generateSceneForMessage(mesId));
    $row.prepend($btn);
}
