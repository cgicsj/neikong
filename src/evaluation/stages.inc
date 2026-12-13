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
