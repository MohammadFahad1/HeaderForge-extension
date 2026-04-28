// popup.js — HeaderForge

// ── State ─────────────────────────────────────────────────────────────────────
let state = { sites: {}, activeProfiles: {} };
let currentTab = 'sites';
let editingHostname = null;          // hostname being edited in modal
let editingState = null;             // deep copy of siteData being edited

// ── Init ──────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  await loadData();
  await detectCurrentSite();
  renderSiteList();
  bindStaticEvents();
});

async function loadData() {
  return new Promise(resolve => {
    chrome.runtime.sendMessage({ type: 'GET_DATA' }, res => {
      state.sites = res.sites || {};
      state.activeProfiles = res.activeProfiles || {};
      resolve();
    });
  });
}

async function detectCurrentSite() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.url) {
      const u = new URL(tab.url);
      document.getElementById('currentSiteBadge').textContent = u.hostname || tab.url;
    }
  } catch (_) {}
}

// ── Bind static events ─────────────────────────────────────────────────────────
function bindStaticEvents() {
  // Tabs
  document.querySelectorAll('.tab').forEach(t => {
    t.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(x => x.classList.remove('active'));
      t.classList.add('active');
      currentTab = t.dataset.tab;
      document.getElementById('tab-sites').style.display = currentTab === 'sites' ? 'flex' : 'none';
      document.getElementById('tab-about').style.display = currentTab === 'about' ? 'flex' : 'none';
      document.getElementById('addSiteBar').style.display = currentTab === 'sites' ? 'flex' : 'none';
    });
  });

  // Add site
  document.getElementById('addSiteBtn').addEventListener('click', handleAddSite);
  document.getElementById('newSiteInput').addEventListener('keydown', e => {
    if (e.key === 'Enter') handleAddSite();
  });

  // Modal close / cancel
  document.getElementById('closeModal').addEventListener('click', closeModal);
  document.getElementById('cancelModal').addEventListener('click', closeModal);
  document.getElementById('editModal').addEventListener('click', e => {
    if (e.target === document.getElementById('editModal')) closeModal();
  });

  // Modal save
  document.getElementById('saveModal').addEventListener('click', handleModalSave);
}

// ── Add site ───────────────────────────────────────────────────────────────────
async function handleAddSite() {
  const input = document.getElementById('newSiteInput');
  let hostname = input.value.trim().toLowerCase();
  if (!hostname) return;
  // Strip protocol if pasted
  hostname = hostname.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!hostname) return;

  if (state.sites[hostname]) {
    input.style.borderColor = 'var(--danger)';
    setTimeout(() => input.style.borderColor = '', 1000);
    return;
  }

  state.sites[hostname] = { enabled: true, profiles: [] };
  await msg({ type: 'SAVE_SITE', hostname, siteData: state.sites[hostname] });
  input.value = '';
  renderSiteList();

  // Auto-open edit modal so user can add profiles immediately
  openEditModal(hostname);
}

// ── Render site list ───────────────────────────────────────────────────────────
function renderSiteList() {
  const container = document.getElementById('siteList');
  const hostnames = Object.keys(state.sites);

  if (!hostnames.length) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="icon">🔧</div>
        <p>No sites configured yet.<br>Add a domain or IP to get started.</p>
      </div>`;
    return;
  }

  container.innerHTML = '';
  hostnames.forEach(h => {
    container.appendChild(buildSiteCard(h, state.sites[h]));
  });
}

function buildSiteCard(hostname, siteData) {
  const card = document.createElement('div');
  card.className = `site-card ${siteData.enabled ? '' : 'disabled'}`;
  card.dataset.hostname = hostname;

  const activeProfName = state.activeProfiles[hostname];
  const profiles = siteData.profiles || [];

  card.innerHTML = `
    <div class="site-header">
      <div class="site-toggle ${siteData.enabled ? 'on' : ''}" data-hostname="${hostname}"></div>
      <div class="status-dot ${siteData.enabled && activeProfName ? '' : 'off'}"></div>
      <div class="site-hostname">${hostname}</div>
      ${activeProfName ? `<div class="active-chip">${activeProfName}</div>` : ''}
      <div class="site-actions">
        <button class="icon-btn edit-btn" title="Edit profiles" data-hostname="${hostname}">✏️</button>
        <button class="icon-btn danger del-btn" title="Delete site" data-hostname="${hostname}">🗑</button>
      </div>
      <div class="site-expand">▾</div>
    </div>
    <div class="profiles-wrap">
      ${profiles.length ? profiles.map(p => buildProfileRow(hostname, p, activeProfName)).join('') : `
        <div style="padding:12px;color:var(--muted);font-size:11px;text-align:center">
          No profiles yet — click ✏️ to add
        </div>
      `}
      <div class="add-profile-row">
        <button class="ghost-btn add-prof-btn" data-hostname="${hostname}">+ Add Profile</button>
      </div>
    </div>
  `;

  // Toggle expand
  card.querySelector('.site-header').addEventListener('click', e => {
    if (e.target.closest('.site-toggle') || e.target.closest('.site-actions')) return;
    card.classList.toggle('open');
  });

  // Enable/disable toggle
  card.querySelector('.site-toggle').addEventListener('click', async e => {
    e.stopPropagation();
    const enabled = !siteData.enabled;
    siteData.enabled = enabled;
    await msg({ type: 'SAVE_SITE', hostname, siteData });
    renderSiteList();
  });

  // Edit button
  card.querySelector('.edit-btn').addEventListener('click', e => {
    e.stopPropagation();
    openEditModal(hostname);
  });

  // Delete
  card.querySelector('.del-btn').addEventListener('click', async e => {
    e.stopPropagation();
    if (!confirm(`Delete all profiles for ${hostname}?`)) return;
    await msg({ type: 'DELETE_SITE', hostname });
    delete state.sites[hostname];
    delete state.activeProfiles[hostname];
    renderSiteList();
  });

  // Quick add profile
  card.querySelector('.add-prof-btn').addEventListener('click', e => {
    e.stopPropagation();
    openEditModal(hostname, true);
  });

  // Profile radio select (only if expanded)
  card.querySelectorAll('.profile-radio').forEach(radio => {
    radio.addEventListener('click', async () => {
      const pName = radio.dataset.profile;
      const isActive = state.activeProfiles[hostname] === pName;
      const newActive = isActive ? null : pName;
      state.activeProfiles[hostname] = newActive;
      await msg({ type: 'SET_ACTIVE_PROFILE', hostname, profileName: newActive });
      renderSiteList();
      // Keep card open
      setTimeout(() => {
        const c = document.querySelector(`.site-card[data-hostname="${hostname}"]`);
        if (c) c.classList.add('open');
      }, 10);
    });
  });

  return card;
}

function buildProfileRow(hostname, profile, activeProfName) {
  const isActive = activeProfName === profile.name;
  const count = (profile.headers || []).filter(h => h.name).length;
  return `
    <div class="profile-row">
      <div class="profile-radio ${isActive ? 'active' : ''}" data-profile="${profile.name}" title="${isActive ? 'Deactivate' : 'Activate'}"></div>
      <div class="profile-name">${profile.name}</div>
      <div class="profile-headers-count">${count} header${count !== 1 ? 's' : ''}</div>
    </div>
  `;
}

// ── Edit Modal ─────────────────────────────────────────────────────────────────
function openEditModal(hostname, autoAddProfile = false) {
  editingHostname = hostname;
  // Deep clone
  editingState = JSON.parse(JSON.stringify(state.sites[hostname] || { enabled: true, profiles: [] }));

  document.getElementById('modalTitle').textContent = hostname;
  document.getElementById('modalSubtitle').textContent = 'Manage header profiles';
  renderModalBody();

  const overlay = document.getElementById('editModal');
  overlay.classList.add('visible');

  if (autoAddProfile) {
    addProfileToEditingState();
    renderModalBody();
  }
}

function closeModal() {
  document.getElementById('editModal').classList.remove('visible');
  editingHostname = null;
  editingState = null;
}

function renderModalBody() {
  const body = document.getElementById('modalBody');
  body.innerHTML = '';

  (editingState.profiles || []).forEach((profile, pi) => {
    const section = document.createElement('div');
    section.style.cssText = 'background:var(--surface);border:1px solid var(--border);border-radius:9px;overflow:hidden';

    section.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid var(--border)">
        <input class="field-input prof-name-input" style="flex:1;font-size:12px;font-weight:700" placeholder="Profile name (e.g. Admin)" value="${escHtml(profile.name)}" data-pi="${pi}" />
        <button class="icon-btn danger del-prof-btn" data-pi="${pi}" title="Delete profile">🗑</button>
      </div>
      <div style="padding:10px 12px;display:flex;flex-direction:column;gap:6px">
        <div class="field-label">Request Headers</div>
        <div class="headers-list" data-pi="${pi}">
          ${(profile.headers || []).map((h, hi) => buildHeaderRowHTML(pi, hi, h)).join('')}
        </div>
        <button class="add-header-btn add-hdr-btn" data-pi="${pi}">
          <span>＋</span> Add Header
        </button>
      </div>
    `;

    // Profile name change
    section.querySelector('.prof-name-input').addEventListener('input', e => {
      editingState.profiles[pi].name = e.target.value;
    });

    // Delete profile
    section.querySelector('.del-prof-btn').addEventListener('click', () => {
      editingState.profiles.splice(pi, 1);
      renderModalBody();
    });

    // Add header
    section.querySelector('.add-hdr-btn').addEventListener('click', () => {
      if (!editingState.profiles[pi].headers) editingState.profiles[pi].headers = [];
      editingState.profiles[pi].headers.push({ name: '', value: '' });
      renderModalBody();
    });

    // Header inputs + remove
    section.querySelectorAll('.hdr-name').forEach(inp => {
      inp.addEventListener('input', e => {
        const hi = +e.target.dataset.hi;
        editingState.profiles[pi].headers[hi].name = e.target.value;
      });
    });
    section.querySelectorAll('.hdr-value').forEach(inp => {
      inp.addEventListener('input', e => {
        const hi = +e.target.dataset.hi;
        editingState.profiles[pi].headers[hi].value = e.target.value;
      });
    });
    section.querySelectorAll('.del-hdr-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const hi = +btn.dataset.hi;
        editingState.profiles[pi].headers.splice(hi, 1);
        renderModalBody();
      });
    });

    body.appendChild(section);
  });

  // Add new profile button
  const addBtn = document.createElement('button');
  addBtn.className = 'add-header-btn';
  addBtn.innerHTML = '<span>＋</span> Add New Profile';
  addBtn.style.cssText = 'border-color:var(--accent);color:var(--accent)';
  addBtn.addEventListener('click', () => {
    addProfileToEditingState();
    renderModalBody();
  });
  body.appendChild(addBtn);
}

function buildHeaderRowHTML(pi, hi, h) {
  return `
    <div class="header-row">
      <input class="hdr-name" placeholder="Header-Name" value="${escHtml(h.name)}" data-hi="${hi}" />
      <input class="hdr-value" placeholder="Value" value="${escHtml(h.value)}" data-hi="${hi}" style="flex:2" />
      <button class="remove-btn del-hdr-btn" data-hi="${hi}" title="Remove">✕</button>
    </div>
  `;
}

function addProfileToEditingState() {
  if (!editingState.profiles) editingState.profiles = [];
  editingState.profiles.push({ name: '', headers: [{ name: 'Authorization', value: 'Bearer ' }] });
}

async function handleModalSave() {
  if (!editingHostname) return;
  // Validate profile names
  for (const p of editingState.profiles) {
    if (!p.name.trim()) {
      alert('All profiles must have a name.');
      return;
    }
  }
  // Dedupe names
  const names = editingState.profiles.map(p => p.name.trim());
  if (new Set(names).size !== names.length) {
    alert('Profile names must be unique within a site.');
    return;
  }

  state.sites[editingHostname] = editingState;
  await msg({ type: 'SAVE_SITE', hostname: editingHostname, siteData: editingState });
  closeModal();
  renderSiteList();
}

// ── Helpers ────────────────────────────────────────────────────────────────────
function msg(payload) {
  return new Promise(resolve => chrome.runtime.sendMessage(payload, resolve));
}

function escHtml(str = '') {
  return str.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
