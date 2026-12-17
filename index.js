import { getContext } from '../../../extensions.js';
import { eventSource, event_types } from '../../../../script.js';
import { SlashCommandParser } from '../../../slash-commands/SlashCommandParser.js';
import { SlashCommand } from '../../../slash-commands/SlashCommand.js';
import { MacrosParser } from '../../../macros.js';
import './suite-core.js';   // the suite's shared core: one seal for the floating buttons, the request queue, one "when and where"
import { CG_KEY } from './constants.js';
import { rt, cgRunning, setHooks, settings, getProfile } from './state.js';
import { migrateSprites, cgResolve, cgDeleteImage } from './storage.js';
import { inject, analyze } from './analyzer.js';
import { generateSceneForMessage, restoreScene, injectSceneButton } from './scene-art.js';
import { buildHtml } from './template.js';
import {
    setBusy, setCgAnalyzeBusy, renderProfile, cgFollowChat,
    renderCGApi, renderCG, refreshApiNote, refreshInjectUI,
    bind, frameSettings,
} from './ui.js';
import { installLensPicks } from './picks.js';

setHooks({
    renderProfile,
    renderCG,
    setBusy,
    setCgAnalyzeBusy,
});

/* ── The bridge (asked for by the author): RPG Living Scene's novel shows these scenes full
   screen and, at a turning point, asks for one. Everything is drawn here, with this
   panel's settings (references, ComfyUI, style), so a character looks like themselves.
     window.RPG.lens.available           — true while this extension is loaded
     window.RPG.lens.isEnabled()         — the extension is switched on
     window.RPG.lens.drawScene(id, hint) — draws a scene for chat message `id`; resolves to the
                                           picture (data: or http(s) URL) or null
     window.RPG.lens.sceneFor(id)        — the scene already drawn for that message, or null
     window.RPG.lens.drawing(id)         — a scene for it is being drawn right now
     window.RPG.lens.deleteScene(id)     — deletes the scene of that message
   A finished scene also fires document event 'rpg:lens-scene' { mesId }. */
export function installLensBridge() {
    const RPG = (window.RPG = window.RPG || {});
    RPG.lens = Object.freeze({
        available: true,
        isEnabled: () => !!settings().enabled,
        drawScene: (mesId, hint) => {
            const id = Number(mesId);
            if (!Number.isInteger(id) || id < 0 || !settings().enabled) return Promise.resolve(null);
            return generateSceneForMessage(id, { hint: typeof hint === 'string' ? hint : '', quiet: true });
        },
        sceneFor: async (mesId) => {
            const id = Number(mesId);
            if (!Number.isInteger(id) || id < 0) return null;
            const rec = getContext().chat?.[id]?.extra?.[CG_KEY];
            const url = rec ? await cgResolve(rec) : null;
            return typeof url === 'string' && (/^data:image\//i.test(url) || /^https?:\/\//i.test(url) || url.startsWith('/')) ? url : null;
        },
        drawing: (mesId) => cgRunning.has(Number(mesId)),
        // deletes the scene of that message (the picture and its record), as the ✕ under it does
        deleteScene: async (mesId) => {
            const id = Number(mesId);
            if (!Number.isInteger(id) || id < 0) return false;
            await cgDeleteImage(id);
            $(`.mes[mesid="${id}"]`).find('.cl_cg_wrap').remove();
            try { document.dispatchEvent(new CustomEvent('rpg:lens-scene', { detail: { mesId: id } })); } catch (e) { }
            return true;
        },
    });
}

jQuery(async () => {
    window.addEventListener('rpg:hub-images', () => { try { renderCGApi(); } catch (e) { /* the panel is not drawn yet */ } });
    settings();
    installLensBridge();
    installLensPicks();
    const host = $('#extensions_settings2').length ? '#extensions_settings2' : '#extensions_settings';
    $(host).append(buildHtml());
    frameSettings(document.querySelector('.character-lens'));
    bind();
    refreshApiNote();
    refreshInjectUI();
    renderProfile();
    renderCGApi();
    renderCG();
    inject();

    for (const ev of [event_types.CHAT_CHANGED, event_types.CHARACTER_EDITED, event_types.GROUP_UPDATED]) {
        if (ev) eventSource.on(ev, () => { rt.selectedAvatar = null; rt.selectedCgAvatar = null; rt.draftedAvatar = null; renderProfile(); renderCG(); inject(); });
    }
    // список персонажей может быть ещё не готов на момент загрузки расширения
    for (const ev of [event_types.APP_READY, event_types.CHARACTER_PAGE_LOADED, event_types.SETTINGS_LOADED]) {
        if (ev) eventSource.on(ev, () => { renderProfile(); renderCG(); inject(); });
    }
    setTimeout(() => { renderProfile(); renderCG(); inject(); }, 1500);
    // и при каждом раскрытии панели — на случай, если событие всё-таки не пришло
    $(document).off('click.charlens').on('click.charlens', '.character-lens .inline-drawer-toggle', () => {
        setTimeout(renderProfile, 50);
    });

    // в группе SillyTavern сообщает, кто сейчас будет говорить
    for (const ev of [event_types.GENERATION_ENDED, event_types.GENERATION_STOPPED]) {
        if (ev) eventSource.on(ev, () => { rt.draftedAvatar = null; });
    }

    eventSource.on(event_types.GROUP_MEMBER_DRAFTED, (id) => {
        rt.draftedAvatar = typeof id === 'number'
            ? (getContext().characters?.[id]?.avatar ?? null)
            : (typeof id === 'string' ? id : null);
        inject();
    });

    function refreshMessage(id) {
        if (!Number.isFinite(id)) return;
        injectSceneButton(id);
        Promise.resolve(restoreScene(id)).catch(e => console.warn('[Character Lens] could not restore a scene', e));
    }
    function injectAllVisibleButtons() {
        $('.mes[mesid]').each(function () {
            refreshMessage(Number($(this).attr('mesid')));
        });
    }
    for (const ev of [event_types.USER_MESSAGE_RENDERED, event_types.CHARACTER_MESSAGE_RENDERED]) {
        if (ev) eventSource.on(ev, (id) => refreshMessage(Number(id)));
    }
    if (event_types.CHARACTER_MESSAGE_RENDERED) {
        eventSource.on(event_types.CHARACTER_MESSAGE_RENDERED, () => cgFollowChat());
    }
    for (const ev of [event_types.MESSAGE_EDITED, event_types.MESSAGE_UPDATED, event_types.MESSAGE_SWIPED]) {
        if (ev) eventSource.on(ev, (id) => setTimeout(() => refreshMessage(Number(id)), 60));
    }
    for (const ev of [event_types.MORE_MESSAGES_LOADED]) {
        if (ev) eventSource.on(ev, () => setTimeout(injectAllVisibleButtons, 60));
    }
    if (event_types.CHAT_CHANGED) eventSource.on(event_types.CHAT_CHANGED, () => {
        cgRunning.clear();
        rt.cgPinnedAvatar = null;
        setTimeout(() => { injectAllVisibleButtons(); cgFollowChat(); }, 200);
    });
    setTimeout(injectAllVisibleButtons, 1500);

    migrateSprites()
        .then((moved) => { if (moved) renderCG(); })
        .catch((e) => console.warn('[Character Lens] reference migration failed', e));

    (() => {
        const fn = () => getProfile()?.text ?? '';
        try {
            const reg = getContext()?.macros?.registry ?? globalThis.macros?.registry;
            if (reg && typeof reg.registerMacro === 'function') {
                reg.registerMacro('charlens', { description: 'The Character Lens profile of the current character.', returns: 'The profile text, or nothing.', handler: () => String(fn() || '') });
                if (typeof reg.hasMacro !== 'function' || reg.hasMacro('charlens')) return;
            }
        } catch (e) { /* fall through to the old way */ }
        try { MacrosParser.registerMacro('charlens', fn); }
        catch (e) { console.warn('[Character Lens] macro not registered:', e); }
    })();

    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'lens',
        callback: async () => { await analyze(); return getProfile()?.text ?? ''; },
        helpString: 'Analyze the current character and store the interpretation layer.',
        returns: 'the interpretation text',
    }));

    console.log('[Character Lens] ready');
});
