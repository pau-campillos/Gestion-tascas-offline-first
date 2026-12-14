const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = 3000;
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'comunicats.json');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Inicialitza el fitxer JSON amb dades d'exemple si no existeix
function assegurarFitxerDades() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    const inicials = [
      {
        id: '11111111-1111-4111-8111-111111111111',
        titol: 'Revisió quadre elèctric',
        ubicacio: 'Soterrani -2, Nau A',
        descripcio: 'Comprovar diferencial principal i estat dels fusibles.',
        estat: 'pendent',
        versio: 1,
        actualitzatA: new Date().toISOString()
      }
    ];
    fs.writeFileSync(DATA_FILE, JSON.stringify(inicials, null, 2));
  }
}

function llegirComunicats() {
  assegurarFitxerDades();
  return JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
}

function desarComunicats(llista) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(llista, null, 2));
}

// GET: Llistar tots els comunicats
app.get('/api/comunicats', (req, res) => {
  const comunicats = llegirComunicats().sort(
    (a, b) => new Date(b.actualitzatA) - new Date(a.actualitzatA)
  );
  res.json(comunicats);
});

// POST: Crear comunicat amb control d'idempotència (UUID generat pel client)
app.post('/api/comunicats', (req, res) => {
  const { id, titol, ubicacio, descripcio, estat } = req.body;

  if (!id || !titol || !ubicacio) {
    return res.status(400).json({ error: 'Falten camps obligatoris (id, titol, ubicacio)' });
  }

  const comunicats = llegirComunicats();
  const existent = comunicats.find((c) => c.id === id);

  // Idempotència: si l'UUID ja existeix per un reintent, retornem el registre sense duplicar
  if (existent) {
    console.log(`[API] Petició duplicada evitada (UUID: ${id})`);
    return res.status(200).json({ duplicat: true, comunicat: existent });
  }

  const nouComunicat = {
    id,
    titol: titol.trim(),
    ubicacio: ubicacio.trim(),
    descripcio: (descripcio || '').trim(),
    estat: estat || 'pendent',
    versio: 1,
    actualitzatA: new Date().toISOString()
  };

  comunicats.push(nouComunicat);
  desarComunicats(comunicats);
  console.log(`[API] Comunicat creat: "${nouComunicat.titol}" (${id})`);

  res.status(201).json({ duplicat: false, comunicat: nouComunicat });
});

// PUT: Actualitzar comunicat amb control de concurrència optimista (versio)
app.put('/api/comunicats/:id', (req, res) => {
  const { id } = req.params;
  const { titol, ubicacio, descripcio, estat, versio } = req.body;

  const comunicats = llegirComunicats();
  const index = comunicats.findIndex((c) => c.id === id);

  if (index === -1) {
    return res.status(404).json({ error: 'Comunicat no trobat' });
  }

  const existent = comunicats[index];

  // Control de conflictes: la versió que envia el client ha de coincidir amb la del servidor
  if (Number(versio) !== existent.versio) {
    console.log(`[API] Conflicte 409 detectat al comunicat ${id} (client v${versio} vs servidor v${existent.versio})`);
    return res.status(409).json({
      error: 'El comunicat ha estat modificat al servidor mentrestant.',
      servidor: existent
    });
  }

  const actualitzat = {
    ...existent,
    titol: titol !== undefined ? titol.trim() : existent.titol,
    ubicacio: ubicacio !== undefined ? ubicacio.trim() : existent.ubicacio,
    descripcio: descripcio !== undefined ? descripcio.trim() : existent.descripcio,
    estat: estat !== undefined ? estat : existent.estat,
    versio: existent.versio + 1,
    actualitzatA: new Date().toISOString()
  };

  comunicats[index] = actualitzat;
  desarComunicats(comunicats);
  console.log(`[API] Comunicat actualitzat: "${actualitzat.titol}" -> v${actualitzat.versio}`);

  res.status(200).json({ comunicat: actualitzat });
});

app.listen(PORT, () => {
  assegurarFitxerDades();
  console.log(`Servidor PWA actiu a http://127.0.0.1:${PORT}`);
});