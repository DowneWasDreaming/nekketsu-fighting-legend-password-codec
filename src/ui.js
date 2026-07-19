(function initInterface() {
  "use strict";

  const codec = globalThis.NekketsuCodec;
  const mappings = globalThis.NekketsuMappings;
  if (!codec || !mappings) {
    document.body.innerHTML =
      '<div class="noscript-message">程序组件加载失败，请确认 src 目录与 index.html 位于同一文件夹。</div>';
    return;
  }

  const $ = (selector, context = document) => context.querySelector(selector);
  const $$ = (selector, context = document) => Array.from(context.querySelectorAll(selector));
  const nameSlots = $$(".name-slot");
  const nameMessage = $("#name-message");
  const encoderForm = $("#encoder-form");
  const encodeResults = $("#encode-results");
  const encodeSummary = $("#encode-summary");
  const copyAllButton = $("#copy-all-button");
  const decoderForm = $("#decoder-form");
  const passwordInput = $("#password-input");
  const passwordCount = $("#password-count");
  const decodeResults = $("#decode-results");
  const toast = $("#toast");
  let activeNameSlot = 0;
  let lastVariants = [];
  let toastTimer;
  let encodeTimer;

  const errorHints = {
    INVALID_LENGTH: "请检查是否完整输入了十二个字符；空格和换行也会被计入。",
    INVALID_PASSWORD_CHAR: "密码只能使用规则规定的 77 个日文字符，不能混入空格或其他假名。",
    CHECKSUM_MISMATCH: "密码可能抄错了一位，请对照原密码逐字检查。",
    OFFSET_OUT_OF_RANGE: "第十一位表示的整体偏移量超出了游戏接受的 0～13。",
    BASE_DIGIT_OUT_OF_RANGE: "去除整体偏移后出现越界数据，这不是游戏可接受的密码。",
    INVALID_NAME_COORDINATE: "密码还原出的名字坐标没有对应字符，游戏也会拒绝该密码。",
    INVALID_ENCODER_INPUT: "请修正标红或越界的角色资料后再试。",
  };

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function showToast(message) {
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.add("is-visible");
    toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 2100);
  }

  async function copyText(text, successMessage = "已复制到剪贴板") {
    try {
      if (navigator.clipboard && globalThis.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const temporaryInput = document.createElement("textarea");
        temporaryInput.value = text;
        temporaryInput.setAttribute("readonly", "");
        temporaryInput.style.position = "fixed";
        temporaryInput.style.opacity = "0";
        document.body.append(temporaryInput);
        temporaryInput.select();
        const copied = document.execCommand("copy");
        temporaryInput.remove();
        if (!copied) throw new Error("copy command failed");
      }
      showToast(successMessage);
    } catch {
      showToast("自动复制失败，请手动选择密码复制");
    }
  }

  function setSelectOptions(element, values, formatter, selectedValue) {
    element.innerHTML = values
      .map(
        (value) =>
          `<option value="${escapeHtml(value)}"${value === selectedValue ? " selected" : ""}>${escapeHtml(formatter(value))}</option>`,
      )
      .join("");
  }

  function initialiseFields() {
    setSelectOptions($("#blood"), mappings.BLOOD_TYPES, (value) => `${value} 型`, "AB");
    setSelectOptions($("#job"), mappings.JOBS, (value) => value, "功夫家");
    setSelectOptions(
      $("#level"),
      Array.from({ length: 32 }, (_, index) => index + 1),
      (value) => `${value} 级`,
      18,
    );
    setSelectOptions(
      $("#month"),
      Array.from({ length: 16 }, (_, index) => index),
      (value) => `${value} 月${value === 0 || value > 12 ? " · 特殊值" : ""}`,
      11,
    );
    setSelectOptions(
      $("#day"),
      Array.from({ length: 32 }, (_, index) => index),
      (value) => `${value} 日${value === 0 ? " · 特殊值" : ""}`,
      27,
    );
  }

  function initialiseCharacterPicker() {
    const grid = $("#character-grid");
    grid.innerHTML = mappings.NAME_CHARS.map((character) => {
      const isSpace = character === " ";
      return `<button class="char-button${isSpace ? " char-button--space" : ""}" type="button" data-name-character="${escapeHtml(character)}" aria-label="${isSpace ? "空格" : escapeHtml(character)}">${isSpace ? "〈空格〉" : escapeHtml(character)}</button>`;
    }).join("");

    grid.addEventListener("click", (event) => {
      const button = event.target.closest("[data-name-character]");
      if (!button) return;
      const character = button.dataset.nameCharacter;
      const slot = nameSlots[activeNameSlot];
      slot.value = character === " " ? "" : character;
      validateNameSlots();
      const nextIndex = Math.min(activeNameSlot + 1, nameSlots.length - 1);
      nameSlots[nextIndex].focus();
      scheduleEncode();
    });
  }

  function fillNameSlots(text, startIndex = 0) {
    const characters = Array.from(text);
    const available = nameSlots.length - startIndex;
    if (characters.length > available) {
      nameMessage.textContent = `从第 ${startIndex + 1} 格开始最多还能输入 ${available} 个字符，本次粘贴已拒绝。`;
      showToast("名字超过五格，未执行粘贴");
      return;
    }
    characters.forEach((character, offset) => {
      nameSlots[startIndex + offset].value = character === " " ? "" : character;
    });
    validateNameSlots();
    scheduleEncode();
  }

  function validateNameSlots() {
    let firstInvalid = null;
    nameSlots.forEach((slot, index) => {
      const characters = Array.from(slot.value);
      const character = characters[0] || " ";
      const valid = characters.length <= 1 && mappings.nameCharToCoordinate(character) !== undefined;
      slot.setAttribute("aria-invalid", valid ? "false" : "true");
      const label = $("small", slot.parentElement);
      label.textContent = character === " " ? "空格" : `第 ${index + 1} 格`;
      if (!valid && firstInvalid === null) {
        firstInvalid = { index, character: characters.join("") };
      }
    });

    if (firstInvalid) {
      nameMessage.textContent = `第 ${firstInvalid.index + 1} 格的“${firstInvalid.character}”不在游戏名字字符表中。`;
      return false;
    }
    nameMessage.textContent = "";
    return true;
  }

  function initialiseNameSlots() {
    nameSlots.forEach((slot, index) => {
      slot.addEventListener("focus", () => {
        activeNameSlot = index;
      });

      slot.addEventListener("paste", (event) => {
        event.preventDefault();
        fillNameSlots(event.clipboardData.getData("text"), index);
      });

      slot.addEventListener("input", (event) => {
        if (event.isComposing) return;
        const characters = Array.from(slot.value);
        if (characters.length > 1) {
          fillNameSlots(slot.value, index);
          return;
        }
        validateNameSlots();
        scheduleEncode();
      });

      slot.addEventListener("compositionend", () => {
        const characters = Array.from(slot.value);
        if (characters.length > 1) fillNameSlots(slot.value, index);
        validateNameSlots();
        scheduleEncode();
      });

      slot.addEventListener("keydown", (event) => {
        if (event.key === "ArrowLeft" && index > 0) {
          event.preventDefault();
          nameSlots[index - 1].focus();
        } else if (event.key === "ArrowRight" && index < nameSlots.length - 1) {
          event.preventDefault();
          nameSlots[index + 1].focus();
        } else if (event.key === "Backspace" && slot.value === "" && index > 0) {
          nameSlots[index - 1].focus();
        }
      });
    });
    validateNameSlots();
  }

  function readCharacterForm() {
    const name = nameSlots.map((slot) => slot.value || " ").join("");
    return {
      name,
      blood: $("#blood").value,
      level: Number($("#level").value),
      month: Number($("#month").value),
      day: Number($("#day").value),
      job: $("#job").value,
    };
  }

  function visibleName(name) {
    return Array.from(name)
      .map((character) => (character === " " ? "□" : character))
      .join("");
  }

  function renderError(target, error, title = "无法完成操作") {
    const details = [];
    if (error.position !== undefined) details.push(`位置：${error.position}`);
    if (error.value !== undefined) details.push(`实际值：${String(error.value) === " " ? "〈空格〉" : String(error.value)}`);
    target.innerHTML = `
      <div class="error-card">
        <div class="error-card__head">
          <span class="error-card__icon" aria-hidden="true">!</span>
          <h3>${escapeHtml(title)}</h3>
        </div>
        <p>${escapeHtml(error.message || "输入数据不符合密码规则。")}</p>
        <p>${escapeHtml(errorHints[error.code] || "请检查输入后重试。")} ${details.length ? escapeHtml(details.join(" · ")) : ""}</p>
        <span class="error-code">${escapeHtml(error.code || "UNKNOWN_ERROR")}</span>
      </div>`;
  }

  function renderPasswordCard(variant) {
    return `
      <article class="password-card">
        <span class="password-text" title="${escapeHtml(variant.password)}">${escapeHtml(variant.password)}</span>
        <button class="copy-button" type="button" data-copy-password="${escapeHtml(variant.password)}" aria-label="复制密码 ${escapeHtml(variant.password)}">复制</button>
        <div class="password-meta">
          <span>偏移 t=${variant.offset}</span>
          <span>保留 r=${variant.reserved}</span>
          ${variant.officialStandard ? '<span class="is-official">官方</span>' : ""}
        </div>
      </article>`;
  }

  function renderEncodeResults() {
    clearTimeout(encodeTimer);
    if (!validateNameSlots()) {
      copyAllButton.hidden = true;
      encodeSummary.hidden = true;
      renderError(
        encodeResults,
        { code: "INVALID_ENCODER_INPUT", message: nameMessage.textContent },
        "名字包含不支持的字符",
      );
      return;
    }

    const character = readCharacterForm();
    const mode = $("input[name='mode']:checked", encoderForm).value;
    try {
      lastVariants =
        mode === "all"
          ? codec.encodeAllAcceptedVariants(character)
          : codec.encodeOfficialVariants(character);
      copyAllButton.hidden = false;
      encodeSummary.hidden = false;
      encodeSummary.innerHTML = `
        <div class="character-summary__name">
          <strong>${escapeHtml(visibleName(character.name))}</strong>
          <small>□ 表示名字中的空格槽位</small>
        </div>
        <div class="character-summary__meta">
          ${escapeHtml(character.blood)} 型 · ${escapeHtml(character.job)} · ${character.level} 级<br />
          游戏数据：${character.month} 月 ${character.day} 日
        </div>`;

      let sections;
      if (mode === "all") {
        sections = [0, 1, 2, 3]
          .map((reserved) => {
            const variants = lastVariants.filter((item) => item.reserved === reserved);
            return `<section class="variant-section">
              <h3>保留位 r=${reserved}${reserved === 0 ? " · 含官方形式" : " · 兼容形式"}</h3>
              <div class="variant-grid">${variants.map(renderPasswordCard).join("")}</div>
            </section>`;
          })
          .join("");
      } else {
        sections = `<section class="variant-section">
          <div class="variant-grid">${lastVariants.map(renderPasswordCard).join("")}</div>
        </section>`;
      }

      encodeResults.innerHTML = `
        <div class="result-intro">
          <p>${mode === "all" ? "全部均能被游戏接受，其中八条为官方形式。" : "八条对应相同角色，选择任意一条使用。"}</p>
          <span class="result-count">${lastVariants.length} 条</span>
        </div>
        ${sections}`;
    } catch (error) {
      lastVariants = [];
      copyAllButton.hidden = true;
      encodeSummary.hidden = true;
      renderError(encodeResults, error, "无法生成密码");
    }
  }

  function scheduleEncode() {
    clearTimeout(encodeTimer);
    encodeTimer = setTimeout(renderEncodeResults, 180);
  }

  function initialiseEncoder() {
    encoderForm.addEventListener("submit", (event) => {
      event.preventDefault();
      renderEncodeResults();
    });
    encoderForm.addEventListener("change", (event) => {
      if (!event.target.classList.contains("name-slot")) renderEncodeResults();
    });
    encodeResults.addEventListener("click", (event) => {
      const button = event.target.closest("[data-copy-password]");
      if (button) copyText(button.dataset.copyPassword, "密码已复制");
    });
    copyAllButton.addEventListener("click", () => {
      const text = lastVariants
        .map((item) => `${item.password}  t=${item.offset}  r=${item.reserved}`)
        .join("\n");
      copyText(text, `已复制 ${lastVariants.length} 条密码`);
    });
    renderEncodeResults();
  }

  function updatePasswordCount() {
    const count = Array.from(passwordInput.value).length;
    passwordCount.textContent = `${count} / 12`;
    passwordCount.classList.toggle("is-complete", count === 12);
    passwordCount.classList.toggle("is-over", count > 12);
    passwordInput.classList.remove("is-invalid");
  }

  function digitList(values) {
    return values
      .map((value, index) => `<span class="digit-chip" title="第 ${index + 1} 位">${value}</span>`)
      .join("");
  }

  function renderDecodeResult(result, password) {
    if (!result.ok) {
      passwordInput.classList.add("is-invalid");
      renderError(decodeResults, result, "这条密码无法通过校验");
      return;
    }

    passwordInput.classList.remove("is-invalid");
    const nameSlotsHtml = Array.from(result.character.name)
      .map(
        (character) =>
          `<span class="decoded-name-slot${character === " " ? " is-space" : ""}">${character === " " ? "空格" : escapeHtml(character)}</span>`,
      )
      .join("");
    const statusTitle = result.officialStandard
      ? "官方标准形式"
      : "游戏兼容的非标准形式";
    const statusDescription = result.officialStandard
      ? "偏移量属于官方八种取值，且保留位为 0"
      : "密码有效并可被游戏接受，但参数不属于官方生成器的标准组合";

    decodeResults.innerHTML = `
      <div class="decode-status${result.officialStandard ? "" : " decode-status--compatible"}">
        <div>
          <strong>${statusTitle}</strong>
          <small>${statusDescription}</small>
        </div>
        <span class="status-badge status-badge--success">校验通过</span>
      </div>

      <div class="decoded-name-card">
        <small>角色名字 · 五个槽位</small>
        <div class="decoded-name-slots">${nameSlotsHtml}</div>
      </div>

      <div class="attribute-grid">
        <div class="attribute-item"><small>血型</small><strong>${escapeHtml(result.character.blood)} 型</strong></div>
        <div class="attribute-item"><small>职业</small><strong>${escapeHtml(result.character.job)}</strong></div>
        <div class="attribute-item"><small>等级</small><strong>${result.character.level} 级</strong></div>
        <div class="attribute-item"><small>月份</small><strong>${result.character.month} 月</strong></div>
        <div class="attribute-item"><small>日期</small><strong>${result.character.day} 日</strong></div>
        <div class="attribute-item"><small>参数</small><strong>t=${result.offset} · r=${result.reserved}</strong></div>
      </div>

      <details class="data-details">
        <summary>查看底层数字与名字坐标</summary>
        <div class="data-details__body">
          <div class="digits-block">
            <span>基础数字 x1～x10</span>
            <div class="digit-list">${digitList(result.baseDigits)}</div>
          </div>
          <div class="digits-block">
            <span>密码数字 p1～p12（最后一位为校验位）</span>
            <div class="digit-list">${digitList(result.passwordDigits)}</div>
          </div>
          <div class="digits-block">
            <span>名字坐标 n1～n5</span>
            <div class="digit-list">${digitList(result.nameCoordinates)}</div>
          </div>
        </div>
      </details>

      <button class="primary-button" type="button" data-copy-decoded="${escapeHtml(password)}">
        <span>复制这条密码</span><span aria-hidden="true">⌘</span>
      </button>`;
  }

  function initialiseDecoder() {
    passwordInput.addEventListener("input", updatePasswordCount);
    decoderForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const password = passwordInput.value;
      renderDecodeResult(codec.decodePassword(password), password);
    });
    $("#use-example").addEventListener("click", () => {
      passwordInput.value = "むふゃぞっゅきばにゅきぉ";
      updatePasswordCount();
      renderDecodeResult(codec.decodePassword(passwordInput.value), passwordInput.value);
    });
    $("#paste-password").addEventListener("click", async () => {
      if (!navigator.clipboard || typeof navigator.clipboard.readText !== "function") {
        passwordInput.focus();
        showToast("请按 Ctrl+V 将密码粘贴到输入框");
        return;
      }
      try {
        const clipboardText = await navigator.clipboard.readText();
        passwordInput.value = clipboardText.replace(/^(?:\r?\n)+|(?:\r?\n)+$/g, "");
        updatePasswordCount();
        showToast("已从剪贴板粘贴");
      } catch {
        passwordInput.focus();
        showToast("无法读取剪贴板，请按 Ctrl+V 粘贴");
      }
    });
    decodeResults.addEventListener("click", (event) => {
      const button = event.target.closest("[data-copy-decoded]");
      if (button) copyText(button.dataset.copyDecoded, "密码已复制");
    });
    updatePasswordCount();
  }

  function initialiseTabs() {
    const tabs = $$("[data-tab]");
    tabs.forEach((tab, tabIndex) => {
      tab.addEventListener("click", () => activateTab(tab.dataset.tab));
      tab.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        const direction = event.key === "ArrowRight" ? 1 : -1;
        const next = tabs[(tabIndex + direction + tabs.length) % tabs.length];
        next.focus();
        activateTab(next.dataset.tab);
      });
    });
  }

  function activateTab(name) {
    $$("[data-tab]").forEach((tab) => {
      const active = tab.dataset.tab === name;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
    });
    $$("[data-view]").forEach((view) => {
      const active = view.dataset.view === name;
      view.classList.toggle("is-active", active);
      view.hidden = !active;
    });
  }

  initialiseFields();
  initialiseCharacterPicker();
  initialiseNameSlots();
  initialiseEncoder();
  initialiseDecoder();
  initialiseTabs();
})();
