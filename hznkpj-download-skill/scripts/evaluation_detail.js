async ({row, task, tab, switchTab = true, attachment = null, offset = 0, stage = "items"}) => {
  const entity = "汇总部门";
  const report = false;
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
    [...node.querySelectorAll(".progress-span")].some(tab => clean(tab) === "评价指标打分"));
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
  const current = () => shown(".treeNode.active").find(node => node.querySelector(".title"));
  const topicRoot = () => shown(".tiWrap .pc-container.container-self").find(node =>
    shown(".pc-container:not(.container-self)", node).length);
  const supplementaryRoot = () => {
    const tabs = header();
    return tabs?.parentElement?.querySelector(":scope > .content_innerWrap")
      ?? shown(".ivu-tabs-tabpane-active").find(node => !node.contains(tabs)) ?? null;
  };
  function supplementaryValue(node) {
    const inputs = shown(controls, node);
    if (!inputs.length) return null;
    if (inputs.every(input => ["radio", "checkbox"].includes(input.type))) {
      const chosen = inputs.filter(input => input.checked).map(input => clean(input.closest("label")));
      if (chosen.some(label => !label)) throw Error("补充说明选项文字未确认");
      return chosen.join("、") || "未选";
    }
    return inputs.map(fieldValue).join("、");
  }
  function captureSupplementary(root) {
    const native = root.classList.contains("content_innerWrap");
    const fields = [];
    const topics = shown(".tiWrap .pc-container:not(.container-self)", root);
    const title = clean(root.querySelector(".titleSection"));
    if (native && (!title.startsWith("补充说明") || !/共\s*1\s*页/.test(title))) {
      throw Error("补充说明页签内容或页数未确认");
    }
    for (const topic of topics) {
      const label = clean(topic.querySelector(".title-words-class, .html-control")).replace(/^[*＊]\s*/, "");
      const value = supplementaryValue(topic);
      if (!label && !clean(topic) && value === null) continue;
      if (!label) throw Error("补充说明题目标题未确认");
      fields.push({label, value: value ?? clean(topic).replace(label, "").trim()});
    }
    const panels = shown(".ivu-collapse-item", root).filter(p =>
      clean(p.querySelector(".ivu-collapse-header")) === "复核补充说明");
    for (const panel of panels) {
      const box = one(shown(".collapse-content", panel), "复核补充说明内容");
      for (const line of [...box.children].filter(visible)) {
        const text = clean(line);
        if (!text) continue;
        const input = supplementaryValue(line);
        const colon = text.indexOf("：");
        if (input !== null && line.matches(".ivu-radio-group, .ivu-checkbox-group")) {
          const previous = fields.at(-1);
          if (!previous?.label.startsWith("复核补充说明 / ") || previous.value ||
              previous.label !== "复核补充说明 / " + clean(line.previousElementSibling)) {
            throw Error("复核补充说明选项与题干无法对应");
          }
          previous.value = input;
          continue;
        }
        const label = input !== null ? text.split("\n")[0] : colon < 0 ? text : text.slice(0, colon + 1);
        const value = input ?? (colon < 0 ? "" : text.slice(colon + 1).trim());
        fields.push({label: "复核补充说明 / " + label, value});
      }
    }
    if (native && (!fields.length || shown(controls, root).some(input =>
        !topics.some(t => t.contains(input)) && !panels.some(p => p.contains(input)) && !input.closest("table")))) {
      throw Error("补充说明未加载完成或存在未定位的控件");
    }
    const tables = shown("table", root).map(table => shown("tr", table).map(line =>
      [...line.cells].map(cell => ({text: clean(cell), value: supplementaryValue(cell),
        colspan: cell.colSpan, rowspan: cell.rowSpan}))));
    if (!native) {
      for (const item of shown(".ivu-form-item", root)) {
        const label = clean(item.querySelector(".ivu-form-item-label,.label"));
        const value = supplementaryValue(item) ?? clean(item.querySelector(".ivu-form-item-content"));
        if (label || value) fields.push({label, value});
      }
    }
    const text = native ? "" : clean(root);
    return {confirmed: true, captured_at: new Date().toISOString(), text, tables, fields};
  }
  const groupTitles = !summary ? ["一、组织层面内部控制", "二、业务层面内部控制", "三、内部监督", "四、补充指标"] : ["一、部门本级及所属单位内部控制体系建立与实施情况", "二、部门对本级及所属单位内部控制的指导与监督情况", "三、补充指标"];
  const groups = () => [...document.querySelector(".unit-questionnaire-tree")?.children ?? []]
    .filter(node => node.querySelector(".treeNode.wrapNode"));
  const groupTitle = node => clean(node.querySelector(".wrapNode .title"));
  const groupItems = node => shown(".treeNode.parentNode", node);

  async function indicatorPlan(expected) {
    const blocks = await wait(() => groups().length === groupTitles.length && groups(), "评价大类");
    if (blocks.some((node, index) => groupTitle(node) !== groupTitles[index])) {
      throw Error("评价大类名称或顺序与系统目录不符");
    }
    for (const block of blocks) {
      if (!groupItems(block).length) {
        const toggle = summary ? [] : shown(".wrapNode .arrow", block);
        one(toggle.length ? toggle : shown(".wrapNode .title", block), "展开" + groupTitle(block)).click();
        await wait(() => groupItems(block).length, groupTitle(block) + "子项目");
      }
    }
    const plan = blocks.flatMap(block => groupItems(block).map(node =>
      ({node, group: groupTitle(block), title: clean(node.querySelector(".title"))})));
    if (plan.length !== expected || new Set(plan.map(item => JSON.stringify([item.group, item.title]))).size !== expected
        || plan.some(item => !item.title)) throw Error("各大类的项目数与系统页数不一致或含重复项目");
    return plan;
  }
  function indicatorText(node) {
    let label = clean(node);
    if (!node) return label;
    const isGray = element => {
      const rgb = getComputedStyle(element).color.match(/[\d.]+/g)?.slice(0, 3).map(Number);
      return rgb?.length === 3 && Math.min(...rgb) >= 95 && Math.max(...rgb) - Math.min(...rgb) <= 22;
    };
    for (const element of node.querySelectorAll("*")) {
      if (!visible(element) || (!element.matches(".title-instructions") && !isGray(element))) continue;
      const explanation = clean(element);
      if (explanation && explanation !== label) label = label.replace(explanation, "");
    }
    return label.split("\n")
      .filter(line => !/部门二级评价指标的评价内容得分|本项指标得分由系统自动计算生成/.test(line))
      .join("\n").replace(/^[*＊]\s*/, "").trim();
  }

  function indicatorAnswer(block, label) {
    // 查看明细 uses disabled controls, but their checked state and value are still available.
    const inputs = shown(controls, block);
    const choices = inputs.filter(input => input.type === "radio" || input.type === "checkbox")
      .map(input => ({label: clean(input.closest("label")), selected: input.checked}));
    const applicabilityOptions = new Set(["适用", "不适用"]);
    if (label.startsWith("是否适用") || (choices.length && choices.every(answer => applicabilityOptions.has(answer.label)))) {
      const selected = choices.filter(answer => answer.selected && applicabilityOptions.has(answer.label));
      return {kind: "applicability", applicability: selected.length === 1 ? selected[0].label : null};
    }

    const scoreWithUnit = /^\d+(?:\.\d+)?\s*分$/;
    if (choices.length) {
      const scoreOptions = choices.filter(answer => scoreWithUnit.test(answer.label));
      const selected = choices.filter(answer => answer.selected);
      if (scoreOptions.length && selected.length === 1 && selected[0].label === "不适用") {
        return {kind: "applicability", applicability: "不适用"};
      }
      return scoreOptions.length ? {answers: scoreOptions.filter(answer => answer.selected)} : {kind: "unclassified"};
    }
    const prompt = clean(block.parentElement.querySelector(":scope > .html-control"));
    if (block.classList.contains("single-blank") && /得分由系统自动计算/.test(prompt)) {
      const value = inputs.length === 1 ? fieldValue(inputs[0]).trim() : "";
      return {answers: /^\d+(?:\.\d+)?$/.test(value) ? [{label: "系统自动计算得分", value}] : []};
    }
    const valueFields = inputs.map(input => {
      const cell = input.closest(".multiple-blank-item");
      const label = cell ? clean(cell.previousElementSibling) : "";
      return {label, value: fieldValue(input)};
    });
    const scoreLabel = /得分|评分|分值/;
    const scoreFields = valueFields.filter(answer => scoreWithUnit.test(answer.value) || scoreLabel.test(answer.label));
    if (!scoreFields.length) return {kind: "unclassified"};
    return {answers: scoreFields.filter(answer => scoreWithUnit.test(answer.value)
      || /^\d+(?:\.\d+)?$/.test(answer.value))};
  }
  const sameProject = title => clean(current()?.querySelector(".title")) === title;
  function openAttachment(request) {
      const blocks = shown(".question-content-class.file-upload-question", topicRoot() ?? document);
      const block = blocks[request.field];
      if (!block || indicatorText(block.parentElement.querySelector(":scope > .html-control")) !== request.evidence) {
        throw Error("待打开的附件题目不匹配");
      }
      one(shown(".uploadWrapBtn", block).filter(n => clean(n) === "查看附件"), "逐题查看附件").click();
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
    if (stage === "basic") {
      await wait(() => header() && clean(header()).includes(row.name), "评价明细和单位身份");
      opened = true;
      if (!shown(basicSelector).length) {
        const basicTab = one(signs("基本信息"), "基本信息");
        (basicTab.querySelector("span") ?? basicTab).click();
      }
      await wait(() => shown(basicSelector).some(group =>
        clean(group.querySelector(".collpse-panel-title-icon")) === "单位基本信息"
        && shown(controls, group).some(input => input.value === row.name)), "基本信息和单位身份");
      result.basic = shown(basicSelector).filter(group => shown("table", group).length).map(group => ({
        title: clean(group.querySelector(".collpse-panel-title-icon")),
        rows: shown("tr", group).map(line => [...line.cells].map(cell => {
          const inputs = shown(controls, cell);
          return {text: clean(cell), colspan: cell.colSpan, rowspan: cell.rowSpan,
            value: inputs.length ? inputs.map(fieldValue).join("、") : null};
        })),
      }));
      if (!result.basic.some(group => group.rows.flat().some(cell => cell.value === row.name))) {
        throw Error("明细基本信息的单位名称与列表不一致");
      }
      return result;
    } else if (stage === "scores") {
      if (!header() || !clean(header()).includes(row.name) || modal().length) throw Error("明细身份或状态无法确认");
      one(signs("评价指标打分"), "评价指标打分").click();
      return result;
    } else if (!summary && stage === "supplementary") {
      if (!header() || !clean(header()).includes(row.name) || modal().length) throw Error("明细身份或状态无法确认");
      const selected = node => node.getAttribute("aria-selected") === "true"
        || /(?:^|\s)(?:active|current|selected|progress-check-span)(?:\s|$)/.test(node.className);
      const tabNode = one(signs("补充说明"), "补充说明");
      if (!selected(tabNode)) tabNode.click();
      // The review panel mounts before its disabled fields receive their values.
      // Re-read the live form; never populate its contents from the roster.
      let previous = null;
      let since = 0;
      const deadline = Date.now() + 60000;
      let reason = "补充说明内容尚未稳定";
      while (Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 350));
        if (!header() || !clean(header()).includes(row.name) || modal().length) throw Error("补充说明主体或弹窗状态改变");
        const root = supplementaryRoot();
        if (!root || !selected(one(signs("补充说明"), "补充说明")) ||
            shown(busySelector, root).some(n => getComputedStyle(n).visibility !== "hidden")) {
          previous = null;
          continue;
        }
        const native = root.classList.contains("content_innerWrap");
        if (native &&
            (!clean(root.querySelector(".titleSection")).startsWith("补充说明") ||
              !shown(".tiWrap .showTopic", root).length)) {
          previous = null;
          continue;
        }
        const data = captureSupplementary(root);
        const reviewed = row.reviewRecorded || false;
        if (native && reviewed) {
          const review = data.fields.filter(f => f.label.startsWith("复核补充说明 / "));
          if (!review.some(f => f.label.includes("复核得分") && /^\d+(\.\d+)?$/.test(f.value))
              || !review.some(f => f.label.includes("复核结果") && f.value.trim())
              || review.some(f => f.value === "未选")) {
            reason = "已复核单位的补充说明复核值尚未加载";
            previous = null;
            continue;
          }
        }
        const key = JSON.stringify([data.fields, data.text, data.tables]);
        if (previous !== key) {
          previous = key;
          since = Date.now();
        } else if (Date.now() - since >= 1000) {
          result.supplementary = data;
          return result;
        }
      }
      throw Error(reason);
    } else if (stage === "items") {
      if (!header() || modal().length || !shown(".content_top").some(node => clean(node).includes(row.name))) {
        throw Error("续采时当前明细无法确认");
      }
      opened = true;
    } else {
      throw Error("不支持的采集阶段");
    }
    const title = await wait(() => shown(".titleSection").find(node => /共\s*\d+\s*页/.test(clean(node))), "指标页总数");
    result.score_summary = clean(title);
    result.expected_items = Number(result.score_summary.match(/共\s*(\d+)\s*页/)[1]);
    const plan = await indicatorPlan(result.expected_items);
    result.indicator_plan = plan.map(({group, title}) => ({group, title}));
    const order = offset + 1;
    if (order <= result.expected_items) {
      const target = plan[offset];
      if (current() !== target.node) {
        const previous = topicRoot();
        const previousText = clean(previous);
        target.node.querySelector(".title").click();
        await wait(() => current() === target.node && topicRoot()
          && (topicRoot() !== previous || clean(topicRoot()) !== previousText), target.title + "正文");
      }
      const root = await wait(topicRoot, "当前指标内容");
      const section = {
        order, title: target.title, group: target.group, score: summary ? clean(target.node.querySelector(".treeNodeScore")) : clean(target.node),
        fields: [],
      };
      result.items.push(section);
      for (const topic of shown(".pc-container:not(.container-self)", root)) {
        const block = topic.querySelector(":scope > div > .question-content-class");
        if (!block) {
          const heading = indicatorText(topic);
          if (topic.classList.contains("notTopic") && heading) section.fields.push({heading});
          else if (clean(topic)) result.issues.push(`${section.title}：出现未识别题型`);
          continue;
        }
        if (block.classList.contains("file-upload-question")) {
          const evidence = indicatorText(block.parentElement.querySelector(":scope > .html-control"));
          section.fields.push({kind: "attachment", label: "附件", evidence, attachments: [], list_confirmed: false,
            expected_names: shown(".fileName", block).map(nameOf)});
        } else {
          const label = indicatorText(block.parentElement.querySelector(":scope > .html-control"));
          if (label) {
            section.fields.push({label, ...indicatorAnswer(block, label)});
          } else {
            result.issues.push(`${section.title}：指标题干未识别`);
          }
        }
      }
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
