// Token Radar dashboard — renders window.RADAR with no network.
// The board, the filters, the per-protocol sheet and the model sandbox all
// read the same snapshot figures main.ts wrote; the page recomputes a row's
// implied value from those figures so the board and the sheet can never
// disagree with each other.
(function () {
  "use strict";

  const DATA = window.RADAR;
  if (!DATA) return;
  const mount = document.getElementById("radar");
  if (!mount) return;

  const view = {
    q: "",
    category: "all",
    chain: "all",
    minTvl: 0,
    watchOnly: false,
    tab: "pre-token",
    sortKey: "implied",
    sortDir: -1,
    openSlug: null,
    baseScale: 1,
    growthScale: 1,
    maturityScale: 1,
  };

  const usdFmt = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });

  function usdShort(n) {
    if (n === null || n === undefined || !isFinite(n)) return "n/a";
    const abs = Math.abs(n);
    if (abs >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B";
    if (abs >= 1e6) return "$" + (n / 1e6).toFixed(1) + "M";
    if (abs >= 1e3) return "$" + Math.round(n / 1e3) + "K";
    return usdFmt.format(n);
  }

  function pctText(n) {
    if (n === null || n === undefined || !isFinite(n)) return "n/a";
    return (n > 0 ? "+" : "") + n.toFixed(2) + "%";
  }

  function ageText(days) {
    if (days === null || days === undefined) return "unknown";
    if (days >= 365) return (days / 365).toFixed(1) + "y";
    return Math.max(0, Math.round(days)) + "d";
  }

  // The sandbox re-scores a row from its stored model parts: the base
  // multiple scales, the growth lift scales around 1, and the maturity
  // lift scales around the model's floor.
  function sandboxedValue(row) {
    const m = row.model;
    const floor = DATA.model.maturity_floor;
    const base = m.base_multiple * view.baseScale;
    const growth = 1 + (m.growth_multiplier - 1) * view.growthScale;
    const maturity = floor + (m.maturity_multiplier - floor) * view.maturityScale;
    return Math.max(1, Math.round(row.tvl_usd * base * growth * maturity));
  }

  function sandboxActive() {
    return view.baseScale !== 1 || view.growthScale !== 1 || view.maturityScale !== 1;
  }

  function h(tag, attrs) {
    const node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        const v = attrs[k];
        if (v === null || v === undefined) return;
        if (k === "class") node.className = v;
        else if (k === "text") node.textContent = v;
        else if (k === "html") node.innerHTML = v;
        else if (k.slice(0, 2) === "on") node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, v);
      });
    }
    for (let i = 2; i < arguments.length; i++) {
      const child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) {
        child.forEach(function (c) { if (c) node.appendChild(c); });
      } else if (typeof child === "string") {
        node.appendChild(document.createTextNode(child));
      } else {
        node.appendChild(child);
      }
    }
    return node;
  }

  function splitStep(step) {
    const costAt = step.indexOf(" Cost: ");
    if (costAt < 0) return { action: step, cost: "", time: "" };
    const action = step.slice(0, costAt);
    const rest = step.slice(costAt + " Cost: ".length);
    const timeAt = rest.indexOf(". Time: ");
    if (timeAt < 0) return { action: action, cost: rest, time: "" };
    return {
      action: action,
      cost: "Cost: " + rest.slice(0, timeAt),
      time: "Time: " + rest.slice(timeAt + ". Time: ".length).replace(/\.$/, ""),
    };
  }

  function readHash() {
    const hash = window.location.hash.replace(/^#/, "");
    if (!hash) return;
    const params = new URLSearchParams(hash);
    if (params.get("q")) view.q = params.get("q");
    if (params.get("p")) view.openSlug = params.get("p");
    if (params.get("category")) view.category = params.get("category");
    if (params.get("chain")) view.chain = params.get("chain");
    if (params.get("minTvl")) view.minTvl = Number(params.get("minTvl")) || 0;
    if (params.get("watch") === "1") view.watchOnly = true;
    if (params.get("tab") === "live") view.tab = "live";
  }

  function syncHash() {
    const params = new URLSearchParams();
    if (view.q) params.set("q", view.q);
    if (view.category !== "all") params.set("category", view.category);
    if (view.chain !== "all") params.set("chain", view.chain);
    if (view.minTvl > 0) params.set("minTvl", String(view.minTvl));
    if (view.watchOnly) params.set("watch", "1");
    if (view.tab === "live") params.set("tab", "live");
    if (view.openSlug) params.set("p", view.openSlug);
    const next = params.toString();
    const url = next
      ? "#" + next
      : window.location.pathname + window.location.search;
    window.history.replaceState(null, "", url);
  }

  function visibleRows() {
    const q = view.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (view.category !== "all" && r.category !== view.category) return false;
      if (view.chain !== "all" && !(r.chains || []).includes(view.chain)) return false;
      if (r.tvl_usd < view.minTvl) return false;
      if (view.watchOnly && !DATA.watchlist.includes(r.slug)) return false;
      if (!q) return true;
      const hay = [r.name, r.slug, r.category, (r.chains || []).join(" ")]
        .join(" ")
        .toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }

  function orderedRows(list) {
    const key = view.sortKey;
    return list.slice().sort(function (a, b) {
      let av, bv;
      if (key === "name") {
        av = a.name.toLowerCase(); bv = b.name.toLowerCase();
      } else if (key === "tvl") {
        av = a.tvl_usd; bv = b.tvl_usd;
      } else if (key === "growth") {
        av = a.change_7d === null ? -Infinity : a.change_7d;
        bv = b.change_7d === null ? -Infinity : b.change_7d;
      } else if (key === "age") {
        av = a.age_days === null ? Infinity : a.age_days;
        bv = b.age_days === null ? Infinity : b.age_days;
      } else {
        av = sandboxedValue(a); bv = sandboxedValue(b);
      }
      if (av < bv) return -view.sortDir;
      if (av > bv) return view.sortDir;
      return a.slug < b.slug ? -1 : 1;
    });
  }

  function masthead() {
    return h("header", { class: "masthead" },
      h("div", { class: "wordmark" },
        h("span", { class: "glyph", "aria-hidden": "true" }),
        h("span", { text: "Token Radar" })),
      h("div", { class: "mast-meta" },
        h("span", { text: "Snapshot " + DATA.as_of }),
        h("span", { text: "DefiLlama protocol index" }),
        h("span", { text: DATA.model_version + " model" })));
  }

  function hero() {
    const floorM = Math.round(DATA.floor_usd / 1e6);
    return h("section", { class: "hero" },
      h("div", null,
        h("h1", { text: DATA.watchlist_size + " watchlist protocols, ranked by implied value" }),
        h("p", { text: "The watchlist holds every protocol with at least $" + floorM + "M of TVL and no token on record. Below it, the early radar adds " + DATA.early_size + " pre-token protocols under that floor. Implied value is a model estimate, not a price." })),
      h("div", { class: "stat-grid" },
        h("div", { class: "stat" }, h("span", { text: "Watchlist covered" }), h("b", { text: DATA.watchlist_size + " / " + DATA.watchlist_size })),
        h("div", { class: "stat" }, h("span", { text: "Pre-token rows scored" }), h("b", { text: String(DATA.board_size) })),
        h("div", { class: "stat" }, h("span", { text: "Early rows below the floor" }), h("b", { text: String(DATA.early_size) })),
        h("div", { class: "stat" }, h("span", { text: "Live-token protocols set aside" }), h("b", { text: String(DATA.live_size) }))));
  }

  function filterBar() {
    const categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || "Other"; }))).sort();
    const chains = Array.from(new Set(DATA.rows.flatMap(function (r) { return r.chains || []; }))).sort();
    const search = h("input", {
      type: "search", class: "search", placeholder: "Search name, category or chain",
      value: view.q, "aria-label": "Search the board",
    });
    search.addEventListener("input", function () { view.q = search.value; syncHash(); render(); });
    const cat = h("select", { class: "select", "aria-label": "Filter by category" },
      h("option", { value: "all", text: "All categories" }),
      categories.map(function (c) {
        return h("option", { value: c, text: c, selected: c === view.category ? "selected" : null });
      }));
    cat.addEventListener("change", function () { view.category = cat.value; syncHash(); render(); });
    const chain = h("select", { class: "select", "aria-label": "Filter by chain" },
      h("option", { value: "all", text: "All chains" }),
      chains.map(function (c) {
        return h("option", { value: c, text: c, selected: c === view.chain ? "selected" : null });
      }));
    chain.addEventListener("change", function () { view.chain = chain.value; syncHash(); render(); });
    const tvl = h("select", { class: "select", "aria-label": "Minimum TVL" },
      [[0, "Any TVL"], [50e6, "TVL $50M+"], [100e6, "TVL $100M+"], [500e6, "TVL $500M+"], [1e9, "TVL $1B+"]].map(function (pair) {
        return h("option", { value: String(pair[0]), text: pair[1], selected: view.minTvl === pair[0] ? "selected" : null });
      }));
    tvl.addEventListener("change", function () { view.minTvl = Number(tvl.value) || 0; syncHash(); render(); });
    const watch = h("label", { class: "lab" },
      h("input", {
        type: "checkbox", checked: view.watchOnly ? "checked" : null,
        onchange: function (e) { view.watchOnly = e.target.checked; syncHash(); render(); },
      }), " Watchlist only");
    const pre = h("button", {
      type: "button", class: "btn", "aria-pressed": view.tab === "pre-token" ? "true" : "false",
      text: "Pre-token",
      onclick: function () { view.tab = "pre-token"; render(); },
    });
    const liveBtn = h("button", {
      type: "button", class: "btn", "aria-pressed": view.tab === "live" ? "true" : "false",
      text: "Live token",
      onclick: function () { view.tab = "live"; render(); },
    });
    return h("div", { class: "filters" },
      h("div", { class: "field" }, h("label", { class: "lab", text: "Search" }), search),
      h("div", { class: "field" }, h("label", { class: "lab", text: "Category" }), cat),
      h("div", { class: "field" }, h("label", { class: "lab", text: "Chain" }), chain),
      h("div", { class: "field" }, h("label", { class: "lab", text: "Minimum TVL" }), tvl),
      h("div", { class: "field" }, h("span", { class: "lab", text: "Scope" }), watch),
      h("div", { class: "field" }, h("span", { class: "lab", text: "Token status" }), h("div", { class: "seg" }, pre, liveBtn)),
      h("span", { class: "meta-count", text: view.tab === "pre-token" ? visibleRows().length + " rows shown" : DATA.live.length + " live-token protocols" }));
  }

  function sortButton(key, label) {
    return h("th", { scope: "col" },
      h("button", {
        type: "button",
        class: "btn",
        onclick: function () {
          if (view.sortKey === key) view.sortDir = -view.sortDir;
          else { view.sortKey = key; view.sortDir = -1; }
          render();
        },
      },
        label,
        view.sortKey === key ? h("span", { "aria-hidden": "true", text: view.sortDir < 0 ? " v" : " ^" }) : null));
  }

  function boardCard() {
    const list = orderedRows(visibleRows());
    if (list.length === 0) {
      return h("div", { class: "card" }, h("div", { class: "blank" },
        h("h2", { text: "No protocol matches that filter" }),
        h("p", { text: "Clear the search or pick another category to see the board again." }),
        h("button", {
          class: "btn btn-main", type: "button", text: "Clear filters",
          onclick: function () {
            view.q = ""; view.category = "all"; view.chain = "all";
            view.minTvl = 0; view.watchOnly = false; syncHash(); render();
          },
        })));
    }
    const top = Math.max.apply(null, list.map(function (r) { return sandboxedValue(r); })) || 1;
    const body = h("tbody");
    list.forEach(function (r, i) {
      const value = sandboxedValue(r);
      const growth = r.change_7d === null ? "n/a" : pctText(r.change_7d);
      const growthClass = r.change_7d === null ? "" : r.change_7d >= 0 ? "up" : "down";
      const tr = h("tr", {
        "data-open": view.openSlug === r.slug ? "true" : "false",
        tabindex: "0",
        onclick: function () { openSheet(r.slug); },
        onkeydown: function (e) {
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openSheet(r.slug); }
        },
      },
        h("td", { class: "num", text: String(i + 1) }),
        h("td", null, h("div", { class: "pname" },
          h("b", { text: r.name }),
          h("span", { class: "chain-note", text: (r.category || "Other") + " on " + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(", ") : "an unnamed chain") }))),
        h("td", { class: "num", text: usdShort(r.tvl_usd) }),
        h("td", { class: "num " + growthClass, text: growth }),
        h("td", { class: "num", text: ageText(r.age_days) }),
        h("td", null, h("div", { class: "value-bar" },
          h("div", { class: "bar", "aria-hidden": "true", style: "width:" + Math.max(3, Math.round((value / top) * 100)) + "%" }),
          h("span", { class: "num", text: usdShort(value) }))),
        h("td", null, h("span", { class: "tag", text: "no token" })));
      body.appendChild(tr);
    });
    return h("div", { class: "card" },
      h("div", { class: "tbl-wrap" },
        h("table", null,
          h("caption", { text: "Pre-token protocols, strongest implied value first. Select a row for its model and farm plan." }),
          h("thead", null, h("tr", null,
            h("th", { scope: "col", text: "Rank" }),
            sortButton("name", "Protocol"),
            sortButton("tvl", "TVL"),
            sortButton("growth", "7d"),
            sortButton("age", "Age"),
            sortButton("implied", "Implied value"),
            h("th", { scope: "col", text: "Token" }))),
          body)));
  }

  function liveCard() {
    const body = h("tbody");
    DATA.live.forEach(function (r) {
      body.appendChild(h("tr", null,
        h("td", { class: "num", text: "live" }),
        h("td", null, h("div", { class: "pname" },
          h("b", { text: r.name }),
          h("span", { class: "chain-note", text: (r.category || "Other") + " on " + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(", ") : "an unnamed chain") }))),
        h("td", { class: "num", text: usdShort(r.tvl_usd) }),
        h("td", { class: "num " + (r.change_7d !== null && r.change_7d >= 0 ? "up" : "down"), text: pctText(r.change_7d) }),
        h("td", { class: "num", text: usdShort(r.mcap_usd) }),
        h("td", null, h("span", { class: "tag", text: "already trades" }))));
    });
    return h("div", { class: "card" },
      h("div", { class: "tbl-wrap" },
        h("table", null,
          h("caption", { text: "Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking." }),
          h("thead", null, h("tr", null,
            h("th", { scope: "col", text: "Status" }),
            h("th", { scope: "col", text: "Protocol" }),
            h("th", { scope: "col", text: "TVL" }),
            h("th", { scope: "col", text: "7d" }),
            h("th", { scope: "col", text: "Market cap" }),
            h("th", { scope: "col", text: "Token" }))),
          body)));
  }

  function methodCard() {
    const m = DATA.model;
    return h("section", { class: "card howto" },
      h("h2", { text: "How implied value is computed" }),
      h("p", { text: "Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked." }),
      h("div", { class: "formula-text" },
        "implied = round( tvl_usd x " + m.base_multiple + " x (1 + clamp(change_7d, " + m.growth_floor + ", " + m.growth_cap + ") / 100 x " + m.growth_weight + ") x (" + m.maturity_floor + " + min(age_days, " + m.maturity_days + ") / " + m.maturity_days + " x " + m.maturity_range + ") )"),
      h("p", { text: "TVL and seven-day growth come from the snapshot. Age is the time since the protocol was first listed, the best record of how long it has run with no token; an unlisted age uses " + m.unknown_age_days + " days. The early radar is every pre-token protocol below the watchlist floor, by TVL, and the live-token protocols are set aside with their market caps shown." }));
  }

  function sandboxCard() {
    function sliderRow(label, key, min, max, step, format) {
      const input = h("input", {
        type: "range", min: String(min), max: String(max), step: String(step),
        value: String(view[key]), "aria-label": label,
      });
      const out = h("output", { text: format(view[key]) });
      input.addEventListener("input", function () {
        view[key] = Number(input.value);
        out.textContent = format(view[key]);
        render();
      });
      return h("div", { class: "slider-row" },
        h("span", { class: "slider-lab", text: label }), input, out);
    }
    const reset = h("button", {
      class: "btn", type: "button", text: "Reset sandbox",
      onclick: function () { view.baseScale = 1; view.growthScale = 1; view.maturityScale = 1; render(); },
    });
    return h("section", { class: "card sandbox" },
      h("h2", { text: "Model sandbox" }),
      h("p", { text: "Move a slider and the board re-ranks at once, so you can see which rows depend on which assumption. Reset returns to the published model." }),
      sliderRow("Size multiple", "baseScale", 0.5, 2, 0.05, function (v) { return v.toFixed(2) + "x"; }),
      sliderRow("Growth weight", "growthScale", 0, 2, 0.05, function (v) { return v.toFixed(2) + "x"; }),
      sliderRow("Maturity lift", "maturityScale", 0.5, 1.5, 0.05, function (v) { return v.toFixed(2) + "x"; }),
      reset,
      sandboxActive() ? h("p", { class: "hint", text: "Sandbox is on: ranks below use the adjusted model, not the published one." }) : null);
  }

  function sheetEl() {
    const sheet = h("div", { class: "sheet", id: "sheet", role: "dialog", "aria-label": "Protocol detail" });
    return sheet;
  }

  function openSheet(slug) {
    const row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    view.openSlug = slug;
    syncHash();
    render();
  }

  function closeSheet() {
    view.openSlug = null;
    syncHash();
    render();
  }

  function fillSheet(sheet) {
    const row = DATA.rows.filter(function (r) { return r.slug === view.openSlug; })[0];
    if (!row) return;
    const value = sandboxedValue(row);
    const m = row.model;
    const steps = (row.farm_steps || []).map(function (s) {
      const parts = splitStep(s);
      return h("li", null,
        h("b", { text: parts.action }),
        h("span", { class: "plan-cost", text: (parts.cost ? parts.cost + ". " : "") + (parts.time ? parts.time + "." : "") }));
    });
    sheet.textContent = "";
    sheet.appendChild(h("div", { class: "sheet-head" },
      h("div", null,
        h("span", { class: "wordmark", text: "Rank " + row.rank + " of " + DATA.board_size }),
        h("h2", { text: row.name }),
        h("p", { class: "chain-note", text: (row.category || "Other") + " on " + (row.chains && row.chains.length ? row.chains.join(", ") : "an unnamed chain") })),
      h("button", { class: "btn dismiss", type: "button", "aria-label": "Close details", text: "Close", onclick: closeSheet })));
    sheet.appendChild(h("section", { class: "sheet-body" },
      h("h3", { text: "Implied value" }),
      h("div", { class: "kv" },
        h("div", null, h("span", { text: "TVL" }), h("b", { class: "num", text: usdShort(row.tvl_usd) })),
        h("div", null, h("span", { text: "Seven-day growth" }), h("b", { class: "num", text: pctText(row.change_7d) })),
        h("div", null, h("span", { text: "Age with no token" }), h("b", { class: "num", text: ageText(row.age_days) })),
        h("div", null, h("span", { text: "Growth multiplier" }), h("b", { class: "num", text: String(m.growth_multiplier) })),
        h("div", null, h("span", { text: "Maturity multiplier" }), h("b", { class: "num", text: String(m.maturity_multiplier) })),
        h("div", null, h("span", { text: "Implied value" }), h("b", { class: "num", text: usdShort(value) }))),
      h("p", { class: "hint", text: "Model " + DATA.model_version + ": the same function scores every protocol. This is an estimate, not a price." + (sandboxActive() ? " The value above uses the sandbox settings." : "") })));
    sheet.appendChild(h("section", { class: "sheet-body" },
      h("h3", { text: "Farm plan" }),
      h("ol", { class: "plan" }, steps)));
  }

  function render() {
    mount.textContent = "";
    const shell = h("div", { class: "page" });
    shell.appendChild(masthead());
    shell.appendChild(hero());
    shell.appendChild(filterBar());
    shell.appendChild(view.tab === "pre-token" ? boardCard() : liveCard());
    if (view.tab === "pre-token") {
      shell.appendChild(methodCard());
      shell.appendChild(sandboxCard());
    }
    mount.appendChild(shell);
    mount.setAttribute("aria-busy", "false");
    if (view.openSlug) {
      const sheet = sheetEl();
      fillSheet(sheet);
      mount.appendChild(sheet);
    }
  }

  readHash();
  render();
  window.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && view.openSlug) closeSheet();
  });
})();
