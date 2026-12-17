'use strict';

const $ = (id) => document.getElementById(id);
const MAX_POINTS = 120;
const OFFLINE_AFTER_MS = 10000;

const STATE_COPY = {
  normal: {
    pill: 'Normal',
    kicker: 'SYSTEM NOMINAL',
    title: 'Running normally',
    sub: 'All readings are inside their configured limits.'
  },
  warning: {
    pill: 'Warning',
    kicker: 'THRESHOLD PROXIMITY',
    title: 'Warning: close to a limit',
    sub: 'A reading is approaching its threshold.'
  },
  safe: {
    pill: 'Safe Mode',
    kicker: 'EMERGENCY SHUTDOWN',
    title: 'Safe mode: equipment shut down',
    sub: 'The ESP32 cut power locally. Check the equipment before restarting.'
  },
  offline: {
    pill: 'Offline',
    kicker: 'NO RECENT DATA',
    title: 'No data from the device',
    sub: 'Start the ESP32 or run python tools/simulate.py to stream live telemetry.'
  }
};

const store = {
  cfg: { tempMax: 60, distanceMin: 5, distanceMax: 40 },
  history: [],
  alerts: [],
  lastSeen: 0,
  lastEventAt: 0,
  sseOpen: false,
  deviceState: 'NORMAL'
};

// =========================================================================
// Theme Toggle
// =========================================================================
function initTheme() {
  const saved = localStorage.getItem('pg_theme');
  document.documentElement.setAttribute('data-theme', saved || 'light');

  $('themeToggleBtn').addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('pg_theme', next);
  });
}

// =========================================================================
// Status Banner
// =========================================================================
function stateKey() {
  if (!store.lastSeen || Date.now() - store.lastSeen > OFFLINE_AFTER_MS) return 'offline';
  const s = (store.deviceState || '').toUpperCase();
  if (s.startsWith('SAFE')) return 'safe';
  if (s.startsWith('WARN')) return 'warning';
  return 'normal';
}

function renderStatus() {
  const key = stateKey();
  document.body.dataset.state = key;
  const copy = STATE_COPY[key];
  $('topStatusText').textContent = copy.pill;
  $('heroBadge').textContent = copy.kicker;
  $('stateTitle').textContent = copy.title;
  $('stateSub').textContent = copy.sub;

  if (store.lastSeen) {
    const secs = Math.max(0, Math.floor((Date.now() - store.lastSeen) / 1000));
    $('lastSeenLabel').textContent = secs === 0 ? 'Updated just now' : `Last reading ${secs}s ago`;
  } else {
    $('lastSeenLabel').textContent = 'Waiting for first ESP32 reading';
  }
}

// =========================================================================
// KPI Cards & Sparklines
// =========================================================================
function renderKpis() {
  const h = store.history;
  if (!h.length) return;

  const latest = h[h.length - 1];
  const prev = h.length > 1 ? h[h.length - 2] : latest;

  // Temperature
  $('tempValue').textContent = latest.temperature.toFixed(1);
  const dT = latest.temperature - prev.temperature;
  const deltaEl = $('tempDelta');
  deltaEl.textContent = `${dT >= 0 ? '+' : ''}${dT.toFixed(1)}°`;
  deltaEl.className = 'trend-pill ' + (latest.temperature > store.cfg.tempMax ? 'danger'
    : latest.temperature > store.cfg.tempMax * 0.85 ? 'warn' : 'ok');

  const tPct = Math.max(0, Math.min(100, (latest.temperature / Math.max(1, store.cfg.tempMax)) * 100));
  $('tempPctLabel').textContent = `${Math.round(tPct)}% of ${store.cfg.tempMax}°C`;
  const tempBar = $('tempBar');
  tempBar.style.width = `${tPct.toFixed(1)}%`;
  tempBar.style.background = tPct >= 100 ? 'var(--danger)' : tPct >= 85 ? 'var(--warn)' : 'var(--accent)';

  const temps = h.map((p) => p.temperature);
  $('tempMin').textContent = `${Math.min(...temps).toFixed(1)}°`;
  $('tempAvg').textContent = `${(temps.reduce((a, b) => a + b, 0) / temps.length).toFixed(1)}°`;
  $('tempMaxStat').textContent = `${Math.max(...temps).toFixed(1)}°`;
  drawSparkline($('tempSpark'), temps.slice(-28), '#4f46e5');

  // Distance
  $('distValue').textContent = latest.distanceCm.toFixed(1);
  const inBounds = latest.distanceCm >= store.cfg.distanceMin && latest.distanceCm <= store.cfg.distanceMax;
  const distSpan = Math.max(0.1, store.cfg.distanceMax - store.cfg.distanceMin);
  const nearEdge = latest.distanceCm < store.cfg.distanceMin + distSpan * 0.1
    || latest.distanceCm > store.cfg.distanceMax - distSpan * 0.1;
  const distBadge = $('distBadge');
  if (!inBounds) {
    distBadge.textContent = 'Out of bounds';
    distBadge.className = 'trend-pill danger';
  } else if (nearEdge) {
    distBadge.textContent = 'Near edge';
    distBadge.className = 'trend-pill warn';
  } else {
    distBadge.textContent = 'In range';
    distBadge.className = 'trend-pill ok';
  }

  const rel = (latest.distanceCm - store.cfg.distanceMin) / distSpan;
  const trackPct = Math.max(4, Math.min(96, 16 + rel * 68));
  $('distMarker').style.left = `${trackPct.toFixed(1)}%`;

  const dists = h.map((p) => p.distanceCm);
  $('distMinStat').textContent = Math.min(...dists).toFixed(1);
  $('distAvg').textContent = (dists.reduce((a, b) => a + b, 0) / dists.length).toFixed(1);
  $('distMaxStat').textContent = Math.max(...dists).toFixed(1);
  drawSparkline($('distSpark'), dists.slice(-28), '#0891b2');

  // Humidity
  $('humValue').textContent = latest.humidity.toFixed(0);
  const humBadge = $('humBadge');
  if (latest.humidity > 70) {
    humBadge.textContent = 'High';
    humBadge.className = 'trend-pill warn';
  } else if (latest.humidity < 25) {
    humBadge.textContent = 'Dry';
    humBadge.className = 'trend-pill neutral';
  } else {
    humBadge.textContent = 'Optimal';
    humBadge.className = 'trend-pill ok';
  }
  $('humPctLabel').textContent = `${latest.humidity.toFixed(0)}% RH`;
  $('humBar').style.width = `${Math.max(0, Math.min(100, latest.humidity)).toFixed(0)}%`;

  const hums = h.map((p) => p.humidity);
  $('humAvg').textContent = `${(hums.reduce((a, b) => a + b, 0) / hums.length).toFixed(0)}%`;
  $('humSamples').textContent = String(h.length);
  drawSparkline($('humSpark'), hums.slice(-28), '#0284c7');
}

function drawSparkline(svg, values, color) {
  if (!values.length) {
    svg.innerHTML = '';
    return;
  }
  const W = 100, H = 32, PAD = 3;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(0.5, max - min);
  const pts = values.map((v, i) => {
    const x = values.length === 1 ? W / 2 : (i / (values.length - 1)) * W;
    const y = H - PAD - ((v - min) / span) * (H - 2 * PAD);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const areaPts = `0,${H} ${pts.join(' ')} ${W},${H}`;
  svg.innerHTML =
    `<polygon points="${areaPts}" fill="${color}" fill-opacity="0.14"/>` +
    `<polyline points="${pts.join(' ')}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
}

// =========================================================================
// Smooth SVG Time-Series Charts
// =========================================================================
function smoothPath(coords) {
  if (!coords.length) return '';
  if (coords.length === 1) return `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[i];
    const p1 = coords[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

function renderCharts() {
  const slice = store.history.slice(-MAX_POINTS);

  renderInteractiveChart({
    svg: $('tempChart'),
    tooltip: $('tempTooltip'),
    emptyEl: $('tempEmpty'),
    samples: slice,
    accessor: (s) => s.temperature,
    unit: '°C',
    stroke: '#4f46e5',
    gradId: 'tempGradFill',
    limits: [
      { value: store.cfg.tempMax * 0.85, label: `Warn ${(store.cfg.tempMax * 0.85).toFixed(1)}°`, color: '#d97706' },
      { value: store.cfg.tempMax, label: `Max ${store.cfg.tempMax}°`, color: '#dc2626' }
    ],
    safeBand: null
  });

  renderInteractiveChart({
    svg: $('distChart'),
    tooltip: $('distTooltip'),
    emptyEl: $('distEmpty'),
    samples: slice,
    accessor: (s) => s.distanceCm,
    unit: 'cm',
    stroke: '#0891b2',
    gradId: 'distGradFill',
    limits: [
      { value: store.cfg.distanceMin, label: `Min ${store.cfg.distanceMin} cm`, color: '#059669' },
      { value: store.cfg.distanceMax, label: `Max ${store.cfg.distanceMax} cm`, color: '#dc2626' }
    ],
    safeBand: [store.cfg.distanceMin, store.cfg.distanceMax]
  });
}

function renderInteractiveChart(opts) {
  const { svg, tooltip, emptyEl, samples, accessor, unit, stroke, gradId, limits, safeBand } = opts;
  if (!samples.length) {
    svg.innerHTML = '';
    emptyEl.hidden = false;
    tooltip.hidden = true;
    return;
  }
  emptyEl.hidden = true;

  const W = 640, H = 230;
  const padL = 42, padR = 14, padT = 16, padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const vals = samples.map(accessor);
  const all = vals.concat(limits.map((l) => l.value));
  let min = Math.min(...all);
  let max = Math.max(...all);
  const rawSpan = Math.max(2, max - min);
  min -= rawSpan * 0.08;
  max += rawSpan * 0.1;

  const yOf = (v) => padT + (1 - (v - min) / (max - min)) * plotH;
  const xOf = (i) => samples.length === 1 ? padL + plotW / 2 : padL + (i / (samples.length - 1)) * plotW;

  let markup = `
    <defs>
      <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${stroke}" stop-opacity="0.28"/>
        <stop offset="100%" stop-color="${stroke}" stop-opacity="0.01"/>
      </linearGradient>
    </defs>`;

  for (let i = 0; i <= 4; i++) {
    const frac = i / 4;
    const val = max - frac * (max - min);
    const y = padT + frac * plotH;
    markup += `<line x1="${padL}" x2="${W - padR}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="currentColor" stroke-opacity="0.09" stroke-dasharray="3 4"/>`;
    markup += `<text x="${padL - 7}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="currentColor" fill-opacity="0.55" font-size="10.5" font-family="var(--font-mono)">${val.toFixed(0)}</text>`;
  }

  if (safeBand) {
    const yTop = Math.max(padT, yOf(safeBand[1]));
    const yBot = Math.min(padT + plotH, yOf(safeBand[0]));
    if (yBot > yTop) {
      markup += `<rect x="${padL}" y="${yTop.toFixed(1)}" width="${plotW}" height="${(yBot - yTop).toFixed(1)}" fill="#10b981" fill-opacity="0.09"/>`;
    }
  }

  for (const lim of limits) {
    const ly = yOf(lim.value);
    if (ly >= padT - 4 && ly <= padT + plotH + 4) {
      markup += `<line x1="${padL}" x2="${W - padR}" y1="${ly.toFixed(1)}" y2="${ly.toFixed(1)}" stroke="${lim.color}" stroke-width="1.25" stroke-dasharray="5 4" stroke-opacity="0.85"/>`;
      markup += `<text x="${W - padR - 4}" y="${Math.max(padT + 10, ly - 5).toFixed(1)}" text-anchor="end" fill="${lim.color}" font-size="10.5" font-weight="600">${lim.label}</text>`;
    }
  }

  const coords = samples.map((s, i) => ({ x: xOf(i), y: yOf(accessor(s)), s }));
  const lineD = smoothPath(coords);
  const firstX = coords[0].x.toFixed(1);
  const lastX = coords[coords.length - 1].x.toFixed(1);
  const baseY = (padT + plotH).toFixed(1);
  const areaD = `${lineD} L ${lastX} ${baseY} L ${firstX} ${baseY} Z`;

  markup += `<path d="${areaD}" fill="url(#${gradId})"/>`;
  markup += `<path d="${lineD}" fill="none" stroke="${stroke}" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>`;

  const endPt = coords[coords.length - 1];
  markup += `<circle cx="${endPt.x.toFixed(1)}" cy="${endPt.y.toFixed(1)}" r="4" fill="${stroke}" stroke="var(--surface)" stroke-width="2"/>`;

  const tickIndices = samples.length > 2 ? [0, Math.floor(samples.length / 2), samples.length - 1] : [0];
  for (const idx of tickIndices) {
    const tx = xOf(idx);
    const label = new Date(samples[idx].ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const anchor = idx === 0 ? 'start' : idx === samples.length - 1 ? 'end' : 'middle';
    markup += `<text x="${tx.toFixed(1)}" y="${H - 6}" text-anchor="${anchor}" fill="currentColor" fill-opacity="0.52" font-size="10" font-family="var(--font-mono)">${label}</text>`;
  }

  markup += `<g class="hover-guide" style="display:none">
    <line class="guide-line" x1="0" x2="0" y1="${padT}" y2="${padT + plotH}" stroke="currentColor" stroke-opacity="0.35" stroke-dasharray="3 3"/>
    <circle class="guide-dot" cx="0" cy="0" r="4.5" fill="${stroke}" stroke="#fff" stroke-width="2"/>
  </g>`;

  svg.innerHTML = markup;

  svg.onmousemove = (ev) => {
    const rect = svg.getBoundingClientRect();
    const relX = ((ev.clientX - rect.left) / rect.width) * W;
    const clampedX = Math.max(padL, Math.min(W - padR, relX));
    const idx = samples.length === 1
      ? 0
      : Math.round(((clampedX - padL) / plotW) * (samples.length - 1));
    const pt = coords[Math.max(0, Math.min(coords.length - 1, idx))];
    const guide = svg.querySelector('.hover-guide');
    if (guide) {
      guide.style.display = 'block';
      guide.querySelector('.guide-line').setAttribute('x1', pt.x.toFixed(1));
      guide.querySelector('.guide-line').setAttribute('x2', pt.x.toFixed(1));
      guide.querySelector('.guide-dot').setAttribute('cx', pt.x.toFixed(1));
      guide.querySelector('.guide-dot').setAttribute('cy', pt.y.toFixed(1));
    }

    const s = pt.s;
    tooltip.innerHTML = `
      <div class="tt-time">${new Date(s.ts).toLocaleTimeString()}</div>
      <div class="tt-val">${accessor(s).toFixed(1)} ${unit}</div>
      <div class="tt-meta">Humidity ${s.humidity.toFixed(0)}% &bull; ${escapeHtml(s.state)}</div>`;
    tooltip.hidden = false;

    const tipX = (pt.x / W) * rect.width;
    const placeLeft = tipX > rect.width * 0.62;
    tooltip.style.left = placeLeft ? `${Math.max(8, tipX - 160)}px` : `${Math.min(rect.width - 160, tipX + 14)}px`;
    tooltip.style.top = '12px';
  };

  svg.onmouseleave = () => {
    const guide = svg.querySelector('.hover-guide');
    if (guide) guide.style.display = 'none';
    tooltip.hidden = true;
  };
}

// =========================================================================
// Config & Alerts
// =========================================================================
function renderConfig() {
  $('tempMax').value = store.cfg.tempMax;
  $('distanceMin').value = store.cfg.distanceMin;
  $('distanceMax').value = store.cfg.distanceMax;
  $('heroTempLimit').textContent = `${store.cfg.tempMax.toFixed(1)} °C`;
  $('heroDistLimit').textContent = `${store.cfg.distanceMin.toFixed(1)} – ${store.cfg.distanceMax.toFixed(1)} cm`;
  $('distRangeLabel').textContent = `${store.cfg.distanceMin.toFixed(1)} – ${store.cfg.distanceMax.toFixed(1)} cm`;
}

function renderAlerts() {
  const tbody = $('alertsBody');
  const empty = $('alertsEmpty');
  const badge = $('alertsBadge');
  const count = store.alerts.length;

  badge.textContent = count === 1 ? '1 alert' : `${count} alerts`;
  badge.className = 'trend-pill ' + (count > 0 ? 'danger' : 'neutral');

  if (!count) {
    tbody.innerHTML = '';
    empty.hidden = false;
    return;
  }
  empty.hidden = true;

  tbody.innerHTML = [...store.alerts].reverse().map((a) => `
    <tr>
      <td class="mono">${new Date(a.ts).toLocaleTimeString()}</td>
      <td><span class="badge-danger">${escapeHtml(a.reason || 'Alert')}</span></td>
      <td>${Number(a.temperature).toFixed(1)} &deg;C</td>
      <td>${Number(a.distanceCm).toFixed(1)} cm</td>
    </tr>`).join('');
}

$('cfgForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const body = {
    tempMax: parseFloat($('tempMax').value),
    distanceMin: parseFloat($('distanceMin').value),
    distanceMax: parseFloat($('distanceMax').value)
  };
  if (body.distanceMin >= body.distanceMax) {
    $('cfgMsg').textContent = 'Min distance must be smaller than max distance.';
    return;
  }
  try {
    const res = await fetch('/api/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to save thresholds.');
    store.cfg = data;
    renderConfig();
    renderCharts();
    renderKpis();
    $('cfgMsg').textContent = 'Thresholds saved. The ESP32 applies them on its next config check.';
  } catch (err) {
    $('cfgMsg').textContent = err.message || 'Could not save thresholds. Check that the server is running.';
  }
});

// =========================================================================
// Live Hydration, SSE Stream & Resilient Polling Fallback
// =========================================================================
function applyTelemetry(t, redraw = true) {
  store.history.push(t);
  if (store.history.length > MAX_POINTS) store.history.shift();
  store.lastSeen = t.ts || Date.now();
  store.deviceState = t.state || 'NORMAL';
  if (redraw) {
    renderKpis();
    renderCharts();
    renderStatus();
  }
}

async function syncState() {
  try {
    const res = await fetch('/api/state', { cache: 'no-store' });
    if (!res.ok) return;
    const s = await res.json();
    if (s.config) {
      store.cfg = s.config;
      renderConfig();
    }
    if (Array.isArray(s.history)) {
      store.history = s.history.slice(-MAX_POINTS);
      if (store.history.length) {
        const last = store.history[store.history.length - 1];
        store.lastSeen = last.ts || Date.now();
        store.deviceState = last.state || 'NORMAL';
      }
    }
    if (Array.isArray(s.alerts)) {
      store.alerts = s.alerts;
    }
    renderKpis();
    renderCharts();
    renderAlerts();
    renderStatus();
  } catch (e) { /* server unreachable; next tick or SSE will recover */ }
}

function connectStream() {
  const es = new EventSource('/api/stream');
  const markOpen = () => {
    store.sseOpen = true;
    $('ssePill').classList.add('connected');
    $('sseText').textContent = 'Live';
  };
  es.onopen = markOpen;
  es.addEventListener('connected', markOpen);
  es.addEventListener('ping', markOpen);
  es.onerror = () => {
    store.sseOpen = false;
    $('ssePill').classList.remove('connected');
    $('sseText').textContent = 'Syncing';
  };
  es.addEventListener('telemetry', (e) => {
    markOpen();
    store.lastEventAt = Date.now();
    applyTelemetry(JSON.parse(e.data), true);
  });
  es.addEventListener('alert', (e) => {
    markOpen();
    store.lastEventAt = Date.now();
    store.alerts.push(JSON.parse(e.data));
    if (store.alerts.length > 200) store.alerts.shift();
    renderAlerts();
  });
  es.addEventListener('config', (e) => {
    markOpen();
    store.cfg = JSON.parse(e.data);
    renderConfig();
    renderCharts();
    renderKpis();
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

initTheme();
syncState();
connectStream();
setInterval(() => {
  renderStatus();
  // Fallback sync if SSE hasn't delivered a packet recently
  if (!store.sseOpen || Date.now() - store.lastEventAt > 2500) {
    syncState();
  }
}, 2000);
