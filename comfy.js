import { COMFY_TOKENS } from './constants.js';
import { rt, esc, settings, workflowList, t } from './state.js';
import { comfyBase } from './api.js';

export function comfySleep(ms) { return new Promise(r => setTimeout(r, ms)); }

/* Removes the LoRA loader from a graph for a character who has no LoRA, instead of
   refusing to draw. An empty lora_name fails ComfyUI's validation, and the API format
   has no "bypass" flag, so the node is spliced out by hand: everything that read its
   outputs is pointed at whatever fed its inputs. A LoraLoader passes MODEL through
   from `model` and CLIP from `clip`, so the mapping is exact rather than a guess.
   Only nodes carrying OUR %lora% placeholder are touched — a LoRA the person wired in
   deliberately, with a filename of their own, is none of this function's business. */
export function comfyBypassLora(graph) {
    const passthrough = new Map();
    for (const [id, node] of Object.entries(graph)) {
        const type = node?.class_type;
        if (type !== 'LoraLoader' && type !== 'LoraLoaderModelOnly') continue;
        if (node?.inputs?.lora_name !== '%lora%') continue;
        const model = node.inputs.model;
        const clip = node.inputs.clip;
        if (!Array.isArray(model)) continue;                                  // nothing to splice to
        if (type === 'LoraLoader' && !Array.isArray(clip)) continue;
        passthrough.set(String(id), type === 'LoraLoader' ? { 0: model, 1: clip } : { 0: model });
    }
    if (!passthrough.size) return 0;

    const isLink = (v) => Array.isArray(v) && v.length === 2 && typeof v[1] === 'number';
    // loaders can be daisy-chained, so follow the trail until it leaves the removed set
    const resolve = (link, depth = 0) => {
        if (!isLink(link) || depth > 32) return link;
        const target = passthrough.get(String(link[0]));
        if (!target || target[link[1]] === undefined) return link;
        return resolve(target[link[1]], depth + 1);
    };
    for (const [id, node] of Object.entries(graph)) {
        if (passthrough.has(id) || !node?.inputs) continue;
        for (const k of Object.keys(node.inputs)) {
            if (isLink(node.inputs[k])) node.inputs[k] = resolve(node.inputs[k]);
        }
    }
    for (const id of passthrough.keys()) delete graph[id];
    return passthrough.size;
}

export function comfyFillWorkflow(text, { prompt, promptA, promptB, promptScene, negative, imageName, lora, loraStrength, ipWeight, bypassLora }) {
    let graph;
    try {
        graph = JSON.parse(text);
    } catch (e) {
        throw new Error(t('err_comfy_badjson', { msg: e.message }));
    }
    if (!graph || typeof graph !== 'object' || Array.isArray(graph)) {
        throw new Error(t('err_comfy_notobj'));
    }
    if (Array.isArray(graph.nodes)) {
        throw new Error(t('err_comfy_editor'));
    }

    // done before substitution, while the placeholder is still recognisable
    const bypassed = bypassLora ? comfyBypassLora(graph) : 0;

    const counts = { '%prompt%': 0, '%prompt_a%': 0, '%prompt_b%': 0, '%prompt_scene%': 0, '%negative%': 0, '%seed%': 0, '%image%': 0, '%lora%': 0, '%lora_strength%': 0, '%ipadapter_weight%': 0 };
    const values = {
        '%prompt%': String(prompt ?? ''),
        // a regional workflow that is handed a one-person scene simply gets an empty
        // partner branch, which contributes nothing rather than breaking
        '%prompt_a%': String(promptA ?? prompt ?? ''),
        '%prompt_b%': String(promptB ?? ''),
        '%prompt_scene%': String(promptScene ?? ''),
        '%negative%': String(negative ?? ''),
        '%image%': String(imageName ?? ''),
        '%lora%': String(lora ?? ''),
    };
    const seed = Math.floor(Math.random() * 1_000_000_000_000_000);
    const strength = Number.isFinite(Number(loraStrength)) ? Number(loraStrength) : 1;
    const ipw = Number.isFinite(Number(ipWeight)) ? Number(ipWeight) : 0.65;
    const numbers = { '%seed%': seed, '%lora_strength%': strength, '%ipadapter_weight%': ipw };

    const walk = (node) => {
        if (Array.isArray(node)) {
            for (let i = 0; i < node.length; i++) {
                if (typeof node[i] === 'string') node[i] = swap(node[i]);
                else walk(node[i]);
            }
            return;
        }
        if (node && typeof node === 'object') {
            for (const k of Object.keys(node)) {
                if (typeof node[k] === 'string') node[k] = swap(node[k]);
                else walk(node[k]);
            }
        }
    };
    const swap = (str) => {
        // whole value is a number token: hand back a number, not "12345" — KSampler
        // and the IPAdapter nodes both reject a numeric input arriving as a string
        if (numbers[str] !== undefined) { counts[str]++; return numbers[str]; }
        let out = str;
        for (const t of COMFY_TOKENS) {
            if (numbers[t] !== undefined) continue;
            if (out.includes(t)) { counts[t] += out.split(t).length - 1; out = out.split(t).join(values[t]); }
        }
        // embedded in a longer string there is no choice but to print the number
        for (const [t, v] of Object.entries(numbers)) {
            if (out.includes(t)) { counts[t] += out.split(t).length - 1; out = out.split(t).join(String(v)); }
        }
        return out;
    };
    walk(graph);

    if (!counts['%prompt%'] && !counts['%prompt_a%']) {
        throw new Error(t('err_comfy_noprompt'));
    }
    if (counts['%lora%'] && !values['%lora%']) {
        throw new Error(t(bypassLora ? 'err_comfy_nolora_bypass' : 'err_comfy_nolora'));
    }
    return { graph, counts, seed, bypassed };
}

export async function comfyUploadReference(base, dataUrl) {
    const blob = await (await fetch(dataUrl)).blob();
    const form = new FormData();
    form.append('image', blob, `character-lens-reference.png`);
    form.append('type', 'input');
    form.append('overwrite', 'true');   // one slot, reused, instead of littering input/
    const resp = await fetch(`${base}/upload/image`, { method: 'POST', body: form });
    if (!resp.ok) throw new Error(t('err_comfy_upload', { status: resp.status }));
    const data = await resp.json();
    if (!data?.name) throw new Error(t('err_comfy_upload_noname'));
    return data.subfolder ? `${data.subfolder}/${data.name}` : data.name;
}

export async function callComfyUI(promptText, spriteDataUrl, extras = {}) {
    const s = settings();
    const base = comfyBase();
    if (!base) throw new Error(t('err_comfy_nourl'));

    const wf = extras.workflow ?? workflowList()[0] ?? null;
    if (!wf) throw new Error(t('err_comfy_nowf'));
    const text = String(wf.text || '').trim();
    if (!text) throw new Error(t('err_comfy_emptywf', { name: wf.name }));

    const identity = extras.identity || 'auto';
    const wantsReference = identity === 'auto' || identity === 'reference';
    const chosenLora = String(extras.lora || '');

    const useLora = (identity === 'lora' || identity === 'auto') && !!chosenLora;
    if (identity === 'lora' && !chosenLora) {
        throw new Error(t('err_comfy_req_lora'));
    }

    // uploading a reference the graph has nowhere to put is just a wasted round trip
    let imageName = '';
    if (spriteDataUrl && wantsReference && text.includes('%image%')) {
        imageName = await comfyUploadReference(base, spriteDataUrl);
    }
    if (identity === 'reference' && text.includes('%image%') && !imageName) {
        throw new Error(t('err_comfy_req_ref'));
    }

    const { graph, counts, bypassed } = comfyFillWorkflow(text, {
        prompt: promptText,
        promptA: extras.promptA,
        promptB: extras.promptB,
        promptScene: extras.promptScene,
        negative: s.comfy.negative || '',
        imageName,
        lora: useLora ? chosenLora : '',
        loraStrength: extras.loraStrength,
        ipWeight: extras.ipWeight,
        bypassLora: !useLora,
    });

    if (useLora && !counts['%lora%']) {
        toastr.warning(t('warn_comfy_missing_lora', { name: esc(wf.name) }), t('ext_title'), { timeOut: 12000 });
    }
    if (spriteDataUrl && wantsReference && !text.includes('%image%')) {
        toastr.warning(t('warn_comfy_missing_ref', { name: esc(wf.name) }), t('ext_title'), { timeOut: 12000 });
    }
    console.debug('[Character Lens] ComfyUI graph sent', { workflow: wf.name, lora: useLora ? chosenLora : null, bypassedLoraNodes: bypassed, counts, graph });

    const clientId = 'character-lens-' + Math.random().toString(36).slice(2, 10);
    let resp;
    try {
        resp = await fetch(`${base}/prompt`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prompt: graph, client_id: clientId }),
        });
    } catch (e) {
        throw new Error(t('err_comfy_reach', { base }));
    }
    if (!resp.ok) {
        let detail = '';
        try {
            const err = await resp.json();
            const node = err?.node_errors && Object.values(err.node_errors)[0];
            detail = node?.errors?.[0]?.message || err?.error?.message || err?.error || '';
        } catch (e) { /* ComfyUI answers with plain text on some failures */ }
        throw new Error(t('err_comfy_reject', { status: resp.status, detail }).trim());
    }
    const queued = await resp.json();
    const promptId = queued?.prompt_id;
    if (!promptId) throw new Error(t('err_comfy_nopromptid'));
    if (queued?.node_errors && Object.keys(queued.node_errors).length) {
        const first = Object.entries(queued.node_errors)[0];
        throw new Error(t('err_comfy_node', { node: first[0], msg: first[1]?.errors?.[0]?.message || t('comfy_see_console') }));
    }

    const deadline = Date.now() + (Number(s.comfy.timeout) || 240) * 1000;
    while (Date.now() < deadline) {
        await comfySleep(1200);
        let entry;
        try {
            const h = await fetch(`${base}/history/${encodeURIComponent(promptId)}`);
            if (!h.ok) continue;
            entry = (await h.json())?.[promptId];
        } catch (e) { continue; }
        if (!entry) continue;

        const status = entry.status?.status_str;
        if (status === 'error') {
            const msg = entry.status?.messages?.find(m => m?.[0] === 'execution_error')?.[1];
            throw new Error(t('err_comfy_exec', { msg: msg?.exception_message || t('comfy_see_tb') }));
        }
        for (const out of Object.values(entry.outputs || {})) {
            const img = out?.images?.[0];
            if (!img?.filename) continue;
            const q = new URLSearchParams({
                filename: img.filename,
                subfolder: img.subfolder || '',
                type: img.type || 'output',
            });
            return `${base}/view?${q.toString()}`;
        }
        if (entry.status?.completed) {
            throw new Error(t('err_comfy_noimg'));
        }
    }
    throw new Error(t('err_comfy_timeout', { sec: Number(s.comfy.timeout) || 240 }));
}

export function comfyExampleWorkflow(ckpt) {
    return JSON.stringify({
        '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: ckpt } },
        '2': { class_type: 'CLIPTextEncode', inputs: { text: '%prompt%', clip: ['1', 1] } },
        '3': { class_type: 'CLIPTextEncode', inputs: { text: '%negative%', clip: ['1', 1] } },
        '4': { class_type: 'EmptyLatentImage', inputs: { width: 1216, height: 832, batch_size: 1 } },
        '5': {
            class_type: 'KSampler',
            inputs: {
                seed: '%seed%', steps: 28, cfg: 6, sampler_name: 'dpmpp_2m', scheduler: 'karras',
                denoise: 1, model: ['1', 0], positive: ['2', 0], negative: ['3', 0], latent_image: ['4', 0],
            },
        },
        '6': { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
        '7': { class_type: 'SaveImage', inputs: { filename_prefix: 'CharacterLens', images: ['6', 0] } },
    }, null, 2);
}

export function comfyLoraWorkflow(ckpt) {
    return JSON.stringify({
        '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: ckpt } },
        '8': {
            class_type: 'LoraLoader',
            inputs: {
                lora_name: '%lora%', strength_model: '%lora_strength%', strength_clip: '%lora_strength%',
                model: ['1', 0], clip: ['1', 1],
            },
        },
        '2': { class_type: 'CLIPTextEncode', inputs: { text: '%prompt%', clip: ['8', 1] } },
        '3': { class_type: 'CLIPTextEncode', inputs: { text: '%negative%', clip: ['8', 1] } },
        '4': { class_type: 'EmptyLatentImage', inputs: { width: 1216, height: 832, batch_size: 1 } },
        '5': {
            class_type: 'KSampler',
            inputs: {
                seed: '%seed%', steps: 28, cfg: 6, sampler_name: 'dpmpp_2m', scheduler: 'karras',
                denoise: 1, model: ['8', 0], positive: ['2', 0], negative: ['3', 0], latent_image: ['4', 0],
            },
        },
        '6': { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
        '7': { class_type: 'SaveImage', inputs: { filename_prefix: 'CharacterLens', images: ['6', 0] } },
    }, null, 2);
}

export function comfyRegionalWorkflow(ckpt) {
    return JSON.stringify({
        '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: ckpt } },
        '8': {
            class_type: 'LoraLoader',
            inputs: {
                lora_name: '%lora%', strength_model: '%lora_strength%', strength_clip: '%lora_strength%',
                model: ['1', 0], clip: ['1', 1],
            },
        },
        '2': { class_type: 'CLIPTextEncode', inputs: { text: '%prompt_scene%', clip: ['1', 1] } },
        '20': { class_type: 'CLIPTextEncode', inputs: { text: '%prompt_a%', clip: ['8', 1] } },
        '21': { class_type: 'CLIPTextEncode', inputs: { text: '%prompt_b%', clip: ['1', 1] } },
        '22': { class_type: 'ConditioningSetAreaPercentage', inputs: { conditioning: ['2', 0], width: 1, height: 1, x: 0, y: 0, strength: 0.4 } },
        '23': { class_type: 'ConditioningSetAreaPercentage', inputs: { conditioning: ['20', 0], width: 0.55, height: 1, x: 0, y: 0, strength: 1 } },
        '24': { class_type: 'ConditioningSetAreaPercentage', inputs: { conditioning: ['21', 0], width: 0.55, height: 1, x: 0.45, y: 0, strength: 1 } },
        '25': { class_type: 'ConditioningCombine', inputs: { conditioning_1: ['22', 0], conditioning_2: ['23', 0] } },
        '26': { class_type: 'ConditioningCombine', inputs: { conditioning_1: ['25', 0], conditioning_2: ['24', 0] } },
        '3': { class_type: 'CLIPTextEncode', inputs: { text: '%negative%', clip: ['1', 1] } },
        '4': { class_type: 'EmptyLatentImage', inputs: { width: 1216, height: 832, batch_size: 1 } },
        '5': {
            class_type: 'KSampler',
            inputs: {
                seed: '%seed%', steps: 28, cfg: 6, sampler_name: 'dpmpp_2m', scheduler: 'karras',
                denoise: 1, model: ['8', 0], positive: ['26', 0], negative: ['3', 0], latent_image: ['4', 0],
            },
        },
        '6': { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
        '7': { class_type: 'SaveImage', inputs: { filename_prefix: 'CharacterLens', images: ['6', 0] } },
    }, null, 2);
}

export function comfyHiresWorkflow(ckpt) {
    return JSON.stringify({
        '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: ckpt } },
        '8': {
            class_type: 'LoraLoader',
            inputs: {
                lora_name: '%lora%', strength_model: '%lora_strength%', strength_clip: '%lora_strength%',
                model: ['1', 0], clip: ['1', 1],
            },
        },
        '2': { class_type: 'CLIPTextEncode', inputs: { text: '%prompt%', clip: ['8', 1] } },
        '3': { class_type: 'CLIPTextEncode', inputs: { text: '%negative%', clip: ['8', 1] } },
        '4': { class_type: 'EmptyLatentImage', inputs: { width: 832, height: 1216, batch_size: 1 } },
        '5': {
            class_type: 'KSampler',
            inputs: {
                seed: '%seed%', steps: 28, cfg: 6, sampler_name: 'dpmpp_2m', scheduler: 'karras',
                denoise: 1, model: ['8', 0], positive: ['2', 0], negative: ['3', 0], latent_image: ['4', 0],
            },
        },
        '20': { class_type: 'LatentUpscaleBy', inputs: { samples: ['5', 0], upscale_method: 'nearest-exact', scale_by: 1.5 } },
        '21': {
            class_type: 'KSampler',
            inputs: {
                seed: '%seed%', steps: 14, cfg: 6, sampler_name: 'dpmpp_2m', scheduler: 'karras',
                denoise: 0.45, model: ['8', 0], positive: ['2', 0], negative: ['3', 0], latent_image: ['20', 0],
            },
        },
        '6': { class_type: 'VAEDecode', inputs: { samples: ['21', 0], vae: ['1', 2] } },
        '7': { class_type: 'SaveImage', inputs: { filename_prefix: 'CharacterLens', images: ['6', 0] } },
    }, null, 2);
}

export function comfyDefaultInputs(info, nodeName) {
    const required = info?.[nodeName]?.input?.required ?? {};
    const out = {};
    for (const [name, spec] of Object.entries(required)) {
        if (!Array.isArray(spec)) continue;
        const [type, opts] = spec;
        if (opts && Object.prototype.hasOwnProperty.call(opts, 'default')) out[name] = opts.default;
        else if (Array.isArray(type) && type.length) out[name] = type[0];
    }
    return out;
}

export function comfyFaceDetailerWorkflow(ckpt, info) {
    const detectorModels = info?.UltralyticsDetectorProvider?.input?.required?.model_name?.[0] ?? [];
    const bbox = detectorModels.find(m => String(m).startsWith('bbox/')) ?? detectorModels[0];
    if (!bbox) {
        throw new Error(t('err_comfy_nodet'));
    }
    const detailer = comfyDefaultInputs(info, 'FaceDetailer');
    return JSON.stringify({
        '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: ckpt } },
        '8': {
            class_type: 'LoraLoader',
            inputs: {
                lora_name: '%lora%', strength_model: '%lora_strength%', strength_clip: '%lora_strength%',
                model: ['1', 0], clip: ['1', 1],
            },
        },
        '2': { class_type: 'CLIPTextEncode', inputs: { text: '%prompt%', clip: ['8', 1] } },
        '3': { class_type: 'CLIPTextEncode', inputs: { text: '%negative%', clip: ['8', 1] } },
        '4': { class_type: 'EmptyLatentImage', inputs: { width: 832, height: 1216, batch_size: 1 } },
        '5': {
            class_type: 'KSampler',
            inputs: {
                seed: '%seed%', steps: 28, cfg: 6, sampler_name: 'dpmpp_2m', scheduler: 'karras',
                denoise: 1, model: ['8', 0], positive: ['2', 0], negative: ['3', 0], latent_image: ['4', 0],
            },
        },
        '6': { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
        '30': { class_type: 'UltralyticsDetectorProvider', inputs: { model_name: bbox } },
        '31': {
            class_type: 'FaceDetailer',
            inputs: {
                ...detailer,
                seed: '%seed%',
                denoise: 0.5,
                image: ['6', 0], model: ['8', 0], clip: ['8', 1], vae: ['1', 2],
                positive: ['2', 0], negative: ['3', 0], bbox_detector: ['30', 0],
            },
        },
        '7': { class_type: 'SaveImage', inputs: { filename_prefix: 'CharacterLens', images: ['31', 0] } },
    }, null, 2);
}

export function packageFor(missing) {
    const names = missing.join(' ');
    const packs = [];
    if (/IPAdapter/.test(names)) packs.push('ComfyUI_IPAdapter_plus');
    if (/UltralyticsDetectorProvider/.test(names)) packs.push('ComfyUI-Impact-Subpack');
    if (/FaceDetailer|Detailer|SEGS/.test(names)) packs.push('ComfyUI-Impact-Pack');
    return packs.length ? packs.join(' and ') : t('comfy_pack_fallback');
}

export function comfyIPAdapterWorkflow(ckpt) {
    return JSON.stringify({
        '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: ckpt } },
        '2': { class_type: 'CLIPTextEncode', inputs: { text: '%prompt%', clip: ['1', 1] } },
        '3': { class_type: 'CLIPTextEncode', inputs: { text: '%negative%', clip: ['1', 1] } },
        '4': { class_type: 'EmptyLatentImage', inputs: { width: 1216, height: 832, batch_size: 1 } },
        '10': { class_type: 'LoadImage', inputs: { image: '%image%', upload: 'image' } },
        '11': { class_type: 'IPAdapterUnifiedLoader', inputs: { model: ['1', 0], preset: 'PLUS (high strength)' } },
        '12': {
            class_type: 'IPAdapterAdvanced',
            inputs: {
                model: ['11', 0], ipadapter: ['11', 1], image: ['10', 0],
                weight: '%ipadapter_weight%', weight_type: 'linear', combine_embeds: 'concat',
                start_at: 0, end_at: 1, embeds_scaling: 'V only',
            },
        },
        '5': {
            class_type: 'KSampler',
            inputs: {
                seed: '%seed%', steps: 28, cfg: 6, sampler_name: 'dpmpp_2m', scheduler: 'karras',
                denoise: 1, model: ['12', 0], positive: ['2', 0], negative: ['3', 0], latent_image: ['4', 0],
            },
        },
        '6': { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
        '7': { class_type: 'SaveImage', inputs: { filename_prefix: 'CharacterLens', images: ['6', 0] } },
    }, null, 2);
}

export async function comfyCheckNodes(names) {
    const base = comfyBase();
    if (!base) return { ok: false, missing: names, reachable: false };
    try {
        const r = await fetch(`${base}/object_info`);
        if (!r.ok) return { ok: false, missing: names, reachable: false };
        const info = await r.json();
        const missing = names.filter(n => !info[n]);
        return { ok: !missing.length, missing, reachable: true, info };
    } catch (e) {
        return { ok: false, missing: names, reachable: false };
    }
}

export async function comfyFirstCheckpoint() {
    const base = comfyBase();
    if (!base) return null;
    try {
        const r = await fetch(`${base}/object_info/CheckpointLoaderSimple`);
        if (!r.ok) return null;
        const info = await r.json();
        const list = info?.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0];
        return Array.isArray(list) && list.length ? String(list[0]) : null;
    } catch (e) { return null; }
}

export async function comfyLoraList({ force = false } = {}) {
    if (rt.comfyLoraCache && !force) return rt.comfyLoraCache;
    const base = comfyBase();
    if (!base) return null;
    try {
        const r = await fetch(`${base}/object_info/LoraLoader`);
        if (!r.ok) return null;
        const info = await r.json();
        const list = info?.LoraLoader?.input?.required?.lora_name?.[0];
        if (!Array.isArray(list)) return null;
        rt.comfyLoraCache = list.map(String);
        return rt.comfyLoraCache;
    } catch (e) { return null; }
}
