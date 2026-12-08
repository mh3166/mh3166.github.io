const instances = new WeakMap();
const dollar = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const svgNS = "http://www.w3.org/2000/svg";

function money(cents) {
  return dollar.format(cents / 100).replace(/\.00$/, "");
}

function chartMoney(cents) {
  return cents < 100000 ? money(cents) : new Intl.NumberFormat("en-US", {
    style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 2
  }).format(cents / 100);
}

// At each distinct bid, demand includes everyone whose bid equals that price.
// Between consecutive bids demand is constant, so its highest revenue is at the upper bid.
function summarize(counts) {
  let buyers = Array.from(counts.values()).reduce((sum, count) => sum + count, 0);
  return [...counts].sort(([a], [b]) => a - b).map(([price, count]) => {
    const row = { price, count, buyers, revenue: price * buyers };
    buyers -= count;
    return row;
  });
}

function buyersAt(rows, price) {
  return rows.find(row => row.price >= price)?.buyers ?? 0;
}

function svgNode(tag, attributes, content) {
  const node = document.createElementNS(svgNS, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (content !== undefined) node.textContent = content;
  return node;
}

function makeChart(svg, rows, price, maxPrice, measure, sample) {
  const points = [[0, buyersAt(rows, 0)]];
  for (const row of rows) {
    points.push([row.price, row.buyers], [row.price + 1, row.buyers - row.count]);
  }
  points.push([maxPrice, 0]);
  const yValue = (p, q) => measure === "buyers" ? q : p * q;
  const maxValue = Math.max(1, ...rows.map(row => row[measure]));
  const x = p => 65 + (p / maxPrice) * 369;
  const y = value => 158 - (value / maxValue) * 136;
  const yLabel = value => measure === "buyers" ? String(value) : chartMoney(value);
  const chosen = yValue(price, buyersAt(rows, price));
  const title = measure === "buyers" ? "Buyers by price" : "Revenue by price";
  svg.setAttribute("aria-label", title + (sample ? " in this sample" : "") + ". At " + money(price) + ", " +
    (measure === "buyers" ? chosen + " buyers." : "revenue is " + money(chosen) + "."));
  const nodes = [];
  for (const value of new Set([0, Math.round(maxValue / 2), maxValue])) {
    nodes.push(svgNode("line", {x1:65,x2:434,y1:y(value),y2:y(value),class:"px-gridline"}));
    nodes.push(svgNode("text", {x:58,y:y(value)+4,"text-anchor":"end"}, yLabel(value)));
  }
  for (const p of new Set([0, Math.round(maxPrice / 2), maxPrice])) {
    const align = p === 0 ? "start" : p === maxPrice ? "end" : "middle";
    nodes.push(svgNode("text", {x:x(p),y:180,"text-anchor":align}, chartMoney(p)));
  }
  nodes.push(svgNode("text", {x:250,y:202,"text-anchor":"middle"}, "Price per session"));
  const path = points.map(([p, q], index) =>
    (index === 0 ? "M" : "L") + x(p) + " " + y(yValue(p, q))).join(" ");
  nodes.push(svgNode("path", {d:path,class:"px-curve"}));
  nodes.push(svgNode("line", {x1:x(price),x2:x(price),y1:16,y2:158,class:"px-cursor"}));
  nodes.push(svgNode("circle", {cx:x(price),cy:y(chosen),r:4.8,class:"px-marker"}));
  svg.replaceChildren(...nodes);
}

function histogram(rows) {
  if (rows.length <= 8) return rows.map(row => ({label: money(row.price), count: row.count}));
  const max = rows[rows.length - 1].price;
  const target = (max + 1) / 6;
  const power = 10 ** Math.floor(Math.log10(target));
  const width = Math.max(1, Math.ceil(target / power) * power);
  const bins = Array.from({length: Math.floor(max / width) + 1}, (_, index) => ({
    label: money(index * width) + "–" + money((index + 1) * width - 1), count: 0
  }));
  for (const row of rows) bins[Math.floor(row.price / width)].count += row.count;
  return bins;
}

function fillDistribution(target, rows) {
  const bins = histogram(rows);
  const highest = Math.max(1, ...bins.map(bin => bin.count));
  const items = bins.map(bin => {
    const item = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = bin.label;
    const track = document.createElement("span");
    track.className = "px-bar-track";
    track.setAttribute("aria-hidden", "true");
    const bar = document.createElement("span");
    bar.style.width = 100 * bin.count / highest + "%";
    track.append(bar);
    const count = document.createElement("span");
    count.textContent = String(bin.count);
    item.append(label, track, count);
    return item;
  });
  target.replaceChildren(...items);
}

function mount(container, student, sample) {
  const root = document.createElement("section");
  root.className = "price-explorer";
  root.dataset.audience = student ? "student" : "instructor";
  root.dataset.sample = String(sample);
  const frequencyLabel = sample ? "Number of sampled students by maximum bid" : "Number of students by maximum bid";
  const dataLabel = student ? (sample ? "Sample willingness to pay" : "Class willingness to pay") : "View the data by bid";
  root.innerHTML = `
    <h2>Price explorer</h2>
    <p class="px-empty">${sample ? "This sample contains no bids." : "The first bid will appear here when a student responds."}</p>
    <div class="px-content" hidden>
      <p class="px-intro">Try a price. Each ${sample ? "sampled student" : "student"} whose bid meets or exceeds it counts as one buyer.</p>
      <div class="px-console">
        <div class="px-price">
          <label>Price per session ($)<input class="px-number" type="number" min="0" step="0.01" inputmode="decimal" value="3"></label>
          <input class="px-slider" type="range" min="0" step="1" aria-label="Adjust price per session">
        </div>
        <dl class="px-metrics">
          <div><dt>${sample ? "Buyers in sample" : "Buyers"}</dt><dd class="px-buyers"></dd></div>
          <div><dt>${sample ? "Sample revenue" : "Class revenue"}</dt><dd class="px-revenue"></dd></div>
        </dl>
      </div>
      ${student ? `<section class="px-comparison">
        <h3>Compare your prices</h3>
        <button type="button" class="px-save">Save this price</button>
        <ul class="px-saved" aria-label="Saved price comparisons"></ul>
      </section>` : ""}
      <div class="px-plots">
        <section class="px-panel"><h3>${sample ? "Sample demand and revenue" : "Demand and revenue"}</h3>
          <div class="px-tabs" role="group" aria-label="Choose chart">
            <button type="button" data-measure="buyers" aria-pressed="true">Buyers</button>
            <button type="button" data-measure="revenue" aria-pressed="false">Revenue</button>
          </div>
          <svg class="px-chart" viewBox="0 0 446 207" role="img"></svg>
        </section>
        <section class="px-panel"><h3>Willingness to pay</h3>
          <p class="px-sub">${frequencyLabel}</p>
          <ul class="px-hist" aria-label="${frequencyLabel}"></ul>
        </section>
      </div>
      <div class="px-optimum">
        <button type="button" class="px-reveal" aria-expanded="false">Reveal best price</button>
        <p class="px-answer" role="status" hidden></p>
      </div>
      <details class="px-data"><summary>${dataLabel}</summary>
        <div class="px-table-wrap"><table><thead><tr><th>Maximum willingness to pay</th><th>Responses</th>${student ? "" : "<th>Buyers at this price</th><th>Revenue</th>"}</tr></thead><tbody></tbody></table></div>
      </details>
    </div>`;
  container.replaceChildren(root);
  const find = selector => root.querySelector(selector);
  const number = find(".px-number");
  const slider = find(".px-slider");
  const reveal = find(".px-reveal");
  const answer = find(".px-answer");
  const save = find(".px-save");
  const saved = new Set();
  if (student) {
    const table = find(".px-data");
    table.open = true;
    find(".px-content").prepend(table);
  }
  let rows = [], total = 0, price = 300, maxPrice = 300, measure = "buyers", revealed = false;
  let previousSignature = null;

  function drawPrice() {
    const buyers = buyersAt(rows, price);
    find(".px-buyers").textContent = buyers + " / " + total;
    find(".px-revenue").textContent = money(price * buyers);
    slider.max = maxPrice;
    slider.value = price;
    slider.setAttribute("aria-valuetext", money(price));
    makeChart(find(".px-chart"), rows, price, maxPrice, measure, sample);
    if (student) {
      save.disabled = saved.has(price) || !number.value || !number.validity.valid;
      save.textContent = saved.has(price) ? "Price saved" : "Save this price";
    }
  }

  function drawSaved() {
    if (!student) return;
    const cards = Array.from(saved, tried => {
      const buyers = buyersAt(rows, tried);
      const li = document.createElement("li");
      const title = document.createElement("strong");
      title.textContent = money(tried) + " per session";
      const demand = document.createElement("span");
      demand.textContent = buyers + (buyers === 1 ? " buyer" : " buyers") + (sample ? " in sample" : "");
      const revenue = document.createElement("span");
      revenue.textContent = money(tried * buyers) + (sample ? " sample revenue" : " revenue");
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", "Remove the " + money(tried) + " price");
      remove.addEventListener("click", () => {
        saved.delete(tried);
        drawSaved();
        drawPrice();
        (save.disabled ? number : save).focus();
      });
      li.append(title, demand, revenue, remove);
      return li;
    });
    find(".px-saved").replaceChildren(...cards);
  }
  save?.addEventListener("click", () => {
    saved.add(price);
    drawSaved();
    drawPrice();
  });

  function drawOptimum() {
    reveal.setAttribute("aria-expanded", String(revealed));
    reveal.textContent = revealed ? "Hide best price" : "Reveal best price";
    answer.hidden = !revealed;
    if (!revealed) return;
    const best = Math.max(...rows.map(row => row.revenue));
    if (best === 0) {
      answer.textContent = "Every bid is $0. Every nonnegative price earns $0 in this sample.";
      return;
    }
    const winners = rows.filter(row => row.revenue === best);
    answer.textContent = winners.length === 1
      ? money(winners[0].price) + " earns the most in this sample. " + winners[0].buyers +
        (winners[0].buyers === 1 ? " buyer pays " : " buyers pay ") + money(best) + " in total."
      : winners.map(row => money(row.price)).join(", ") + (sample ? " tie for the highest sample revenue of " : " tie for the highest revenue of ") + money(best) + ".";
  }

  number.addEventListener("input", () => {
    if (!number.value || !number.validity.valid) {
      if (save) save.disabled = true;
      return;
    }
    const cents = Math.round(number.valueAsNumber * 100);
    if (!Number.isSafeInteger(cents) || cents < 0) {
      if (save) save.disabled = true;
      return;
    }
    price = cents;
    maxPrice = Math.max(maxPrice, price);
    drawPrice();
  });
  number.addEventListener("blur", () => {
    number.value = (price / 100).toFixed(2);
    drawPrice();
  });
  slider.addEventListener("input", () => {
    price = Number(slider.value);
    number.value = (price / 100).toFixed(2);
    drawPrice();
  });
  for (const button of root.querySelectorAll("[data-measure]")) {
    button.addEventListener("click", () => {
      measure = button.dataset.measure;
      for (const option of root.querySelectorAll("[data-measure]"))
        option.setAttribute("aria-pressed", String(option === button));
      drawPrice();
    });
  }
  reveal.addEventListener("click", () => { revealed = !revealed; drawOptimum(); });

  return counts => {
    const next = summarize(counts);
    const signature = next.map(row => row.price + "/" + row.count).join(",");
    if (previousSignature === signature) return;
    previousSignature = signature;
    rows = next;
    total = rows[0]?.buyers ?? 0;
    find(".px-content").hidden = !total;
    find(".px-empty").hidden = Boolean(total);
    if (!total) return;
    const extent = Math.max(price, 300, rows[rows.length - 1].price + 1);
    const tick = 10 ** Math.floor(Math.log10(extent / 5));
    maxPrice = Math.ceil(extent / tick) * tick;
    drawPrice();
    drawOptimum();
    drawSaved();
    fillDistribution(find(".px-hist"), rows);
    find("tbody").replaceChildren(...rows.map(row => {
      const tr = document.createElement("tr");
      const values = [money(row.price), row.count];
      if (!student) values.push(row.buyers, money(row.revenue));
      for (const value of values) {
        const cell = document.createElement("td");
        cell.textContent = String(value);
        tr.append(cell);
      }
      return tr;
    }));
  };
}

function render(container, counts, student, sample = false) {
  const audience = student ? "student" : "instructor";
  const mounted = container.firstElementChild?.dataset;
  if (!instances.has(container) || mounted?.audience !== audience || mounted.sample !== String(sample)) {
    instances.set(container, mount(container, student, sample));
  }
  instances.get(container)(counts);
}

function countBids(bids) {
  const counts = new Map();
  for (const bid of bids) counts.set(bid, (counts.get(bid) || 0) + 1);
  return counts;
}

export function renderExplorer(container, bids) {
  render(container, countBids(bids), false);
}

export function renderStudentExplorer(container, groups, {sample = false} = {}) {
  const counts = new Map();
  for (const {price, count} of groups) counts.set(price, (counts.get(price) || 0) + count);
  render(container, counts, true, sample);
}

// The fragment carries anonymous bid counts, so the class can revisit this table
// independently of the collection room. Instructor credentials stay off the link.
export function makeResultsUrl(bids, baseUrl) {
  if (!bids.length) throw new Error('Collect a response before sharing results.');
  const url = new URL(baseUrl);
  url.search = '?view=results';
  const counts = countBids(bids);
  const groups = [...counts].sort(([a], [b]) => a - b);
  url.hash = 'v1=' + groups.map(([price, count]) => price + '.' + count).join(',');
  if (url.hash.length > 65536) throw new Error('This dataset is too large for a results link.');
  return url;
}

export function readResultsUrl(address) {
  const url = new URL(address);
  if (url.searchParams.get('view') !== 'results') return null;
  const invalid = () => new Error('This results link is incomplete or invalid. Ask your instructor for a new copy.');
  if (!url.hash.startsWith('#v1=') || url.hash.length > 65536) throw invalid();
  let previous = -1;
  let total = 0;
  return url.hash.slice(4).split(',').map(pair => {
    if (!/^(?:0|[1-9]\d{0,8})\.[1-9]\d{0,7}$/.test(pair)) throw invalid();
    const [price, count] = pair.split('.').map(Number);
    total += count;
    if (price <= previous || price > 100_000_000 || !Number.isSafeInteger(price * total)) throw invalid();
    previous = price;
    return { price, count };
  });
}
