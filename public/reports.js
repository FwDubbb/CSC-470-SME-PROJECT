const MONTHS = Array.from({ length: 12 }, (_, index) =>
  new Date(2026, index, 1).toLocaleString("en-US", { month: "long" }),
);
const COLORS = [
  "#4c4f52",
  "#626568",
  "#777a7d",
  "#8c8f92",
  "#a1a3a5",
  "#5a5d60",
  "#707376",
  "#b6b8ba",
];
const NS = "http://www.w3.org/2000/svg";

function svgElement(name, attributes = {}, text) {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attributes))
    node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

function chart(width, height, label) {
  return svgElement("svg", {
    viewBox: `0 0 ${width} ${height}`,
    role: "group",
    "aria-label": label,
  });
}

function titled(node, label) {
  node.append(svgElement("title", {}, label));
  node.setAttribute("aria-label", label);
  return node;
}

export function createReports({ api, money }) {
  const $ = (id) => document.getElementById(id);
  const currentYear = new Date().getFullYear();
  let year = currentYear;
  let month = new Date().getMonth();
  let data = null;
  let version = 0;
  $("report-month").replaceChildren(
    ...MONTHS.map((name, index) => new Option(name, index)),
  );
  $("report-month").value = month;
  $("report-year").replaceChildren(new Option(year, year));

  function selectMonth(index) {
    month = index;
    $("report-month").value = index;
    render();
  }

  function monthAction(node, index) {
    node.setAttribute("tabindex", "0");
    node.setAttribute("role", "button");
    node.setAttribute("aria-pressed", String(month === index));
    node.classList.add("report-month-target");
    node.addEventListener("click", () => selectMonth(index));
    node.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        selectMonth(index);
      }
    });
  }

  function bars() {
    const svg = chart(
      720,
      284,
      `${year} monthly income and expenses. Select a month for details.`,
    );
    const maximum = Math.max(
      100,
      ...data.months.flatMap((row) => [row.income, row.expenses]),
    );
    for (let step = 0; step <= 4; step++) {
      const y = 224 - step * 48;
      svg.append(
        svgElement("line", {
          x1: 76,
          x2: 712,
          y1: y,
          y2: y,
          class: "report-gridline",
        }),
      );
      svg.append(
        svgElement(
          "text",
          { x: 68, y: y + 4, "text-anchor": "end", class: "report-axis" },
          money((maximum * step) / 4),
        ),
      );
    }
    data.months.forEach((row, index) => {
      const x = 84 + index * 52;
      const group = titled(
        svgElement("g"),
        `${MONTHS[index]}: income ${money(row.income)}, expenses ${money(row.expenses)}, net ${money(row.balance)}. Show month.`,
      );
      monthAction(group, index);
      group.append(
        svgElement("rect", {
          x: x - 5,
          y: 22,
          width: 48,
          height: 244,
          rx: 9,
          class:
            month === index
              ? "report-month-selected"
              : "report-month-background",
        }),
      );
      for (const [key, offset, color] of [
        ["income", 0, "#38877a"],
        ["expenses", 18, "#ee9965"],
      ]) {
        const height = (row[key] / maximum) * 192;
        group.append(
          svgElement("rect", {
            x: x + offset,
            y: 224 - height,
            width: 14,
            height,
            rx: 4,
            fill: color,
          }),
        );
      }
      group.append(
        svgElement(
          "text",
          { x: x + 16, y: 251, "text-anchor": "middle", class: "report-axis" },
          MONTHS[index].slice(0, 3),
        ),
      );
      svg.append(group);
    });
    $("report-bars").replaceChildren(svg);
  }

  function line() {
    let running = 0;
    const values = data.months.map((row) => (running += row.balance));
    const low = Math.min(0, ...values);
    const high = Math.max(100, ...values);
    const y = (value) => 212 - ((value - low) / (high - low)) * 174;
    const svg = chart(
      720,
      270,
      `${year} cumulative net cash flow, starting at zero in January.`,
    );
    for (let step = 0; step <= 4; step++) {
      const value = low + ((high - low) * step) / 4;
      svg.append(
        svgElement("line", {
          x1: 86,
          x2: 700,
          y1: y(value),
          y2: y(value),
          class: "report-gridline",
        }),
      );
      svg.append(
        svgElement(
          "text",
          {
            x: 78,
            y: y(value) + 4,
            "text-anchor": "end",
            class: "report-axis",
          },
          money(value),
        ),
      );
    }
    svg.append(
      svgElement("line", {
        x1: 86,
        x2: 700,
        y1: y(0),
        y2: y(0),
        class: "report-zero",
      }),
    );
    svg.append(
      svgElement("polyline", {
        points: values
          .map((value, index) => `${94 + index * 54},${y(value)}`)
          .join(" "),
        fill: "none",
        stroke: "#27a69a",
        "stroke-width": 3.5,
        "stroke-linejoin": "round",
      }),
    );
    values.forEach((value, index) => {
      const point = titled(
        svgElement("circle", {
          cx: 94 + index * 54,
          cy: y(value),
          r: month === index ? 7 : 4.5,
          fill: "#27a69a",
          stroke: "#fff",
          "stroke-width": 2,
          tabindex: 0,
        }),
        `${MONTHS[index]} cumulative net: ${money(value)}`,
      );
      svg.append(
        point,
        svgElement(
          "text",
          {
            x: 94 + index * 54,
            y: 246,
            "text-anchor": "middle",
            class: "report-axis",
          },
          MONTHS[index].slice(0, 3),
        ),
      );
    });
    $("report-line").replaceChildren(svg);
  }

  function expenseMix(row) {
    const categories = data.categories.filter(
      (category) => category.month === month + 1,
    );
    const svg = chart(
      260,
      230,
      `${MONTHS[month]} expense breakdown. ${categories.length ? "See category amounts below." : "No expenses recorded."}`,
    );
    svg.append(
      svgElement("circle", {
        cx: 130,
        cy: 112,
        r: 78,
        fill: "none",
        stroke: "#dededb",
        "stroke-width": 28,
      }),
    );
    let offset = 0;
    const circumference = 2 * Math.PI * 78;
    $("report-category-list").replaceChildren();
    categories.forEach((category, index) => {
      const fraction = category.amount / row.expenses;
      const color = COLORS[index % COLORS.length];
      svg.append(
        titled(
          svgElement("circle", {
            cx: 130,
            cy: 112,
            r: 78,
            fill: "none",
            stroke: color,
            "stroke-width": 28,
            "stroke-dasharray": `${fraction * circumference} ${circumference}`,
            "stroke-dashoffset": -offset * circumference,
            transform: "rotate(-90 130 112)",
          }),
          `${category.name}: ${money(category.amount)} (${(fraction * 100).toFixed(1)}%)`,
        ),
      );
      offset += fraction;
      const item = document.createElement("li");
      const swatch = svgElement("svg", {
        width: 12,
        height: 12,
        "aria-hidden": true,
      });
      swatch.append(
        svgElement("rect", { width: 12, height: 12, rx: 3, fill: color }),
      );
      const label = document.createElement("span");
      label.textContent = category.name;
      const amount = document.createElement("strong");
      amount.textContent = `${money(category.amount)} · ${(fraction * 100).toFixed(1)}%`;
      item.append(swatch, label, amount);
      $("report-category-list").append(item);
    });
    svg.append(
      svgElement(
        "text",
        {
          x: 130,
          y: 108,
          "text-anchor": "middle",
          class: "report-donut-total",
        },
        money(row.expenses),
      ),
    );
    svg.append(
      svgElement(
        "text",
        { x: 130, y: 133, "text-anchor": "middle", class: "report-axis" },
        row.expenses ? "total expenses" : "no expenses yet",
      ),
    );
    $("report-donut").replaceChildren(svg);
    $("report-mix-month").textContent = ` / ${MONTHS[month].slice(0, 3)}`;
  }

  function stock() {
    const { items, units, value, lowStock, outOfStock } = data.stock;
    $("report-stock-value").textContent = money(value);
    const statuses = [
      ["Healthy · above threshold", items - lowStock - outOfStock, "#27a69a"],
      ["Low · at or below threshold", lowStock, "#ee9965"],
      ["Out of stock", outOfStock, "#bf5d59"],
    ];
    const meter = chart(
      280,
      20,
      `${items} inventory items: ${lowStock} low, ${outOfStock} out of stock.`,
    );
    let x = 0;
    meter.append(
      svgElement("rect", { width: 280, height: 16, rx: 5, fill: "#dededb" }),
    );
    $("report-stock-list").replaceChildren();
    for (const [label, count, color] of statuses) {
      const width = items ? (count / items) * 280 : 0;
      meter.append(svgElement("rect", { x, width, height: 16, fill: color }));
      x += width;
      const item = document.createElement("li");
      const name = document.createElement("span");
      name.textContent = label;
      const number = document.createElement("strong");
      number.textContent = count;
      item.append(name, number);
      $("report-stock-list").append(item);
    }
    $("report-stock-meter").replaceChildren(meter);
    $("report-stock-note").textContent = items
      ? `${units.toLocaleString()} units across ${items} items. ${lowStock + outOfStock ? `${lowStock + outOfStock} items may need restocking.` : "All items are above their low-stock thresholds."}`
      : "Add inventory items to see your stock health here.";
  }

  function comparison(value, previous) {
    if (!month) return "January · first month of this year";
    if (!previous) return `Previous month: ${money(0)}`;
    const change = ((value - previous) / previous) * 100;
    return `${Math.abs(change).toFixed(1)}% ${change < 0 ? "lower" : "higher"} than ${MONTHS[month - 1]}`;
  }

  function render() {
    if (!data) return;
    const row = data.months[month];
    const previous = data.months[month - 1];
    $("report-net").textContent = money(row.balance);
    $("report-net-note").textContent =
      `${MONTHS[month]} ${year} · ${row.count} records`;
    $("report-income").textContent = money(row.income);
    $("report-expenses").textContent = money(row.expenses);
    $("report-income-note").textContent = comparison(
      row.income,
      previous?.income,
    );
    $("report-expense-note").textContent = comparison(
      row.expenses,
      previous?.expenses,
    );
    $("report-retained").textContent = row.income
      ? `${((row.balance / row.income) * 100).toFixed(1)}%`
      : "—";
    const totalIncome = data.months.reduce((sum, item) => sum + item.income, 0);
    const totalExpenses = data.months.reduce(
      (sum, item) => sum + item.expenses,
      0,
    );
    $("report-year-summary").textContent =
      `${year} totals · Income ${money(totalIncome)} · Expenses ${money(totalExpenses)} · Net ${money(totalIncome - totalExpenses)}`;
    $("report-status").textContent = row.count
      ? ""
      : `No transactions in ${MONTHS[month]} ${year}. Choose another month or record an entry to build your report.`;
    bars();
    line();
    expenseMix(row);
    stock();
    $("report-table-caption").textContent = `${year} monthly report in USD`;
    $("report-table").replaceChildren(
      ...data.months.map((item, index) => {
        const tr = document.createElement("tr");
        for (const value of [
          MONTHS[index],
          money(item.income),
          money(item.expenses),
          money(item.balance),
          item.count,
        ]) {
          const td = document.createElement("td");
          td.textContent = value;
          tr.append(td);
        }
        return tr;
      }),
    );
    $("report-content").hidden = false;
  }

  async function load() {
    const request = ++version;
    $("reports-section").setAttribute("aria-busy", "true");
    if (!data) $("report-status").textContent = "Loading your reports…";
    try {
      const result = await api(
        "/api/reports?year=" + String(year).padStart(4, "0"),
      );
      if (request !== version) return;
      data = result;
      const years = [...new Set([currentYear, year, ...data.years])].sort(
        (a, b) => b - a,
      );
      $("report-year").replaceChildren(
        ...years.map((value) => new Option(value, value)),
      );
      $("report-year").value = year;
      $("report-retry").hidden = true;
      render();
    } catch (error) {
      if (request !== version) return;
      data = null;
      $("report-content").hidden = true;
      $("report-status").textContent =
        "Could not load reports. " + error.message;
      $("report-retry").hidden = false;
    } finally {
      if (request === version)
        $("reports-section").setAttribute("aria-busy", "false");
    }
  }

  function clear() {
    version++;
    data = null;
    year = currentYear;
    month = new Date().getMonth();
    $("report-month").value = month;
    $("report-year").replaceChildren(new Option(year, year));
    $("report-content").hidden = true;
    $("report-status").textContent = "";
    $("report-retry").hidden = true;
    for (const id of [
      "report-bars",
      "report-line",
      "report-donut",
      "report-category-list",
      "report-stock-meter",
      "report-stock-list",
      "report-table",
    ])
      $(id).replaceChildren();
    for (const id of [
      "report-net",
      "report-income",
      "report-expenses",
      "report-retained",
      "report-stock-value",
    ])
      $(id).textContent = "—";
    $("reports-section").setAttribute("aria-busy", "false");
  }

  $("report-month").addEventListener("change", () =>
    selectMonth(Number($("report-month").value)),
  );
  $("report-year").addEventListener("change", () => {
    year = Number($("report-year").value);
    data = null;
    $("report-content").hidden = true;
    void load();
  });
  $("report-retry").addEventListener("click", load);
  return { load, clear };
}
