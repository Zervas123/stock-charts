// ============================================================
//  LIVE STOCK CHARTS — app.js
//  Multi-stock | Yahoo Finance via local proxy | LW Charts v5
// ============================================================

const REFRESH_INTERVAL_MS = 5_000;
const DEFAULT_SYMBOL      = 'AAPL';
const DEFAULT_RANGE       = '1D';
const MAX_STOCKS          = 6;
const LS_KEY_STOCKS       = 'stockapp_stocks';
const LS_KEY_RANGE        = 'stockapp_range';
const MAX_DROPDOWN        = 50;
const DEBOUNCE_MS         = 250;

const RANGE_CONFIG = {
  '1D': { interval: '5m',  range: '1d'  },
  '1W': { interval: '60m', range: '5d'  },
  '1M': { interval: '1d',  range: '1mo' },
  '3M': { interval: '1d',  range: '3mo' },
  '6M': { interval: '1d',  range: '6mo' },
  '1Y': { interval: '1wk', range: '1y'  },
};

const CHART_OPTIONS = {
  layout: {
    background: { color: '#0d1117' },
    textColor:  '#8b949e',
  },
  grid: {
    vertLines: { color: '#1a2030' },
    horzLines: { color: '#1a2030' },
  },
  crosshair: {
    mode: LightweightCharts.CrosshairMode.Normal,
    vertLine: { color: '#58a6ff', labelBackgroundColor: '#1f3a5f' },
    horzLine: { color: '#58a6ff', labelBackgroundColor: '#1f3a5f' },
  },
  rightPriceScale: { borderColor: '#30363d' },
  timeScale: {
    borderColor:    '#30363d',
    timeVisible:    true,
    secondsVisible: false,
    fixLeftEdge:    true,
    fixRightEdge:   true,
  },
};

const SERIES_OPTIONS = {
  upColor:       '#26a69a',
  downColor:     '#ef5350',
  borderVisible: false,
  wickUpColor:   '#26a69a',
  wickDownColor: '#ef5350',
};

// ============================================================
class StockApp {
  constructor() {
    this.selectedStocks  = []; // [{ symbol, name }]
    this.panels          = new Map(); // symbol → panel data object
    this.currentRange    = DEFAULT_RANGE;
    this.refreshTimer    = null;
    this.countdownTimer  = null;
    this.countdownSecs   = 30;
    this.searchDebounce  = null;
    this.activeDropdownIndex = -1;
    this.el = {};
  }

  // ──────────────────────────────────────────────────────────
  //  Bootstrap
  // ──────────────────────────────────────────────────────────

  init() {
    this._cacheDOM();
    this._attachEventListeners();

    this.currentRange = this._lsGet(LS_KEY_RANGE) || DEFAULT_RANGE;
    this._setActiveRangeButton(this.currentRange);

    const saved = this._loadSavedStocks();
    if (saved.length > 0) {
      saved.forEach(s => this.addStock(s.symbol, s.name, true));
    } else {
      const stock = STOCKS.find(s => s.symbol === DEFAULT_SYMBOL) || STOCKS[0];
      this.addStock(stock.symbol, stock.name, true);
    }

    this._startRefreshCycle();
  }

  _cacheDOM() {
    this.el = {
      searchInput:    document.getElementById('search-input'),
      searchDropdown: document.getElementById('search-dropdown'),
      searchContainer:document.getElementById('search-container'),
      rangeBtns:      document.querySelectorAll('.range-btn'),
      errorBanner:    document.getElementById('error-banner'),
      errorMessage:   document.getElementById('error-message'),
      errorDismiss:   document.getElementById('error-dismiss'),
      chartsGrid:     document.getElementById('charts-grid'),
      lastUpdated:    document.getElementById('last-updated'),
      nextRefresh:    document.getElementById('next-refresh-display'),
    };
  }

  _attachEventListeners() {
    this.el.searchInput.addEventListener('input', () => {
      clearTimeout(this.searchDebounce);
      this.searchDebounce = setTimeout(() => this._handleSearchInput(), DEBOUNCE_MS);
    });
    this.el.searchInput.addEventListener('keydown', e => this._handleSearchKeydown(e));
    this.el.searchInput.addEventListener('focus', () => {
      if (this.el.searchInput.value.trim()) this._handleSearchInput();
    });
    document.addEventListener('click', e => {
      if (!this.el.searchContainer.contains(e.target)) this._hideDropdown();
    });

    this.el.rangeBtns.forEach(btn => {
      btn.addEventListener('click', () => this.setRange(btn.dataset.range));
    });

    this.el.errorDismiss.addEventListener('click', () => this._hideError());
  }

  // ──────────────────────────────────────────────────────────
  //  Stock Management
  // ──────────────────────────────────────────────────────────

  // skipSave=true during init to avoid redundant writes
  addStock(symbol, name, skipSave = false) {
    if (this.panels.has(symbol)) return;

    if (this.selectedStocks.length >= MAX_STOCKS) {
      this._showError(`Maximum ${MAX_STOCKS} charts at once. Remove one first.`);
      return;
    }

    this.selectedStocks.push({ symbol, name });
    if (!skipSave) this._saveStocks();

    this._createPanel(symbol, name);
    this._updateGridLayout();
    this._loadPanelData(symbol);
  }

  removeStock(symbol) {
    this.selectedStocks = this.selectedStocks.filter(s => s.symbol !== symbol);
    this._saveStocks();

    const p = this.panels.get(symbol);
    if (p) {
      p.ro.disconnect();
      p.chart.remove();
      p.panel.remove();
      this.panels.delete(symbol);
    }

    this._updateGridLayout();
    this._hideError();

    if (this.selectedStocks.length === 0) {
      this._stopRefreshCycle();
      this.el.lastUpdated.textContent    = 'Not yet loaded';
      this.el.nextRefresh.textContent    = '--';
    }
  }

  // ──────────────────────────────────────────────────────────
  //  Panel Creation
  // ──────────────────────────────────────────────────────────

  _createPanel(symbol, name) {
    const panel = document.createElement('div');
    panel.className    = 'chart-panel';
    panel.dataset.symbol = symbol;

    panel.innerHTML = `
      <div class="panel-header">
        <div class="panel-meta">
          <div class="panel-identity">
            <span class="panel-symbol">${symbol}</span>
            <span class="panel-name">${name}</span>
          </div>
          <div class="panel-ohlc">
            <span>O&nbsp;<b class="p-open">—</b></span>
            <span>H&nbsp;<b class="p-high">—</b></span>
            <span>L&nbsp;<b class="p-low">—</b></span>
            <span>PC&nbsp;<b class="p-prevclose">—</b></span>
          </div>
        </div>
        <div class="panel-price-group">
          <span class="p-current">—</span>
          <span class="p-change">—</span>
        </div>
        <button class="panel-remove" title="Remove ${symbol}">&#x2715;</button>
      </div>
      <div class="panel-chart-area">
        <div class="panel-loading">Loading…</div>
      </div>
    `;

    panel.querySelector('.panel-remove').addEventListener('click', () => this.removeStock(symbol));

    this.el.chartsGrid.appendChild(panel);

    const chartArea = panel.querySelector('.panel-chart-area');

    const chart = LightweightCharts.createChart(chartArea, {
      ...CHART_OPTIONS,
      width:  chartArea.clientWidth,
      height: chartArea.clientHeight,
    });

    const candleSeries = chart.addSeries(LightweightCharts.CandlestickSeries, SERIES_OPTIONS);

    const ro = new ResizeObserver(() => {
      chart.applyOptions({
        width:  chartArea.clientWidth,
        height: chartArea.clientHeight,
      });
    });
    ro.observe(chartArea);

    this.panels.set(symbol, {
      panel,
      chart,
      candleSeries,
      chartArea,
      ro,
      loading: panel.querySelector('.panel-loading'),
      els: {
        current:   panel.querySelector('.p-current'),
        change:    panel.querySelector('.p-change'),
        open:      panel.querySelector('.p-open'),
        high:      panel.querySelector('.p-high'),
        low:       panel.querySelector('.p-low'),
        prevClose: panel.querySelector('.p-prevclose'),
      },
    });
  }

  // ──────────────────────────────────────────────────────────
  //  Grid Layout
  // ──────────────────────────────────────────────────────────

  _updateGridLayout() {
    const n = this.selectedStocks.length;
    if (n === 0) return;

    let cols;
    if      (n <= 3) cols = n;
    else if (n === 4) cols = 2;
    else              cols = 3;

    this.el.chartsGrid.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;

    // Hide OHLC row in compact mode (3+ charts) to save space
    this.el.chartsGrid.classList.toggle('compact', n >= 3);
  }

  // ──────────────────────────────────────────────────────────
  //  Time Range
  // ──────────────────────────────────────────────────────────

  setRange(range) {
    this.currentRange = range;
    this._lsSet(LS_KEY_RANGE, range);
    this._setActiveRangeButton(range);
    this._loadAllPanels();
  }

  _setActiveRangeButton(range) {
    this.el.rangeBtns.forEach(btn => {
      btn.classList.toggle('active', btn.dataset.range === range);
    });
  }

  // ──────────────────────────────────────────────────────────
  //  Data Fetching
  // ──────────────────────────────────────────────────────────

  async _fetchChartData(symbol, range) {
    const cfg       = RANGE_CONFIG[range];
    const targetUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${cfg.interval}&range=${cfg.range}`;
    const proxyUrl  = `/proxy?url=${encodeURIComponent(targetUrl)}`;

    let res;
    try {
      res = await fetch(proxyUrl);
    } catch {
      throw new Error('Network error.');
    }

    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const json = await res.json();
    if (json.chart?.error) throw new Error(json.chart.error.description || 'Yahoo Finance error');

    const result = json.chart?.result?.[0];
    if (!result) throw new Error(`No data for "${symbol}"`);

    const meta      = result.meta;
    const prevClose = meta.chartPreviousClose ?? meta.previousClose ?? 0;
    const curr      = meta.regularMarketPrice ?? 0;
    const chg       = meta.regularMarketChange ?? (curr - prevClose);
    const chgPct    = meta.regularMarketChangePercent ?? (prevClose ? (chg / prevClose) * 100 : 0);

    const quote = {
      c:  curr,
      d:  chg,
      dp: chgPct,
      h:  meta.regularMarketDayHigh ?? curr,
      l:  meta.regularMarketDayLow  ?? curr,
      o:  meta.regularMarketOpen    ?? curr,
      pc: prevClose,
    };

    const timestamps = result.timestamp ?? [];
    const ohlcv      = result.indicators?.quote?.[0] ?? {};

    const candles = timestamps
      .map((ts, i) => ({
        time:  ts,
        open:  ohlcv.open?.[i],
        high:  ohlcv.high?.[i],
        low:   ohlcv.low?.[i],
        close: ohlcv.close?.[i],
      }))
      .filter(c => c.open != null && c.high != null && c.low != null && c.close != null);

    return { quote, candles };
  }

  // ──────────────────────────────────────────────────────────
  //  Panel Data Loading & Display
  // ──────────────────────────────────────────────────────────

  async _loadPanelData(symbol) {
    const p = this.panels.get(symbol);
    if (!p) return;

    try {
      const { quote, candles } = await this._fetchChartData(symbol, this.currentRange);
      if (!this.panels.has(symbol)) return; // removed while loading

      p.loading.classList.add('hidden');
      this._updatePanelDisplay(symbol, quote, candles);
    } catch {
      if (!this.panels.has(symbol)) return;
      p.loading.textContent = 'Failed to load';
    }
  }

  _updatePanelDisplay(symbol, quote, candles) {
    const p = this.panels.get(symbol);
    if (!p) return;

    const { c, d, dp, h, l, o, pc } = quote;
    const { els, candleSeries, chart } = p;

    els.current.textContent   = `$${this._fmt(c)}`;
    els.open.textContent      = `$${this._fmt(o)}`;
    els.high.textContent      = `$${this._fmt(h)}`;
    els.low.textContent       = `$${this._fmt(l)}`;
    els.prevClose.textContent = `$${this._fmt(pc)}`;

    const pos   = d > 0;
    const neg   = d < 0;
    const arrow = pos ? '▲' : neg ? '▼' : '—';
    const sign  = pos ? '+' : '';

    els.change.textContent = `${arrow} ${sign}${this._fmt(d)} (${sign}${dp.toFixed(2)}%)`;
    els.change.className   = 'p-change' + (pos ? ' positive' : neg ? ' negative' : '');

    if (candles.length > 0) {
      const sorted = [...candles].sort((a, b) => a.time - b.time);
      candleSeries.setData(sorted);
      chart.timeScale().fitContent();
    }
  }

  _loadAllPanels() {
    this.selectedStocks.forEach(({ symbol }) => {
      const p = this.panels.get(symbol);
      if (p) p.loading.classList.remove('hidden');
      this._loadPanelData(symbol);
    });
  }

  _fmt(n) {
    if (Math.abs(n) < 1) return n.toFixed(4);
    return n.toFixed(2);
  }

  // ──────────────────────────────────────────────────────────
  //  Search / Dropdown
  // ──────────────────────────────────────────────────────────

  _handleSearchInput() {
    const query = this.el.searchInput.value.trim();
    if (!query) { this._hideDropdown(); return; }
    this._renderDropdown(this._filterStocks(query));
  }

  _filterStocks(query) {
    const q          = query.toUpperCase();
    const exact      = [];
    const startsWith = [];
    const contains   = [];

    for (const stock of STOCKS) {
      const sym  = stock.symbol.toUpperCase();
      const name = stock.name.toUpperCase();

      if (sym === q)                          exact.push(stock);
      else if (sym.startsWith(q))             startsWith.push(stock);
      else if (sym.includes(q) || name.includes(q)) contains.push(stock);

      if (exact.length + startsWith.length + contains.length >= MAX_DROPDOWN) break;
    }

    return [...exact, ...startsWith, ...contains].slice(0, MAX_DROPDOWN);
  }

  _renderDropdown(results) {
    if (!results.length) { this._hideDropdown(); return; }

    const ul = this.el.searchDropdown;
    ul.innerHTML = '';

    results.forEach((stock, idx) => {
      const alreadyAdded = this.panels.has(stock.symbol);
      const li = document.createElement('li');
      li.setAttribute('role', 'option');
      if (alreadyAdded) li.classList.add('already-added');
      li.dataset.symbol = stock.symbol;
      li.dataset.name   = stock.name;
      li.dataset.idx    = idx;

      li.innerHTML = `
        <span class="dropdown-symbol">${stock.symbol}</span>
        <span class="dropdown-name">${stock.name}</span>
        <span class="dropdown-exchange">${alreadyAdded ? '✓' : stock.exchange}</span>
      `;

      li.addEventListener('click', () => {
        if (!alreadyAdded) {
          this.addStock(stock.symbol, stock.name);
          this.el.searchInput.value = '';
        }
        this._hideDropdown();
      });
      li.addEventListener('mouseenter', () => this._setDropdownActive(idx));
      ul.appendChild(li);
    });

    ul.classList.remove('hidden');
    this.el.searchInput.setAttribute('aria-expanded', 'true');
    this.activeDropdownIndex = -1;
  }

  _hideDropdown() {
    this.el.searchDropdown.classList.add('hidden');
    this.el.searchInput.setAttribute('aria-expanded', 'false');
    this.activeDropdownIndex = -1;
  }

  _setDropdownActive(idx) {
    this.el.searchDropdown.querySelectorAll('li')
      .forEach((li, i) => li.classList.toggle('active', i === idx));
    this.activeDropdownIndex = idx;
  }

  _handleSearchKeydown(e) {
    if (this.el.searchDropdown.classList.contains('hidden')) return;
    const items = this.el.searchDropdown.querySelectorAll('li');

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        this._setDropdownActive(Math.min(this.activeDropdownIndex + 1, items.length - 1));
        break;
      case 'ArrowUp':
        e.preventDefault();
        this._setDropdownActive(Math.max(this.activeDropdownIndex - 1, 0));
        break;
      case 'Enter':
        e.preventDefault();
        if (this.activeDropdownIndex >= 0) {
          const li = items[this.activeDropdownIndex];
          if (li && !li.classList.contains('already-added')) {
            this.addStock(li.dataset.symbol, li.dataset.name);
            this.el.searchInput.value = '';
          }
          this._hideDropdown();
        }
        break;
      case 'Escape':
        this._hideDropdown();
        this.el.searchInput.blur();
        break;
    }
  }

  // ──────────────────────────────────────────────────────────
  //  Auto-Refresh
  // ──────────────────────────────────────────────────────────

  _startRefreshCycle() {
    this._stopRefreshCycle();
    if (this.selectedStocks.length === 0) return;

    this.refreshTimer = setInterval(async () => {
      if (this.selectedStocks.length === 0) return;
      await Promise.all(this.selectedStocks.map(({ symbol }) => this._loadPanelData(symbol)));
      this._updateStatus();
    }, REFRESH_INTERVAL_MS);

    this._startCountdown();
  }

  _stopRefreshCycle() {
    if (this.refreshTimer)   { clearInterval(this.refreshTimer);   this.refreshTimer   = null; }
    if (this.countdownTimer) { clearInterval(this.countdownTimer); this.countdownTimer = null; }
    this.el.nextRefresh.textContent = '--';
  }

  _startCountdown() {
    if (this.countdownTimer) clearInterval(this.countdownTimer);
    this.countdownSecs = 5;

    this.countdownTimer = setInterval(() => {
      this.countdownSecs = Math.max(0, this.countdownSecs - 1);
      this.el.nextRefresh.textContent = `Next refresh: ${this.countdownSecs}s`;
    }, 1000);
  }

  _updateStatus() {
    const t = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    this.el.lastUpdated.textContent = `Last updated: ${t}`;
    this.countdownSecs = 5;
  }

  // ──────────────────────────────────────────────────────────
  //  Error Banner
  // ──────────────────────────────────────────────────────────

  _showError(msg) {
    this.el.errorMessage.textContent = msg;
    this.el.errorBanner.classList.remove('hidden');
  }

  _hideError() {
    this.el.errorBanner.classList.add('hidden');
  }

  // ──────────────────────────────────────────────────────────
  //  Persistence
  // ──────────────────────────────────────────────────────────

  _loadSavedStocks() {
    try {
      const raw = localStorage.getItem(LS_KEY_STOCKS);
      return raw ? JSON.parse(raw) : [];
    } catch { return []; }
  }

  _saveStocks() {
    try {
      localStorage.setItem(LS_KEY_STOCKS, JSON.stringify(this.selectedStocks));
    } catch {}
  }

  _lsGet(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }

  _lsSet(key, val) {
    try { localStorage.setItem(key, val); } catch {}
  }
}

// ============================================================
//  News Ticker
// ============================================================

const NEWS_REFRESH_MS = 5 * 60 * 1000; // 5 minutes

class NewsTicker {
  constructor() {
    this.articles      = [];
    this.refreshTimer  = null;
    this.track         = document.getElementById('news-track');
    this.sourceLabel   = document.getElementById('news-source');
  }

  async init() {
    await this._refresh();
    this.refreshTimer = setInterval(() => this._refresh(), NEWS_REFRESH_MS);
  }

  async _refresh() {
    try {
      const res = await fetch('/news');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();

      const parser = new DOMParser();
      const xml    = parser.parseFromString(text, 'text/xml');
      const items  = xml.querySelectorAll('item');

      this.articles = [];
      items.forEach(item => {
        const title = item.querySelector('title')?.textContent?.trim();
        // BBC RSS: <link> text content holds the URL
        let url = item.querySelector('guid')?.textContent?.trim() || '#';
        const linkEl = item.querySelector('link');
        if (linkEl) {
          const linkText = linkEl.textContent?.trim();
          if (linkText && linkText.startsWith('http')) url = linkText;
        }
        if (title && title !== 'BBC News - World') {
          this.articles.push({ title, url });
        }
      });

      if (this.articles.length > 0) {
        this._render();
        this._updateSource();
      }
    } catch (e) {
      console.warn('News fetch failed:', e);
    }
  }

  _render() {
    const makeItem = ({ title, url }) =>
      `<a href="${url}" target="_blank" rel="noopener noreferrer" class="ticker-item">${title}</a><span class="ticker-sep" aria-hidden="true">◆</span>`;

    const half = this.articles.map(makeItem).join('');
    // Duplicate content so the loop is seamless
    this.track.innerHTML = half + half;

    // Scale animation speed to total content length (~0.35s per char, min 60s)
    const totalChars = this.articles.reduce((s, a) => s + a.title.length, 0);
    const duration   = Math.max(60, Math.round(totalChars * 0.35));
    this.track.style.animationDuration = `${duration}s`;
    // Restart animation cleanly
    this.track.style.animation = 'none';
    void this.track.offsetWidth; // force reflow
    this.track.style.animation = `ticker-scroll ${duration}s linear infinite`;
  }

  _updateSource() {
    const t = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    this.sourceLabel.textContent = `BBC World · ${t}`;
  }
}

// ============================================================
//  Entry Point
// ============================================================
document.addEventListener('DOMContentLoaded', () => {
  window.app = new StockApp();
  window.app.init();

  window.newsTicker = new NewsTicker();
  window.newsTicker.init();
});
