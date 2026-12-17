import { getContext } from '../../../extensions.js';
import { saveSettingsDebounced, extension_prompt_types } from '../../../../script.js';
import {
    PERSONA_KEY, TAG_STYLE_PRESETS, CG_PRESETS, DEFAULT_TAG_TEMPLATE,
    RECOMMENDED_NEGATIVE, defaults, SRC_LABEL,
} from './constants.js';
import {
    rt, t, esc, resizeImageFile, flashSaved, saveNow, settings,
    cgProfile, workflowById, workflowForProfile, activeWorkflow,
    createWorkflow, deleteWorkflow, isStale, cardOf, charByAvatar,
    groupId, groupMembers, panelAvatar, cgSelectedAvatar,
    cgPresetText, cgPresetDefaultText,
} from './state.js';
import { spriteFor, hasSprite, loadSprite, setSprite, clearSprite } from './storage.js';
import {
    borrowedFrom, apiKeyVal, apiUrl, apiModel, imgConn, imgApiMode,
    comfyBase, callAnalyzer, callVisionTagger,
} from './api.js';
import { tagStyleText } from './tags.js';
import {
    comfyExampleWorkflow, comfyLoraWorkflow, comfyRegionalWorkflow,
    comfyHiresWorkflow, comfyFaceDetailerWorkflow, comfyIPAdapterWorkflow,
    packageFor, comfyCheckNodes, comfyFirstCheckpoint, comfyLoraList,
} from './comfy.js';
import { inject, analyze, analyzeAppearance, analyzeMissing } from './analyzer.js';
import { buildHtml } from './template.js';
import { pickClose, enhanceNumberInputs } from './picks.js';

export function setBusy(on) {
    const b = $('#cl_analyze');
    b.toggleClass('busy', !!on);
    b.find('span').text(on ? t('btn_analyzing') : t('btn_analyze'));
    b.find('i').attr('class', on ? 'fa-solid fa-spinner cl_spin' : 'fa-solid fa-wand-magic-sparkles');
}

export function setCgAnalyzeBusy(on) {
    const b = $('#cl_cg_analyze');
    b.toggleClass('busy', !!on);
    b.find('span').text(on ? t('btn_analyzing') : t('btn_analyze_app'));
    b.find('i').attr('class', on ? 'fa-solid fa-spinner cl_spin' : 'fa-solid fa-wand-magic-sparkles');
}

export function renderProfile() {
    const ctx = getContext();
    const isGroup = !!groupId();
    const avatar = panelAvatar();
    const p = avatar ? settings().profiles[avatar] : null;

    $('#cl_group_row').toggle(isGroup);
    $('#cl_batch_row').toggle(isGroup);
    if (isGroup) {
        const st = settings();
        const missing = groupMembers().filter(m => {
            const pp = st.profiles[m.avatar];
            return !pp?.text || isStale(pp, cardOf(m.avatar));
        }).length;
        $('#cl_batchnote').text(missing ? t('batch_need', { missing, total: groupMembers().length }) : t('batch_ok'));
        $('#cl_batch').toggleClass('disabled', !missing);
    }
    const sel = $('#cl_member').empty();
    if (isGroup) {
        for (const m of groupMembers()) {
            const pm = settings().profiles[m.avatar];
            const mark = pm?.text ? (isStale(pm, cardOf(m.avatar)) ? ' ⚠' : ' ✓') : '';
            sel.append($('<option>').val(m.avatar).text(m.name + mark));
        }
        sel.val(avatar);
        $('#cl_charname').text(charByAvatar(avatar)?.name ?? '—');
    } else {
        $('#cl_charname').text(ctx.characters?.[ctx.characterId]?.name ?? '—');
    }

    $('#cl_text').val(p?.text ?? '');
    $('#cl_off').prop('checked', !!p?.off).prop('disabled', !p?.text);
    const stale = isStale(p, cardOf(avatar));
    $('#cl_meta').text(p?.date ? t('meta_saved', { date: new Date(p.date).toLocaleString() }) : t('meta_none'));
    $('#cl_stale').toggle(!!stale);
    $('#cl_text').toggleClass('cl-stale', !!stale);

    const hasChar = !!avatar;
    $('#cl_analyze').toggleClass('off', !hasChar);
    $('#cl_text').attr('placeholder', hasChar ? t('ph_text_char') : t('ph_text_nochar'));
    const tok = p?.text ? Math.round(p.text.length / 4) : 0;
    $('#cl_tokens').text(p?.text ? (p.off ? t('tok_muted', { n: tok }) : t('tok_active', { n: tok })) : '');
}

export function cgFollowChat() {
    if (rt.cgPinnedAvatar) return;
    const target = cgSelectedAvatar();
    if (!target || target === rt.selectedCgAvatar) return;
    const active = document.activeElement;
    if (active && $(active).closest('#cl_cg_block').length) return;
    renderCG();
}

export function renderCGApi() {
    const s = settings();
    $('#cl_img_url').val(s.img.apiUrl);
    $('#cl_img_key').val(s.img.apiKey);
    $('#cl_img_model').val(s.img.model);
    $('#cl_img_mode').val(s.img.mode || 'auto');
    $('#cl_cg_promptmodel').val(s.cgPromptModel);
    $('#cl_cg_style').val(s.cgStyle);
    $('#cl_comfy_negative').val(s.comfy.negative);
    $('#cl_comfy_timeout').val(s.comfy.timeout);
    if (document.activeElement?.id !== 'cl_comfy_workflow') $('#cl_comfy_workflow').val(activeWorkflow()?.text ?? '');
    renderWorkflowPicker();
    if (document.activeElement?.id !== 'cl_comfy_tpl') $('#cl_comfy_tpl').val(s.comfy.template);
    if (document.activeElement?.id !== 'cl_comfy_style') $('#cl_comfy_style').val(tagStyleText());

    const $tagPreset = $('#cl_comfy_stylepreset');
    if (!$tagPreset.children().length) {
        for (const [id, p] of Object.entries(TAG_STYLE_PRESETS)) {
            $tagPreset.append($('<option>').val(id).text(t('tag_preset_' + id) || p.label));
        }
    }
    $tagPreset.val(s.comfy.stylePreset);
    $('#cl_comfy_stylereset').toggleClass('off', !String(s.comfy.style || '').trim());

    const $preset = $('#cl_cg_preset');
    if (!$preset.children().length) {
        for (const [id, p] of Object.entries(CG_PRESETS)) {
            $preset.append($('<option>').val(id).text(t('cg_preset_' + id) || p.label));
        }
    }
    $preset.val(s.cgPreset);
    renderCGPresetText();

    const mode = imgApiMode();
    const isComfy = mode === 'comfy';
    $('#cl_comfy_box').toggle(isComfy);
    renderTemplateNote();
    $('#cl_img_key, #cl_img_model').toggleClass('cl_dim', isComfy);
    renderComfyNote();

    if (isComfy) {
        $('#cl_img_note').text(imgConn().hub === 'local'
            ? t('img_note_hub_local', { url: comfyBase() })
            : (comfyBase() ? t('img_note_comfy_url', { url: comfyBase() }) : t('img_note_comfy_none')));
        return;
    }

    const ic = imgConn();
    if (ic.hub === 'cloud') {
        $('#cl_img_note').text(t('img_note_hub_cloud', { mode, model: ic.model }));
        return;
    }
    const usingOwnKey = !!s.img.apiKey?.trim();
    const usingOwnUrl = !!s.img.apiUrl?.trim();
    $('#cl_img_note').text(
        (usingOwnUrl ? '' : t('img_note_reuse_url')) +
        (usingOwnKey ? '' : t('img_note_reuse_key')) +
        t('img_note_fmt', { mode }) +
        (s.img.model?.trim() ? t('img_note_model', { model: s.img.model.trim() }) : t('img_note_no_model'))
    );
}

export function renderWorkflowPicker() {
    const s = settings();
    const $pick = $('#cl_comfy_pick').empty();
    for (const w of s.comfy.workflows) $pick.append($('<option>').val(w.id).text(w.name));
    if (!s.comfy.workflows.length) $pick.append($('<option>').val('').text(t('wf_none_opt')));
    $pick.val(activeWorkflow()?.id ?? '');
    $('#cl_comfy_rename, #cl_comfy_dup, #cl_comfy_del').toggleClass('disabled', !s.comfy.workflows.length);

    const $sel = $('#cl_cg_workflow').empty();
    $sel.append($('<option>').val('').text(s.comfy.workflows.length
        ? t('wf_def_prefix', { name: s.comfy.workflows[0].name })
        : t('wf_none_opt')));
    for (const w of s.comfy.workflows) $sel.append($('<option>').val(w.id).text(w.name));
    const prof = rt.selectedCgAvatar ? cgProfile(rt.selectedCgAvatar) : null;
    $sel.val(prof?.workflowId && workflowById(prof.workflowId) ? prof.workflowId : '');
}

export function renderComfyNote() {
    const $note = $('#cl_comfy_note').removeClass('cl_bad cl_good');
    const text = String(activeWorkflow()?.text || '').trim();
    if (!text) { $note.text(t('wf_note_empty')); return; }
    let graph;
    try { graph = JSON.parse(text); } catch (e) { $note.addClass('cl_bad').text(t('wf_note_badjson', { msg: e.message })); return; }
    if (!graph || typeof graph !== 'object' || Array.isArray(graph)) {
        $note.addClass('cl_bad').text(t('wf_note_not_obj')); return;
    }
    if (Array.isArray(graph.nodes)) {
        $note.addClass('cl_bad').text(t('wf_note_editor')); return;
    }
    const has = k => text.includes(k);
    if (!has('%prompt%') && !has('%prompt_a%')) {
        $note.addClass('cl_bad').text(t('wf_note_noprompt')); return;
    }
    const bits = [t('wf_note_nodes', { n: Object.keys(graph).length }), has('%prompt%') ? '%prompt% ✓' : '%prompt_a% ✓'];
    for (const k of ['%prompt_a%', '%prompt_b%', '%prompt_scene%', '%negative%', '%seed%', '%image%', '%lora%', '%lora_strength%', '%ipadapter_weight%']) if (has(k)) bits.push(`${k} ✓`);
    if (!has('%seed%')) bits.push(t('wf_note_noseed'));
    $note.addClass(has('%seed%') ? 'cl_good' : '').text(bits.join(' · '));
}

export function renderTemplateNote() {
    const $note = $('#cl_comfy_tplnote').removeClass('cl_bad cl_good');
    const tpl = String(settings().comfy.template || '');
    const missing = ['{style}', '{char}', '{description}', '{pose}'].filter(k => !tpl.includes(k));
    if (!tpl.trim()) { $note.addClass('cl_bad').text(t('tpl_empty')); return; }
    if (missing.includes('{description}') && missing.includes('{pose}')) {
        $note.addClass('cl_bad').text(t('tpl_noscene'));
        return;
    }
    if (!missing.length) { $note.addClass('cl_good').text(t('tpl_all_used')); return; }
    $note.text(t('tpl_not_used', { list: missing.join(', '), extra: missing.includes('{char}') ? t('tpl_no_char') : '' }));
}

export function renderCGPresetText() {
    const id = settings().cgPreset;
    $('#cl_cg_presettext').val(cgPresetText(id));
    $('#cl_cg_reset').toggleClass('off', cgPresetText(id) === cgPresetDefaultText(id));
}

export function renderCG() {
    const ctx = getContext();
    const chars = (ctx.characters || []).filter(c => c && c.avatar);
    const avatar = cgSelectedAvatar();
    rt.selectedCgAvatar = avatar;

    const $sel = $('#cl_cg_member').empty();
    for (const c of chars) {
        const has = settings().cgProfiles[c.avatar];
        $sel.append($('<option>').val(c.avatar).text(c.name + (hasSprite(c.avatar) || has?.desc ? ' ✓' : '')));
    }
    $sel.val(avatar);

    const charName = avatar ? (charByAvatar(avatar)?.name ?? '—') : '—';
    $('#cl_cg_charname').text(charName);
    $('#cl_cg_follow').empty().append(rt.cgPinnedAvatar
        ? $('<span></span>').text(t('cg_pinned_prefix')).append(
            $('<a href="#" id="cl_cg_unpin"></a>').text(t('cg_unpin_link')))
        : $('<span></span>').text(t('cg_following')));
    $('#cl_cg_analyze').toggleClass('off', !avatar);

    const prof = avatar ? cgProfile(avatar) : { sprite: null, desc: '', mode: 'both' };
    const $prev = $('#cl_cg_spritepreview').empty();
    const cached = spriteFor(avatar);
    if (cached) {
        $prev.append($('<img>').attr('src', cached));
    } else if (hasSprite(avatar)) {
        $prev.append($('<span></span>').text(t('lbl_loading_ref')));
        loadSprite(avatar).then((data) => {
            if (data && rt.selectedCgAvatar === avatar) renderCG();
        });
    } else {
        $prev.append($('<span></span>').text(t('lbl_no_ref')));
    }
    $('#cl_cg_desc').val(prof.desc || '');
    $('#cl_cg_mode').val(prof.mode || 'both');

    const isComfy = imgApiMode() === 'comfy';
    $('#cl_cg_localbox').toggle(isComfy);
    $('#cl_cg_tags').val(prof.tags || '');
    $('#cl_cg_lorastr').val(prof.loraStrength ?? 1);
    $('#cl_cg_ipweight').val(prof.ipWeight ?? 0.65);
    $('#cl_cg_identity').val(prof.identity || 'auto');
    $('#cl_cg_readref').toggleClass('off', !avatar || !hasSprite(avatar));
    if (isComfy) {
        renderWorkflowPicker();
        renderLoraChoices(prof.lora || '');
        renderTagNote('#cl_cg_tagnote', prof.tags);
    }
    renderPersona();
}

export function renderPersona() {
    const s = settings();
    const persona = cgProfile(PERSONA_KEY);
    const isComfy = imgApiMode() === 'comfy';

    $('#cl_persona_mode').val(s.partnerMode || 'auto');
    $('#cl_persona_tagbox').toggle(isComfy);
    if (document.activeElement?.id !== 'cl_persona_desc') $('#cl_persona_desc').val(persona.desc || '');
    if (document.activeElement?.id !== 'cl_persona_tags') $('#cl_persona_tags').val(persona.tags || '');
    if (isComfy) renderTagNote('#cl_persona_tagnote', persona.tags);
    $('#cl_persona_readref').toggleClass('off', !hasSprite(PERSONA_KEY));

    const $prev = $('#cl_persona_prev').empty();
    const cached = spriteFor(PERSONA_KEY);
    if (cached) {
        $prev.append($('<img>').attr('src', cached));
    } else if (hasSprite(PERSONA_KEY)) {
        $prev.append($('<span></span>').text(t('lbl_loading_ref')));
        loadSprite(PERSONA_KEY).then((data) => { if (data) renderPersona(); });
    } else {
        $prev.append($('<span></span>').text(t('lbl_no_ref')));
    }
}

export function personaDescriptionText() {
    try {
        const fromCtx = getContext()?.powerUserSettings?.persona_description;
        if (typeof fromCtx === 'string' && fromCtx.trim()) return fromCtx;
    } catch (e) { /* older builds do not expose it there */ }
    const fromGlobal = globalThis.power_user?.persona_description;
    if (typeof fromGlobal === 'string' && fromGlobal.trim()) return fromGlobal;
    const fromDom = $('#persona_description').val();
    return typeof fromDom === 'string' ? fromDom : '';
}

export function renderTagNote(sel, text) {
    const $note = $(sel).removeClass('cl_bad cl_good');
    const raw = String(text || '');
    if (!raw.trim()) { $note.text(''); return; }
    const problems = [];

    if (/\([^()]*,[^()]*\)/.test(raw)) {
        problems.push(t('tag_err_parens'));
    }
    const heavy = raw.match(/\({2,}\s*([^()]+?)\s*\){2,}/);
    if (heavy) {
        problems.push(t('tag_err_heavy', { text: heavy[1] }));
    }
    const fake = raw.split(',').map(x => x.trim()).find(x => /^\d+\s*(characters?|people|persons?)$/i.test(x));
    if (fake) {
        problems.push(t('tag_err_fake', { tag: fake }));
    }
    if (!/\b(1girl|1boy|1other)\b/i.test(raw)) {
        problems.push(t('tag_err_nocount'));
    }

    if (!problems.length) { $note.addClass('cl_good').text(t('tag_ok')); return; }
    $note.addClass('cl_bad').text(problems.join(' '));
}

export async function renderLoraChoices(selected) {
    const $sel = $('#cl_cg_lora');
    const $note = $('#cl_cg_loranote').removeClass('cl_bad cl_good');
    const list = await comfyLoraList();
    const options = ['', ...(list ?? [])];
    if (selected && !options.includes(selected)) options.push(selected);

    $sel.empty();
    for (const name of options) {
        $sel.append($('<option>').val(name).text(name || t('lora_none_opt')));
    }
    $sel.val(selected || '');

    if (!list) {
        $note.addClass('cl_bad').text(t('lora_no_conn'));
        return;
    }

    const prof = rt.selectedCgAvatar ? cgProfile(rt.selectedCgAvatar) : null;
    const wf = workflowForProfile(prof);
    const graphText = String(wf?.text || '');
    if (selected && prof && (prof.identity === 'lora' || prof.identity === 'auto') && wf && !graphText.includes('%lora%')) {
        $note.addClass('cl_bad').text(t('lora_ignored', { wf: wf.name }));
        return;
    }
    if (!selected && prof && prof.identity === 'lora') {
        $note.addClass('cl_bad').text(t('lora_missing_req'));
        return;
    }
    if (!selected && wf && graphText.includes('%lora%')) {
        $note.text(t('lora_bypassed', { wf: wf.name }));
        return;
    }
    if (selected && prof && (prof.identity === 'tags' || prof.identity === 'reference')) {
        const label = prof.identity === 'tags' ? t('id_lbl_tags') : t('id_lbl_ref');
        $note.text(t(graphText.includes('%lora%') ? 'lora_skipped_with_bypass' : 'lora_skipped', { label }));
        return;
    }
    if (selected && !list.includes(selected)) {
        $note.addClass('cl_bad').text(t('lora_not_in_list', { selected }));
    } else if (selected) {
        $note.addClass('cl_good').text(t('lora_trigger_hint'));
    } else {
        $note.text(t('lora_avail_n', { n: list.length }));
    }
}

export function refreshApiNote() {
    const from = borrowedFrom();
    const parts = [];
    if (from) {
        const labels = settings().language === 'ru' ? SRC_LABEL.ru : SRC_LABEL.en;
        parts.push(t('api_borrowing', { from: (labels && labels[from]) || from }));
    }
    if (!apiKeyVal()) parts.push(t('api_no_key'));
    else if (!apiModel()) parts.push(t('api_no_model'));
    else parts.push(`${apiModel()} @ ${apiUrl()}`);
    $('#cl_apinote').text(parts.join(' · '));
}

export function refreshInjectUI() {
    const s = settings();
    const inChat = Number(s.position) === extension_prompt_types.IN_CHAT;
    $('#cl_depth').prop('disabled', !inChat).closest('div').css('opacity', inChat ? 1 : 0.4);
    $('#cl_injrole').prop('disabled', !inChat).closest('div').css('opacity', inChat ? 1 : 0.4);
    $('#cl_depthhint').text(inChat
        ? (Number(s.depth) === 0 ? t('depth_zero') : t('depth_n', { n: s.depth }))
        : t('depth_sys'));
}

function setDrawerOpen(drawerEl, isOpen) {
    if (!drawerEl || !isOpen) return;
    const content = drawerEl.querySelector(':scope > .inline-drawer-content');
    const icon = drawerEl.querySelector(':scope > .inline-drawer-toggle .inline-drawer-icon');
    if (content) content.style.display = 'block';
    if (icon) {
        icon.classList.remove('down', 'fa-circle-chevron-down');
        icon.classList.add('up', 'fa-circle-chevron-up');
    }
}

export function bind() {
    const s = settings();

    $('#cl_enabled').prop('checked', s.enabled).on('change', function () {
        s.enabled = !!$(this).prop('checked'); saveSettingsDebounced(); inject();
    });

    $('#cl_lang').val(s.language === 'ru' ? 'ru' : 'en').on('change', function () {
        pickClose(false);
        s.language = String($(this).val() === 'ru' ? 'ru' : 'en');
        saveNow();
        const root = document.querySelector('.character-lens');
        if (!root) return;
        const outerDrawer = root.querySelector(':scope > .inline-drawer');
        const outerContent = outerDrawer?.querySelector(':scope > .inline-drawer-content');
        const outerOpen = !!(outerContent && getComputedStyle(outerContent).display !== 'none');
        const subDrawer = root.querySelector('.tsx-subframe, .inline-drawer .inline-drawer');
        const subContent = subDrawer?.querySelector(':scope > .inline-drawer-content');
        const subOpen = !!(subContent && getComputedStyle(subContent).display !== 'none');

        const fresh = $(buildHtml())[0];
        root.replaceWith(fresh);
        frameSettings(fresh);
        setDrawerOpen(fresh.querySelector(':scope > .inline-drawer'), outerOpen);
        setDrawerOpen(fresh.querySelector('.tsx-subframe, .inline-drawer .inline-drawer'), subOpen);
        bind();
        refreshApiNote();
        refreshInjectUI();
        renderProfile();
        renderCGApi();
        renderCG();
        $('.cl_cg_btn').attr('title', t('cg_btn_title'));
    });

    $('#cl_baseurl').val(s.baseUrl).on('input', function () {
        s.baseUrl = $(this).val(); saveSettingsDebounced(); refreshApiNote();
    });
    $('#cl_apikey').val(s.apiKey).on('input', function () {
        s.apiKey = $(this).val(); saveSettingsDebounced(); refreshApiNote();
    });
    $('#cl_model').val(s.model).on('input', function () {
        s.model = $(this).val(); saveSettingsDebounced(); refreshApiNote();
    });
    $('#cl_temp').val(s.temperature).on('input', function () {
        const v = Number($(this).val());
        s.temperature = Number.isFinite(v) ? v : 0.6;
        $('#cl_tempval').text(s.temperature.toFixed(1));
        saveSettingsDebounced();
    });
    $('#cl_tempval').text(Number(s.temperature).toFixed(1));

    $('#cl_batch').on('click', analyzeMissing);
    $('#cl_restale').on('click', () => analyze());
    $('#cl_test').on('click', async () => {
        const $b = $('#cl_test');
        if ($b.hasClass('disabled')) return;
        if (!apiKeyVal()) { toastr.warning(t('warn_test_nokey')); return; }
        if (!apiModel()) { toastr.warning(t('warn_test_nomodel')); return; }
        $b.addClass('disabled').text(t('btn_testing'));
        try {
            const r = await callAnalyzer('Reply with the single word: ready');
            toastr.success(t('ok_test_reply', { model: esc(apiModel()), reply: esc(r.slice(0, 40)) }));
        } catch (e) {
            toastr.error(esc(e?.message ?? e), t('ext_title'));
        } finally {
            $b.removeClass('disabled').text(t('btn_test'));
        }
    });

    $('#cl_position').val(String(s.position)).on('change', function () {
        s.position = Number($(this).val()); saveSettingsDebounced(); refreshInjectUI(); inject();
    });
    $('#cl_depth').val(s.depth).on('input', function () {
        const v = Math.max(0, Math.min(99, Number($(this).val()) || 0));
        s.depth = v; saveSettingsDebounced(); refreshInjectUI(); inject();
    });
    $('#cl_injrole').val(String(s.role)).on('change', function () {
        s.role = Number($(this).val()); saveSettingsDebounced(); inject();
    });
    $('#cl_maxtokens').val(s.maxTokens).on('input', function () {
        const v = Number($(this).val());
        s.maxTokens = Number.isFinite(v) && v > 0 ? Math.max(200, Math.min(4000, v)) : defaults.maxTokens;
        saveSettingsDebounced();
    }).on('blur', function () { $(this).val(settings().maxTokens); });
    $('#cl_template').val(s.template).on('input', function () {
        s.template = $(this).val(); saveSettingsDebounced();
    });

    $('#cl_member').on('change', function () {
        rt.selectedAvatar = String($(this).val()); renderProfile();
    });
    $('#cl_groupmode').val(s.groupMode).on('change', function () {
        s.groupMode = String($(this).val()); saveSettingsDebounced(); inject();
    });
    $('#cl_off').on('change', function () {
        const avatar = panelAvatar();
        if (!avatar || !s.profiles[avatar]) return;
        s.profiles[avatar].off = !!$(this).prop('checked');
        saveSettingsDebounced(); renderProfile(); inject();
    });

    $('#cl_analyze').on('click', () => analyze());

    let saveTimer = null;
    $('#cl_text').on('input', function () {
        const avatar = panelAvatar();
        if (!avatar) return;
        const text = String($(this).val() ?? '');
        clearTimeout(saveTimer);
        $('#cl_saved').removeClass('on');
        saveTimer = setTimeout(() => {
            const prev = s.profiles[avatar];
            if (!text.trim()) {
                if (prev) { prev.text = ''; saveNow(); inject(); }
            } else {
                s.profiles[avatar] = { ...(prev ?? {}), text: text.trim(), date: new Date().toISOString() };
                saveNow(); inject();
            }
            $('#cl_saved').addClass('on');
            setTimeout(() => $('#cl_saved').removeClass('on'), 1400);
        }, 700);
    });

    $('#cl_delete').on('click', () => {
        const avatar = panelAvatar();
        if (!avatar || !s.profiles[avatar]) return;
        delete s.profiles[avatar];
        saveNow(); renderProfile(); inject();
        toastr.info(t('info_deleted'));
    });

    // ── Scene Art (CG) ──────────────────────────────────────
    $('#cl_img_url').val(s.img.apiUrl).on('input', function () {
        s.img.apiUrl = $(this).val(); saveSettingsDebounced(); renderCGApi();
    });
    $('#cl_img_key').val(s.img.apiKey).on('input', function () {
        s.img.apiKey = $(this).val(); saveSettingsDebounced(); renderCGApi();
    });
    $('#cl_img_model').val(s.img.model).on('input', function () {
        s.img.model = $(this).val(); saveSettingsDebounced(); renderCGApi();
    });
    $('#cl_img_mode').val(s.img.mode || 'auto').on('change', function () {
        s.img.mode = String($(this).val());
        saveSettingsDebounced();
        renderCGApi();
        renderCG();
    });
    $('#cl_cg_promptmodel').val(s.cgPromptModel).on('input', function () {
        s.cgPromptModel = $(this).val(); saveSettingsDebounced();
    });

    let comfyTimer = null;
    $('#cl_comfy_workflow').val(activeWorkflow()?.text ?? '').on('input', function () {
        const wf = activeWorkflow();
        if (!wf) return;
        wf.text = String($(this).val() ?? '');
        renderComfyNote();
        clearTimeout(comfyTimer);
        $('#cl_comfy_saved').removeClass('on');
        comfyTimer = setTimeout(() => { saveNow(); flashSaved('#cl_comfy_saved'); }, 700);
    });

    $('#cl_comfy_pick').on('change', function () {
        s.comfy.activeWorkflow = String($(this).val() ?? '');
        $('#cl_comfy_workflow').val(activeWorkflow()?.text ?? '');
        renderComfyNote();
        saveSettingsDebounced();
    });
    $('#cl_comfy_new').on('click', async function () {
        const name = prompt(t('prompt_wf_new'), t('wf_new_default', { n: s.comfy.workflows.length + 1 }));
        if (name === null) return;
        createWorkflow(name);
        $('#cl_comfy_workflow').val('');
        renderWorkflowPicker(); renderComfyNote();
        await saveNow();
    });
    $('#cl_comfy_rename').on('click', async function () {
        const wf = activeWorkflow();
        if (!wf) return;
        const name = prompt(t('prompt_wf_rename'), wf.name);
        if (name === null || !name.trim()) return;
        wf.name = name.trim();
        renderWorkflowPicker();
        await saveNow();
    });
    $('#cl_comfy_dup').on('click', async function () {
        const wf = activeWorkflow();
        if (!wf) return;
        createWorkflow(t('wf_copy_suffix', { name: wf.name }), wf.text);
        $('#cl_comfy_workflow').val(activeWorkflow()?.text ?? '');
        renderWorkflowPicker(); renderComfyNote();
        await saveNow();
    });
    $('#cl_comfy_del').on('click', async function () {
        const wf = activeWorkflow();
        if (!wf) return;
        if (!confirm(t('confirm_wf_del', { name: wf.name }))) return;
        const orphans = deleteWorkflow(wf.id);
        $('#cl_comfy_workflow').val(activeWorkflow()?.text ?? '');
        renderWorkflowPicker(); renderComfyNote();
        await saveNow();
        const noun = orphans === 1 ? t('noun_char_one') : t('noun_char_many');
        toastr.info(orphans ? t('info_wf_del_orphans', { n: orphans, noun }) : t('info_wf_del'));
    });
    $('#cl_comfy_negative').val(s.comfy.negative).on('input', function () {
        s.comfy.negative = $(this).val(); saveSettingsDebounced();
    });
    $('#cl_comfy_negdefault').on('click', async function () {
        if (String(s.comfy.negative || '').trim() && !confirm(t('confirm_neg_replace'))) return;
        s.comfy.negative = RECOMMENDED_NEGATIVE;
        $('#cl_comfy_negative').val(s.comfy.negative);
        await saveNow();
        toastr.success(t('ok_neg_inserted'));
    });
    $('#cl_comfy_negclear').on('click', async function () {
        if (!String(s.comfy.negative || '').trim()) return;
        s.comfy.negative = '';
        $('#cl_comfy_negative').val('');
        await saveNow();
    });

    $('#cl_comfy_tpl').val(s.comfy.template).on('input', function () {
        s.comfy.template = String($(this).val() ?? '');
        renderTemplateNote();
        saveSettingsDebounced();
    });
    $('#cl_comfy_tplreset').on('click', async function () {
        s.comfy.template = DEFAULT_TAG_TEMPLATE;
        $('#cl_comfy_tpl').val(s.comfy.template);
        renderTemplateNote();
        await saveNow();
    });

    $('#cl_comfy_stylepreset').on('change', async function () {
        const id = $(this).val();
        if (String(s.comfy.style || '').trim() && !confirm(t('confirm_style_replace'))) {
            $(this).val(s.comfy.stylePreset);
            return;
        }
        s.comfy.stylePreset = id;
        s.comfy.style = '';
        $('#cl_comfy_style').val(tagStyleText());
        $('#cl_comfy_stylereset').addClass('off');
        await saveNow();
    });
    $('#cl_comfy_style').val(tagStyleText()).on('input', function () {
        const val = String($(this).val() ?? '');
        s.comfy.style = val.trim() === (TAG_STYLE_PRESETS[s.comfy.stylePreset]?.text ?? '').trim() ? '' : val;
        $('#cl_comfy_stylereset').toggleClass('off', !s.comfy.style.trim());
        saveSettingsDebounced();
    });
    $('#cl_comfy_stylereset').on('click', async function () {
        if (!String(s.comfy.style || '').trim()) return;
        s.comfy.style = '';
        $('#cl_comfy_style').val(tagStyleText());
        $(this).addClass('off');
        await saveNow();
    });

    $('#cl_cg_tags').on('input', function () {
        const avatar = rt.selectedCgAvatar;
        if (!avatar) return;
        cgProfile(avatar).tags = String($(this).val() ?? '');
        renderTagNote('#cl_cg_tagnote', cgProfile(avatar).tags);
        saveSettingsDebounced();
        flashSaved('#cl_cg_saved');
    });
    $('#cl_cg_lora').on('change', async function () {
        const avatar = rt.selectedCgAvatar;
        if (!avatar) return;
        cgProfile(avatar).lora = String($(this).val() ?? '');
        await saveNow();
        renderLoraChoices(cgProfile(avatar).lora);
        flashSaved('#cl_cg_saved');
    });
    $('#cl_cg_lorastr').on('input', function () {
        const avatar = rt.selectedCgAvatar;
        if (!avatar) return;
        const v = Number($(this).val());
        cgProfile(avatar).loraStrength = Number.isFinite(v) ? Math.max(-2, Math.min(3, v)) : 1;
        saveSettingsDebounced();
    }).on('blur', function () {
        if (rt.selectedCgAvatar) $(this).val(cgProfile(rt.selectedCgAvatar).loraStrength);
    });
    $('#cl_cg_identity').on('change', async function () {
        const avatar = rt.selectedCgAvatar;
        if (!avatar) return;
        cgProfile(avatar).identity = String($(this).val() ?? 'auto');
        await saveNow();
        renderLoraChoices(cgProfile(avatar).lora || '');
        flashSaved('#cl_cg_saved');
    });
    $('#cl_cg_workflow').on('change', async function () {
        const avatar = rt.selectedCgAvatar;
        if (!avatar) return;
        cgProfile(avatar).workflowId = String($(this).val() ?? '');
        await saveNow();
        renderLoraChoices(cgProfile(avatar).lora || '');
        flashSaved('#cl_cg_saved');
    });
    $('#cl_cg_ipweight').on('input', function () {
        const avatar = rt.selectedCgAvatar;
        if (!avatar) return;
        const v = Number($(this).val());
        cgProfile(avatar).ipWeight = Number.isFinite(v) ? Math.max(0, Math.min(2, v)) : 0.65;
        saveSettingsDebounced();
    }).on('blur', function () {
        if (rt.selectedCgAvatar) $(this).val(cgProfile(rt.selectedCgAvatar).ipWeight);
    });

    $('#cl_cg_readref').on('click', async function () {
        const $b = $(this);
        if ($b.hasClass('off') || $b.hasClass('disabled')) return;
        const avatar = rt.selectedCgAvatar;
        const prof = avatar ? cgProfile(avatar) : null;
        if (!hasSprite(avatar)) { toastr.warning(t('warn_no_sprite_yet')); return; }
        if (String(prof.tags || '').trim() && !confirm(t('confirm_tags_replace_char'))) return;
        $b.addClass('disabled').find('span').text(t('btn_looking'));
        try {
            const sprite = await loadSprite(avatar);
            if (!sprite) throw new Error(t('err_sprite_lost'));
            const tags = await callVisionTagger(sprite);
            if (!tags) throw new Error(t('err_vision_notags'));
            prof.tags = tags;
            $('#cl_cg_tags').val(tags);
            await saveNow();
            flashSaved('#cl_cg_saved');
            toastr.success(t('ok_tags_char'));
        } catch (e) {
            console.error('[Character Lens] vision tagger', e);
            toastr.error(esc(e?.message ?? e), t('ext_title'));
        } finally {
            $b.removeClass('disabled').find('span').text(t('btn_tags_from_ref'));
        }
    });

    $('#cl_cg_lorarefresh').on('click', async function () {
        rt.comfyLoraCache = null;
        const list = await comfyLoraList({ force: true });
        renderLoraChoices(rt.selectedCgAvatar ? cgProfile(rt.selectedCgAvatar).lora : '');
        toastr[list ? 'success' : 'warning'](list ? t('ok_lora_found', { n: list.length }) : t('warn_comfy_no_answer'));
    });
    $('#cl_comfy_timeout').val(s.comfy.timeout).on('input', function () {
        const v = Number($(this).val());
        s.comfy.timeout = Number.isFinite(v) && v > 0 ? Math.max(30, Math.min(1200, v)) : defaults.comfy.timeout;
        saveSettingsDebounced();
    }).on('blur', function () { $(this).val(settings().comfy.timeout); });

    async function insertExample($b, labelKey, build, requiredNodes) {
        if ($b.hasClass('disabled')) return;
        if (!activeWorkflow()) createWorkflow(t('wf_new_default', { n: 1 }));
        const wf = activeWorkflow();
        if (String(wf.text || '').trim() && !confirm(t('confirm_wf_example', { name: wf.name }))) return;
        $b.addClass('disabled').text(t('btn_reading_comfy'));
        let info = null;
        try {
            if (requiredNodes?.length) {
                const check = await comfyCheckNodes(requiredNodes);
                info = check.info ?? null;
                if (!check.reachable) {
                    toastr.warning(t('warn_comfy_unreach_nodes'));
                } else if (!check.ok) {
                    toastr.error(t('err_comfy_missing_nodes', { missing: esc(check.missing.join(', ')), pkg: esc(packageFor(check.missing)) }), t('ext_title'), { timeOut: 14000 });
                    return;
                }
            }
            const ckpt = await comfyFirstCheckpoint();
            wf.text = build(ckpt || 'PUT-YOUR-CHECKPOINT-HERE.safetensors', info);
            $('#cl_comfy_workflow').val(wf.text);
            await saveNow();
            renderWorkflowPicker();
            renderComfyNote();
            flashSaved('#cl_comfy_saved');
            toastr[ckpt ? 'success' : 'info'](ckpt ? t('ok_example_ckpt', { ckpt: esc(ckpt) }) : t('info_example_nockpt'));
        } finally {
            $b.removeClass('disabled').text(t(labelKey));
        }
    }
    $('#cl_comfy_example').on('click', function () {
        insertExample($(this), 'btn_ex_plain', comfyExampleWorkflow, null);
    });
    $('#cl_comfy_examplelora').on('click', function () {
        insertExample($(this), 'btn_ex_lora', comfyLoraWorkflow, ['LoraLoader']);
    });
    $('#cl_comfy_exampleip').on('click', function () {
        insertExample($(this), 'btn_ex_ip', comfyIPAdapterWorkflow, ['IPAdapterUnifiedLoader', 'IPAdapterAdvanced', 'LoadImage']);
    });
    $('#cl_comfy_examplehires').on('click', function () {
        insertExample($(this), 'btn_ex_hires', comfyHiresWorkflow, ['LatentUpscaleBy', 'LoraLoader']);
    });
    $('#cl_comfy_exampleregion').on('click', function () {
        insertExample($(this), 'btn_ex_region', comfyRegionalWorkflow, ['ConditioningSetAreaPercentage', 'ConditioningCombine', 'LoraLoader']);
    });
    $('#cl_comfy_exampleface').on('click', function () {
        insertExample($(this), 'btn_ex_face', comfyFaceDetailerWorkflow, ['FaceDetailer', 'UltralyticsDetectorProvider']);
    });
    $('#cl_comfy_clear').on('click', async function () {
        const wf = activeWorkflow();
        if (!wf || !String(wf.text || '').trim()) return;
        if (!confirm(t('confirm_wf_clear', { name: wf.name }))) return;
        wf.text = '';
        $('#cl_comfy_workflow').val('');
        await saveNow();
        renderComfyNote();
    });
    $('#cl_cg_preset').on('change', function () {
        s.cgPreset = String($(this).val()); saveSettingsDebounced(); renderCGPresetText();
    });
    $('#cl_cg_style').val(s.cgStyle).on('input', function () {
        s.cgStyle = $(this).val(); saveSettingsDebounced();
    });

    let cgPresetTimer = null;
    $('#cl_cg_presettext').on('input', function () {
        const id = settings().cgPreset;
        const val = String($(this).val() ?? '');
        clearTimeout(cgPresetTimer);
        cgPresetTimer = setTimeout(() => {
            const def = cgPresetDefaultText(id);
            if (val.trim() === def.trim()) delete s.cgPresetOverrides[id];
            else s.cgPresetOverrides[id] = val;
            saveNow();
            $('#cl_cg_reset').toggleClass('off', val.trim() === def.trim());
            flashSaved('#cl_cg_preset_saved');
        }, 600);
    });
    $('#cl_cg_reset').on('click', function () {
        if ($(this).hasClass('off')) return;
        const id = settings().cgPreset;
        delete s.cgPresetOverrides[id];
        saveNow();
        renderCGPresetText();
        toastr.info(t('info_preset_reset'));
    });

    $('#cl_cg_member').on('change', function () {
        rt.selectedCgAvatar = String($(this).val());
        rt.cgPinnedAvatar = rt.selectedCgAvatar;
        renderCG();
    });
    $(document).off('click.cl_unpin').on('click.cl_unpin', '#cl_cg_unpin', function (e) {
        e.preventDefault();
        rt.cgPinnedAvatar = null;
        renderCG();
    });
    $('#cl_cg_analyze').on('click', () => analyzeAppearance());

    $('#cl_cg_spritepick').on('click', () => $('#cl_cg_spritefile').trigger('click'));
    $('#cl_cg_spritefile').on('change', async function () {
        const file = this.files?.[0];
        this.value = '';   // так тот же файл можно выбрать снова после «Убрать»
        const avatar = rt.selectedCgAvatar;
        if (!file || !avatar) return;
        try {
            const dataUrl = await resizeImageFile(file);
            await setSprite(avatar, dataUrl);
            await saveNow();
            renderCG();
            flashSaved('#cl_cg_saved');
        } catch (e) {
            toastr.error(esc(e?.message ?? e), t('ext_title'));
        }
    });
    $('#cl_cg_spriteclear').on('click', async () => {
        const avatar = rt.selectedCgAvatar;
        if (!avatar) return;
        await clearSprite(avatar);
        await saveNow();
        renderCG();
        flashSaved('#cl_cg_saved');
    });

    // ── the persona block: the other person in the scene ──
    $('#cl_persona_upload').on('click', () => $('#cl_persona_file').trigger('click'));
    $('#cl_persona_file').on('change', async function () {
        const file = this.files?.[0];
        this.value = '';
        if (!file) return;
        try {
            await setSprite(PERSONA_KEY, await resizeImageFile(file));
            await saveNow();
            renderPersona();
            flashSaved('#cl_persona_saved');
        } catch (e) {
            toastr.error(esc(e?.message ?? e), t('ext_title'));
        }
    });
    $('#cl_persona_clear').on('click', async () => {
        await clearSprite(PERSONA_KEY);
        await saveNow();
        renderPersona();
        flashSaved('#cl_persona_saved');
    });
    $('#cl_persona_mode').on('change', async function () {
        s.partnerMode = String($(this).val() ?? 'auto');
        await saveNow();
        flashSaved('#cl_persona_saved');
    });
    let personaTimer = null;
    const personaField = (sel, key) => $(sel).on('input', function () {
        cgProfile(PERSONA_KEY)[key] = String($(this).val() ?? '');
        if (key === 'tags') renderTagNote('#cl_persona_tagnote', cgProfile(PERSONA_KEY).tags);
        clearTimeout(personaTimer);
        personaTimer = setTimeout(() => { saveNow(); flashSaved('#cl_persona_saved'); }, 500);
    });
    personaField('#cl_persona_desc', 'desc');
    personaField('#cl_persona_tags', 'tags');

    $('#cl_persona_frompersona').on('click', async function () {
        const text = String(personaDescriptionText() || '').trim();
        if (!text) {
            toastr.warning(t('warn_no_persona_st'));
            return;
        }
        const persona = cgProfile(PERSONA_KEY);
        if (persona.desc?.trim() && !confirm(t('confirm_persona_replace'))) return;
        persona.desc = text;
        $('#cl_persona_desc').val(text);
        await saveNow();
        flashSaved('#cl_persona_saved');
        toastr.success(t('ok_persona_copied'));
    });

    $('#cl_persona_readref').on('click', async function () {
        const $b = $(this);
        if ($b.hasClass('off') || $b.hasClass('disabled')) return;
        const persona = cgProfile(PERSONA_KEY);
        if (String(persona.tags || '').trim() && !confirm(t('confirm_tags_replace_partner'))) return;
        $b.addClass('disabled').find('span').text(t('btn_looking'));
        try {
            const sprite = await loadSprite(PERSONA_KEY);
            if (!sprite) throw new Error(t('err_sprite_lost'));
            const tags = await callVisionTagger(sprite);
            if (!tags) throw new Error(t('err_vision_notags'));
            persona.tags = tags;
            $('#cl_persona_tags').val(tags);
            await saveNow();
            flashSaved('#cl_persona_saved');
            toastr.success(t('ok_tags_partner'));
        } catch (e) {
            console.error('[Character Lens] persona vision tagger', e);
            toastr.error(esc(e?.message ?? e), t('ext_title'));
        } finally {
            $b.removeClass('disabled').find('span').text(t('btn_tags_from_ref'));
        }
    });

    let cgDescTimer = null;
    $('#cl_cg_desc').on('input', function () {
        const avatar = rt.selectedCgAvatar;
        if (!avatar) return;
        const val = String($(this).val() ?? '');
        clearTimeout(cgDescTimer);
        cgDescTimer = setTimeout(() => {
            cgProfile(avatar).desc = val;
            saveNow();
            flashSaved('#cl_cg_saved');
        }, 500);
    });
    $('#cl_cg_mode').on('change', function () {
        const avatar = rt.selectedCgAvatar;
        if (!avatar) return;
        cgProfile(avatar).mode = String($(this).val());
        saveNow(); flashSaved('#cl_cg_saved');
    });
}

export function frameSettings(root) {
    if (!root) return;
    enhanceNumberInputs(root);
    root.querySelectorAll('.inline-drawer-content').forEach(content => {
        if (content.dataset.framed) return;
        content.dataset.framed = '1';
        let box = null;
        [...content.children].forEach(el => {
            if (el.tagName === 'H4') {
                box = document.createElement('div');
                box.className = 'tsx-frame';
                content.insertBefore(box, el);
                el.classList.add('tsx-framehead');
                box.appendChild(el);
                return;
            }
            if (el.tagName === 'HR' && el.classList.contains('sysHR')) { el.remove(); return; }
            if (el.classList.contains('inline-drawer')) { el.classList.add('tsx-subframe'); box = null; return; }
            if (!box && content.querySelector(':scope > .tsx-frame, :scope > .tsx-subframe')) {
                box = document.createElement('div');
                box.className = 'tsx-frame tsx-loose';
                content.insertBefore(box, el);
            }
            if (box) box.appendChild(el);
        });
    });
}
