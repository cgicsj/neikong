async ({row, task, tab, switchTab = true, attachment = null, offset = 0, stage = "items"}) => {
  const entity = "汇总部门";
  const report = true;
  const summary = entity === "汇总部门";
  const clean = node => node?.innerText?.trim() ?? "";
  const visible = node => node.getClientRects().length > 0 && node.getBoundingClientRect().height > 0;
  const shown = (selector, root = document) => [...root.querySelectorAll(selector)].filter(visible);
  const one = (nodes, label) => {
    if (nodes.length !== 1) throw Error(`${label}入口不唯一或不可见`);
    return nodes[0];
  };
  const wait = (probe, label) => new Promise((resolve, reject) => {
    const cleanup = () => { observer.disconnect(); clearTimeout(timer); };
    const check = () => {
      try {
        const value = probe();
        if (value) { cleanup(); resolve(value); }
      } catch (error) {
        cleanup();
        reject(error);
      }
    };
    const observer = new MutationObserver(check);
    const timer = setTimeout(() => { cleanup(); reject(Error(`${label}加载未确认`)); }, 16000);
    observer.observe(document.body, {childList: true, subtree: true, attributes: true, characterData: true});
    check();
  });
  const result = {
    unit_code: row.code, unit_name: row.name, captured_at: new Date().toISOString(),
    task, unit_type: entity, report_version: row.report_version, basic: [], items: [], issues: [],
  };
  const basicSelector = ".ivu-collapse-item";
  const header = () => shown(".content_top").find(node =>
    [...node.querySelectorAll(".progress-span")].some(tab => clean(tab) === "部门内部控制情况"));
  const modal = () => shown(".ivu-modal").filter(node => getComputedStyle(node).visibility !== "hidden");
  const attachmentDialog = () => modal().find(node => clean(node).includes("上传附件"));
  let opened = false;
  async function closeDetails() {
    if (modal().length) {
      const dialog = one(modal(), "附件弹窗");
      if (dialog !== attachmentDialog()) throw Error("发现未识别的弹窗，保留现场");
      one(shown("button", dialog).filter(b => clean(b) === "确定"), "附件清单关闭").click();
    }
    await wait(() => !modal().length, "关闭附件清单");
    const container = header();
    if (container && !clean(container).includes(row.name)) throw Error("明细主体已变化，停止关闭");
    if (container) one(shown("button", container).filter(b => clean(b) === "关闭"), "关闭明细").click();
    await wait(() => !header() && !modal().length, "关闭明细");
  }
  const slot = selector => shown(selector).find(node => node.getAttribute("rowid") === row.code);
  const signs = label => shown(".progress-span", header()).filter(node => clean(node) === label);
  const tabs = ["基本信息录入", "部门内部控制情况"];
  const selected = tab => tab.getAttribute("aria-selected") === "true"
    || /(?:^|\s)(active|current|selected|progress-check-span|progress-active)(\s|$)/.test(tab.className)
    || tab.parentElement?.classList.contains("active");
  const pane = () => header()?.parentElement.querySelector(":scope > .content_innerWrap") ?? one(shown(".ivu-tabs-tabpane-active, [role=tabpanel], .report-content")
    .filter(el => !el.contains(header()) && !el.closest(".ivu-modal") && !el.querySelector(".ivu-tabs-tabpane-active")), "填报内容区");
  const sameProject = title => tabs.includes(title) && selected(one(signs(title), "填报页签"));
  const uploadButtons = root => shown(".uploadWrapBtn,button,a,.button_text", root)
    .filter(btn => clean(btn) === "查看附件");
  const blockSelector = ".ivu-form-item, .pc-container:not(.container-self), td";
  function labelOf(block) {
    const title = clean(block.querySelector(".ivu-form-item-label, .html-control, .question-title"));
    if (title) return title;
    const cell = block.closest("td");
    if (cell) return clean(cell.previousElementSibling) || clean(cell.closest("table")
      ?.querySelector("thead tr:last-child")?.cells[cell.cellIndex]);
    return "";
  }
  function openAttachment(request) {
    if (request.project === tabs[1] && shown(".tiWrap .pc-container", pane()).length) {
      const button = uploadButtons(pane())[request.field];
      if (!button || reportTitle(button.closest(".pc-container")) !== request.evidence) throw Error("附件题目已变化");
      button.click();
      return;
    }
    const button = uploadButtons(pane())[request.field];
    const block = button?.closest(blockSelector);
    if (!block || labelOf(block) !== request.evidence) throw Error("附件所属题目有变化");
    button.click();
  }
  function readFields(root) {
    if (shown(".ivu-page, .ivu-collapse-item:not(.ivu-collapse-item-active) .ivu-collapse-header", root).length) {
      throw Error("存在分页或折叠内容，需逐项核对并补采");
    }
    const fields = [];
    const inputs = shown(controls, root);
    const buttons = uploadButtons(root);
    const blocks = new Set();
    const valueSelector = ".ivu-form-item-content, .field-value, [data-field-value]";
    for (const node of [...inputs, ...buttons, ...shown(valueSelector, root)]) {
      const block = node.closest(blockSelector);
      if (!block) throw Error("控件所属题目无法定位");
      blocks.add(block);
    }
    if (shown(".fileName, .file-upload-question", root).some(node =>
        !uploadButtons(node.closest(blockSelector) ?? node).length)) throw Error("存在未确认的附件入口");
    for (const block of shown(blockSelector, root).filter(node => blocks.has(node))) {
      const label = labelOf(block).replace(/^[*＊]\s*/, "");
      if (!label) throw Error("题目标题无法确认");
      const group = block.closest(".ivu-collapse-item, fieldset");
      const path = [clean(group?.querySelector(".collpse-panel-title-icon, .ivu-collapse-header, legend"))].filter(Boolean);
      const cell = block.closest("td");
      if (cell) path.push("第" + (cell.parentElement.rowIndex + 1) + "行第" + (cell.cellIndex + 1) + "列");
      const local = inputs.filter(node => node.closest(blockSelector) === block);
      const files = buttons.filter(node => node.closest(blockSelector) === block);
      const values = local.filter(node => !["checkbox", "radio", "file", "button", "submit"].includes(node.type));
      const options = local.filter(node => ["checkbox", "radio"].includes(node.type));
      if (files.length > 1 || (values.length && options.length)) throw Error(label + "：混合控件需人工确认");
      let value = null;
      if (options.length) {
        value = options.filter(input => input.checked).map(input => clean(input.closest("label")));
        if (value.some(v => !v)) throw Error(label + "：未确认选项显示文字");
      } else if (values.length) {
        value = values.length === 1 ? fieldValue(values[0]) : values.map(fieldValue);
      } else if (!files.length) {
        value = clean(block.querySelector(valueSelector)) || "空白";
      }
      const field = {path, label, value, attachments: []};
      if (files.length) Object.assign(field, {kind: "attachment", evidence: label, list_confirmed: false,
        expected_names: shown(".fileName", block).map(nameOf)});
      fields.push(field);
    }
    if (!fields.length || fields.filter(f => f.kind === "attachment").length !== buttons.length) {
      throw Error("填报字段或附件清单不完整");
    }
    return fields;
  }
  function reportTitle(node) {
    const title = node.querySelector(".title-words-class");
    const value = clean(title ?? node.querySelector(".html-control") ?? node);
    const lines = value.replace(/^[*＊]\s*/, "").replace(/\[\s*多选\s*\]\s*$/, "")
      .split(/\n+/).map(s => s.trim()).filter(Boolean);
    return [...new Set(lines)].join("\n");
  }

  function readQuestions(root) {
    const stamp = clean(root.querySelector(".titleSection"));
    if (!/共\s*1\s*页/.test(stamp)) throw Error("内控情况存在多页或目录尚未确认");
    const fields = [];
    const used = new Set();
    let path = [];
    const add = (label, value, extra = {}) => fields.push({path: [...path], label, value, attachments: [], ...extra});
    for (const topic of shown(".tiWrap .pc-container:not(.container-self)", root)) {
      const block = topic.querySelector(":scope > div > .question-content-class");
      const label = reportTitle(topic);
      if (!block && topic.classList.contains("notTopic")) {
        if (!label) continue;
        const level = /^[一二三四五六七八九十]+、/.test(label) ? 0 :
          /^[（(][一二三四五六七八九十]+[）)]/.test(label) ? 1 : 2;
        path = path.slice(0, level);
        add(label, null);
        path.push(label);
        continue;
      }
      if (!label || !block) throw Error("未识别的内控题目：" + label.slice(0, 40));
      const inputs = shown(controls, block);
      inputs.forEach(input => used.add(input));
      if (block.classList.contains("file-upload-question")) {
        one(uploadButtons(block), label);
        add(label, null, {kind: "attachment", evidence: label, list_confirmed: false,
          expected_names: shown(".fileName", block).map(nameOf)});
      } else if (inputs.length && inputs.every(e => ["checkbox", "radio"].includes(e.type))) {
        const choices = inputs.filter(i => i.checked).map(i => clean(i.closest("label")));
        if (choices.some(v => !v)) throw Error("选项文字无法确认：" + label);
        add(label, choices);
      } else if (block.classList.contains("multiple-blank-question")) {
        if (!inputs.length) throw Error("多项填空无控件：" + label);
        path.push(label);
        for (const input of inputs) {
          const title = clean(input.closest(".multiple-blank-item")?.previousElementSibling);
          if (!title) throw Error("缺少分项标题：" + label);
          add(title, fieldValue(input));
        }
        path.pop();
      } else if (inputs.length === 1) {
        add(label, fieldValue(inputs[0]));
      } else {
        throw Error("需核对未支持的题型：" + label.slice(0, 40));
      }
    }
    if (!fields.length || shown(controls, root).some(input => !used.has(input))
        || uploadButtons(root).length !== fields.filter(f => f.kind === "attachment").length) {
      throw Error("内控题目、控件或附件入口未逐项对应");
    }
    return fields;
  }

  function covers(root) {
    return shown(".demo-upload-list", root).map(node => ({
      name: clean(node.querySelector(".user")), page: 1, metadata: [clean(node.querySelector(".time"))],
    }));
  }
  function directDownload(request) {
    const root = pane();
    const entry = covers(root)[request.index];
    if (!entry || entry.name !== request.entry.name || entry.page !== request.entry.page
        || JSON.stringify(entry.metadata) !== JSON.stringify(request.entry.metadata)) throw Error("签章扫描件信息改变");
    const node = shown(".demo-upload-list", root)[request.index];
    const icon = one([...node.querySelectorAll(".demo-upload-list-cover svg")].filter(svg =>
      svg.querySelector("use")?.getAttribute("xlink:href") === "#icon-_xiazai-"), "签章下载");
    result.download_requested = true;
    icon.dispatchEvent(new MouseEvent("click", {bubbles:true, cancelable:true}));
  }
  const controls = "input:not([type=hidden]):not([type=password]),textarea,select,[contenteditable=true]";

  function fieldValue(input) {
    if (input.tagName === "SELECT") return [...input.selectedOptions].map(clean).join("、") || "未选";
    if (input.matches("[contenteditable=true]")) return clean(input) || "空白";
    return input.value === "" ? "空白" : input.value;
  }
  const nameOf = node => node.getAttribute("title") || clean(node);
  const busySelector = '.ivu-spin, .ivu-spin-fix, .ivu-table-loading, [aria-busy="true"]';

  function attachmentState(dialog, evidence) {
    if (!dialog) return null;
    const expectedEvidence = (evidence ?? "").replace(/\s+/g, "");
    const containsEvidence = expectedEvidence
      ? clean(dialog).replace(/\s+/g, "").includes(expectedEvidence)
      : clean(dialog).includes("上传附件");
    const rows = shown(".ivu-table-row", dialog);
    const active = shown(".ivu-page-item-active", dialog);
    const page = active.length ? Number(clean(active[0])) : 1;
    const empty = shown(".ivu-table-tip, .ivu-table-empty", dialog)
      .some(node => /暂无|无数据|没有数据/.test(clean(node)));
    const busy = [dialog, ...shown(busySelector, dialog)].some(node =>
      node.matches(busySelector) && getComputedStyle(node).visibility !== "hidden");
    const next = shown(".ivu-page-next:not(.ivu-page-disabled)", dialog);
    const entries = rows.map(line => ({
      name: clean(line.cells?.[1]), page, metadata: [...line.cells].slice(2).map(clean),
    }));
    return {containsEvidence, busy, empty, page, entries, next: next.length === 1};
  }

  function attachmentStep(request) {
    if (!header() || !clean(header()).includes(row.name) || !sameProject(request.project)) {
      throw Error("逐题附件的明细主体或评价项目未确认");
    }
    if (report && request.action === "cover") {
      directDownload(request);
      return;
    }
    const dialog = attachmentDialog();
    if (request.action === "open") {
      if (modal().length) throw Error("上一处弹窗尚未关闭");
      openAttachment(request);
      return;
    }
    const state = attachmentState(dialog, request.evidence);
    if (request.action === "read") {
      result.attachment_state = state;
      return;
    }
    if (!state || !state.containsEvidence) throw Error("弹窗材料标题与当前题目不一致");
    if (request.action === "close") {
      one(shown("button", dialog).filter(b => clean(b) === "确定"), "关闭附件清单").click();
      return;
    }
    if (state.busy || state.page !== request.page) throw Error("等待的附件页尚未加载");
    if (request.action === "next") {
      one(shown(".ivu-page-next:not(.ivu-page-disabled)", dialog), "附件下一页").click();
    } else if (request.action === "download") {
      const entry = state.entries[request.index];
      const expected = request.entry;
      if (!entry || entry.name !== expected.name || entry.page !== expected.page
          || JSON.stringify(entry.metadata) !== JSON.stringify(expected.metadata)) {
        throw Error("附件清单与待下载条目不一致");
      }
      const line = shown(".ivu-table-row", dialog)[request.index];
      const download = one(shown("button", line).filter(b => clean(b) === "下载" && !b.disabled), "单件附件下载");
      result.download_requested = true;
      download.click();
    } else {
      throw Error("不支持的附件动作");
    }
  }

  try {
    if (stage === "attachment") {
      if (attachment.action === "download") result.download_requested = false;
      attachmentStep(attachment);
      if (attachment.action === "close") {
        await wait(() => !attachmentDialog(), "关闭附件清单");
        result.dialog_closed = true;
      }
      return result;
    } else if (stage === "close") {
      await closeDetails();
      return result;
    } else if (stage === "open") {
      if (header() || modal().length) throw Error("有明细或弹窗已打开，请核查后再继续");
      const form = document.querySelector("form.ivu-form");
      if (!form || ![...form.querySelectorAll("input")].some(input => input.value === task)
          || ![...form.querySelectorAll(".ivu-tag-text")].some(node => clean(node) === entity)) {
        throw Error("查询任务或主体类型筛选与名录不一致");
      }
      const pager = document.querySelector(".ivu-page");
      const currentPage = Number(clean(pager?.querySelector(".ivu-page-item-active")));
      if (currentPage !== row.page) {
        const direct = shown(".ivu-page-item", pager).find(node => Number(clean(node)) === row.page);
        if (direct) {
          direct.click();
        } else {
          const input = one(shown(".ivu-page-options-elevator input", pager), "页码跳转");
          input.value = String(row.page);
          input.dispatchEvent(new Event("input", {bubbles: true}));
          input.dispatchEvent(new KeyboardEvent("keyup", {key: "Enter", keyCode: 13, bubbles: true}));
        }
        await wait(() => Number(clean(pager.querySelector(".ivu-page-item-active"))) === row.page, "目标列表页");
      }
      const main = await wait(() => slot(".body--wrapper tr[rowid]"), "目标单位行");
      const mainCells = [...main.cells].map(node => node.textContent.trim());
      const indexes = row.column_indexes;
      if (mainCells.length !== row.cells.length || mainCells[indexes["单位名称"]] !== row.name
        || mainCells[indexes["单位代码"]] !== row.code
        || ![entity, entity.slice(0, 2)].includes(mainCells[indexes["单位类型"]])
        || (mainCells[indexes["上报日期"]] || null) !== row.report_version
        || Number(clean(pager.querySelector(".ivu-page-item-active"))) !== row.page) throw Error("单位行身份、报送时间或页码改变");
      const actions = shown(".fixed-right--wrapper tr[rowid]").find(node => node.getAttribute("rowid") === row.code)
        ?? main.cells[indexes["操作"]];
      if (!actions || !report && !shown(".button_text", actions).some(node => clean(node) === "更多")) {
        throw Error("对应操作列未确认开展评价");
      }
      one(shown(".button_text", actions).filter(node => clean(node) === "查看明细"), "查看明细").click();
      return result;
    }
    if (stage === "tab" && tabs.includes(tab)) {
      if (!header() || !clean(header()).includes(row.name) || modal().length) throw Error("明细主体或弹窗状态异常");
      const target = one(signs(tab), "填报页签");
      if (!selected(target)) {
        if (switchTab) target.click();
        result.pending = "等待当前填报页签";
        return result;
      }
      const root = pane();
      const native = root.classList.contains("content_innerWrap");
      const basic = tab === tabs[0];
      const loading = shown(busySelector, root).some(n => getComputedStyle(n).visibility !== "hidden");
      if (loading || native && !(basic ? shown(".bc_t_cell_label", root).length && shown("input",root).some(n=>n.value===row.name)
                                     : shown(".tiWrap .pc-container", root).length)) {
        result.pending = "等待表单控件和单位身份";
        return result;
      }
      const fields = native && !basic ? readQuestions(root) : readFields(root);
      if (native && basic) {
        const sign = shown(".ivu-tabs-tab", root).filter(t=>clean(t).includes("签章扫描件报送"));
        const count = clean(sign[0]).match(/[（(]\s*(\d+)\s*[）)]/);
        const entries = covers(root);
        if (!count || entries.length !== Number(count[1]) || entries.some(e => !e.name)) {
          result.pending = "签章清单与件数不匹配";
          return result;
        }
        fields.push({path:[], label:"签章扫描件报送", evidence:"签章扫描件报送", value:null,
          kind:"attachment", direct:true, list_confirmed:true, attachments:entries});
      }
      if (basic && !fields.some(f => f.value === row.name)) throw Error("基本信息单位名称不一致");
      result.fields = fields;
      return result;
    } else {
      throw Error("不支持的编报采集阶段");
    }
  } catch (error) {
    result.issues.push(error.message);
  } finally {
    try {
      if (opened && result.issues.length && result.items.length === 0) await closeDetails();
    } catch (error) {
      result.issues.push(error.message);
    }
  }
  return result;
}
