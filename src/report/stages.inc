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
