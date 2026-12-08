import { API_BASE } from './config.js';
import { makeResultsUrl, readResultsUrl, renderExplorer, renderStudentExplorer } from './explorer.js';

const byId = (id) => document.getElementById(id);
const roomPattern = /^[a-z0-9-]{1,32}$/i;
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const storageKey = (key) => 'qnt-pricing-v1:' + key;
const memory = new Map();

function readStorage(area, key) {
  try { return window[area].getItem(storageKey(key)); }
  catch { return null; }
}

function readSaved(key) {
  return readStorage('sessionStorage', key) ?? readStorage('localStorage', key) ?? memory.get(key) ?? null;
}

function save(key, value, tabOnly = false) {
  memory.set(key, value);
  if (!tabOnly) {
    try {
      window.localStorage.setItem(storageKey(key), value);
      try { window.sessionStorage.removeItem(storageKey(key)); } catch { /* Storage may be disabled. */ }
      return true;
    } catch { /* Try storage for this tab. */ }
  }
  try { window.sessionStorage.setItem(storageKey(key), value); return true; }
  catch { return false; }
}

function setMessage(id, text = '', error = false) {
  const paragraph = byId(id);
  if (paragraph.textContent !== text) paragraph.textContent = text;
  paragraph.hidden = !text;
  paragraph.classList.toggle('error', error);
}

function roomUrl(kind, room) {
  const url = new URL(location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set(kind, room);
  return url;
}

function parseCents(value) {
  const amount = value.trim();
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(amount)) return null;
  const cents = Math.round(Number(amount) * 100);
  return Number.isSafeInteger(cents) && cents <= 100000000 ? cents : null;
}

async function api(path, { method = 'GET', body, host } = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  let response, data;
  try {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (host) headers.Authorization = 'Bearer ' + host;
    response = await fetch(API_BASE.replace(/\/$/, '') + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store', credentials: 'omit', signal: controller.signal,
    });
    data = await response.json().catch(() => null);
  } catch {
    throw new Error('Couldn’t reach the class server. Check your connection and try again.');
  } finally {
    clearTimeout(timeout);
  }
  if (!response.ok) {
    const error = new Error(data?.error || 'The class server couldn’t complete this request.');
    error.status = response.status;
    throw error;
  }
  return data;
}

function setRoomCode(room) {
  document.querySelectorAll('[data-room]').forEach((el) => { el.textContent = room; });
}

function savedHostRooms() {
  const prefix = storageKey('host:');
  const rooms = new Set();
  for (const area of ['localStorage', 'sessionStorage']) {
    try {
      const storage = window[area];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key?.startsWith(prefix)) {
          const room = key.slice(prefix.length);
          if (roomPattern.test(room)) rooms.add(room);
        }
      }
    } catch { /* Storage may be unavailable in this browser. */ }
  }
  return [...rooms].sort();
}

function joinPage() {
  const resume = readSaved('last-room');
  if (resume && roomPattern.test(resume) && readSaved('host:' + resume)) {
    byId('resume-room').href = roomUrl('host', resume).href;
    byId('resume-room').hidden = false;
  }
  const rooms = savedHostRooms();
  if (rooms.length > 1) {
    const picker = byId('saved-room-choice');
    for (const room of rooms) picker.add(new Option(room, room));
    if (rooms.includes(resume)) picker.value = resume;
    const form = byId('saved-rooms');
    form.hidden = false;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (rooms.includes(picker.value)) location.assign(roomUrl('host', picker.value).href);
    });
  }
  byId('join-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const code = byId('room-input').value.trim().toUpperCase();
    if (!roomPattern.test(code)) {
      setMessage('join-message', 'Enter the room code shown by your instructor.', true);
      return;
    }
    location.assign(roomUrl('room', code).href);
  });
  const thresholdInput = byId('unlock-after');
  const sizeInput = byId('sample-size');
  thresholdInput.addEventListener('input', () => {
    sizeInput.max = String(Math.max(1, Math.min(999, thresholdInput.valueAsNumber - 1 || 1)));
  });
  byId('create-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const unlockAfter = thresholdInput.valueAsNumber;
    const sampleSize = sizeInput.valueAsNumber;
    if (!Number.isInteger(unlockAfter) || unlockAfter < 2 || unlockAfter > 1000 ||
        !Number.isInteger(sampleSize) || sampleSize < 1 || sampleSize >= unlockAfter) {
      setMessage('start-message', 'Choose a threshold from 2 to 1,000 and a positive sample size smaller than the threshold.', true);
      return;
    }
    const button = byId('start-room');
    button.disabled = true;
    setMessage('start-message', 'Creating your session…');
    try {
      const result = await api('/rooms', { method: 'POST', body: { unlockAfter, sampleSize } });
      if (!roomPattern.test(result?.room ?? '') || !result.host) throw new Error('Session creation returned an incomplete response. Try again.');
      const url = roomUrl('host', result.room);
      if (!save('host:' + result.room, result.host)) url.hash = new URLSearchParams({ key: result.host }).toString();
      save('last-room', result.room);
      location.assign(url.href);
    } catch (error) {
      setMessage('start-message', error.message, true);
      button.disabled = false;
    }
  });
}

function studentId(room) {
  const key = 'student:' + room;
  const saved = readSaved(key);
  if (saved && /^[a-f0-9]{32}$/.test(saved)) return saved;
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const id = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  save(key, id);
  return id;
}

function sampleAccess(room) {
  const chart = byId('sample-explorer');
  const meter = byId('sample-progress');
  const jump = byId('sample-jump');
  const recommendation = byId('recommendation-panel');
  const recInput = byId('recommendation-input');
  const recButton = byId('send-recommendation');
  let active = 0;
  let timer;

  function showRecommendation(cents) {
    recommendation.hidden = false;
    recInput.readOnly = false;
    recButton.disabled = false;
    recInput.value = cents === null ? '' : (cents / 100).toFixed(2);
    recButton.textContent = cents === null ? 'Submit recommendation' : 'Update recommendation';
    setMessage('recommendation-message', cents === null ? '' : 'Your saved recommendation is ' + money.format(cents / 100) + '.');
  }

  byId('recommendation-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (recommendation.hidden || recButton.disabled) return;
    const cents = parseCents(recInput.value);
    if (cents === null) {
      setMessage('recommendation-message', 'Enter a selling price from $0 to $1,000,000 with up to two decimal places.', true);
      recInput.focus();
      return;
    }
    const run = active;
    recButton.disabled = true;
    recInput.readOnly = true;
    setMessage('recommendation-message', 'Saving your recommended price…');
    try {
      await api('/rooms/' + encodeURIComponent(room) + '/recommendation', {
        method: 'POST', body: { student: studentId(room), cents },
      });
      if (active === run) showRecommendation(cents);
    } catch (error) {
      if (active !== run) return;
      setMessage('recommendation-message', error.message, true);
      recButton.disabled = false;
      recInput.readOnly = false;
    }
  });

  function stop() {
    active++;
    clearTimeout(timer);
    chart.hidden = true;
    recommendation.hidden = true;
    jump.hidden = true;
    meter.hidden = true;
  }

  async function check(run) {
    let delay = 3000;
    try {
      const data = await api('/rooms/' + encodeURIComponent(room) + '/sample', {
        method: 'POST', body: { student: studentId(room) },
      });
      if (run !== active) return;
      const { responseCount, unlockAfter, sampleSize, groups } = data;
      if (Array.isArray(groups) && groups.length) {
        renderStudentExplorer(chart, groups, { sample: true });
        chart.hidden = false;
        jump.hidden = false;
        meter.hidden = true;
        const supportsRecommendations = data.recommendationCents === null || Number.isInteger(data.recommendationCents);
        if (supportsRecommendations) showRecommendation(data.recommendationCents);
        const sampleDescription = 'Your sample of ' + sampleSize + (sampleSize === 1 ? ' bid is' : ' bids is') + ' ready.';
        setMessage('sample-status', sampleDescription + (supportsRecommendations
          ? ' Your draw stays fixed. Test prices, then recommend a selling price.'
          : ' Test prices using these responses.'));
        return;
      }
      if (groups !== null || !Number.isInteger(responseCount) || !Number.isInteger(unlockAfter)) {
        throw new Error('Incomplete sample response');
      }
      meter.max = unlockAfter;
      meter.value = Math.min(responseCount, unlockAfter);
      meter.hidden = false;
      setMessage('sample-status', responseCount + ' of ' + unlockAfter +
        ' class responses received. Your sample of ' + sampleSize +
        (sampleSize === 1 ? ' bid' : ' bids') + ' will open here automatically.');
    } catch (error) {
      if (run !== active) return;
      if ([403, 404, 405, 501].includes(error.status)) {
        meter.hidden = true;
        setMessage('sample-status', 'A student sample is unavailable for this session.');
        return;
      }
      setMessage('sample-status', 'Reconnecting to check for your sample…');
      delay = 6000;
    }
    timer = setTimeout(() => check(run), delay);
  }

  function start() {
    stop();
    setMessage('sample-status', 'Checking for your sample…');
    check(active);
  }
  return { start, stop };
}

function studentPage(room) {
  const sample = sampleAccess(room);
  function receipt(cents, focus) {
    byId('bid-panel').hidden = true;
    byId('thanks-panel').hidden = false;
    byId('bid-receipt').textContent = money.format(cents / 100);
    if (focus) byId('thanks-title').focus();
    sample.start();
  }

  setRoomCode(room);
  byId('join-panel').hidden = true;
  byId('start-panel').hidden = true;
  const saved = readSaved('receipt:' + room);
  if (saved !== null && /^\d+$/.test(saved)) {
    receipt(Number(saved), false);
  } else {
    byId('bid-panel').hidden = false;
  }
  byId('edit-bid').addEventListener('click', () => {
    sample.stop();
    const input = byId('bid-input');
    input.value = (Number(readSaved('receipt:' + room)) / 100).toFixed(2);
    input.readOnly = false;
    byId('send-bid').disabled = false;
    byId('send-bid').textContent = 'Save my response';
    setMessage('bid-message');
    byId('thanks-panel').hidden = true;
    byId('bid-panel').hidden = false;
    input.focus();
  });
  byId('bid-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const input = byId('bid-input');
    const cents = parseCents(input.value);
    if (cents === null) {
      setMessage('bid-message', 'Enter a dollar amount from $0 to $1,000,000 with up to two decimal places.', true);
      input.focus();
      return;
    }
    byId('send-bid').disabled = true;
    input.readOnly = true;
    setMessage('bid-message', 'Submitting your response…');
    try {
      const result = await api('/rooms/' + encodeURIComponent(room) + '/bids', {
        method: 'POST', body: { student: studentId(room), cents },
      });
      if (result?.ok !== true) throw new Error('Your response could not be confirmed. Please try again.');
      save('receipt:' + room, String(cents));
      receipt(cents, true);
    } catch (error) {
      setMessage('bid-message', error.message, true);
      byId('send-bid').disabled = false;
      input.readOnly = false;
    }
  });
}

function bindCopy(buttonId, field, messageId, label) {
  byId(buttonId).addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(field.value);
      setMessage(messageId, label + ' copied.');
    } catch {
      field.focus();
      field.select();
      setMessage(messageId, label + ' selected. Use your device’s Copy command.');
    }
  });
}

function bindInstructorTransfer(room, host) {
  const copy = byId('copy-instructor-link');
  const show = byId('show-instructor-link');
  const fallback = byId('private-link-fallback');
  const field = byId('private-link-value');

  function privateUrl() {
    const url = roomUrl('host', room);
    url.hash = new URLSearchParams({ key: host }).toString();
    return url.href;
  }

  function clearField() {
    field.value = '';
    fallback.hidden = true;
    show.hidden = true;
  }

  copy.addEventListener('click', async () => {
    clearField();
    try {
      await navigator.clipboard.writeText(privateUrl());
      setMessage('instructor-link-message', 'Private instructor link copied.');
    } catch {
      show.hidden = false;
      setMessage('instructor-link-message', 'Clipboard access is unavailable. Select the private link to copy it manually.');
    }
  });
  show.addEventListener('click', () => {
    show.hidden = true;
    fallback.hidden = false;
    field.value = privateUrl();
    field.focus();
    field.select();
    setMessage('instructor-link-message', 'Use your device’s Copy command.');
  });
  byId('hide-instructor-link').addEventListener('click', () => {
    clearField();
    setMessage('instructor-link-message', 'Private instructor link hidden.');
    copy.focus();
  });
  field.addEventListener('copy', () => {
    // Let the browser finish copying the selected text before clearing it.
    setTimeout(() => {
      clearField();
      setMessage('instructor-link-message', 'Private instructor link copied.');
      copy.focus();
    }, 0);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !fallback.hidden) {
      clearField();
      setMessage('instructor-link-message');
    }
  });
}

async function setupRoomQr(studentUrl) {
  const dialog = byId('room-projection');
  const openButton = byId('project-qr');
  const studentLink = byId('projected-link');
  studentLink.href = studentUrl.value;
  studentLink.textContent = studentUrl.value;
  try {
    const { renderRoomQr } = await import('./room-qr.js');
    const smallQr = byId('room-qr');
    await renderRoomQr(smallQr, studentUrl.value);
    smallQr.hidden = false;
    byId('room-invite-help').textContent = 'Students can scan to join, open the survey link, or enter the room code in Pricing Lab.';
    if (typeof dialog.showModal !== 'function') return;
    await renderRoomQr(byId('projected-qr'), studentUrl.value);
    openButton.hidden = false;
  } catch {
    setMessage('qr-message', 'QR code unavailable. Students can use the room code or survey link.');
    return;
  }
  openButton.addEventListener('click', () => {
    dialog.showModal();
    openButton.setAttribute('aria-expanded', 'true');
  });
  byId('close-projection').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    openButton.setAttribute('aria-expanded', 'false');
    openButton.focus();
  });
}

function drawBids(bids, count) {
  const pool = [...bids];
  for (let i = 0; i < count; i++) {
    const j = i + Math.floor(Math.random() * (pool.length - i));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

async function downloadSample(options, button, messageId) {
  button.disabled = true;
  setMessage(messageId, 'Preparing your workbook…');
  try {
    const { exportPricingSample } = await import('./excel-export.js');
    await exportPricingSample(options);
    setMessage(messageId, 'Excel download started.');
  } catch {
    setMessage(messageId, 'Couldn’t download this workbook. Try again.', true);
  } finally {
    button.disabled = false;
  }
}

function showComparisons(room, recommendations, classBids) {
  const body = byId('recommendation-rows');
  body.replaceChildren();
  byId('recommendations-empty').hidden = recommendations.length > 0;
  byId('recommendation-table-wrap').hidden = recommendations.length === 0;
  for (const { id, cents, groups } of recommendations) {
    const buyers = groups.reduce((n, group) => n + (group.price >= cents ? group.count : 0), 0);
    const classBuyers = classBids.reduce((n, bid) => n + Number(bid >= cents), 0);
    const row = body.insertRow();
    const student = document.createElement('th');
    student.scope = 'row';
    student.textContent = String(id);
    row.append(student);
    const metrics = [money.format(cents / 100), String(buyers),
      money.format(cents * buyers / 100), money.format(cents * classBuyers / 100)];
    for (const metric of metrics) row.insertCell().textContent = metric;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.textContent = 'Download sample';
    button.setAttribute('aria-label', 'Download Excel sample for ' + id);
    button.addEventListener('click', () => {
      const bids = groups.flatMap(({ price, count }) => Array(count).fill(price));
      downloadSample({ bids, room, label: String(id), priceCents: cents }, button, 'sample-export-message');
    });
    row.insertCell().append(button);
  }
}

function hostPage(room, host) {
  if (readSaved('host:' + room) === host) {
    save('last-room', room, readStorage('localStorage', 'host:' + room) !== host);
  }
  byId('survey-layout').hidden = true;
  byId('host-panel').hidden = false;
  setRoomCode(room);
  const studentUrl = byId('student-url');
  studentUrl.value = roomUrl('room', room).href;
  setupRoomQr(studentUrl);
  bindCopy('copy-link', studentUrl, 'copy-message', 'Student link');
  bindInstructorTransfer(room, host);
  const resultsUrl = byId('results-url');
  bindCopy('copy-results', resultsUrl, 'results-copy-message', 'Results link');

  const toggle = byId('explore-toggle');
  const explorer = byId('explorer');
  let currentBids = [];
  let comparisonSignature = '';
  const drawSize = byId('draw-size');
  const drawButton = byId('download-draw');
  let customDrawSize = false;
  let drawing = false;
  drawSize.addEventListener('input', () => { customDrawSize = true; });
  byId('draw-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (drawing || byId('excel-panel').hidden) return;
    drawing = true;
    drawButton.disabled = true;
    drawSize.readOnly = true;
    try {
      if (!await refresh()) throw new Error('Couldn’t fetch current bids. Try again.');
      const count = drawSize.valueAsNumber;
      if (!Number.isInteger(count) || count < 1 || count > currentBids.length) {
        throw new Error('Choose a sample size from 1 to ' + currentBids.length + '.');
      }
      const bids = drawBids(currentBids, count);
      await downloadSample({ bids, room, label: 'Instructor draw', priceCents: null }, drawButton, 'draw-message');
    } catch (error) {
      setMessage('draw-message', error.message, true);
    } finally {
      drawing = false;
      drawSize.readOnly = false;
      drawButton.disabled = !currentBids.length;
    }
  });
  let signature = '';
  let snapshotSignature = '';
  const generate = byId('generate-results');
  let generating = false;
  generate.addEventListener('click', async () => {
    generating = true;
    generate.disabled = true;
    setMessage('results-copy-message');
    setMessage('snapshot-message', 'Getting the latest bids…');
    try {
      if (!await refresh() || !currentBids.length) throw new Error('Current bids unavailable');
      const url = makeResultsUrl(currentBids, location.href);
      resultsUrl.value = url.href;
      byId('open-student-view').href = url.href;
      byId('results-link-controls').hidden = false;
      generate.textContent = 'Generate new results link';
      snapshotSignature = signature;
      const count = currentBids.length;
      setMessage('snapshot-message', 'This link includes ' + count + (count === 1 ? ' response.' : ' responses.'));
    } catch {
      setMessage('snapshot-message', 'Couldn’t create a current snapshot. Check the class connection and try again.', true);
    } finally {
      generating = false;
      generate.disabled = !currentBids.length;
    }
  });
  toggle.addEventListener('click', () => {
    explorer.hidden = !explorer.hidden;
    toggle.textContent = explorer.hidden ? 'Explore results' : 'Hide results';
    toggle.setAttribute('aria-expanded', String(!explorer.hidden));
    if (!explorer.hidden) {
      renderExplorer(explorer, currentBids);
      explorer.scrollIntoView({ block: 'start' });
    }
  });

  async function loadBids() {
    const status = byId('collection-state');
    try {
      const result = await api('/rooms/' + encodeURIComponent(room), { host });
      if (!Array.isArray(result?.bids)) throw new Error('The server returned an incomplete response.');
      if (history.state?.pricingRoom === room && history.state.pricingHost === host) {
        const ownedHere = readStorage('localStorage', 'host:' + room) === host;
        if (ownedHere || save('host:' + room, host, true)) {
          save('last-room', room, !ownedHere);
          history.replaceState(null, '');
        }
      }
      if (Number.isInteger(result.unlockAfter) && Number.isInteger(result.sampleSize)) {
        const settings = byId('host-sampling');
        settings.hidden = false;
        settings.textContent = 'Students receive ' + result.sampleSize +
          (result.sampleSize === 1 ? ' sampled bid' : ' sampled bids') +
          ' once the class reaches ' + result.unlockAfter + ' responses.' +
          (Array.isArray(result.recommendations) ? ' Each student keeps an independent draw. Samples can overlap.' : '');
      }
      const canCompare = Array.isArray(result.recommendations);
      byId('comparison-panel').hidden = !canCompare;
      byId('excel-panel').hidden = !canCompare;
      const nextSignature = JSON.stringify(result.bids);
      if (canCompare) {
        const count = result.bids.length;
        const drawMax = drawSize.max;
        drawSize.max = String(count);
        drawSize.disabled = !count;
        drawButton.disabled = drawing || !count;
        if (!customDrawSize && (drawMax !== String(count) || !drawSize.value)) {
          drawSize.value = count ? String(Math.min(result.sampleSize || 5, count)) : '';
        }
        const nextComparisons = JSON.stringify(result.recommendations);
        if (nextComparisons !== comparisonSignature || nextSignature !== signature) {
          showComparisons(room, result.recommendations, result.bids);
          comparisonSignature = nextComparisons;
        }
      }
      if (nextSignature !== signature) {
        signature = nextSignature;
        currentBids = result.bids;
        byId('bid-count').textContent = String(currentBids.length);
        toggle.disabled = !currentBids.length;
        generate.disabled = generating || !currentBids.length;
        if (snapshotSignature && signature !== snapshotSignature) {
          setMessage('snapshot-message', 'Bids have changed. Generate a new link to share the latest results.');
        }
        if (!explorer.hidden) renderExplorer(explorer, currentBids);
      }
      const message = currentBids.length ? 'Listening for more submissions.' : 'Waiting for the first submission.';
      if (status.textContent !== message) status.textContent = message;
      return true;
    } catch (error) {
      if (history.state?.pricingRoom === room && [401, 403, 404].includes(error.status)) {
        history.replaceState(null, '');
        location.replace(roomUrl('host', room));
        return false;
      }
      status.textContent = error.message + ' Reconnecting…';
      return false;
    }
  }

  let pending;
  function refresh() {
    if (!pending) pending = loadBids().finally(() => { pending = null; });
    return pending;
  }
  async function poll() {
    await refresh();
    setTimeout(poll, 3000);
  }
  poll();
}

function openSharedResults() {
  const explorer = byId('student-explorer');
  const errorPanel = byId('results-error');
  let groups;
  try {
    groups = readResultsUrl(location.href);
  } catch {
    document.title = 'Incomplete results link · Pricing Lab';
    explorer.replaceChildren();
    errorPanel.hidden = false;
    return;
  }
  document.title = 'Student results · Pricing Lab';
  errorPanel.hidden = true;
  explorer.replaceChildren();
  renderStudentExplorer(explorer, groups);
}

function openPage() {
  const query = new URLSearchParams(location.search);
  if (query.get('view') === 'results') {
    byId('survey-layout').hidden = true;
    byId('student-results-panel').hidden = false;
    openSharedResults();
    window.addEventListener('hashchange', openSharedResults);
    return;
  }
  const studentRoom = query.get('room');
  const hostRoom = query.get('host');
  if (studentRoom && roomPattern.test(studentRoom)) {
    studentPage(studentRoom.toUpperCase());
  } else if (hostRoom && roomPattern.test(hostRoom)) {
    const savedKey = readSaved('host:' + hostRoom);
    const linkKey = new URLSearchParams(location.hash.slice(1)).get('key');
    if (linkKey) {
      // Keep the link out of the address bar while the service verifies instructor access.
      history.replaceState({ pricingRoom: hostRoom, pricingHost: linkKey }, '', roomUrl('host', hostRoom));
    }
    const hostKey = (history.state?.pricingRoom === hostRoom && history.state.pricingHost) || savedKey;
    if (hostKey) {
      hostPage(hostRoom, hostKey);
    } else {
      joinPage();
      setMessage('start-message', 'For instructor access, open the private instructor link from your original dashboard or use the browser where you created the room.', true);
    }
  } else {
    joinPage();
    if (studentRoom !== null || hostRoom !== null) setMessage('join-message', 'Check the room code with your instructor.', true);
  }
}

openPage();
// Pasting the private link over an open dashboard may only change the fragment.
window.addEventListener('hashchange', () => {
  if (new URLSearchParams(location.search).has('host') && new URLSearchParams(location.hash.slice(1)).has('key')) {
    location.reload();
  }
});
