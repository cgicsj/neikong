async () => {
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const clean = node => node?.textContent.trim() ?? "";
  const entity = "__ENTITY__";
  const report = __IS_REPORT__;
  const form = document.querySelector("form.ivu-form");
  const task = [...(form?.querySelectorAll("input") ?? [])].map(input => input.value)
    .find(value => (report ? /年度.*报告/ : /年度.*评价/).test(value));
  if (!task || ![...form.querySelectorAll(".ivu-tag-text")].some(tag => clean(tag) === entity)) {
    throw Error("请先核对查询任务、年度和单位类型");
  }
  const pager = document.querySelector(".ivu-page");
  const number = node => Number(clean(node).match(/\d+/)?.[0]);
  const totalRows = () => number(pager?.querySelector(".ivu-page-total"));
  const pageNumber = () => number(pager?.querySelector(".ivu-page-item-active"));
  const mainRows = () => [...document.querySelectorAll(".body--wrapper tr[rowid]")];
  const firstCode = () => mainRows()[0]?.getAttribute("rowid");
  const pageSize = () => number(pager?.querySelector(".ivu-select-selected-value"));
  const required = ["单位代码", "单位名称", "单位类型", "上报日期", "操作"];
  const headers = [...document.querySelectorAll(".vxe-table--header-wrapper .vxe-header--row")];
  const candidates = headers.map(header => {
    const columns = [...header.cells].map(clean);
    if (report) {
      for (const [index, name] of columns.entries()) {
        if (["报送时间", "上报时间", "报送日期"].includes(name)) columns[index] = "上报日期";
      }
    }
    while (columns.at(-1) === "") columns.pop();
    return columns;
  });
  for (const columns of [...candidates]) {
    if (columns.slice(0, 4).join("|") === "|序号||序号") candidates.push(columns.slice(2));
  }
  const matches = candidates.filter(columns => required.every(name => columns.indexOf(name) >= 0
    && columns.indexOf(name) === columns.lastIndexOf(name)) && mainRows().every(row =>
    row.cells.length === columns.length && clean(row.cells[columns.indexOf("单位代码")]) === row.getAttribute("rowid")));
  let unique = [...new Map(matches.map(columns => [JSON.stringify(columns), columns])).values()];
  if (!mainRows().length && unique.length > 1) {
    unique = unique.filter(columns => columns.slice(0, 4).join("|") !== "|序号||序号");
  }
  if (unique.length !== 1) throw Error("无法将名录列头与正文对齐");
  const [columns] = unique;
  const codeIndex = columns.indexOf("单位代码");
  const nameIndex = columns.indexOf("单位名称");
  const typeIndex = columns.indexOf("单位类型");
  const actionIndex = columns.indexOf("操作");
  const matchesType = row => [entity, entity.slice(0, 2)].includes(clean(row.cells[typeIndex]));
  const ready = async (page, previous, expectedTotal) => {
    let stable = null;
    for (let retry = 0; retry < 70; retry++) {
      const total = totalRows();
      const size = pageSize();
      const rows = mainRows();
      const key = Number.isInteger(total) && size && (expectedTotal === undefined || total === expectedTotal)
        && (pageNumber() === page || total === 0 && page === 1)
        && (total === 0 || (firstCode() && firstCode() !== previous))
        && rows.length === Math.min(size, total - (page - 1) * size)
        && rows.every(matchesType) ? [total, size, ...rows.map(r => r.getAttribute("rowid"))].join(",") : null;
      if (key && key === stable) return total;
      stable = key;
      await pause(200);
    }
    throw Error(`第 ${page} 页未确认单位类型筛选结果或预期行数`);
  };
  let previous;
  if (mainRows().some(row => !matchesType(row))) {
    const buttons = [...form.querySelectorAll("button")]
      .filter(node => clean(node) === "查询" && !node.disabled && node.getClientRects().length);
    if (buttons.length !== 1) throw Error("查询结果仍混有其他单位类型，未找到唯一查询按钮");
    buttons[0].click();
  } else if (pageNumber() !== 1 && totalRows() !== 0) {
    const first = [...pager.querySelectorAll(".ivu-page-item")].find(node => clean(node) === "1");
    if (!first) throw Error("缺少第一页入口");
    previous = firstCode();
    first.click();
  }
  const total = await ready(1, previous);

  const rows = [];
  const pages = Math.max(1, Math.ceil(total / pageSize()));
  for (let page = 1; page <= pages; page++) {
    for (const row of mainRows()) {
      const cells = [...row.cells];
      const code = row.getAttribute("rowid");
      if (cells.length !== columns.length || clean(cells[codeIndex]) !== code
          || !matchesType(row)) {
        throw Error(`第 ${page} 页身份或筛选不一致`);
      }
      const fixed = [...document.querySelectorAll(".fixed-right--wrapper tr[rowid]")]
        .find(node => node.getAttribute("rowid") === code);
      const actions = [...(fixed ?? cells[actionIndex]).querySelectorAll(".button_text")].map(clean);
      const values = cells.map(clean);
      values[actionIndex] = actions.join("／");
      rows.push({page, code, name: clean(cells[nameIndex]), cells: values,
        eligible: report || actions.includes("更多"), has_detail: actions.includes("查看明细")});
    }
    if (page === pages) break;
    const next = pager.querySelector(".ivu-page-next:not(.ivu-page-disabled)");
    if (!next) throw Error(`第 ${page} 页缺少下一页`);
    const previous = firstCode();
    next.click();
    await ready(page + 1, previous, total);
  }
  if (rows.length !== total || new Set(rows.map(row => row.code)).size !== total) {
    throw Error("逐页名录有缺失或重复");
  }
  return {task, unit_type: entity, total, page_size: pageSize(), columns, rows};
}
