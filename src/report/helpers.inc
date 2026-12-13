  const tabs = ["基本信息录入", "__SECOND_TAB__"];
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
