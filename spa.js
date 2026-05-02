import { supabase } from './supabase.js';

const requestForm = document.getElementById('request-form');
const songInput = document.getElementById('song-input');
const suggestionsDiv = document.getElementById('suggestions');
const queueList = document.getElementById('queue-list');

// Stato locale
let myRequests = JSON.parse(localStorage.getItem("my_requests") || "[]");
let allSongs = []; // Per suggerimenti
let queueRequests = [];

// Configurazione
const MAX_REQUESTS_PER_USER = 50;
const SHOW_SUGGESTIONS = true; // Imposta false per disabilitare completamente

// ====== CARICA CATALOGO (SOLO PER SUGGERIMENTI) ======
async function loadCatalog() {
  if (!SHOW_SUGGESTIONS) return;
  
  try {
    const { data, error } = await supabase
      .from('songs')
      .select('id, title, artist')
      .order('title', { ascending: true });

    if (!error) {
      allSongs = data || [];
      console.log(`📚 Catalogo caricato: ${allSongs.length} canzoni`);
    }
  } catch (error) {
    console.error('Errore caricamento catalogo:', error);
  }
}

// ====== AUTOCOMPLETE (suggerimenti mentre scrivi) ======
songInput.addEventListener('input', (e) => {
  const query = e.target.value.trim().toLowerCase();
  
  if (!SHOW_SUGGESTIONS || query.length < 2) {
    suggestionsDiv.innerHTML = '';
    suggestionsDiv.style.display = 'none';
    return;
  }

  // Filtra canzoni dal catalogo
  const matches = allSongs.filter(s => 
    s.title.toLowerCase().includes(query) ||
    (s.artist && s.artist.toLowerCase().includes(query))
  ).slice(0, 5); // Max 5 suggerimenti

  if (matches.length === 0) {
    suggestionsDiv.innerHTML = '';
    suggestionsDiv.style.display = 'none';
    return;
  }

  // Mostra suggerimenti
  suggestionsDiv.innerHTML = matches.map(s => `
    <div class="suggestion-item" data-title="${s.title}" data-artist="${s.artist || ''}">
      <strong>${s.title}</strong>
      ${s.artist ? `<span class="artist-hint"> - ${s.artist}</span>` : ''}
    </div>
  `).join('');
  
  suggestionsDiv.style.display = 'block';

  // Click su suggerimento
  suggestionsDiv.querySelectorAll('.suggestion-item').forEach(item => {
    item.onclick = () => {
      const title = item.dataset.title;
      const artist = item.dataset.artist;
      songInput.value = artist ? `${title} - ${artist}` : title;
      suggestionsDiv.innerHTML = '';
      suggestionsDiv.style.display = 'none';
      songInput.focus();
    };
  });
});

// Nascondi suggerimenti quando clicchi fuori
document.addEventListener('click', (e) => {
  if (!songInput.contains(e.target) && !suggestionsDiv.contains(e.target)) {
    suggestionsDiv.style.display = 'none';
  }
});

// ====== INVIO RICHIESTA ======
requestForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  
  const title = songInput.value.trim();
  
  if (!title) {
    songInput.focus();
    return;
  }

  // Controlla limite
  if (myRequests.length >= MAX_REQUESTS_PER_USER) {
    alert(`Hai raggiunto il limite massimo di ${MAX_REQUESTS_PER_USER} richieste.`);
    return;
  }

  console.log('📝 Inviando richiesta:', title);

  try {
    const submitBtn = requestForm.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.textContent = '⏳ Invio...';

    // Inserisci richiesta custom (song_id = NULL)
    const { data, error } = await supabase
      .from('requests')
      .insert([{
        song_id: null,
        custom_title: title
      }])
      .select();

    if (error) throw error;

    console.log('✅ Richiesta inviata:', data);
    
    // Salva ID in locale
    const requestId = data[0].id;
    myRequests.push(requestId);
    localStorage.setItem("my_requests", JSON.stringify(myRequests));
    
    // Reset form
    songInput.value = '';
    suggestionsDiv.innerHTML = '';
    suggestionsDiv.style.display = 'none';
    
    submitBtn.disabled = false;
    submitBtn.textContent = '✅ Inviata!';
    
    setTimeout(() => {
      submitBtn.textContent = '➕ Richiedi';
    }, 2000);
    
    // Ricarica coda
    loadQueue();

  } catch (error) {
    console.error('❌ Errore invio richiesta:', error);
    alert('Errore durante l\'invio: ' + error.message);
    
    const submitBtn = requestForm.querySelector('button[type="submit"]');
    submitBtn.disabled = false;
    submitBtn.textContent = '➕ Richiedi';
  }
});

// ====== CARICA CODA RICHIESTE ======
async function loadQueue() {
  try {
    const { data, error } = await supabase
      .from('requests')
      .select('id, custom_title')
      .is('song_id', null)
      .order('id', { ascending: false });

    if (error) throw error;

    queueRequests = data || [];
    renderQueue();
  } catch (error) {
    console.error('Errore caricamento coda:', error);
  }
}

// ====== RENDERIZZA CODA ======
function renderQueue() {
  if (queueRequests.length === 0) {
    queueList.innerHTML = '<p class="empty">Nessuna richiesta in coda</p>';
    return;
  }

  queueList.innerHTML = queueRequests.map((r, index) => {
    const isMyRequest = myRequests.includes(r.id);
    
    return `
      <div class="queue-item ${isMyRequest ? 'my-request' : ''}">
        <span class="queue-number">#${index + 1}</span>
        <span class="queue-title">${r.custom_title}</span>
        ${isMyRequest ? '<span class="my-badge">La tua richiesta</span>' : ''}
      </div>
    `;
  }).join('');
}

// ====== REALTIME ======
const channel = supabase
  .channel('queue-updates')
  .on(
    'postgres_changes',
    { event: '*', schema: 'public', table: 'requests' },
    (payload) => {
      console.log('📡 Richieste aggiornate:', payload.eventType);
      
      // Se reset completo, pulisci cache
      if (payload.eventType === 'DELETE' && !payload.old) {
        myRequests = [];
        localStorage.removeItem("my_requests");
      }
      
      loadQueue();
    }
  )
  .subscribe();

// ====== INIZIALIZZAZIONE ======
console.log('🚀 Initializing...');
loadCatalog(); // Carica catalogo per suggerimenti (opzionale)
loadQueue();   // Carica coda richieste