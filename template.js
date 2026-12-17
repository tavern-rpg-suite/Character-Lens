import { LANGUAGES } from './locales/i18n.js';
import { t, esc, settings } from './state.js';

export function buildHtml() {
    const lang = settings().language === 'ru' ? 'ru' : 'en';
    const langOpts = LANGUAGES.map(l => `<option value="${l.id}" ${l.id === lang ? 'selected' : ''}>${esc(l.name)}</option>`).join('');
    return `
<div class="character-lens">
  <div class="inline-drawer">
    <div class="inline-drawer-toggle inline-drawer-header">
      <b><i class="fa-solid fa-magnifying-glass"></i> ${esc(t('ext_title'))}</b>
      <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
    </div>
    <div class="inline-drawer-content">

      <label class="checkbox_label">
        <input id="cl_enabled" type="checkbox">
        <span>${esc(t('lbl_enabled'))}</span>
      </label>
      <div class="cl_row" style="margin-top:6px;">
        <div>
          <label for="cl_lang">${esc(t('lbl_lang'))}</label>
          <select id="cl_lang" class="text_pole">${langOpts}</select>
        </div>
      </div>

      <hr class="sysHR">
      <h4>🔌 ${esc(t('sec_analyzer_api'))}</h4>
      <small>${esc(t('hint_analyzer_api'))}</small>
      <div class="flex-container alignitemscenter flexgap5 margin-b-10">
        <input type="text" id="cl_baseurl" class="text_pole flex1" placeholder="${esc(t('ph_baseurl'))}">
      </div>
      <div class="flex-container alignitemscenter flexgap5 margin-b-10">
        <input type="password" id="cl_apikey" class="text_pole flex1" placeholder="${esc(t('ph_apikey'))}">
      </div>
      <div class="flex-container alignitemscenter flexgap5 margin-b-10">
        <input type="text" id="cl_model" class="text_pole flex1" placeholder="${esc(t('ph_model'))}">
      </div>
      <div class="flex-container alignitemscenter flexgap5 margin-b-10">
        <label style="min-width:110px;">${esc(t('lbl_temp'))}</label>
        <input type="range" id="cl_temp" min="0" max="2" step="0.1" style="flex:1;">
        <span id="cl_tempval" style="min-width:30px;text-align:right;"></span>
      </div>
      <div class="cl_buttons">
        <div id="cl_test" class="menu_button">${esc(t('btn_test'))}</div>
      </div>
      <small id="cl_apinote"></small>
      <div id="cl_stale" class="cl_warn" style="display:none;">
        <span>${esc(t('stale_msg'))}</span>
        <div id="cl_restale" class="cl_mini">${esc(t('btn_rewrite'))}</div>
      </div>

      <div id="cl_batch_row" class="cl_batch" style="display:none;">
        <div id="cl_batch" class="cl_mini wide"><i class="fa-solid fa-users"></i> ${esc(t('btn_batch'))}</div>
        <small id="cl_batchnote"></small>
      </div>
      <div id="cl_group_row" class="cl_row" style="display:none">
        <div>
          <label for="cl_member">${esc(t('lbl_member'))}</label>
          <select id="cl_member" class="text_pole"></select>
        </div>
        <div>
          <label for="cl_groupmode">${esc(t('lbl_groupmode'))}</label>
          <select id="cl_groupmode" class="text_pole">
            <option value="speaker">${esc(t('opt_group_speaker'))}</option>
            <option value="all">${esc(t('opt_group_all'))}</option>
          </select>
        </div>
      </div>

      <div class="cl_row">
        <div>
          <label for="cl_position">${esc(t('lbl_position'))}</label>
          <select id="cl_position" class="text_pole">
            <option value="0">${esc(t('opt_pos_sys'))}</option>
            <option value="1">${esc(t('opt_pos_chat'))}</option>
          </select>
        </div>
        <div>
          <label for="cl_depth">${esc(t('lbl_depth'))}</label>
          <input id="cl_depth" class="text_pole" type="number" min="0" max="99">
        </div>
        <div>
          <label for="cl_injrole">${esc(t('lbl_role'))}</label>
          <select id="cl_injrole" class="text_pole">
            <option value="0">${esc(t('opt_role_sys'))}</option>
            <option value="1">${esc(t('opt_role_user'))}</option>
            <option value="2">${esc(t('opt_role_asst'))}</option>
          </select>
        </div>
      </div>
      <small id="cl_depthhint"></small>

      <label for="cl_maxtokens">${esc(t('lbl_maxtokens'))}</label>
      <input id="cl_maxtokens" class="text_pole" type="number" min="200" max="4000" step="50">

      <hr>
      <div class="cl_card">
        <div class="cl_head">
          <div class="cl_who">
            <b id="cl_charname">—</b>
            <small id="cl_meta"></small>
          </div>
          <div id="cl_analyze" class="cl_go" title="${esc(t('title_analyze'))}">
            <i class="fa-solid fa-wand-magic-sparkles"></i><span>${esc(t('btn_analyze'))}</span>
          </div>
        </div>

        <textarea id="cl_text" class="text_pole textarea_compact" rows="14"
          placeholder="${esc(t('ph_text_empty'))}"></textarea>

        <div class="cl_foot">
          <label class="cl_mute" title="${esc(t('title_mute'))}">
            <input id="cl_off" type="checkbox"><span>${esc(t('lbl_mute'))}</span>
          </label>
          <small id="cl_tokens"></small>
          <span id="cl_saved" class="cl_saved">${esc(t('lbl_saved'))}</span>
          <div id="cl_delete" class="cl_icon danger" title="${esc(t('title_delete_guide'))}"><i class="fa-solid fa-trash-can"></i></div>
        </div>
      </div>

      <div class="cl_promptbox">
        <label for="cl_template"><i class="fa-solid fa-sliders"></i> ${esc(t('lbl_analyzer_prompt'))}</label>
        <textarea id="cl_template" class="text_pole textarea_compact" rows="6"
          placeholder="${esc(t('ph_analyzer_prompt'))}"></textarea>
      </div>

      <hr class="sysHR">
      <div class="inline-drawer">
        <div class="inline-drawer-toggle inline-drawer-header">
          <b><i class="fa-solid fa-image"></i> ${esc(t('sec_scene_art'))}</b>
          <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
        </div>
        <div class="inline-drawer-content">
          <small>${esc(t('hint_scene_art'))}</small>

          <h4>🖌 ${esc(t('sec_image_api'))}</h4>
          <small>${esc(t('hint_image_api'))}</small>
          <input type="text" id="cl_img_url" class="text_pole margin-b-10" placeholder="${esc(t('ph_img_url'))}">
          <input type="password" id="cl_img_key" class="text_pole margin-b-10" placeholder="${esc(t('ph_img_key'))}">
          <input type="text" id="cl_img_model" class="text_pole margin-b-10" placeholder="${esc(t('ph_img_model'))}">
          <label for="cl_img_mode">${esc(t('lbl_img_mode'))}</label>
          <select id="cl_img_mode" class="text_pole margin-b-10">
            <option value="auto">${esc(t('opt_img_auto'))}</option>
            <option value="images">${esc(t('opt_img_images'))}</option>
            <option value="chat">${esc(t('opt_img_chat'))}</option>
            <option value="comfy">${esc(t('opt_img_comfy'))}</option>
          </select>
          <small id="cl_img_note"></small>

          <div id="cl_comfy_box" class="cl_comfy" style="display:none;">
            <div class="cl_head">
              <label for="cl_comfy_pick" style="margin:0;"><i class="fa-solid fa-diagram-project"></i> ${esc(t('lbl_comfy_workflows'))}</label>
              <span id="cl_comfy_saved" class="cl_saved">${esc(t('lbl_saved'))}</span>
            </div>
            <small>${t('hint_comfy_workflows_html')}</small>
            <select id="cl_comfy_pick" class="text_pole margin-b-10"></select>
            <div class="cl_buttons">
              <div id="cl_comfy_new" class="cl_mini">${esc(t('btn_new'))}</div>
              <div id="cl_comfy_rename" class="cl_mini">${esc(t('btn_rename'))}</div>
              <div id="cl_comfy_dup" class="cl_mini">${esc(t('btn_dup'))}</div>
              <div id="cl_comfy_del" class="cl_mini">${esc(t('btn_del'))}</div>
            </div>
            <textarea id="cl_comfy_workflow" class="text_pole textarea_compact" rows="8"
              placeholder="${esc(t('ph_comfy_workflow'))}"></textarea>
            <div class="cl_buttons">
              <div id="cl_comfy_example" class="cl_mini">${esc(t('btn_ex_plain'))}</div>
              <div id="cl_comfy_examplelora" class="cl_mini">${esc(t('btn_ex_lora'))}</div>
              <div id="cl_comfy_exampleip" class="cl_mini">${esc(t('btn_ex_ip'))}</div>
              <div id="cl_comfy_examplehires" class="cl_mini">${esc(t('btn_ex_hires'))}</div>
              <div id="cl_comfy_exampleface" class="cl_mini">${esc(t('btn_ex_face'))}</div>
              <div id="cl_comfy_exampleregion" class="cl_mini">${esc(t('btn_ex_region'))}</div>
              <div id="cl_comfy_clear" class="cl_mini">${esc(t('btn_clear'))}</div>
            </div>
            <small id="cl_comfy_note"></small>

            <label for="cl_comfy_tpl">${esc(t('lbl_prompt_tpl'))}</label>
            <small>${t('hint_prompt_tpl_html')}</small>
            <textarea id="cl_comfy_tpl" class="text_pole textarea_compact" rows="4"
              placeholder="{style},&#10;{char},&#10;{description},&#10;{pose}"></textarea>
            <div class="cl_buttons">
              <div id="cl_comfy_tplreset" class="cl_mini">${esc(t('btn_reset_tpl'))}</div>
            </div>
            <small id="cl_comfy_tplnote"></small>

            <div class="cl_head">
              <label for="cl_comfy_stylepreset" style="margin:0;"><i class="fa-solid fa-palette"></i> ${esc(t('lbl_style_block'))}</label>
              <span id="cl_comfy_stylereset" class="cl_icon" title="${esc(t('title_style_reset'))}"><i class="fa-solid fa-rotate-left"></i></span>
            </div>
            <select id="cl_comfy_stylepreset" class="text_pole margin-b-10"></select>
            <textarea id="cl_comfy_style" class="text_pole textarea_compact" rows="4"
              placeholder="${esc(t('ph_style_tags'))}"></textarea>

            <label for="cl_comfy_negative">${esc(t('lbl_negative'))}</label>
            <input type="text" id="cl_comfy_negative" class="text_pole" placeholder="${esc(t('ph_negative'))}">
            <div class="cl_buttons">
              <div id="cl_comfy_negdefault" class="cl_mini">${esc(t('btn_insert_rec'))}</div>
              <div id="cl_comfy_negclear" class="cl_mini">${esc(t('btn_clear'))}</div>
            </div>

            <label for="cl_comfy_timeout">${esc(t('lbl_timeout'))}</label>
            <input type="number" id="cl_comfy_timeout" class="text_pole margin-b-10" min="30" max="1200" step="10">
          </div>
          <label for="cl_cg_promptmodel">${esc(t('lbl_prompt_model'))}</label>
          <input type="text" id="cl_cg_promptmodel" class="text_pole margin-b-10" placeholder="${esc(t('ph_prompt_model'))}">

          <hr>
          <div class="cl_card" id="cl_cg_block">
            <div class="cl_head">
              <div class="cl_who">
                <b id="cl_cg_charname">—</b>
                <small id="cl_cg_meta">${esc(t('lbl_cg_meta'))}</small>
              </div>
              <div id="cl_cg_analyze" class="cl_go" title="${esc(t('title_analyze_app'))}">
                <i class="fa-solid fa-wand-magic-sparkles"></i><span>${esc(t('btn_analyze_app'))}</span>
              </div>
            </div>
            <select id="cl_cg_member" class="text_pole"></select>
            <small id="cl_cg_follow" class="margin-b-10" style="display:block;"></small>

            <div class="cl_cg_spritebox">
              <div id="cl_cg_spritepreview" class="cl_cg_spritepreview"><span>${esc(t('lbl_no_ref'))}</span></div>
              <div class="cl_buttons">
                <input type="file" id="cl_cg_spritefile" accept="image/*" style="display:none;">
                <div id="cl_cg_spritepick" class="cl_mini">${esc(t('btn_upload_ref'))}</div>
                <div id="cl_cg_spriteclear" class="cl_mini">${esc(t('btn_remove'))}</div>
              </div>
            </div>

            <textarea id="cl_cg_desc" class="text_pole textarea_compact" rows="4"
              placeholder="${esc(t('ph_cg_desc'))}"></textarea>

            <hr>
            <div class="cl_head">
              <label style="margin:0;"><i class="fa-solid fa-user"></i> ${esc(t('lbl_partner_head'))}</label>
              <span id="cl_persona_saved" class="cl_saved">${esc(t('lbl_saved'))}</span>
            </div>
            <small>${esc(t('hint_partner'))}</small>

            <div class="cl_cg_spritebox">
              <div id="cl_persona_prev" class="cl_cg_spritepreview"><span>${esc(t('lbl_no_ref'))}</span></div>
              <div class="cl_buttons">
                <input type="file" id="cl_persona_file" accept="image/*" style="display:none;">
                <div id="cl_persona_upload" class="cl_mini">${esc(t('btn_upload_ref'))}</div>
                <div id="cl_persona_clear" class="cl_mini">${esc(t('btn_remove'))}</div>
              </div>
            </div>

            <label for="cl_persona_mode">${esc(t('lbl_partner_mode'))}</label>
            <select id="cl_persona_mode" class="text_pole margin-b-10">
              <option value="auto">${esc(t('opt_partner_auto'))}</option>
              <option value="always">${esc(t('opt_partner_always'))}</option>
              <option value="never">${esc(t('opt_partner_never'))}</option>
            </select>

            <div class="cl_head">
              <label for="cl_persona_desc" style="margin:0;">${esc(t('lbl_appearance_notes'))}</label>
              <div id="cl_persona_frompersona" class="cl_go" title="${esc(t('title_from_persona'))}">
                <i class="fa-solid fa-download"></i><span>${esc(t('btn_from_persona'))}</span>
              </div>
            </div>
            <textarea id="cl_persona_desc" class="text_pole textarea_compact" rows="3"
              placeholder="${esc(t('ph_persona_desc'))}"></textarea>

            <div id="cl_persona_tagbox" style="display:none;">
              <div class="cl_head">
                <label for="cl_persona_tags" style="margin:0;">${esc(t('lbl_partner_tags'))}</label>
                <div id="cl_persona_readref" class="cl_go" title="${esc(t('title_read_ref_partner'))}">
                  <i class="fa-solid fa-eye"></i><span>${esc(t('btn_tags_from_ref'))}</span>
                </div>
              </div>
              <small>${t('hint_partner_tags_html')}</small>
              <textarea id="cl_persona_tags" class="text_pole textarea_compact" rows="2"
                placeholder="${esc(t('ph_partner_tags'))}"></textarea>
              <small id="cl_persona_tagnote"></small>
            </div>

            <div id="cl_cg_localbox" class="cl_comfy" style="display:none;">
              <div class="cl_head">
                <label for="cl_cg_tags" style="margin:0;"><i class="fa-solid fa-tags"></i> ${esc(t('lbl_char_tags'))}</label>
                <div id="cl_cg_readref" class="cl_go" title="${esc(t('title_read_ref_char'))}">
                  <i class="fa-solid fa-eye"></i><span>${esc(t('btn_tags_from_ref'))}</span>
                </div>
              </div>
              <small>${t('hint_char_tags_html')}</small>
              <textarea id="cl_cg_tags" class="text_pole textarea_compact" rows="3"
                placeholder="${esc(t('ph_char_tags'))}"></textarea>
              <small id="cl_cg_tagnote"></small>

              <label for="cl_cg_identity">${esc(t('lbl_identity_from'))}</label>
              <select id="cl_cg_identity" class="text_pole">
                <option value="auto">${esc(t('opt_id_auto'))}</option>
                <option value="lora">${esc(t('opt_id_lora'))}</option>
                <option value="reference">${esc(t('opt_id_ref'))}</option>
                <option value="tags">${esc(t('opt_id_tags'))}</option>
              </select>
              <small class="margin-b-10" style="display:block;">${esc(t('hint_identity_from'))}</small>

              <label for="cl_cg_workflow">${esc(t('lbl_workflow_pick'))}</label>
              <select id="cl_cg_workflow" class="text_pole margin-b-10"></select>

              <div class="cl_head">
                <label for="cl_cg_lora" style="margin:0;">${esc(t('lbl_lora'))}</label>
                <span id="cl_cg_lorarefresh" class="cl_icon" title="${esc(t('title_lora_refresh'))}"><i class="fa-solid fa-rotate"></i></span>
              </div>
              <select id="cl_cg_lora" class="text_pole margin-b-10"></select>
              <label for="cl_cg_lorastr">${esc(t('lbl_lora_str'))}</label>
              <input type="number" id="cl_cg_lorastr" class="text_pole margin-b-10" min="-2" max="3" step="0.05">
              <label for="cl_cg_ipweight">${esc(t('lbl_ipweight'))}</label>
              <input type="number" id="cl_cg_ipweight" class="text_pole" min="0" max="2" step="0.05">
              <small>${esc(t('hint_ipweight'))}</small>
              <small id="cl_cg_loranote"></small>
            </div>

            <div class="cl_foot">
              <label for="cl_cg_mode" style="margin:0;opacity:.8;font-size:.8rem;">${esc(t('lbl_draw_from'))}</label>
              <select id="cl_cg_mode" class="text_pole" style="flex:1;">
                <option value="both">${esc(t('opt_mode_both'))}</option>
                <option value="sprite">${esc(t('opt_mode_sprite'))}</option>
                <option value="text">${esc(t('opt_mode_text'))}</option>
              </select>
              <span id="cl_cg_saved" class="cl_saved">${esc(t('lbl_saved'))}</span>
            </div>
          </div>

          <div class="cl_promptbox">
            <div class="cl_head">
              <label for="cl_cg_preset" style="margin:0;"><i class="fa-solid fa-sliders"></i> ${esc(t('lbl_cg_preset'))}</label>
              <div id="cl_cg_reset" class="cl_icon" title="${esc(t('title_cg_reset'))}"><i class="fa-solid fa-rotate-left"></i></div>
            </div>
            <select id="cl_cg_preset" class="text_pole margin-b-10"></select>
            <textarea id="cl_cg_presettext" class="text_pole textarea_compact" rows="8"
              placeholder="${esc(t('ph_cg_preset'))}"></textarea>
            <div class="cl_foot">
              <small style="flex:1;">${esc(t('hint_cg_preset'))}</small>
              <span id="cl_cg_preset_saved" class="cl_saved">${esc(t('lbl_saved'))}</span>
            </div>
            <label for="cl_cg_style">${esc(t('lbl_extra_style'))}</label>
            <input type="text" id="cl_cg_style" class="text_pole margin-b-10" placeholder="${esc(t('ph_extra_style'))}">
          </div>
        </div>
      </div>

    </div>
  </div>
</div>`;
}
