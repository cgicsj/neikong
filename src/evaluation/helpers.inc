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
