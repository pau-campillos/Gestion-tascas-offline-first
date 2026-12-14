const form = document.getElementById('comunicat-form');
const formTitle = document.getElementById('form-title');
const editIdInput = document.getElementById('edit-id');
const editVersioInput = document.getElementById('edit-versio');
const titolInput = document.getElementById('titol');
const ubicacioInput = document.getElementById('ubicacio');
const descripcioInput = document.getElementById('descripcio');
const estatInput = document.getElementById('estat');
const btnCancel = document.getElementById('btn-cancel');
const btnSync = document.getElementById('btn-sync');
const statusBadge = document.getElementById('status-badge');
const syncInfo = document.getElementById('sync-info');
const llistaEl = document.getElementById('llista-comunicats');

let swRegistration = null;
let sincronitzant = false;

// --- Inicialització ---
window.addEventListener('DOMContentLoaded', async () => {
  actualitzarEstatConnexio(navigator.onLine);
  await registrarServiceWorker();
  await renderitzarComunicats();
  await actualitzarDesDelServidor();
});

async function registrarServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    swRegistration = await navigator.serviceWorker.register('/sw.js');

    navigator.serviceWorker.addEventListener('message', async (event) => {
      if (event.data?.type === 'SYNC_COMPLETE') {
        actualitzarEstatConnexio(true);
        await renderitzarComunicats();
      }
    });
  } catch (err) {
    console.error('Error registrant el Service Worker:', err);
  }
}

// --- Gestió d'estat de xarxa ---
function actualitzarEstatConnexio(enLinia) {
  if (enLinia) {
    statusBadge.textContent = 'En línia';
    statusBadge.className = 'badge online';
  } else {
    statusBadge.textContent = 'Fora de línia';
    statusBadge.className = 'badge offline';
  }
}

window.addEventListener('online', async () => {
  actualitzarEstatConnexio(true);
  if (!('SyncManager' in window)) {
    await sincronitzarManualment();
  }
});

window.addEventListener('offline', () => {
  actualitzarEstatConnexio(false);
});

btnSync.addEventListener('click', sincronitzarManualment);

async function programarSincronitzacio() {
  if (swRegistration && 'sync' in swRegistration) {
    try {
      await swRegistration.sync.register('sync-comunicats');
      return;
    } catch (err) {
      console.warn('No s’ha pogut registrar Background Sync, usant fallback:', err);
    }
  }
  if (navigator.onLine) {
    await sincronitzarManualment();
  }
}

// --- Intent únic de sincronització manual ---
async function sincronitzarManualment() {
  if (sincronitzant) return;

  const pendents = await DB.obtenirTots(DB.STORE_OUTBOX);

  // Si el navegador ja sap que no hi ha xarxa, no fem cap petició i avisem
  if (!navigator.onLine) {
    actualitzarEstatConnexio(false);
    await renderitzarComunicats(
      `${pendents.length} operacions pendents — Sense connexió (no s'ha pogut sincronitzar)`
    );
    return;
  }

  sincronitzant = true;
  btnSync.disabled = true;
  btnSync.textContent = 'Sincronitzant...';

  try {
    await DB.sincronitzarCua();
    await actualitzarDesDelServidor();
    actualitzarEstatConnexio(true);
    await renderitzarComunicats();
  } catch (err) {
    // Si el Wi-Fi s'ha tallat però navigator.onLine encara marcava true, corregim l'indicador
    actualitzarEstatConnexio(false);
    const restants = await DB.obtenirTots(DB.STORE_OUTBOX);
    await renderitzarComunicats(
      `${restants.length} operacions pendents — Error de xarxa, revisa la connexió`
    );
  } finally {
    sincronitzant = false;
    btnSync.disabled = false;
    btnSync.textContent = 'Sincronitzar';
  }
}

// --- Lectura i fusió segura amb el servidor ---
async function actualitzarDesDelServidor() {
  if (!navigator.onLine) return;
  try {
    const res = await fetch('/api/comunicats', {
      signal: AbortSignal.timeout(4000)
    });
    if (!res.ok) return;
    const dadesServidor = await res.json();

    for (const item of dadesServidor) {
      const local = await DB.obtenirPerId(DB.STORE_COMUNICATS, item.id);
      if (local && (local.syncStatus === 'pending' || local.syncStatus === 'conflict')) {
        continue;
      }
      await DB.desarRegistre(DB.STORE_COMUNICATS, {
        ...item,
        syncStatus: 'synced'
      });
    }
    await renderitzarComunicats();
  } catch (err) {
    actualitzarEstatConnexio(false);
  }
}

// --- Creació i edició (Offline-first) ---
form.addEventListener('submit', async (event) => {
  event.preventDefault();

  const esEdicio = Boolean(editIdInput.value);
  const id = esEdicio ? editIdInput.value : crypto.randomUUID();
  const versio = esEdicio ? Number(editVersioInput.value) : 1;

  const comunicat = {
    id,
    titol: titolInput.value.trim(),
    ubicacio: ubicacioInput.value.trim(),
    descripcio: descripcioInput.value.trim(),
    estat: estatInput.value,
    versio,
    actualitzatA: new Date().toISOString(),
    syncStatus: 'pending'
  };

  await DB.desarRegistre(DB.STORE_COMUNICATS, comunicat);

  const method = esEdicio ? 'PUT' : 'POST';
  const url = esEdicio ? `/api/comunicats/${id}` : '/api/comunicats';
  await DB.encuarOperacio(method, url, comunicat);

  netejarFormulari();
  await renderitzarComunicats();
  await programarSincronitzacio();
});

btnCancel.addEventListener('click', netejarFormulari);

function netejarFormulari() {
  form.reset();
  editIdInput.value = '';
  editVersioInput.value = '';
  formTitle.textContent = 'Nou comunicat';
  btnCancel.classList.add('hidden');
}

function carregarPerEditar(comunicat) {
  editIdInput.value = comunicat.id;
  editVersioInput.value = comunicat.versio;
  titolInput.value = comunicat.titol;
  ubicacioInput.value = comunicat.ubicacio;
  descripcioInput.value = comunicat.descripcio;
  estatInput.value = comunicat.estat;
  formTitle.textContent = `Editant comunicat (v${comunicat.versio})`;
  btnCancel.classList.remove('hidden');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// --- Resolució de conflictes (HTTP 409) ---
async function acceptarVersioServidor(id) {
  const local = await DB.obtenirPerId(DB.STORE_COMUNICATS, id);
  if (!local?.conflicteServidor) return;

  await DB.desarRegistre(DB.STORE_COMUNICATS, {
    ...local.conflicteServidor,
    syncStatus: 'synced'
  });
  await renderitzarComunicats();
}

async function forcarCanvisLocals(id) {
  const local = await DB.obtenirPerId(DB.STORE_COMUNICATS, id);
  if (!local?.conflicteServidor) return;

  const actualitzat = {
    id: local.id,
    titol: local.titol,
    ubicacio: local.ubicacio,
    descripcio: local.descripcio,
    estat: local.estat,
    versio: local.conflicteServidor.versio,
    actualitzatA: new Date().toISOString(),
    syncStatus: 'pending'
  };

  await DB.desarRegistre(DB.STORE_COMUNICATS, actualitzat);
  await DB.encuarOperacio('PUT', `/api/comunicats/${id}`, actualitzat);
  await renderitzarComunicats();
  await programarSincronitzacio();
}

// --- Renderitzat de la interfície ---
async function renderitzarComunicats(missatgeEstatPersonalitzat) {
  const comunicats = (await DB.obtenirTots(DB.STORE_COMUNICATS)).sort(
    (a, b) => new Date(b.actualitzatA) - new Date(a.actualitzatA)
  );
  const pendents = await DB.obtenirTots(DB.STORE_OUTBOX);

  syncInfo.textContent =
    missatgeEstatPersonalitzat || `${pendents.length} operacions pendents de sincronitzar`;
  llistaEl.innerHTML = '';

  if (comunicats.length === 0) {
    llistaEl.innerHTML = '<p class="card">No hi ha comunicats registrats.</p>';
    return;
  }

  for (const c of comunicats) {
    const card = document.createElement('article');
    card.className = 'card';

    const etiquetaSync =
      c.syncStatus === 'synced'
        ? '<span class="badge synced">Sincronitzat</span>'
        : c.syncStatus === 'conflict'
        ? '<span class="badge conflict">Conflicte (409)</span>'
        : '<span class="badge pending">Pendent de sincronitzar</span>';

    card.innerHTML = `
      <div class="item-header">
        <strong>${escaparHTML(c.titol)}</strong>
        ${etiquetaSync}
      </div>
      <div class="item-meta">
        Ubicació: ${escaparHTML(c.ubicacio)} · Estat: <strong>${c.estat}</strong> · Versió: v${c.versio}
      </div>
      <p>${escaparHTML(c.descripcio || 'Sense descripció')}</p>
    `;

    const actions = document.createElement('div');
    actions.className = 'item-actions';

    if (c.syncStatus === 'conflict' && c.conflicteServidor) {
      const box = document.createElement('div');
      box.className = 'conflict-box';
      const srv = c.conflicteServidor;
      box.innerHTML = `
        <strong>Conflicte detectat!</strong><br>
        <strong>La teva versió (v${c.versio}):</strong> <em>«${escaparHTML(c.titol)}»</em> — ${escaparHTML(c.ubicacio)} · Estat: <strong>${c.estat}</strong> (${escaparHTML(c.descripcio || 'Sense descripció')})<br>
        <strong>Servidor (v${srv.versio}):</strong> <em>«${escaparHTML(srv.titol)}»</em> — ${escaparHTML(srv.ubicacio)} · Estat: <strong>${srv.estat}</strong> (${escaparHTML(srv.descripcio || 'Sense descripció')})
      `;

      const btnServidor = document.createElement('button');
      btnServidor.className = 'btn-secondary';
      btnServidor.textContent = 'Acceptar versió del servidor';
      btnServidor.onclick = () => acceptarVersioServidor(c.id);

      const btnForcar = document.createElement('button');
      btnForcar.className = 'btn-danger';
      btnForcar.textContent = 'Sobreescriure amb els meus canvis';
      btnForcar.onclick = () => forcarCanvisLocals(c.id);

      actions.append(btnServidor, btnForcar);
      card.append(box, actions);
    } else {
      const btnEditar = document.createElement('button');
      btnEditar.className = 'btn-secondary';
      btnEditar.textContent = 'Editar';
      btnEditar.onclick = () => carregarPerEditar(c);
      actions.append(btnEditar);
      card.append(actions);
    }

    llistaEl.append(card);
  }
}

function escaparHTML(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}