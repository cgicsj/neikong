async ({row, task, tab, switchTab = true, attachment = null, offset = 0, stage = "items"}) => {
  const entity = "__ENTITY__";
  const report = __IS_REPORT__;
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
    [...node.querySelectorAll(".progress-span")].some(tab => clean(tab) === "__SECOND_TAB__"));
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
  // @domain_helpers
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
    // @domain_stages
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
