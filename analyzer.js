import { setExtensionPrompt } from '../../../../script.js';
import { PROMPT_KEY } from './constants.js';
import { ANALYZER, HEADER, appearancePrompt } from './prompts.js';
import {
    rt, hooks, esc, flashSaved, saveNow, settings, cgProfile,
    cardStamp, isStale, cardOf, charByAvatar, groupId, groupMembers,
    buildCard, panelAvatar, activeText, t,
} from './state.js';
import { apiKeyVal, apiModel, callAnalyzer } from './api.js';

export function inject() {
    const s = settings();
    const clear = () => setExtensionPrompt(PROMPT_KEY, '', s.position, s.depth, false, s.role);
    if (!s.enabled) return clear();

    let body = '';

    if (groupId()) {
        if (s.groupMode === 'all') {
            const chunks = groupMembers()
                .map(m => ({ name: m.name, text: activeText(m.avatar) }))
                .filter(x => x.text)
                .map(x => `[${x.name}]\n${x.text}`);
            if (chunks.length) body = `<character_interpretation>\n${HEADER}\n\n${chunks.join('\n\n')}\n</character_interpretation>`;
        } else {
            const text = rt.draftedAvatar ? activeText(rt.draftedAvatar) : null;
            const name = rt.draftedAvatar ? charByAvatar(rt.draftedAvatar)?.name : '';
            if (text) body = `<character_interpretation>\n${HEADER}\n\n[${name}]\n${text}\n</character_interpretation>`;
        }
    } else {
        const text = activeText(panelAvatar());
        if (text) body = `<character_interpretation>\n${HEADER}\n\n${text}\n</character_interpretation>`;
    }

    if (!body) return clear();
    setExtensionPrompt(PROMPT_KEY, body, s.position, s.depth, false, s.role);
}

export async function analyze(forAvatar) {
    // Anything that is not a plain avatar string is treated as "not given" — an event
    // object, an index, a jQuery element. The batch passes a real avatar; every other
    // caller passes nothing.
    if (typeof forAvatar !== 'string' || !forAvatar) forAvatar = null;
    const s = settings();
    if (rt.running) return;
    if (!apiKeyVal()) { toastr.warning(t('warn_need_key')); return; }
    if (!apiModel()) { toastr.warning(t('warn_need_model')); return; }

    const target = forAvatar || panelAvatar();
    const card = buildCard(target);
    if (!card) {
        toastr.warning(target ? t('warn_card_unread') : t('warn_no_char_open'), t('ext_title'));
        return;
    }

    rt.running = true;
    if (hooks.setBusy) hooks.setBusy(true);
    try {
        const tpl = s.template?.trim() ? s.template : ANALYZER;
        if (!tpl.includes('{{card}}')) throw new Error(t('err_no_card_ph'));
        const words = Number(s.detail) || 260;
        // функция-заменитель: иначе $& и $' в тексте карты трактуются как спецпаттерны
        const prompt = tpl.replace('{{words}}', () => String(words)).replace('{{card}}', () => card.text);
        const text = (await callAnalyzer(prompt)).trim();
        if (!text) throw new Error(t('err_empty_analyzer'));

        s.profiles[card.avatar] = { ...(s.profiles[card.avatar] ?? {}), text, date: new Date().toISOString(), name: card.name, stamp: cardStamp(card.text) };
        await saveNow();
        if (hooks.renderProfile) hooks.renderProfile();
        inject();
        if (!forAvatar) toastr.success(t('ok_guide_ready', { name: esc(card.name) }));
    } catch (err) {
        console.error('[Character Lens]', err);
        toastr.error(esc(err?.message ?? err), t('ext_title'));
    } finally {
        rt.running = false;
        if (hooks.setBusy) hooks.setBusy(false);
    }
}

export async function analyzeAppearance() {
    const avatar = rt.selectedCgAvatar;
    if (!avatar) { toastr.warning(t('warn_no_char_sel')); return; }
    if (!apiKeyVal()) { toastr.warning(t('warn_need_key_app')); return; }
    if (!apiModel()) { toastr.warning(t('warn_need_model')); return; }
    const card = buildCard(avatar);
    if (!card) { toastr.warning(t('warn_card_unread')); return; }

    if (hooks.setCgAnalyzeBusy) hooks.setCgAnalyzeBusy(true);
    try {
        const text = (await callAnalyzer(appearancePrompt(card.text))).trim();
        if (!text) throw new Error(t('err_empty_analyzer'));
        cgProfile(avatar).desc = text;
        await saveNow();
        if (hooks.renderCG) hooks.renderCG();
        flashSaved('#cl_cg_saved');
        toastr.success(t('ok_app_written', { name: esc(card.name) }));
    } catch (err) {
        console.error('[Character Lens] appearance analyze', err);
        toastr.error(esc(err?.message ?? err), t('ext_title'));
    } finally {
        if (hooks.setCgAnalyzeBusy) hooks.setCgAnalyzeBusy(false);
    }
}

export async function analyzeMissing() {
    if (rt.batchRunning || rt.running) return;
    const members = groupMembers();
    if (!members.length) return;
    const s = settings();
    const todo = members.filter(m => {
        const p = s.profiles[m.avatar];
        return !p?.text || isStale(p, cardOf(m.avatar));
    });
    if (!todo.length) { toastr.info(t('batch_all_ok')); return; }

    rt.batchRunning = true;
    const btn = $('#cl_batch').addClass('disabled');
    let done = 0, failed = 0;
    for (const m of todo) {
        btn.text(t('btn_batch_progress', { done: done + failed + 1, total: todo.length }));
        try { await analyze(m.avatar); done++; }
        catch (e) { console.warn('[Character Lens] batch failed for', m.name, e); failed++; }
    }
    rt.batchRunning = false;
    btn.removeClass('disabled').text(t('btn_batch'));
    if (hooks.renderProfile) hooks.renderProfile();
    toastr[failed ? 'warning' : 'success'](failed ? t('batch_summary_err', { done, failed }) : t('batch_summary_ok', { done }));
}
