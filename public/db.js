const DB_NAME = 'MantenimentPWA';
const DB_VERSION = 1;
const STORE_COMUNICATS = 'comunicats';
const STORE_OUTBOX = 'outbox';

function obrirBD() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_COMUNICATS)) {
        db.createObjectStore(STORE_COMUNICATS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_OUTBOX)) {
        db.createObjectStore(STORE_OUTBOX, { keyPath: 'comunicatId' });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function obtenirTots(storeName) {
  const db = await obrirBD();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function obtenirPerId(storeName, id) {
  const db = await obrirBD();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(id);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function desarRegistre(storeName, registre) {
  const db = await obrirBD();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(registre);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function eliminarRegistre(storeName, id) {
  const db = await obrirBD();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function encuarOperacio(method, url, payload) {
  const pendent = await obtenirPerId(STORE_OUTBOX, payload.id);

  if (pendent && pendent.method === 'POST') {
    await desarRegistre(STORE_OUTBOX, {
      ...pendent,
      payload
    });
  } else {
    await desarRegistre(STORE_OUTBOX, {
      comunicatId: payload.id,
      method,
      url,
      payload,
      creatA: Date.now()
    });
  }
}

async function sincronitzarCua() {
  const pendents = (await obtenirTots(STORE_OUTBOX)).sort((a, b) => a.creatA - b.creatA);
  let sincronitzats = 0;
  let conflictes = 0;

  for (const op of pendents) {
    let resposta;
    try {
      resposta = await fetch(op.url, {
        method: op.method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(op.payload),
        signal: AbortSignal.timeout(4000)
      });
    } catch (err) {
      throw new Error('Sense connexió durant la sincronització');
    }

    if (resposta.ok) {
      const data = await resposta.json();
      await desarRegistre(STORE_COMUNICATS, {
        ...data.comunicat,
        syncStatus: 'synced'
      });
      await eliminarRegistre(STORE_OUTBOX, op.comunicatId);
      sincronitzats++;
    } else if (resposta.status === 409) {
      const data = await resposta.json();
      const local = await obtenirPerId(STORE_COMUNICATS, op.comunicatId);
      await desarRegistre(STORE_COMUNICATS, {
        ...local,
        syncStatus: 'conflict',
        conflicteServidor: data.servidor
      });
      await eliminarRegistre(STORE_OUTBOX, op.comunicatId);
      conflictes++;
    } else if (resposta.status >= 500) {
      throw new Error(`Error del servidor (${resposta.status})`);
    } else {
      await eliminarRegistre(STORE_OUTBOX, op.comunicatId);
    }
  }

  return { sincronitzats, conflictes };
}

self.DB = {
  STORE_COMUNICATS,
  STORE_OUTBOX,
  obtenirTots,
  obtenirPerId,
  desarRegistre,
  eliminarRegistre,
  encuarOperacio,
  sincronitzarCua
};