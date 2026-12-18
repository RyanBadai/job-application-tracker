/* ================================================================
   API CONFIGURATION & AUTH STATE
================================================================ */
const API_URL =
  'https://script.google.com/macros/s/AKfycbySLPAtapTyV3fgiEJ3H4d0swdaelNxMw0dPUqJQbvpd3OhBMl3ZjnhMRr7mt3y_Gu5Dw/exec';

const AUTH_STORAGE_KEY = 'job_tracker_admin_key';
const SHEET_URL_STORAGE_KEY = 'job_tracker_sheet_url';

function getAdminPassword() {
  return sessionStorage.getItem(AUTH_STORAGE_KEY) || '';
}

function isAdminLoggedIn() {
  return Boolean(getAdminPassword());
}

function applyAuthStateUI() {
  const isAdmin = isAdminLoggedIn();
  document.body.classList.toggle('is-admin', isAdmin);

  const lockIcon =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<rect x="3" y="11" width="18" height="11" rx="2" ry="2" />' +
    '<path d="M7 11V7a5 5 0 0 1 10 0v4" />' +
    '</svg>';
  const unlockIcon =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<rect x="3" y="11" width="18" height="11" rx="2" ry="2" />' +
    '<path d="M7 11V7a5 5 0 0 1 9.9-1" />' +
    '</svg>';

  document.querySelectorAll('[data-auth-label]').forEach(function (el) {
    el.textContent = isAdmin ? 'Logout' : 'Admin';
  });
  document.querySelectorAll('[data-auth-icon]').forEach(function (el) {
    el.innerHTML = isAdmin ? unlockIcon : lockIcon;
  });
  document.querySelectorAll('[data-auth-btn]').forEach(function (el) {
    el.title = isAdmin ? 'Logout from Admin Mode' : 'Admin Login';
  });

  const sheetUrl = sessionStorage.getItem(SHEET_URL_STORAGE_KEY) || '';
  document.querySelectorAll('[data-sheet-link]').forEach(function (el) {
    if (isAdmin && sheetUrl) {
      el.setAttribute('href', sheetUrl);
      el.style.display = 'inline-flex';
    } else {
      el.setAttribute('href', '');
      el.style.display = 'none';
    }
  });
}

function handleAuthButtonClick() {
  if (isAdminLoggedIn()) {
    if (confirm('Exit Admin Mode?')) {
      sessionStorage.removeItem(AUTH_STORAGE_KEY);
      sessionStorage.removeItem(SHEET_URL_STORAGE_KEY);
      closeFabMenu();
      applyAuthStateUI();
    }
  } else {
    openLoginModal();
  }
}

function openLoginModal() {
  const form = document.getElementById('loginForm');
  const statusEl = document.getElementById('loginModalStatus');
  form.reset();
  statusEl.style.display = 'none';
  document.getElementById('loginModalOverlay').classList.add('open');
  setTimeout(function () {
    document.getElementById('adminPasswordInput').focus();
  }, 50);
}

function closeLoginModal() {
  document.getElementById('loginModalOverlay').classList.remove('open');
}

document.getElementById('loginModalOverlay').addEventListener('click', function (e) {
  if (e.target.id === 'loginModalOverlay') closeLoginModal();
});

async function handleLoginSubmit(e) {
  e.preventDefault();
  const passwordInput = document.getElementById('adminPasswordInput');
  const submitBtn = document.getElementById('loginSubmitBtn');
  const statusEl = document.getElementById('loginModalStatus');
  const password = passwordInput.value;

  submitBtn.disabled = true;
  submitBtn.textContent = 'Verifying…';
  statusEl.style.display = 'none';

  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'login', password: password }),
    });
    const json = await res.json();

    if (json.status !== 'success') {
      throw new Error(json.message || 'Invalid password');
    }

    sessionStorage.setItem(AUTH_STORAGE_KEY, password);
    if (json.spreadsheetUrl) {
      sessionStorage.setItem(SHEET_URL_STORAGE_KEY, json.spreadsheetUrl);
    }

    statusEl.textContent = 'Unlocked! Admin mode active.';
    statusEl.className = 'modal-status success';
    applyAuthStateUI();

    setTimeout(function () {
      closeLoginModal();
      passwordInput.value = '';
      statusEl.style.display = 'none';
    }, 500);
  } catch (err) {
    statusEl.textContent = err.message;
    statusEl.className = 'modal-status error';
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Unlock Admin Mode';
  }
}

/* ================================================================
   API FETCH HELPERS (GET & POST)
================================================================ */
async function apiGet(action) {
  const url = API_URL + '?action=' + encodeURIComponent(action);
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error('Network error (' + res.status + ')');
  }
  const json = await res.json();
  if (json.status !== 'success') {
    throw new Error(json.message || 'Failed to fetch data');
  }
  return json.data;
}

async function apiPost(action, payloadObj) {
  const password = getAdminPassword();
  if (!password) {
    openLoginModal();
    throw new Error('Admin login required.');
  }

  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(
      Object.assign({ password: password, action: action }, payloadObj || {})
    ),
  });

  if (!res.ok) {
    throw new Error('Network error (' + res.status + ')');
  }

  const json = await res.json();
  if (json.status !== 'success') {
    if (json.code === 'UNAUTHORIZED') {
      sessionStorage.removeItem(AUTH_STORAGE_KEY);
      sessionStorage.removeItem(SHEET_URL_STORAGE_KEY);
      applyAuthStateUI();
      openLoginModal();
    }
    throw new Error(json.message || 'Operation failed');
  }

  return json.data || { message: json.message };
}

/* ================================================================
   STATE
================================================================ */
let allApplications = [];
let recentApplicationsCache = [];
let rawDailyFrequency = [];
let dashboardLoaded = false;
let dataLoaded = false;
let linksLoaded = false;
let editingRowIndex = null;
let viewingRowIndex = null;
let charts = { progress: null, position: null };

const MAX_DASHBOARD_LINKS = 5;
const STANDARD_POSITIONS = [
  'Data Analyst',
  'Data Scientist',
  'ML/AI Engineer',
  'Business Analyst',
  'Management Trainee',
];

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const CHART_COLORS = {
  amber: '#FFB84D',
  teal: '#4BE3C6',
  red: '#FF6B7A',
  purple: '#B79CFF',
  blue: '#6BB8FF',
  grid: '#2A2E3B',
  muted: '#8B90A8',
};

let calendarViewYear = null;
let calendarViewMonth = null;

/* ================================================================
   TAB SWITCHING
================================================================ */
function switchTab(tab) {
  document.querySelectorAll('.tab-page').forEach(function (el) {
    el.classList.remove('active');
  });
  document.querySelectorAll('.nav-item').forEach(function (el) {
    el.classList.remove('active');
  });

  document.getElementById(tab).classList.add('active');
  document.querySelector('.nav-item[data-tab="' + tab + '"]').classList.add('active');

  if (tab === 'dashboard' && !dashboardLoaded) loadDashboard();
  if (tab === 'data' && !dataLoaded) loadDataTab();
  if (tab === 'links' && !linksLoaded) loadLinksTab();
}

/* ================================================================
   "ADD" FAB SPEED-DIAL MENU
================================================================ */
function toggleFabMenu() {
  const container = document.getElementById('fabContainer');
  const isOpen = container.classList.toggle('open');
  document.getElementById('mainFab').setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  document.getElementById('fabIcon').textContent = isOpen ? '×' : '+';
}

function closeFabMenu() {
  const container = document.getElementById('fabContainer');
  if (!container) return;
  container.classList.remove('open');
  document.getElementById('mainFab').setAttribute('aria-expanded', 'false');
  document.getElementById('fabIcon').textContent = '+';
}

function fabAction(fnName) {
  closeFabMenu();
  window[fnName]();
}

document.addEventListener('click', function (e) {
  const container = document.getElementById('fabContainer');
  if (container && container.classList.contains('open') && !container.contains(e.target)) {
    closeFabMenu();
  }
});
document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape') {
    closeFabMenu();
    closeLoginModal();
  }
});

/* ================================================================
   DASHBOARD
================================================================ */
function loadDashboard() {
  apiGet('getDashboard')
    .then(function (data) {
      dashboardLoaded = true;
      renderDashboard(data);
      document.getElementById('dashboardLoader').style.display = 'none';
      document.getElementById('dashboardContent').style.display = 'block';
    })
    .catch(function (err) {
      document.getElementById('dashboardLoader').innerHTML =
        '<span style="color:var(--red)">Failed to load dashboard: ' + escapeHtml(err.message) + '</span>';
    });
}

function renderDashboard(data) {
  document.getElementById('statTotal').textContent = data.total;
  document.getElementById('statApplied').textContent = data.statusCounts.Applied || 0;
  document.getElementById('statRejected').textContent = data.statusCounts.Rejected || 0;
  document.getElementById('statPending').textContent = data.pendingJobs.length;

  const inProgressEl = document.getElementById('statInProgress');
  if (inProgressEl) {
    inProgressEl.textContent =
      (data.conditionCounts && data.conditionCounts['In Progress']) || 0;
  }

  renderDashboardLinks(data.selectedLinks || []);

  rawDailyFrequency = data.dailyFrequency;
  if (calendarViewYear === null) {
    const now = new Date();
    calendarViewYear = now.getFullYear();
    calendarViewMonth = now.getMonth();
  }
  renderCalendarMonth();

  renderProgressChart(data.progressDistribution);
  renderPositionChart(data.positionDistribution);
  renderPendingJobs(data.pendingJobs);
  renderRecentTable(data.recentApplications);
}

/* ---------------- Selected Links on Dashboard (max 5) ---------------- */
function renderDashboardLinks(selectedLinks) {
  const grid = document.getElementById('dashboardLinksGrid');
  const countEl = document.getElementById('dashboardLinksCount');
  countEl.textContent = '(' + selectedLinks.length + '/' + MAX_DASHBOARD_LINKS + ')';

  if (!selectedLinks.length) {
    grid.innerHTML =
      '<div class="dashboard-links-empty">' +
      'No links pinned to the dashboard yet.' +
      '</div>';
    return;
  }

  grid.innerHTML = selectedLinks
    .map(function (l) {
      const faviconUrl = 'https://www.google.com/s2/favicons?sz=64&domain_url=' + encodeURIComponent(l.url);
      return (
        '<a class="dashboard-link-chip" href="' +
        escapeAttr(l.url) +
        '" target="_blank" rel="noopener" title="' +
        escapeAttr(l.note || l.url) +
        '">' +
        '<span class="dashboard-link-favicon">🔗<img src="' +
        faviconUrl +
        '" alt="" loading="lazy" onerror="this.remove()" /></span>' +
        '<span class="dashboard-link-meta">' +
        '<span class="dashboard-link-title">' +
        escapeHtml(l.title || 'Untitled') +
        '</span>' +
        '<span class="dashboard-link-domain">' +
        escapeHtml(domainFromUrl(l.url)) +
        '</span>' +
        '</span>' +
        '<span class="dashboard-link-arrow">↗</span>' +
        '</a>'
      );
    })
    .join('');
}

/* ---------------- Daily frequency: single-month calendar grid ---------------- */
function changeCalendarMonth(delta) {
  calendarViewMonth += delta;
  if (calendarViewMonth < 0) {
    calendarViewMonth = 11;
    calendarViewYear--;
  } else if (calendarViewMonth > 11) {
    calendarViewMonth = 0;
    calendarViewYear++;
  }
  renderCalendarMonth();
}

function renderCalendarMonth() {
  renderDailyCalendar(rawDailyFrequency, calendarViewYear, calendarViewMonth);
}

function dateKey(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function renderDailyCalendar(dailyFrequency, year, month) {
  const container = document.getElementById('dailyChart');
  const today = new Date();
  const todayKey = dateKey(today);

  const counts = {};
  dailyFrequency.forEach(function (d) {
    const parsed = parseDisplayDate(d.date);
    if (!parsed || parsed.getFullYear() !== year || parsed.getMonth() !== month) return;
    const key = dateKey(parsed);
    counts[key] = (counts[key] || 0) + d.count;
  });

  const countValues = Object.keys(counts).map(function (k) {
    return counts[k];
  });
  const maxCount = countValues.length ? Math.max.apply(null, countValues) : 0;

  function levelFor(count) {
    if (!count) return 0;
    if (maxCount <= 1) return 4;
    const ratio = count / maxCount;
    if (ratio > 0.75) return 4;
    if (ratio > 0.5) return 3;
    if (ratio > 0.25) return 2;
    return 1;
  }

  const firstOfMonth = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const startWeekday = firstOfMonth.getDay();
  const totalCells = Math.ceil((startWeekday + daysInMonth) / 7) * 7;

  let cellsHtml = '';
  for (let i = 0; i < totalCells; i++) {
    const dayNum = i - startWeekday + 1;

    if (dayNum < 1 || dayNum > daysInMonth) {
      cellsHtml += '<div class="calendar-cell empty"></div>';
      continue;
    }

    const dayDate = new Date(year, month, dayNum);
    const key = dateKey(dayDate);
    const count = counts[key] || 0;
    const level = levelFor(count);
    const isToday = key === todayKey;
    const formattedDate =
      String(dayNum).padStart(2, '0') + '/' + String(month + 1).padStart(2, '0') + '/' + year;
    const label = formattedDate + ': ' + count + ' application' + (count === 1 ? '' : 's');

    cellsHtml +=
      '<div class="calendar-cell level-' +
      level +
      (isToday ? ' today' : '') +
      '" title="' +
      escapeAttr(label) +
      '">' +
      '<span class="calendar-date">' +
      dayNum +
      '</span>' +
      '</div>';
  }

  const weekdayHtml = DAY_LABELS.map(function (d) {
    return '<span>' + d.slice(0, 3) + '</span>';
  }).join('');

  container.innerHTML =
    '<div class="calendar-nav">' +
    '<button class="calendar-nav-btn" onclick="changeCalendarMonth(-1)" aria-label="Previous month">‹</button>' +
    '<span class="calendar-month-label">' +
    MONTH_NAMES[month] +
    ' ' +
    year +
    '</span>' +
    '<button class="calendar-nav-btn" onclick="changeCalendarMonth(1)" aria-label="Next month">›</button>' +
    '</div>' +
    '<div class="calendar-weekdays">' +
    weekdayHtml +
    '</div>' +
    '<div class="calendar-grid">' +
    cellsHtml +
    '</div>';
}

/* ---------------- Progress pie ---------------- */
// Leader-line labels outside the pie: inside percentages collide once slices get small.
const pieOutsideLabels = {
  id: 'pieOutsideLabels',
  afterDatasetsDraw: function (chart) {
    const meta = chart.getDatasetMeta(0);
    if (!meta || !meta.data || !meta.data.length) return;

    const values = chart.data.datasets[0].data;
    const total = values.reduce(function (a, b) {
      return a + b;
    }, 0);
    if (!total) return;

    const ctx = chart.ctx;
    ctx.save();
    ctx.font = '600 12px Inter, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(237,238,244,0.45)';

    meta.data.forEach(function (arc, i) {
      const pct = (values[i] / total) * 100;
      if (pct < 1) return;

      const mid = (arc.startAngle + arc.endAngle) / 2;
      const right = Math.cos(mid) >= 0;
      const r = arc.outerRadius;
      const x0 = arc.x + Math.cos(mid) * r;
      const y0 = arc.y + Math.sin(mid) * r;
      const x1 = arc.x + Math.cos(mid) * (r + 10);
      const y1 = arc.y + Math.sin(mid) * (r + 10);
      const x2 = x1 + (right ? 10 : -10);

      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x2, y1);
      ctx.stroke();

      ctx.fillStyle = '#fff';
      ctx.textAlign = right ? 'left' : 'right';
      ctx.fillText(pct.toFixed(0) + '%', x2 + (right ? 4 : -4), y1);
    });

    ctx.restore();
  },
};

function renderProgressChart(progressDistribution) {
  const ctx = document.getElementById('progressChart');
  if (charts.progress) charts.progress.destroy();

  const labels = Object.keys(progressDistribution);
  const values = labels.map(function (k) {
    return progressDistribution[k];
  });

  charts.progress = new Chart(ctx, {
    type: 'pie',
    data: {
      labels: labels,
      datasets: [
        {
          data: values,
          backgroundColor: [CHART_COLORS.blue, CHART_COLORS.amber, CHART_COLORS.teal],
          borderColor: '#171A24',
          borderWidth: 2,
        },
      ],
    },
    plugins: [pieOutsideLabels],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      // Extra top room so outside labels never clip against the panel title.
      layout: { padding: { top: 28, bottom: 8, left: 60, right: 60 } },
      plugins: {
        legend: { position: 'bottom', labels: { color: CHART_COLORS.muted, font: { size: 11 }, boxWidth: 10 } },
      },
    },
  });
}

/* ---------------- Applications by Position bar chart ---------------- */
function renderPositionChart(positionDistribution) {
  const ctx = document.getElementById('positionChart');
  if (charts.position) charts.position.destroy();

  const sorted = positionDistribution.slice().sort(function (a, b) {
    return b.count - a.count;
  });

  const barPalette = [CHART_COLORS.amber, CHART_COLORS.teal, CHART_COLORS.blue, CHART_COLORS.purple, CHART_COLORS.red];

  const maxValue = sorted.length
    ? Math.max.apply(
        null,
        sorted.map(function (p) {
          return p.count;
        })
      )
    : 0;

  const isNarrow = window.innerWidth <= 480;

  charts.position = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: sorted.map(function (p) {
        return p.position;
      }),
      datasets: [
        {
          data: sorted.map(function (p) {
            return p.count;
          }),
          backgroundColor: sorted.map(function (p, i) {
            return barPalette[i % barPalette.length];
          }),
          borderRadius: 4,
          maxBarThickness: 34,
        },
      ],
    },
    plugins: typeof ChartDataLabels !== 'undefined' ? [ChartDataLabels] : [],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: 'y',
      layout: { padding: { right: isNarrow ? 16 : 22 } },
      plugins: {
        legend: { display: false },
        datalabels: {
          anchor: 'end',
          align: 'end',
          offset: 4,
          clamp: true,
          clip: false,
          color: '#fff',
          font: { weight: 600, size: isNarrow ? 10 : 11 },
          formatter: function (value) {
            return value;
          },
        },
      },
      scales: {
        x: {
          beginAtZero: true,
          suggestedMax: maxValue + Math.max(1, Math.ceil(maxValue * 0.18)),
          ticks: {
            stepSize: 1,
            color: CHART_COLORS.muted,
            maxRotation: 0,
            minRotation: 0,
          },
          grid: { color: CHART_COLORS.grid },
        },
        y: {
          grid: { display: false },
          ticks: { color: CHART_COLORS.muted, font: { size: 10 } },
        },
      },
    },
  });
}

/* ---------------- Pending jobs ---------------- */
let pendingJobsCache = [];

function renderPendingJobs(jobs) {
  pendingJobsCache = jobs;
  const list = document.getElementById('pendingJobsList');
  document.getElementById('pendingCount').textContent = jobs.length ? '(' + jobs.length + ')' : '';

  if (!jobs.length) {
    list.innerHTML = '<div class="empty-state">No pending jobs yet.</div>';
    return;
  }

  list.innerHTML = jobs
    .map(function (j) {
      const linkHtml = j.link
        ? '<span class="job-link"><a href="' + escapeAttr(j.link) + '" target="_blank" rel="noopener">View posting</a></span>'
        : '<span class="job-link" style="color:var(--muted)">No link</span>';
      return (
        '<li class="job-row">' +
        '<span class="job-main">' +
        '<span class="job-company">' +
        escapeHtml(j.company || 'Untitled') +
        '</span>' +
        linkHtml +
        '</span>' +
        '<span class="job-deadline">' +
        escapeHtml(j.deadline || '—') +
        '</span>' +
        '<span class="job-actions admin-only">' +
        '<button class="job-action-btn" title="Edit" onclick="openPendingModal(' +
        j.rowIndex +
        ')">✎</button>' +
        '<button class="job-action-btn delete" title="Delete" onclick="deletePendingJobRow(' +
        j.rowIndex +
        ')">✕</button>' +
        '</span>' +
        '</li>'
      );
    })
    .join('');
}

/* ---------------- Recent Applications Table ---------------- */
function renderRecentTable(apps) {
  recentApplicationsCache = apps || [];
  const body = document.getElementById('recentTableBody');
  if (!apps || !apps.length) {
    body.innerHTML = '<tr><td colspan="8" class="empty-state">No applications yet.</td></tr>';
    return;
  }
  body.innerHTML = apps
    .map(function (a) {
      return (
        '<tr>' +
        '<td><button class="edit-btn" onclick="openViewApplication(' +
        a.rowIndex +
        ')">View</button></td>' +
        '<td class="company-cell" data-label="Company">' +
        escapeHtml(a.company) +
        '</td>' +
        '<td data-label="Position">' +
        escapeHtml(a.position) +
        '</td>' +
        '<td class="mono" data-label="Date Applied">' +
        escapeHtml(a.dateApplied) +
        '</td>' +
        '<td data-label="Progress">' +
        progressBadge(a.progress) +
        '</td>' +
        '<td data-label="Status">' +
        statusBadge(a.status) +
        '</td>' +
        '<td data-label="Condition">' +
        conditionBadge(a.condition || 'Ghosting') +
        '</td>' +
        '<td data-label="Link">' +
        linkIcon(a.link) +
        '</td>' +
        '</tr>'
      );
    })
    .join('');
}

/* ================================================================
   DATA TAB
================================================================ */
function attachStatusLogs(apps, map) {
  if (!map || typeof map !== 'object') return apps;
  apps.forEach(function (a) {
    const entries = map[String(a.rowIndex)];
    if (Array.isArray(entries)) a.statusLogs = entries;
    else if (!Array.isArray(a.statusLogs)) a.statusLogs = [];
  });
  return apps;
}

function loadDataTab() {
  Promise.all([
    apiGet('getAllApplications'),
    apiGet('getStatusLogs').catch(function () {
      return null;
    }),
  ])
    .then(function (results) {
      const apps = attachStatusLogs(results[0], results[1]);
      dataLoaded = true;
      allApplications = apps;
      populatePositionFilter(apps);
      applyFilters();
      document.getElementById('dataLoader').style.display = 'none';
      document.getElementById('dataContent').style.display = 'block';
    })
    .catch(function (err) {
      document.getElementById('dataLoader').innerHTML =
        '<span style="color:var(--red)">Failed to load data: ' + escapeHtml(err.message) + '</span>';
    });
}

function populatePositionFilter(apps) {
  const select = document.getElementById('filterPosition');
  const positionSet = new Set();
  let hasOther = false;

  apps.forEach(function (a) {
    if (!a.position) return;
    if (a.position === 'Other' || /^Other\s*\(.*\)$/i.test(a.position)) {
      hasOther = true;
    }
    positionSet.add(a.position);
  });

  if (hasOther) positionSet.add('Other');

  const positions = Array.from(positionSet).sort();
  select.innerHTML =
    '<option value="">All</option>' +
    positions
      .map(function (p) {
        return '<option value="' + escapeAttr(p) + '">' + escapeHtml(p) + '</option>';
      })
      .join('');
}

function applyFilters() {
  const from = document.getElementById('filterDateFrom').value;
  const to = document.getElementById('filterDateTo').value;
  const position = document.getElementById('filterPosition').value;
  const status = document.getElementById('filterStatus').value;
  const condition = document.getElementById('filterCondition').value;
  const progress = document.getElementById('filterProgress').value;
  const search = document.getElementById('filterSearch').value.trim().toLowerCase();

  const fromDate = from ? parseInputDateLocal(from) : null;
  const toDate = to ? parseInputDateLocal(to) : null;

  const filtered = allApplications.filter(function (a) {
    if (position) {
      if (position === 'Other') {
        if (a.position !== 'Other' && !/^Other\s*\(.*\)$/i.test(a.position)) return false;
      } else if (a.position !== position) {
        return false;
      }
    }
    if (status && a.status !== status) return false;
    if (condition && (a.condition || 'Ghosting') !== condition) return false;
    if (progress && a.progress !== progress) return false;
    if (search && a.company.toLowerCase().indexOf(search) === -1) return false;

    if (fromDate || toDate) {
      const applied = parseDisplayDate(a.dateApplied);
      if (!applied) return false;
      if (fromDate && applied < fromDate) return false;
      if (toDate && applied > toDate) return false;
    }
    return true;
  });

  dataCurrentPage = 1;
  dataFilteredCache = filtered;
  renderDataTable(filtered);
  document.getElementById('resultsCount').textContent =
    filtered.length + ' of ' + allApplications.length + ' applications';
}

function resetFilters() {
  document.getElementById('filterDateFrom').value = '';
  document.getElementById('filterDateTo').value = '';
  document.getElementById('filterPosition').value = '';
  document.getElementById('filterStatus').value = '';
  document.getElementById('filterCondition').value = '';
  document.getElementById('filterProgress').value = '';
  document.getElementById('filterSearch').value = '';
  applyFilters();
}

const PAGE_SIZE = 20;
let dataCurrentPage = 1;
let dataFilteredCache = [];

function renderDataTable(apps) {
  const body = document.getElementById('dataTableBody');
  if (!apps.length) {
    body.innerHTML = '<tr><td colspan="9" class="empty-state">No applications match these filters.</td></tr>';
    document.getElementById('dataPagination').innerHTML = '';
    return;
  }

  const sorted = apps.slice().sort(function (a, b) {
    return (parseDisplayDate(b.dateApplied) || 0) - (parseDisplayDate(a.dateApplied) || 0);
  });

  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  if (dataCurrentPage > totalPages) dataCurrentPage = totalPages;

  const start = (dataCurrentPage - 1) * PAGE_SIZE;
  const pageItems = sorted.slice(start, start + PAGE_SIZE);

  body.innerHTML = pageItems
    .map(function (a) {
      return (
        '<tr>' +
        '<td><button class="edit-btn" onclick="openViewApplication(' +
        a.rowIndex +
        ')">View</button></td>' +
        '<td class="company-cell" data-label="Company">' +
        escapeHtml(a.company) +
        '</td>' +
        '<td data-label="Position">' +
        escapeHtml(a.position) +
        '</td>' +
        '<td class="mono" data-label="Date Applied">' +
        escapeHtml(a.dateApplied) +
        '</td>' +
        '<td data-label="Progress">' +
        progressBadge(a.progress) +
        '</td>' +
        '<td data-label="Status">' +
        statusBadge(a.status) +
        '</td>' +
        '<td data-label="Condition">' +
        conditionBadge(a.condition || 'Ghosting') +
        '</td>' +
        '<td data-label="Link">' +
        linkIcon(a.link) +
        '</td>' +
        '<td class="note-cell" data-label="Note">' +
        formatNoteAsList(a.note || '—') +
        '</td>' +
        '</tr>'
      );
    })
    .join('');

  renderPagination(totalPages);
}

function renderPagination(totalPages) {
  const el = document.getElementById('dataPagination');
  if (totalPages <= 1) {
    el.innerHTML = '';
    return;
  }

  let html =
    '<button class="page-btn" onclick="goToPage(' +
    (dataCurrentPage - 1) +
    ')"' +
    (dataCurrentPage === 1 ? ' disabled' : '') +
    '>‹</button>';

  const pages = pageNumbersToShow(dataCurrentPage, totalPages);
  pages.forEach(function (p) {
    if (p === '...') {
      html += '<span class="page-ellipsis">…</span>';
    } else {
      html +=
        '<button class="page-btn' +
        (p === dataCurrentPage ? ' active' : '') +
        '" onclick="goToPage(' +
        p +
        ')">' +
        p +
        '</button>';
    }
  });

  html +=
    '<button class="page-btn" onclick="goToPage(' +
    (dataCurrentPage + 1) +
    ')"' +
    (dataCurrentPage === totalPages ? ' disabled' : '') +
    '>›</button>';

  el.innerHTML = html;
}

function pageNumbersToShow(current, total) {
  const pages = [];
  const windowSize = 1;
  for (let i = 1; i <= total; i++) {
    if (i === 1 || i === total || (i >= current - windowSize && i <= current + windowSize)) {
      pages.push(i);
    } else if (pages[pages.length - 1] !== '...') {
      pages.push('...');
    }
  }
  return pages;
}

function goToPage(page) {
  if (page < 1 || page > Math.ceil(dataFilteredCache.length / PAGE_SIZE)) return;
  dataCurrentPage = page;
  renderDataTable(dataFilteredCache);
  document.querySelector('.table-wrap').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

/* ================================================================
   ADD / EDIT APPLICATION MODAL
================================================================ */
function handlePositionSelectChange() {
  const select = document.getElementById('positionSelect');
  const otherGroup = document.getElementById('otherPositionField');
  const otherInput = document.getElementById('otherPositionInput');
  const isOther = select.value === 'Other';

  otherGroup.style.display = isOther ? 'flex' : 'none';
  otherInput.required = isOther;
  if (!isOther) {
    otherInput.value = '';
  }
}

function openAddModal() {
  if (!isAdminLoggedIn()) return openLoginModal();
  editingRowIndex = null;
  viewingRowIndex = null;
  const modal = document.getElementById('applicationModal');
  modal.classList.remove('view-mode');
  modal.classList.remove('editing');
  document.getElementById('modalTitle').textContent = 'Add Application';
  document.getElementById('modalSub').textContent = '';
  document.getElementById('submitBtn').textContent = 'Save Application';

  const form = document.getElementById('appForm');
  form.reset();

  const now = new Date();
  const todayIso =
    now.getFullYear() +
    '-' +
    String(now.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(now.getDate()).padStart(2, '0');
  form.dateApplied.value = todayIso;

  document.getElementById('conditionFieldGroup').style.display = 'none';
  handlePositionSelectChange();
  openModal();
}

function findApplication(rowIndex) {
  return (
    allApplications.find(function (a) {
      return a.rowIndex === rowIndex;
    }) ||
    recentApplicationsCache.find(function (a) {
      return a.rowIndex === rowIndex;
    }) ||
    null
  );
}

function openViewApplication(rowIndex) {
  const app = findApplication(rowIndex);
  if (!app) return;

  viewingRowIndex = rowIndex;
  editingRowIndex = null;
  renderApplicationDetails(app);
  const modal = document.getElementById('applicationModal');
  modal.classList.add('view-mode');
  modal.classList.remove('editing');
  openModal();
}

function startEditApplication() {
  if (!isAdminLoggedIn()) return openLoginModal();
  const app = findApplication(viewingRowIndex);
  if (!app) return;

  populateApplicationForm(app);
  const modal = document.getElementById('applicationModal');
  modal.classList.add('editing');
  modal.scrollTop = 0;
  document.getElementById('modalTitle').textContent = 'Edit Application';
  document.getElementById('submitBtn').textContent = 'Save Changes';
  document.getElementById('modalStatus').className = 'modal-status';
  document.getElementById('modalStatus').style.display = 'none';
}

function populateApplicationForm(app) {
  editingRowIndex = app.rowIndex;
  document.getElementById('modalSub').textContent = app.company + ' — ' + app.position;

  const form = document.getElementById('appForm');
  form.company.value = app.company || '';

  const rawPos = String(app.position || '').trim();
  const otherMatch = rawPos.match(/^Other\s*\((.+)\)$/i);

  if (otherMatch) {
    form.position.value = 'Other';
    handlePositionSelectChange();
    form.otherPosition.value = otherMatch[1].trim();
  } else if (rawPos === 'Other') {
    form.position.value = 'Other';
    handlePositionSelectChange();
    form.otherPosition.value = '';
  } else if (STANDARD_POSITIONS.indexOf(rawPos) !== -1) {
    form.position.value = rawPos;
    handlePositionSelectChange();
  } else if (rawPos) {
    form.position.value = 'Other';
    handlePositionSelectChange();
    form.otherPosition.value = rawPos;
  } else {
    form.position.value = '';
    handlePositionSelectChange();
  }

  form.link.value = app.link || '';
  form.dateApplied.value = displayDateToInputValue(app.dateApplied);
  form.progress.value = app.progress || 'Document Review';
  form.status.value = app.status || 'Applied';

  editingOriginalProgress = form.progress.value;

  document.getElementById('conditionFieldGroup').style.display = 'flex';
  form.condition.value =
    app.status === 'Rejected' ? 'Completed' : app.condition || 'In Progress';

  form.note.value = app.note || '';
}

function openModal() {
  document.getElementById('modalOverlay').classList.add('open');
}

function closeModal() {
  document.getElementById('modalOverlay').classList.remove('open');
  const modal = document.getElementById('applicationModal');
  modal.classList.remove('view-mode');
  modal.classList.remove('editing');
  cancelStatusLogForm();
  viewingRowIndex = null;
  editingRowIndex = null;
}

document.getElementById('modalOverlay').addEventListener('click', function (e) {
  if (e.target.id === 'modalOverlay') closeModal();
});

function handleFormSubmit(e) {
  e.preventDefault();
  const form = document.getElementById('appForm');
  const submitBtn = document.getElementById('submitBtn');
  const statusEl = document.getElementById('modalStatus');

  const formObject = {};
  new FormData(form).forEach(function (value, key) {
    formObject[key] = value;
  });

  if (formObject.position === 'Other') {
    const customPos = String(formObject.otherPosition || '').trim();
    if (!customPos) {
      statusEl.textContent = 'Please enter the specific position name.';
      statusEl.className = 'modal-status error';
      statusEl.style.display = 'block';
      return;
    }
    const cleaned = customPos.replace(/^Other\s*\((.*)\)$/i, '$1').trim();
    formObject.position = 'Other (' + cleaned + ')';
  }

  submitBtn.disabled = true;
  submitBtn.textContent = 'Saving…';
  statusEl.className = 'modal-status';
  statusEl.style.display = 'none';

  const request = editingRowIndex
    ? apiPost('updateApplication', { rowIndex: editingRowIndex, data: formObject })
    : apiPost('addApplication', { data: formObject });

  request
    .then(function (result) {
      statusEl.textContent = result.message || 'Saved!';
      statusEl.className = 'modal-status success';
      submitBtn.disabled = false;
      submitBtn.textContent = editingRowIndex ? 'Save Changes' : 'Save Application';

      dashboardLoaded = false;
      dataLoaded = false;

      setTimeout(function () {
        closeModal();
        form.reset();
        handlePositionSelectChange();
        statusEl.style.display = 'none';
        if (document.getElementById('dashboard').classList.contains('active')) loadDashboard();
        if (document.getElementById('data').classList.contains('active')) loadDataTab();
      }, 600);
    })
    .catch(function (err) {
      statusEl.textContent = 'Error: ' + err.message;
      statusEl.className = 'modal-status error';
      submitBtn.disabled = false;
      submitBtn.textContent = editingRowIndex ? 'Save Changes' : 'Save Application';
    });
}

/* ================================================================
   PENDING JOB MODAL (add + edit)
================================================================ */
/* ================================================================
   APPLICATION DETAILS (VIEW MODE) + STATUS LOG
   ================================================================ */
const STATUS_LOG_TYPES = {
  passed: {
    label: 'Passed',
    short: 'Passed',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
  },
  progress: {
    label: 'In Progress',
    short: 'In Progress',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  },
  failed: {
    label: 'Failed',
    short: 'Failed',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  },
  pending: {
    label: 'Pending',
    short: 'Pending',
    svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/></svg>',
  },
};

function renderApplicationDetails(app) {
  document.getElementById('modalTitle').textContent = 'Application Details';
  document.getElementById('modalSub').textContent =
    (app.company || '—') + ' — ' + (app.position || '—');

  const link = app.link ? String(app.link) : '';
  const linkHtml = link
    ? '<span class="detail-link-row">' +
      '<a class="detail-link" href="' +
      escapeAttr(link) +
      '" target="_blank" rel="noopener" title="' +
      escapeAttr(link) +
      '">' +
      escapeHtml(link.replace(/^https?:\/\//, '')) +
      '</a>' +
      '<button type="button" class="job-action-btn detail-copy-btn" title="Copy link" aria-label="Copy application link" onclick="copyApplicationLink()">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>' +
      '</button>' +
      '</span>'
    : '—';

  const buildingIcon =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><path d="M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2"/></svg>';

  document.getElementById('applicationDetails').innerHTML =
    '<div class="detail-field">' +
    '<div class="detail-label">Company Name</div>' +
    '<div class="detail-value detail-company">' +
    buildingIcon +
    '<span>' +
    escapeHtml(app.company || '—') +
    '</span>' +
    '</div>' +
    '</div>' +
    '<div class="detail-field">' +
    '<div class="detail-label">Position</div>' +
    '<div class="detail-value">' +
    escapeHtml(app.position || '—') +
    '</div>' +
    '</div>' +
    '<div class="detail-field">' +
    '<div class="detail-label">Application Link</div>' +
    '<div class="detail-value">' +
    linkHtml +
    '</div>' +
    '</div>' +
    '<div class="detail-field">' +
    '<div class="detail-label">Date Applied</div>' +
    '<div class="detail-value mono">' +
    escapeHtml(app.dateApplied || '—') +
    '</div>' +
    '</div>' +
    '<div class="detail-field">' +
    '<div class="detail-label">Progress Stage</div>' +
    '<div class="detail-value">' +
    (app.progress ? progressBadge(app.progress) : '—') +
    '</div>' +
    '</div>' +
    '<div class="detail-field">' +
    '<div class="detail-label">Application Status</div>' +
    '<div class="detail-value">' +
    (app.status ? statusBadge(app.status) : '—') +
    '</div>' +
    '</div>' +
    '<div class="detail-field">' +
    '<div class="detail-label">Condition</div>' +
    '<div class="detail-value">' +
    conditionBadge(app.condition || 'Ghosting') +
    '</div>' +
    '</div>' +
    '<div class="detail-field full">' +
    '<div class="detail-label">Note</div>' +
    '<div class="detail-value detail-note">' +
    formatNoteAsList(app.note || '') +
    '</div>' +
    '</div>';

  renderStatusLog(app);
}

function copyApplicationLink() {
  const app = findApplication(viewingRowIndex);
  if (!app || !app.link) return;

  const btn = document.querySelector('.detail-copy-btn');
  const done = function () {
    if (!btn) return;
    btn.classList.add('copied');
    setTimeout(function () {
      btn.classList.remove('copied');
    }, 1200);
  };

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(app.link).then(done).catch(function () {});
    return;
  }
  const ta = document.createElement('textarea');
  ta.value = app.link;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try {
    if (document.execCommand('copy')) done();
  } catch (e) {}
  ta.remove();
}

function getStatusLogEntries(app) {
  return app && Array.isArray(app.statusLogs) ? app.statusLogs : [];
}

function syncStatusLogsAfterMutation(app, result, fallbackEntries) {
  if (result && Array.isArray(result.statusLogs)) {
    app.statusLogs = result.statusLogs;
    renderStatusLog(app);
    return;
  }
  apiGet('getStatusLogs')
    .then(function (map) {
      const fresh = map && Array.isArray(map[String(app.rowIndex)]) ? map[String(app.rowIndex)] : fallbackEntries;
      app.statusLogs = fresh;
      renderStatusLog(app);
    })
    .catch(function () {
      app.statusLogs = fallbackEntries;
      renderStatusLog(app);
    });
}

function formatShortDate(iso) {
  const d = parseInputDateLocal(iso);
  if (!d) return iso || '';
  return (
    String(d.getDate()).padStart(2, '0') +
    ' ' +
    MONTH_NAMES[d.getMonth()].slice(0, 3) +
    ' ' +
    d.getFullYear()
  );
}

function renderStatusLog(app) {
  const listEl = document.getElementById('statusLogList');
  const entries = getStatusLogEntries(app);
  if (!entries.length) {
    listEl.innerHTML =
      '<div class="status-log-empty">No status log yet.</div>';
    return;
  }
  listEl.innerHTML = entries
    .map(function (entry) {
      const type = STATUS_LOG_TYPES[entry.status] ? entry.status : 'pending';
      const meta = STATUS_LOG_TYPES[type];
      return (
        '<div class="status-log-item ' +
        type +
        '">' +
        '<span class="status-log-dot">' +
        meta.svg +
        '</span>' +
        '<div class="status-log-card">' +
        '<div class="status-log-card-head">' +
        '<span class="status-log-card-title">' +
        escapeHtml(entry.title || '') +
        '</span>' +
        '<span class="status-log-badges">' +
        '<span class="status-badge ' +
        type +
        '">' +
        meta.svg +
        meta.label +
        '</span>' +
        '<button type="button" class="job-action-btn delete admin-only" title="Delete status" aria-label="Delete status" onclick="deleteStatusLogEntry(' +
        Number(entry.id) +
        ')">✕</button>' +
        '</span>' +
        '</div>' +
        '<div class="status-log-meta">' +
        meta.short +
        (entry.date ? ' · ' + escapeHtml(formatShortDate(entry.date)) : '') +
        '</div>' +
        (entry.detail ? '<div class="status-log-meta">' + escapeHtml(entry.detail) + '</div>' : '') +
        '</div>' +
        '</div>'
      );
    })
    .join('');
}

function setStatusLogFormMessage(msg) {
  const el = document.getElementById('statusLogFormMsg');
  if (!el) return;
  el.textContent = msg || '';
  el.className = 'status-log-msg' + (msg ? ' error' : '');
}

function openStatusLogForm() {
  if (!isAdminLoggedIn()) return openLoginModal();
  const form = document.getElementById('statusLogForm');
  form.reset();
  setStatusLogFormMessage('');
  document.getElementById('statusLogDate').value = dateKey(new Date());
  form.classList.add('open');
  document.getElementById('statusLogPanel').classList.add('form-open');
  document.getElementById('statusLogTitle').focus();
}

function cancelStatusLogForm() {
  const form = document.getElementById('statusLogForm');
  if (!form) return;
  form.classList.remove('open');
  form.reset();
  const panel = document.getElementById('statusLogPanel');
  if (panel) panel.classList.remove('form-open');
  setStatusLogFormMessage('');
}

function handleStatusLogSubmit(e) {
  e.preventDefault();
  if (!isAdminLoggedIn()) return openLoginModal();
  const app = findApplication(viewingRowIndex);
  if (!app) return;
  const title = document.getElementById('statusLogTitle').value.trim();
  if (!title) return;

  const saveBtn = document.querySelector('#statusLogForm .status-log-save');
  setStatusLogFormMessage('');
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving…';
  }

  const existingEntries = getStatusLogEntries(app).slice();
  apiPost('addStatusLog', {
    rowIndex: app.rowIndex,
    data: {
      title: title,
      status: document.getElementById('statusLogStatus').value || 'passed',
      date: document.getElementById('statusLogDate').value || '',
      detail: document.getElementById('statusLogDetail').value.trim(),
    },
  })
    .then(function (result) {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save';
      }
      cancelStatusLogForm();
      syncStatusLogsAfterMutation(app, result, existingEntries);
    })
    .catch(function (err) {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save';
      }
      setStatusLogFormMessage('Failed to save status log: ' + err.message);
    });
}

function deleteStatusLogEntry(id) {
  if (!isAdminLoggedIn()) return openLoginModal();
  const app = findApplication(viewingRowIndex);
  if (!app) return;
  const entries = getStatusLogEntries(app);
  const numId = Number(id);
  const target = entries.find(function (entry) {
    return Number(entry.id) === numId;
  });
  if (!target) return;
  if (!confirm('Delete status "' + (target.title || 'this') + '"? This status log will be removed.')) return;

  const optimistic = entries.filter(function (entry) {
    return Number(entry.id) !== numId;
  });

  apiPost('deleteStatusLog', { rowIndex: app.rowIndex, id: numId })
    .then(function (result) {
      syncStatusLogsAfterMutation(app, result, optimistic);
    })
    .catch(function (err) {
      alert('Failed to delete status log: ' + err.message);
    });
}

let editingPendingRowIndex = null;

function openPendingModal(rowIndex) {
  if (!isAdminLoggedIn()) return openLoginModal();
  const form = document.getElementById('pendingForm');
  form.reset();

  if (rowIndex) {
    const job = pendingJobsCache.find(function (j) {
      return j.rowIndex === rowIndex;
    });
    editingPendingRowIndex = rowIndex;
    document.querySelector('#pendingModalOverlay h2').textContent = 'Edit Pending Job';
    document.getElementById('pendingSubmitBtn').textContent = 'Save Changes';
    if (job) {
      form.company.value = job.company || '';
      form.deadline.value = displayDateToInputValue(job.deadline);
      form.link.value = job.link || '';
    }
  } else {
    editingPendingRowIndex = null;
    document.querySelector('#pendingModalOverlay h2').textContent = 'Add Pending Job';
    document.getElementById('pendingSubmitBtn').textContent = 'Add Job';
  }

  document.getElementById('pendingModalOverlay').classList.add('open');
}

function closePendingModal() {
  document.getElementById('pendingModalOverlay').classList.remove('open');
  editingPendingRowIndex = null;
}

document.getElementById('pendingModalOverlay').addEventListener('click', function (e) {
  if (e.target.id === 'pendingModalOverlay') closePendingModal();
});

function handlePendingSubmit(e) {
  e.preventDefault();
  const form = document.getElementById('pendingForm');
  const submitBtn = document.getElementById('pendingSubmitBtn');
  const statusEl = document.getElementById('pendingModalStatus');
  const isEdit = !!editingPendingRowIndex;

  const formObject = {};
  new FormData(form).forEach(function (value, key) {
    formObject[key] = value;
  });

  submitBtn.disabled = true;
  submitBtn.textContent = isEdit ? 'Saving…' : 'Adding…';
  statusEl.className = 'modal-status';
  statusEl.style.display = 'none';

  const request = isEdit
    ? apiPost('updatePendingJob', { rowIndex: editingPendingRowIndex, data: formObject })
    : apiPost('addPendingJob', { data: formObject });

  request
    .then(function (result) {
      statusEl.textContent = result.message || 'Saved!';
      statusEl.className = 'modal-status success';
      submitBtn.disabled = false;
      submitBtn.textContent = isEdit ? 'Save Changes' : 'Add Job';
      dashboardLoaded = false;

      setTimeout(function () {
        closePendingModal();
        form.reset();
        statusEl.style.display = 'none';
        loadDashboard();
      }, 600);
    })
    .catch(function (err) {
      statusEl.textContent = 'Error: ' + err.message;
      statusEl.className = 'modal-status error';
      submitBtn.disabled = false;
      submitBtn.textContent = isEdit ? 'Save Changes' : 'Add Job';
    });
}

function deletePendingJobRow(rowIndex) {
  if (!isAdminLoggedIn()) return openLoginModal();
  const job = pendingJobsCache.find(function (j) {
    return j.rowIndex === rowIndex;
  });
  const label = job ? job.company || 'this entry' : 'this entry';
  if (!confirm('Delete pending job "' + label + '"? This cannot be undone.')) return;

  apiPost('deletePendingJob', { rowIndex: rowIndex })
    .then(function () {
      dashboardLoaded = false;
      loadDashboard();
    })
    .catch(function (err) {
      alert('Could not delete: ' + err.message);
    });
}

/* ================================================================
   LINKS TAB (with manual selection of up to 5 Dashboard links)
================================================================ */
let linksCache = [];

function loadLinksTab() {
  apiGet('getLinks')
    .then(function (links) {
      linksLoaded = true;
      renderLinks(links);
      document.getElementById('linksLoader').style.display = 'none';
      document.getElementById('linksContent').style.display = 'block';
    })
    .catch(function (err) {
      document.getElementById('linksLoader').innerHTML =
        '<span style="color:var(--red)">Failed to load links: ' + escapeHtml(err.message) + '</span>';
    });
}

function renderLinks(links) {
  linksCache = links;
  const grid = document.getElementById('linkGrid');
  const selectedCount = links.filter(function (l) {
    return l.showOnDashboard;
  }).length;

  const summaryEl = document.getElementById('linksSelectedSummary');
  if (summaryEl) {
    summaryEl.textContent = selectedCount + '/' + MAX_DASHBOARD_LINKS + ' on Dashboard';
  }

  if (!links.length) {
    grid.innerHTML = '<div class="empty-state">No links saved yet.</div>';
    return;
  }

  grid.innerHTML = links
    .map(function (l) {
      const faviconUrl = 'https://www.google.com/s2/favicons?sz=64&domain_url=' + encodeURIComponent(l.url);
      const isPinned = !!l.showOnDashboard;
      return (
        '<div class="link-card' +
        (isPinned ? ' pinned' : '') +
        '">' +
        '<span class="link-actions admin-only">' +
        '<button class="job-action-btn pin' +
        (isPinned ? ' active' : '') +
        '" title="' +
        (isPinned ? 'Shown on Dashboard (click to remove)' : 'Show on Dashboard') +
        '" onclick="toggleLinkDashboardPin(' +
        l.rowIndex +
        ')">' +
        (isPinned ? '★' : '☆') +
        '</button>' +
        '<button class="job-action-btn" title="Edit" onclick="openLinkModal(' +
        l.rowIndex +
        ')">✎</button>' +
        '<button class="job-action-btn delete" title="Delete" onclick="deleteLinkRow(' +
        l.rowIndex +
        ')">✕</button>' +
        '</span>' +
        '<a class="link-card-body" href="' +
        escapeAttr(l.url) +
        '" target="_blank" rel="noopener">' +
        '<div class="link-card-top">' +
        '<span class="link-favicon">🔗<img src="' +
        faviconUrl +
        '" alt="" loading="lazy" onerror="this.remove()" /></span>' +
        '<span class="link-info">' +
        '<span class="link-title">' +
        escapeHtml(l.title || 'Untitled') +
        '</span>' +
        '<span class="link-domain">' +
        escapeHtml(domainFromUrl(l.url)) +
        '</span>' +
        '</span>' +
        '</div>' +
        (l.note ? '<div class="link-note">' + escapeHtml(l.note) + '</div>' : '') +
        '</a>' +
        '</div>'
      );
    })
    .join('');
}

function toggleLinkDashboardPin(rowIndex) {
  if (!isAdminLoggedIn()) return openLoginModal();
  const target = linksCache.find(function (l) {
    return l.rowIndex === rowIndex;
  });
  if (!target) return;

  const currentSelected = linksCache.filter(function (l) {
    return l.showOnDashboard;
  }).length;

  if (!target.showOnDashboard && currentSelected >= MAX_DASHBOARD_LINKS) {
    alert(
      'You can only select up to ' +
        MAX_DASHBOARD_LINKS +
        ' links for the Dashboard. Unstar an existing link first.'
    );
    return;
  }

  const label = target.title || 'this link';
  const confirmMsg = target.showOnDashboard
    ? 'Remove "' + label + '" from the Dashboard?'
    : 'Show "' + label + '" on the Dashboard?';
  if (!confirm(confirmMsg)) return;

  apiPost('toggleLinkDashboard', { rowIndex: rowIndex })
    .then(function () {
      dashboardLoaded = false;
      linksLoaded = false;
      loadLinksTab();
    })
    .catch(function (err) {
      alert(err.message);
    });
}

function domainFromUrl(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch (e) {
    return url || '';
  }
}

/* ---------------- Add / Edit Link modal ---------------- */
let editingLinkRowIndex = null;

function openLinkModal(rowIndex) {
  if (!isAdminLoggedIn()) return openLoginModal();
  const form = document.getElementById('linkForm');
  form.reset();

  const checkbox = document.getElementById('linkShowOnDashboard');
  const hint = document.getElementById('linkDashboardLimitHint');

  if (rowIndex) {
    const link = linksCache.find(function (l) {
      return l.rowIndex === rowIndex;
    });
    editingLinkRowIndex = rowIndex;
    document.getElementById('linkModalTitle').textContent = 'Edit Link';
    document.getElementById('linkSubmitBtn').textContent = 'Save Changes';

    const otherSelectedCount = linksCache.filter(function (l) {
      return l.showOnDashboard && l.rowIndex !== rowIndex;
    }).length;

    if (link) {
      form.title.value = link.title || '';
      form.url.value = link.url || '';
      form.note.value = link.note || '';
      checkbox.checked = !!link.showOnDashboard;
    }

    const full = !checkbox.checked && otherSelectedCount >= MAX_DASHBOARD_LINKS;
    checkbox.disabled = full;
    hint.textContent = full ? '(5/5 slots full)' : '(max 5)';
  } else {
    editingLinkRowIndex = null;
    document.getElementById('linkModalTitle').textContent = 'Add Link';
    document.getElementById('linkSubmitBtn').textContent = 'Save Link';

    const selectedCount = linksCache.filter(function (l) {
      return l.showOnDashboard;
    }).length;
    const full = selectedCount >= MAX_DASHBOARD_LINKS;
    checkbox.checked = false;
    checkbox.disabled = full;
    hint.textContent = full ? '(5/5 slots full)' : '(max 5)';
  }

  document.getElementById('linkModalOverlay').classList.add('open');
}

function closeLinkModal() {
  document.getElementById('linkModalOverlay').classList.remove('open');
  editingLinkRowIndex = null;
}

document.getElementById('linkModalOverlay').addEventListener('click', function (e) {
  if (e.target.id === 'linkModalOverlay') closeLinkModal();
});

function handleLinkSubmit(e) {
  e.preventDefault();
  const form = document.getElementById('linkForm');
  const submitBtn = document.getElementById('linkSubmitBtn');
  const statusEl = document.getElementById('linkModalStatus');
  const isEdit = !!editingLinkRowIndex;

  const formObject = {
    title: form.title.value,
    url: form.url.value,
    note: form.note.value,
    showOnDashboard: document.getElementById('linkShowOnDashboard').checked,
  };

  submitBtn.disabled = true;
  submitBtn.textContent = isEdit ? 'Saving…' : 'Adding…';
  statusEl.className = 'modal-status';
  statusEl.style.display = 'none';

  const request = isEdit
    ? apiPost('updateLink', { rowIndex: editingLinkRowIndex, data: formObject })
    : apiPost('addLink', { data: formObject });

  request
    .then(function (result) {
      statusEl.textContent = result.message || 'Saved!';
      statusEl.className = 'modal-status success';
      submitBtn.disabled = false;
      submitBtn.textContent = isEdit ? 'Save Changes' : 'Save Link';
      linksLoaded = false;
      dashboardLoaded = false;

      setTimeout(function () {
        closeLinkModal();
        form.reset();
        statusEl.style.display = 'none';
        if (document.getElementById('links').classList.contains('active')) loadLinksTab();
        if (document.getElementById('dashboard').classList.contains('active')) loadDashboard();
      }, 600);
    })
    .catch(function (err) {
      statusEl.textContent = 'Error: ' + err.message;
      statusEl.className = 'modal-status error';
      submitBtn.disabled = false;
      submitBtn.textContent = isEdit ? 'Save Changes' : 'Save Link';
    });
}

function deleteLinkRow(rowIndex) {
  if (!isAdminLoggedIn()) return openLoginModal();
  const link = linksCache.find(function (l) {
    return l.rowIndex === rowIndex;
  });
  const label = link ? link.title || 'this link' : 'this link';
  if (!confirm('Delete link "' + label + '"? This cannot be undone.')) return;

  apiPost('deleteLink', { rowIndex: rowIndex })
    .then(function () {
      linksLoaded = false;
      dashboardLoaded = false;
      loadLinksTab();
    })
    .catch(function (err) {
      alert('Could not delete: ' + err.message);
    });
}

/* ================================================================
   HELPERS
================================================================ */
function statusBadge(status) {
  const cls = status === 'Applied' ? 'badge-applied' : 'badge-rejected';
  return '<span class="badge ' + cls + '">' + escapeHtml(status) + '</span>';
}

function conditionBadge(condition) {
  if (condition === 'Completed') {
    return '<span class="badge badge-condition-completed">Completed</span>';
  }
  if (condition === 'In Progress') {
    return '<span class="badge badge-condition-progress">In Progress</span>';
  }
  return '<span class="badge badge-condition-ghosting">Ghosting</span>';
}

function progressBadge(progress) {
  const classMap = {
    'Document Review': 'badge-progress-document',
    Test: 'badge-progress-test',
    Interview: 'badge-progress-interview',
  };
  const cls = classMap[progress] || 'badge-progress-document';
  return '<span class="badge ' + cls + '">' + escapeHtml(progress) + '</span>';
}

function linkIcon(url) {
  if (!url) return '<span style="color:var(--muted)">—</span>';
  return '<a class="link-icon" href="' + escapeAttr(url) + '" target="_blank" rel="noopener">Open ↗</a>';
}

function parseInputDateLocal(isoStr) {
  if (!isoStr || typeof isoStr !== 'string') return null;
  const parts = isoStr.split('-');
  if (parts.length !== 3) return null;
  return new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
}

function parseDisplayDate(str) {
  if (!str || typeof str !== 'string') return null;
  const parts = str.split('/');
  if (parts.length !== 3) return null;

  const day = parseInt(parts[0], 10);
  const year = parseInt(parts[2], 10);
  if (isNaN(day) || isNaN(year)) return null;

  let month;
  if (/^\d+$/.test(parts[1])) {
    month = parseInt(parts[1], 10) - 1;
  } else {
    month = MONTH_NAMES.findIndex(function (m) {
      return m.toLowerCase() === parts[1].toLowerCase();
    });
    if (month === -1) return null;
  }
  return new Date(year, month, day);
}

function displayDateToInputValue(str) {
  const d = parseDisplayDate(str);
  if (!d) return '';
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return d.getFullYear() + '-' + mm + '-' + dd;
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttr(str) {
  return escapeHtml(str).replace(/"/g, '&quot;');
}

function formatNoteAsList(note) {
  if (!note) return '—';
  let safeNote = escapeHtml(note);

  let items = safeNote.split(/\n| - /).filter(function (item) {
    return item.trim() !== '';
  });

  if (items.length > 1 || safeNote.trim().startsWith('-')) {
    return (
      '<ul style="margin: 0; padding-left: 14px; list-style-type: disc;">' +
      items
        .map(function (item) {
          let cleanItem = item.trim().replace(/^- /, '');
          return '<li style="margin-bottom: 4px;">' + cleanItem + '</li>';
        })
        .join('') +
      '</ul>'
    );
  }

  return safeNote;
}

let editingOriginalProgress = '';

function handleAppStatusOrProgressChange() {
  const statusVal = document.getElementById('statusSelect').value;
  const progressVal = document.getElementById('progressStageSelect').value;
  const conditionSelect = document.getElementById('conditionSelect');

  if (statusVal === 'Rejected') {
    conditionSelect.value = 'Completed';
    return;
  }

  if (conditionSelect.value === 'Completed') {
    conditionSelect.value = 'In Progress';
  }

  if (editingRowIndex && progressVal !== editingOriginalProgress) {
    conditionSelect.value = 'In Progress';
  }
}

/* ================================================================
   INIT
================================================================ */
document.addEventListener('DOMContentLoaded', function () {
  applyAuthStateUI();
  loadDashboard();
});