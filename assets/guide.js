'use strict';

const byId = (id) => document.getElementById(id);
const categories = {
  reformer: { label: 'Reformer-Pilates', mark: 'R' },
  cycling: { label: 'Indoor Cycling', mark: 'C' },
  mat: { label: 'Hot & Matten-Pilates', mark: 'M' },
};

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content) node.textContent = content;
  return node;
}

function link(text, url) {
  const node = element('a', '', text);
  node.href = url;
  node.target = '_blank';
  node.rel = 'noopener noreferrer';
  return node;
}

function goTo(id) {
  const section = byId(id);
  if (!section.hasAttribute('tabindex')) section.setAttribute('tabindex', '-1');
  section.focus({ preventScroll: true });
  section.scrollIntoView({ block: 'start' });
}

function directions(destination) {
  const url = new URL('https://www.google.com/maps/dir/');
  url.search = new URLSearchParams({ api: '1', destination, travelmode: 'walking', hl: 'de' });
  return url.href;
}

function distance(meters) {
  return meters < 1000 ? `${Math.round(meters / 10) * 10} m` : `${new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(meters / 1000)} km`;
}

function membership(studio) {
  const limits = [];
  if (studio.membership === 'Classic' && studio.limits.Classic) {
    limits.push(`Classic ${studio.limits.Classic} pro Monat`);
  }
  if (studio.limits.Premium) limits.push(`Premium ${studio.limits.Premium} pro Monat`);
  return limits.length ? limits.join(' · ') : `${studio.membership}`;
}

async function openGuide() {
  const token = location.hash.slice(1);
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
    byId('entry-message').textContent = 'Öffne den ursprünglichen Link, um deinen Kiezguide zu sehen. ♡';
    return;
  }

  let data;
  try {
    const rawKey = Uint8Array.from(atob(token.replaceAll('-', '+').replaceAll('_', '/') + '='), (char) => char.charCodeAt(0));
    const key = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['decrypt']);
    const response = await fetch('assets/guide.enc', { cache: 'no-store' });
    if (!response.ok) throw new Error('Could not load guide');
    const bytes = new Uint8Array(await response.arrayBuffer());
    const cleartext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12) }, key, bytes.subarray(12));
    data = JSON.parse(new TextDecoder().decode(cleartext));
  } catch {
    byId('entry-message').textContent = 'Der Kiezguide konnte nicht geöffnet werden. Versuch es noch einmal mit dem ursprünglichen Link.';
    return;
  }

  byId('entry').hidden = true;
  byId('guide').hidden = false;
  document.title = 'Wo Anna rund um Luis’ neue Wohnung Sport machen kann';
  showGuide(data);
}

function showGuide({ origin, places, studios, picks, verified, note }) {
  const selected = { category: 'all', membership: 'all', sort: 'walk', favourites: false, place: null };
  const placeById = new Map(places.map((place) => [place.id, place]));
  const studioById = new Map(studios.map((studio) => [studio.id, studio]));
  let saved = new Set();
  try {
    const ids = JSON.parse(localStorage.getItem('anna-guide-favourites') || '[]');
    if (Array.isArray(ids)) saved = new Set(ids.filter((id) => studioById.has(id)));
  } catch { /* Favourites still work for this visit when storage is unavailable. */ }

  byId('verified').dateTime = verified;
  byId('verified').textContent = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(verified));
  byId('data-note').textContent = note;
  document.querySelectorAll('[data-scroll]').forEach((button) => {
    button.addEventListener('click', () => goTo(button.dataset.scroll));
  });

  const map = L.map('map', { scrollWheelZoom: false, zoomControl: false, maxZoom: 19, minZoom: 10 });
  L.control.zoom({ zoomInTitle: 'Vergrößern', zoomOutTitle: 'Verkleinern' }).addTo(map);
  map.attributionControl.setPrefix(false);
  map.on('popupopen', ({ popup }) => {
    popup.getElement()?.querySelector('.leaflet-popup-close-button')?.setAttribute('aria-label', 'Karteninfo schließen');
  });
  const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" rel="noopener noreferrer">OpenStreetMap-Mitwirkende</a>',
  }).addTo(map);
  let failedTiles = 0;
  tiles.on('loading', () => { failedTiles = 0; });
  tiles.on('tileerror', () => { failedTiles += 1; });
  tiles.on('load', () => { byId('map-status').hidden = failedTiles < 3; });

  const layer = L.layerGroup().addTo(map);
  const markers = new Map();
  const homeMarker = L.marker(origin.coordinates, { ...pin('home', '♥'), title: 'Luis’ Wohnung', zIndexOffset: 500 }).addTo(map);
  const homePopup = element('div');
  homePopup.append(element('strong', '', 'Luis’ Wohnung'), element('p', 'popup-address', origin.address));
  homeMarker.bindPopup(homePopup);
  homeMarker.on('click', () => changeSelection(null));

  function pin(type, icon) {
    const size = type === 'home' ? 37 : 32;
    return {
      icon: L.divIcon({
        className: 'pin-icon', html: element('span', `pin pin-${type}`, icon),
        iconSize: [size, size], iconAnchor: [size / 2, size / 2], popupAnchor: [0, -size / 2],
      }),
    };
  }

  function changeSelection(id) {
    markers.get(selected.place)?.getElement()?.classList.remove('selected');
    selected.place = id;
    markers.get(id)?.getElement()?.classList.add('selected');
    document.querySelectorAll('.studio-card').forEach((card) => card.classList.toggle('active', card.dataset.place === id));
  }

  function fitMap() {
    map.closePopup();
    changeSelection(null);
    const points = [origin.coordinates, ...[...markers.values()].map((marker) => marker.getLatLng())];
    map.fitBounds(points, { padding: [26, 24], maxZoom: 16, animate: false });
  }

  function displayPins(visible) {
    layer.clearLayers();
    markers.clear();
    const grouped = new Map();
    for (const studio of visible) {
      const group = grouped.get(studio.place) || [];
      group.push(studio);
      grouped.set(studio.place, group);
    }

    for (const [id, group] of grouped) {
      const place = placeById.get(id);
      const popup = element('div');
      for (const studio of group) {
        const option = element('div', 'popup-option');
        option.append(
          element('strong', '', studio.name),
          element('p', 'popup-address', `${categories[studio.category].label} · ab ${studio.membership}`),
          link('Bei Urban Sports Club buchen', studio.usc),
        );
        popup.append(option);
      }
      popup.prepend(element('p', 'popup-address', place.address));
      const type = new Set(group.map((studio) => studio.category)).size === 1 ? group[0].category : 'mixed';
      const symbol = group.length > 1 ? String(group.length) : categories[group[0].category].mark;
      const marker = L.marker(place.coordinates, { ...pin(type, symbol), title: group.map((studio) => studio.name).join(' / ') });
      marker.addTo(layer).bindPopup(popup, { maxWidth: 260 });
      marker.on('click', () => changeSelection(id));
      markers.set(id, marker);
    }
  }

  function revealMarker(studio) {
    const marker = markers.get(studio.place);
    if (!marker) return;
    goTo('explore');
    changeSelection(studio.place);
    map.setView(marker.getLatLng(), Math.max(16, map.getZoom()), { animate: false });
    marker.openPopup();
  }

  function studioCard(studio) {
    const place = placeById.get(studio.place);
    const card = element('article', 'studio-card');
    card.dataset.place = place.id;
    const head = element('div', 'studio-top');
    const favourite = element('button', 'favourite');
    favourite.type = 'button';
    function updateFavourite() {
      const isSaved = saved.has(studio.id);
      favourite.textContent = isSaved ? '♥' : '♡';
      favourite.setAttribute('aria-pressed', String(isSaved));
      favourite.setAttribute('aria-label', `${studio.name} ${isSaved ? 'aus Favoriten entfernen' : 'als Favorit speichern'}`);
    }
    updateFavourite();
    favourite.addEventListener('click', () => {
      if (saved.has(studio.id)) saved.delete(studio.id);
      else saved.add(studio.id);
      try { localStorage.setItem('anna-guide-favourites', JSON.stringify([...saved])); } catch { /* The session still has the selection. */ }
      updateFavourite();
      if (selected.favourites) {
        render();
        byId('only-saved').focus();
      }
    });

    head.append(element('span', `tag ${studio.category}`, categories[studio.category].label), favourite);
    const title = element('h3', '', studio.name);
    const routes = element('div', 'meta');
    if (place.walk != null) routes.append(element('span', '', `${distance(place.walk)} zu Fuß`));
    if (place.bike != null) routes.append(element('span', '', `${distance(place.bike)} mit dem Rad`));
    const actions = element('div', 'studio-links');
    const locate = element('button', '', 'Auf der Karte');
    locate.type = 'button';
    locate.addEventListener('click', () => revealMarker(studio));
    actions.append(link('Bei USC buchen', studio.usc), link('Route planen', directions(place.address)), locate);
    card.addEventListener('click', (event) => {
      if (!event.target.closest('button,a')) revealMarker(studio);
    });
    const plan = element('p', 'membership');
    plan.append(element('strong', '', `ab ${studio.membership}`), document.createTextNode(` · ${membership(studio)}`));
    card.append(head, title, element('p', 'studio-description', studio.description), element('p', 'address', place.address), routes, plan);
    if (studio.note) card.append(element('p', 'studio-note', studio.note));
    card.append(actions);
    return card;
  }

  function render() {
    const visible = studios.filter((studio) =>
      (selected.category === 'all' || studio.category === selected.category)
      && (selected.membership === 'all' || studio.membership === selected.membership)
      && (!selected.favourites || saved.has(studio.id)));
    visible.sort((a, b) => {
      if (selected.sort !== 'name') {
        const distanceA = placeById.get(a.place)[selected.sort] ?? Infinity;
        const distanceB = placeById.get(b.place)[selected.sort] ?? Infinity;
        if (distanceA !== distanceB) return distanceA - distanceB;
      }
      return a.name.localeCompare(b.name, 'de');
    });
    byId('result-count').textContent = `${visible.length} ${visible.length === 1 ? 'Studioangebot' : 'Studioangebote'}`;
    byId('studio-grid').replaceChildren(...visible.map(studioCard));
    if (!visible.length) byId('studio-grid').append(element('p', 'data-note', 'Keine passenden Studios. Probier einen anderen Filter. ♡'));
    displayPins(visible);
    fitMap();
  }

  for (const pick of picks) {
    const studio = studioById.get(pick.id);
    const button = element('button', 'pick');
    button.type = 'button';
    button.append(
      element('span', 'pick-top', categories[studio.category].label),
      element('strong', '', pick.name),
      element('small', '', pick.description),
    );
    button.addEventListener('click', () => {
      if (!markers.has(studio.place)) {
        setCategory('all');
        byId('membership').value = selected.membership = 'all';
        byId('only-saved').setAttribute('aria-pressed', 'false');
        selected.favourites = false;
        render();
      }
      revealMarker(studio);
    });
    byId('picks').append(button);
  }

  function setCategory(value) {
    selected.category = value;
    byId('categories').querySelectorAll('button').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.category === value));
    });
  }

  byId('categories').addEventListener('click', (event) => {
    const button = event.target.closest('[data-category]');
    if (!button) return;
    setCategory(button.dataset.category);
    render();
  });
  byId('membership').addEventListener('change', (event) => { selected.membership = event.target.value; render(); });
  byId('sort').addEventListener('change', (event) => { selected.sort = event.target.value; render(); });
  byId('only-saved').addEventListener('click', (event) => {
    selected.favourites = !selected.favourites;
    event.currentTarget.setAttribute('aria-pressed', String(selected.favourites));
    render();
  });
  byId('home-button').addEventListener('click', () => {
    changeSelection(null);
    map.setView(origin.coordinates, 17, { animate: false });
    homeMarker.openPopup();
  });
  byId('all-pins').addEventListener('click', fitMap);
  render();
}

openGuide();
