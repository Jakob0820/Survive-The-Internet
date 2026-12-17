const MIN_PLAYERS = 3; // Host + mindestens zwei weitere Spieler

// Kopie der Farben aus colors.js
const COLORS = [
  '#d40e0e', '#ff8000', '#dde01b', '#28b428',
  '#37b5d4', '#2e579e', '#642590', '#c860ca',
];

// Kopie aus questions.js: Logo und Farben (color[0], color[1], color[2]) je Rundentyp
const ROUND_INFO = {
  google_maps: { logo: 'logos/googlemaps.png', color: '#79acff', secondary: '#1a55b5', tertiary: '#5a97f9' },
  reddit:      { logo: 'logos/reddit.png',     color: '#ff9772', secondary: '#be4012', tertiary: '#f97d50' },
  youtube:     { logo: 'logos/youtube.png',    color: '#ffb8b8', secondary: '#bb1f1f', tertiary: '#f79393' },
  linkedin:    { logo: 'logos/linkedin.png',   color: '#8bd3ff', secondary: '#1673ad', tertiary: '#51b8f8' },
  tagesschau:  { logo: 'logos/tagesschau.png', color: '#adccff', secondary: '#2160c5', tertiary: '#7babf9' },
  gutefrage:   { logo: 'logos/gutefrage.png',  color: '#6cceff', secondary: '#1a8dc7', tertiary: '#3fb9f6' },
  gofundme:    { logo: 'logos/gofundme.png',   color: '#59e59f', secondary: '#00ab55', tertiary: '#42a975' },
  twitter:     { logo: 'logos/twitter.png',    color: '#ade0ff', secondary: '#1484c9', tertiary: '#94d6ff' },
  ebay:        { logo: 'logos/ebay.png',       color: '#c8f364', secondary: '#668e08', tertiary: '#beeb53' },
  facebook:    { logo: 'logos/facebook.png',   color: '#8fb3ff', secondary: '#1877f2', tertiary: '#6a9cf7' },
};

// Fallback, falls der Server keine Restzeit schickt (Timer aus): so lange wie in der App
const DEFAULT_TRANSITION_MS = 3000;
const ANSWER_INTRO_MS = 3000;   // "Geschafft!"-Einblendung, falls der Server keine Restzeit schickt

let currentRoom = null;

// Spielzustand (Fragephase)
let answerSubmitted = false;
let selectedFacebookOption = null;
let timerInterval = null;
let responseSubmitted = false;
let transitionTimeout = null;
let voteSubmitted = false;
const TIMER_CIRCUMFERENCE = 2 * Math.PI * 24;

let confettiAnim = null;

const socket = io();

// Raumcode + playerId pro Tab merken, damit man nach dem Neuladen wieder im Spiel ist
const SESSION_KEY = 'sti-session';

function saveSession(code, playerId) {
  try { sessionStorage.setItem(SESSION_KEY, JSON.stringify({ code, playerId })); } catch {}
}

function loadSession() {
  try { return JSON.parse(sessionStorage.getItem(SESSION_KEY)); } catch { return null; }
}

function clearSession() {
  try { sessionStorage.removeItem(SESSION_KEY); } catch {}
}

const joinView = document.getElementById('joinView');
const roomView = document.getElementById('roomView');
const nameInput = document.getElementById('nameInput');
const codeInput = document.getElementById('codeInput');
const joinError = document.getElementById('joinError');
const roomError = document.getElementById('roomError');   // Hinweis in der Lobby, z. B. zu wenige Spieler
const joinButton = document.getElementById('joinButton');
const playerList = document.getElementById('playerList');
const leaveConfirm = document.getElementById('leaveConfirm');
const colorPicker = document.getElementById('colorPicker');
const colorGrid = document.getElementById('colorGrid');

const gameView = document.getElementById('gameView');
const answerForm = document.getElementById('answerForm');
const answerInput = document.getElementById('answerInput');
const facebookOptions = document.getElementById('facebookOptions');
const submitAnswerButton = document.getElementById('submitAnswerButton');
const gameError = document.getElementById('gameError');
const gameWaiting = document.getElementById('gameWaiting');
const timerRing = document.getElementById('timerRing');
const timerText = document.getElementById('timerText');
const transitionView = document.getElementById('transitionView');

const answerSplashView = document.getElementById('answerSplashView');
const answerView = document.getElementById('answerView');
const responseForm = document.getElementById('responseForm');
const responseInput = document.getElementById('responseInput');
const submitResponseButton = document.getElementById('submitResponseButton');
const answerError = document.getElementById('answerError');
const answerWaiting = document.getElementById('answerWaiting');
const evaluationView = document.getElementById('evaluationWaiting');

const votingView = document.getElementById('votingView');
const votingContent = document.getElementById('votingContent');
const voteList = document.getElementById('voteList');
const voteError = document.getElementById('voteError');
const voteWaiting = document.getElementById('voteWaiting');
const votingHint = document.getElementById('votingHint');
const tallyView = document.getElementById('tallyView');
const tallyStage = document.getElementById('tallyStage');
const tallyProgress = document.getElementById('tallyProgress');

const resultView = document.getElementById('resultView');
const resultList = document.getElementById('resultList');
const resultContent = document.getElementById('resultContent');
const resultHead = document.getElementById('resultHead');
const podiumContent = document.getElementById('podiumContent');
const confettiContainer = document.getElementById('confetti');

const ALL_VIEWS = [joinView, roomView, transitionView, gameView, answerSplashView, answerView, evaluationView, votingView, tallyView, resultView];

// Timer-Elemente der Frage- und der Antwortansicht
const questionTimerUi = {
  timer: document.getElementById('timer'),
  ring: timerRing,
  text: timerText,
};
const answerTimerUi = {
  timer: document.getElementById('answerTimer'),
  ring: document.getElementById('answerTimerRing'),
  text: document.getElementById('answerTimerText'),
};
const votingTimerUi = {
  timer: document.getElementById('votingTimer'),
  ring: document.getElementById('votingTimerRing'),
  text: document.getElementById('votingTimerText'),
}

function hideAllViews() {
  ALL_VIEWS.forEach((view) => view.classList.add('hidden'));
}

function showJoinView(errorText = '') {
  tallyRun++;
  resultRun++;
  stopConfetti();
  roomError.textContent = '';   // alter Lobby-Hinweis gehört nicht in den nächsten Raum
  stopTimer();
  stopTransition();
  hideAllViews();
  joinView.classList.remove('hidden');
  joinError.textContent = errorText;
  joinButton.disabled = false;
}

function showRoomView() {
  hideAllViews();
  roomView.classList.remove('hidden');
}

function renderRoom(room) {
  currentRoom = room;
  document.getElementById('roomCode').textContent = room.code;
  playerList.innerHTML = '';

  room.players.forEach((player) => {
    const box = document.createElement('div');
    box.className = 'player-box' + (player.id === socket.id ? ' own' : '');

    const text = document.createElement('div');
    text.className = 'player-text';

    const name = document.createElement('div');
    name.className = 'player-name';
    name.textContent = player.name;   // textContent: kein HTML aus Namen
    text.appendChild(name);

    const subtitleParts = [];
    if (player.isHost) subtitleParts.push('Host');
    if (player.id === socket.id) subtitleParts.push('Du');
    if (player.connected === false) subtitleParts.push('Verbindung getrennt');
    if (subtitleParts.length) {
      const subtitle = document.createElement('div');
      subtitle.className = 'player-subtitle';
      subtitle.textContent = subtitleParts.join(' · ');
      text.appendChild(subtitle);
    }

    // Nur der eigene Farbkreis ist anklickbar
    const isOwn = player.id === socket.id;
    const circle = document.createElement(isOwn ? 'button' : 'div');
    circle.className = 'color-circle';
    circle.style.backgroundColor = player.color;
    if (isOwn) {
      circle.type = 'button';
      circle.setAttribute('aria-label', 'Farbe wählen');
      circle.onclick = openColorPicker;
    }

    box.append(text, circle);
    playerList.appendChild(box);
  });

  // Offenes Farbauswahl-Popup aktuell halten (z. B. wenn jemand anderes eine Farbe nimmt)
  if (!colorPicker.classList.contains('hidden')) renderColorGrid();

  // "Warte auf Spieler"-Boxen, bis die Mindestanzahl erreicht ist
  const waitingSlots = Math.max(0, MIN_PLAYERS - room.players.length);
  for (let i = 0; i < waitingSlots; i++) {
    const box = document.createElement('div');
    box.className = 'player-box waiting';
    box.innerHTML = '<span class="waiting-text">Warte auf Spieler...</span><div class="spinner"></div>';
    playerList.appendChild(box);
  }
}

function renderColorGrid() {
  const me = currentRoom.players.find((p) => p.id === socket.id);
  const takenColors = currentRoom.players
    .filter((p) => p.id !== socket.id)
    .map((p) => p.color);

  colorGrid.innerHTML = '';
  COLORS.forEach((color) => {
    const isTaken = takenColors.includes(color);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'picker-circle' + (me && me.color === color ? ' selected' : '');
    button.style.backgroundColor = color;
    button.disabled = isTaken;
    button.textContent = isTaken ? '✕' : '';
    button.onclick = () => {
      socket.emit('changeColor', { color });
      closeColorPicker();
    };
    colorGrid.appendChild(button);
  });
}

function openColorPicker() {
  if (!currentRoom) return;
  renderColorGrid();
  colorPicker.classList.remove('hidden');
}

function closeColorPicker() {
  colorPicker.classList.add('hidden');
}

document.getElementById('colorPickerBack').onclick = closeColorPicker;

// ---------- Rundenübergang (wie GameTransitionScreen) ----------

function showTransitionView(game) {
  const roundIndex = game.roundIndex ?? 0;
  const info = ROUND_INFO[game.rounds[roundIndex]] ?? ROUND_INFO.google_maps;
  //Falls null ist roundIndex = 0 und game.rounds = google_maps

  closeColorPicker(); //Falls gerade noch eine Farbe ausgewählt wird
  leaveConfirm.classList.add('hidden');
  hideAllViews();

  document.getElementById('transitionRound').textContent = 'Runde ' + (roundIndex + 1);
  document.getElementById('transitionLogo').src = info.logo;

  // Rundenfarbe für Logo-Fläche und Rahmen
  transitionView.style.setProperty('--round-color', info.color);
  transitionView.style.setProperty('--round-tint', info.color + '33'); // 20 % Deckkraft, wie die Frage-Box

  // Fortschrittspunkte: erledigte und aktuelle Runde in der Rundenfarbe
  const dots = document.getElementById('transitionDots');
  dots.innerHTML = '';
  game.rounds.forEach((_, i) => {
    const dot = document.createElement('div');
    dot.className = 'dot' + (i === roundIndex ? ' active' : '');
    if (i <= roundIndex) dot.style.backgroundColor = info.color;
    dots.appendChild(dot);
  });

  // Klasse kurz entfernen und neu setzen, damit die Logo-Animation jede Runde neu startet
  transitionView.classList.add('hidden');
  void transitionView.offsetWidth;
  transitionView.classList.remove('hidden');
}

function stopTransition() {
  clearTimeout(transitionTimeout);
  transitionTimeout = null;
  transitionView.classList.add('hidden');
}

// ---------- Spiel: eigene Frage beantworten (GameScreen in der App selbst) ----------

function showGameView(game, timerEndsAt) {
  const myIndex = game.players.findIndex((p) => p.id === socket.id);
  const me = game.players[myIndex];
  if (!me) return;

  stopTransition();
  closeColorPicker();
  leaveConfirm.classList.add('hidden');
  hideAllViews();
  gameView.classList.remove('hidden');

  // Eigene Farbe als Akzent (Frage-Box, Timer-Ring, Auswahl)
  gameView.style.setProperty('--player-color', me.color);
  document.getElementById('questionBox').style.backgroundColor = me.color + '33'; // 20 % Deckkraft
  timerRing.setAttribute('stroke', me.color);

  document.getElementById('gameTitle').textContent = 'Du bist dran!';
  document.getElementById('questionText').textContent = game.questions[myIndex] ?? '';

  answerSubmitted = false;
  selectedFacebookOption = null;
  answerInput.value = '';
  gameError.textContent = '';
  submitAnswerButton.disabled = false;
  answerForm.classList.remove('hidden');
  gameWaiting.classList.add('hidden');

  // Facebook-Runde: Antwortmöglichkeiten statt Textfeld
  const fbQuestion = game.facebookQuestions?.[myIndex];
  const isFacebook = Boolean(fbQuestion?.options?.length);
  answerInput.classList.toggle('hidden', isFacebook);
  facebookOptions.classList.toggle('hidden', !isFacebook);
  facebookOptions.innerHTML = '';
  if (isFacebook) {
    fbQuestion.options.forEach((option, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'option-btn';
      button.textContent = option.label;
      button.onclick = () => {
        selectedFacebookOption = index;
        [...facebookOptions.children].forEach((b, i) => b.classList.toggle('selected', i === index));
      };
      facebookOptions.appendChild(button);
    });
  }

  // Nach dem Wiederbeitreten: schon abgeschickt oder Fragephase vorbei → nur noch warten
  const alreadyDone = game.phase !== 'question' || game.submitted?.[myIndex];
  if (alreadyDone) {
    showGameWaiting();
    return;
  }

  startTimer(game.duration, timerEndsAt, questionTimerUi, submitAnswer);
}

// Läuft bis zum Endzeitpunkt des Servers herunter und ruft bei 0 onExpire auf (duration 0 = unbegrenzt)
function startTimer(duration, endsAt, ui, onExpire) {
  stopTimer();
  if (!duration) {
    ui.timer.classList.add('hidden');
    return;
  }
  ui.timer.classList.remove('hidden');

  const totalMs = duration * 1000;
  const end = endsAt ?? Date.now() + totalMs;
  ui.ring.setAttribute('stroke-dasharray', TIMER_CIRCUMFERENCE);

  const tick = () => {
    // nie mehr als die volle Dauer anzeigen (falls der Übergang etwas früher endet)
    const leftMs = Math.max(0, Math.min(totalMs, end - Date.now()));
    ui.text.textContent = Math.ceil(leftMs / 1000);
    ui.ring.setAttribute('stroke-dashoffset', TIMER_CIRCUMFERENCE * (1 - leftMs / totalMs));
    if (leftMs <= 0) {
      stopTimer();
      onExpire();
    }
  };
  tick();
  timerInterval = setInterval(tick, 250);
}

function stopTimer() {
  clearInterval(timerInterval);
  timerInterval = null;
}

function submitAnswer() {
  if (answerSubmitted) showGameWaiting();
  answerSubmitted = true;
  submitAnswerButton.disabled = true;
  gameError.textContent = '';

  const isFacebook = !facebookOptions.classList.contains('hidden');
  const payload = {
    answer: isFacebook ? '' : answerInput.value,
    facebookOption: isFacebook ? (selectedFacebookOption ?? 0) : null,
  };

  socket.timeout(5000).emit('submitAnswer', payload, (err, response) => {
    if (err || !response.ok) {
      // Nicht angekommen: wieder freigeben, damit man es erneut versuchen kann
      answerSubmitted = false;
      submitAnswerButton.disabled = false;
      gameError.textContent = err ? 'Server nicht erreichbar' : response.error;
      return;
    }
    answerForm.classList.add('hidden');
    gameWaiting.classList.remove('hidden');
    document.getElementById('gameTitle').textContent = 'Abgeschickt!';
  });
}

answerForm.addEventListener('submit', (event) => {
  event.preventDefault();
  submitAnswer();
});

// Zeigt erst die Transition und dann die Frage
function enterGame(game, fallbackTransitionMs = DEFAULT_TRANSITION_MS) {
  tallyRun++;
  resultRun++;
  stopConfetti();
  roomError.textContent = '';
  // Der Server schickt die Restzeit inklusive Übergang
  const hasTimer = game.timeLeftMs != null;
  const timerEndsAt = hasTimer ? Date.now() + game.timeLeftMs : null;
  const transitionMs = hasTimer ? Math.max(0, game.timeLeftMs - game.duration * 1000) : fallbackTransitionMs;

  clearTimeout(transitionTimeout);
  if (transitionMs > 0 && game.phase === 'question') {
    showTransitionView(game);
    transitionTimeout = setTimeout(() => showGameView(game, timerEndsAt), transitionMs);
  } else {
    showGameView(game, timerEndsAt);
  }
}

socket.on('gameStarted', (game) => enterGame(game));

// Server hat abgeschlossen (alle fertig oder Zeit um): Formular schließen, auf die Antwortphase warten
socket.on('allAnswersSubmitted', () => {
  if (gameView.classList.contains('hidden')) return;
  showGameWaiting();
});

function showGameWaiting() {
  answerSubmitted = true;
  stopTimer();
  questionTimerUi.timer.classList.add('hidden');
  answerForm.classList.add('hidden');
  gameWaiting.classList.remove('hidden');
  document.getElementById('gameTitle').textContent = 'Abgeschickt!';
}

// ---------- Antwortphase (wie AnswerScreen im Online-Modus) ----------

function showAnswerSplash(info) {
  hideAllViews();
  answerSplashView.style.setProperty('--round-color', info.color);
  answerSplashView.style.setProperty('--round-secondary', info.secondary);
  answerSplashView.style.setProperty('--round-tertiary', info.tertiary);
  document.getElementById('splashLogo').src = info.logo;

  // Klasse kurz entfernen und neu setzen, damit die Animationen neu starten
  void answerSplashView.offsetWidth;
  answerSplashView.classList.remove('hidden');
}

function showAnswerWaiting() {
  responseSubmitted = true;
  responseForm.classList.add('hidden');
  answerWaiting.classList.remove('hidden');
  document.getElementById('answerTitle').textContent = 'Abgeschickt!';
}

function showAnswerView(game, myIndex, timerEndsAt) {
  const me = game.players[myIndex];
  const isFacebook = game.rounds[game.roundIndex] === 'facebook';

  stopTransition();
  hideAllViews();
  answerView.classList.remove('hidden');

  // Eigene Farbe als Akzent (Frage-Knopf, aufgeklappter Bereich, Timer-Ring)
  answerView.style.setProperty('--player-color', me.color);
  answerView.style.setProperty(
    '--player-color-light',
    tinycolor(me.color).lighten(25).brighten(10).toHexString()
  );
  answerTimerUi.ring.setAttribute('stroke', me.color);
  document.getElementById('responseBox').style.backgroundColor = me.color + '33';

  // Spieler myIndex kommentiert die Antwort von Spieler shuffledIndices[myIndex]
  const answerIndex = game.shuffledIndices[myIndex];
  const imageKey = game.facebookImages?.[answerIndex];
  const answerImage = document.getElementById('answerImage');
  const answerBubble = document.getElementById('answerBubble');

  answerImage.classList.toggle('hidden', !(isFacebook && imageKey));
  answerBubble.classList.toggle('hidden', isFacebook);
  if (isFacebook && imageKey) answerImage.src = 'facebook_images/' + imageKey + 'Image.png';
  document.getElementById('answerBubbleText').textContent = game.answers[answerIndex] ?? '';

  // Facebook: Name des Spielers, dessen Bild es ist, vor den Antworttext
  const author = game.players[answerIndex]?.name ?? '';
  document.getElementById('answerPrompt').textContent =
    (isFacebook ? author + ' ' : '') + (game.answerPrompt ?? '');

  responseSubmitted = false;
  responseInput.value = '';
  answerError.textContent = '';
  submitResponseButton.disabled = false;
  responseForm.classList.remove('hidden');
  answerWaiting.classList.add('hidden');
  document.getElementById('answerTitle').textContent = 'Du bist dran!'; 

  // Nach dem Wiederbeitreten: schon abgeschickt oder Antwortphase vorbei → nur noch warten
  if (game.phase !== 'answer' || game.responseSubmitted?.[myIndex]) {
    document.getElementById('answerTitle').textContent = 'Abgeschickt!';
    showAnswerWaiting();
    return;
  }

  startTimer(game.duration, timerEndsAt, answerTimerUi, submitResponse);
}

// Zeigt erst die "Geschafft!"-Einblendung (falls noch nicht vorbei) und dann die zugeloste Antwort
function enterAnswerPhase(game, fallbackIntroMs = ANSWER_INTRO_MS) {
  const myIndex = game.players.findIndex((p) => p.id === socket.id);
  if (myIndex === -1) return;

  const info = ROUND_INFO[game.rounds[game.roundIndex]] ?? ROUND_INFO.google_maps;
  const hasTimer = game.timeLeftMs != null;
  const timerEndsAt = hasTimer ? Date.now() + game.timeLeftMs : null;
  const introMs = hasTimer ? Math.max(0, game.timeLeftMs - game.duration * 1000) : fallbackIntroMs;

  stopTimer();
  closeColorPicker();
  leaveConfirm.classList.add('hidden');
  clearTimeout(transitionTimeout);

  if (introMs > 0 && game.phase === 'answer') {
    showAnswerSplash(info);
    transitionTimeout = setTimeout(() => showAnswerView(game, myIndex, timerEndsAt), introMs);
  } else {
    showAnswerView(game, myIndex, timerEndsAt);
  }
}

function submitResponse() {
  if (responseSubmitted) return;
  responseSubmitted = true;
  submitResponseButton.disabled = true;
  answerError.textContent = '';

  socket.timeout(5000).emit('submitResponse', { response: responseInput.value }, (err, response) => {
    if (err || !response.ok) {
      // Nicht angekommen: wieder freigeben, damit man es erneut versuchen kann
      responseSubmitted = false;
      submitResponseButton.disabled = false;
      answerError.textContent = err ? 'Server nicht erreichbar' : response.error;
      return;
    }
    showAnswerWaiting();
  });
}

function showEvaluationWaiting(){
  stopTimer();
  answerTimerUi.timer.classList.add('hidden');
  stopTransition();
  hideAllViews();
  evaluationView.classList.remove('hidden');
}

// ---------- Votingphase ----------

socket.on('votingPhaseStarted', (game) => showVotingView(game));
socket.on('allVotesSubmitted', (game) => showVoteResults(game));

// Spielerbilder in derselben Reihenfolge wie COLORS (COLOR_IMAGES in colors.js); Index 8 = grau
const PLAYER_IMAGES = [
  'red', 'orange', 'yellow', 'green', 'lightblue', 'blue', 'purple', 'pink', 'grey',
].map((name) => 'players/' + name + 'Player.png');

function playerImage(color) {
  const index = COLORS.indexOf(color);
  return PLAYER_IMAGES[index === -1 ? 8 : index];
}

// Datum wie getCurrentDateTime im EvaluationScreen
function currentDateTime() {
  const now = new Date();
  const date = now.toLocaleDateString('de-DE', { day: '2-digit', month: 'long', year: 'numeric' });
  const time = now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return date + ', ' + time + ' Uhr';
}

// Kleiner DOM-Baukasten: el('div', 'klasse', [kinder] | 'text')
function el(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (typeof content === 'string') node.textContent = content;   // textContent: kein HTML aus Antworten
  else if (Array.isArray(content)) node.append(...content.filter(Boolean));
  return node;
}

// Ionicons wie in der App (gleiche Schriftdatei aus @expo/vector-icons, Codes aus glyphmaps/Ionicons.json)
const ION_GLYPHS = {
  'pause': 0xf493,
  'volume-high': 0xf613,
  'menu': 0xf451,
  'search': 0xf55f,
  'cart-outline': 0xf203,
  'chatbubble-outline': 0xf215,
  'share-social-outline': 0xf575,
  'trophy': 0xf601,
};

function icon(name, size, className = '') {
  const node = el('span', 'ion ' + className, String.fromCodePoint(ION_GLYPHS[name]));
  node.style.fontSize = size + 'px';
  node.setAttribute('aria-hidden', 'true');
  return node;
}

function avatar(src, className) {
  const img = el('img', 'ev-avatar ' + className);
  img.src = src;
  img.alt = '';
  return img;
}

// Wie AutoSizeText: Box mit fester Größe, Schrift wird so groß wie möglich (siehe fitText)
function fitBox(className, text, min, max, center = false) {
  const box = el('div', 'fit ' + className + (center ? ' fit-center' : ''), [el('p', 'fit-text', text)]);
  box.dataset.min = min;
  box.dataset.max = max;
  return box;
}

function fitText(box) {
  const text = box.firstElementChild;
  let lo = Number(box.dataset.min);
  let hi = Number(box.dataset.max);
  let best = lo;
  while (lo <= hi) {
    const size = (lo + hi) >> 1;
    text.style.fontSize = size + 'px';
    // passt, wenn nichts unten herausragt und kein Wort breiter als die Box ist
    const fits = text.offsetHeight <= box.clientHeight && text.scrollWidth <= box.clientWidth + 0.5;
    if (fits) { best = size; lo = size + 1; } else { hi = size - 1; }
  }
  text.style.fontSize = best + 'px';
}

function fitAllVoteTexts() {
  if (votingView.classList.contains('hidden')) return;
  voteList.querySelectorAll('.fit').forEach(fitText);
}

window.addEventListener('resize', fitAllVoteTexts);
document.fonts?.ready.then(fitAllVoteTexts);

// Ein Beitrag im Look der jeweiligen Runde – Aufbau und Maße wie renderCardContent im EvaluationScreen
// (ohne die ausgedachten Statistiken und Icons)
function buildVoteCardContent(round, { player, answer, response, image, color, light }) {
  const name = (cls) => {
    const node = el('p', 'ev-name ' + cls, player.name);
    node.style.color = color;
    return node;
  };
  const avatarImg = (cls) => avatar(playerImage(player.color), cls);
  const tinted = (node, prop, value) => { node.style[prop] = value; return node; };

  switch (round) {
    case 'reddit':
      return el('div', 'ev ev-reddit', [el('div', 'reddit-inner', [
        el('div', 'reddit-post', [
          el('div', 'reddit-header', [
            avatar(PLAYER_IMAGES[8], 'reddit-avatar'),
            el('div', 'ev-col', [
              el('p', 'reddit-username', '████'),
              fitBox('reddit-date', currentDateTime(), 10, 18),   // einzeilig, schrumpft wie adjustsFontSizeToFit
            ]),
          ]),
          fitBox('reddit-title', response, 16, 50),
          el('div', 'reddit-actions', [
            el('span', '', '👍 Like'), el('span', '', '💬 Kommentar'), el('span', '', '↗ Teilen'),
          ]),
        ]),
        el('div', 'reddit-divider'),
        el('div', 'ev-comment reddit-comment', [
          avatarImg('reddit-comment-avatar'),
          el('div', 'ev-col', [name('reddit-comment-name'), fitBox('', answer, 10, 50)]),
        ]),
      ])]);

    case 'youtube':
      return el('div', 'ev ev-youtube', [
        tinted(el('div', 'yt-bar', [
          icon('pause', 28, 'yt-icon'),
          icon('volume-high', 28, 'yt-icon'),
          el('div', 'yt-track', [
            tinted(el('div', 'yt-fill'), 'backgroundColor', light),
            tinted(el('div', 'yt-thumb'), 'backgroundColor', light),
          ]),
        ]), 'backgroundColor', color),
        el('div', 'yt-title', [fitBox('', response, 10, 50)]),
        el('div', 'ev-comment yt-channel', [
          avatarImg('yt-avatar'),
          el('div', 'ev-col', [name('yt-name'), fitBox('', answer, 10, 50)]),
        ]),
      ]);

    case 'linkedin':
      return el('div', 'ev ev-linkedin', [
        el('div', 'ev-comment li-header', [
          avatarImg('li-avatar'),
          el('div', 'ev-col', [
            name('li-name'),
            el('p', 'li-recommends', 'empfiehlt'),
            fitBox('', response, 10, 50),
          ]),
        ]),
        tinted(el('div', 'li-quote', [
          el('span', 'li-mark', '❝'),
          fitBox('li-quote-text', answer, 10, 50, true),
          el('span', 'li-mark li-mark-end', '❞'),
        ]), 'backgroundColor', color),
      ]);

    case 'tagesschau': {
      const news = tinted(el('span', 'ts-news', 'NEWS'), 'color', color);
      return el('div', 'ev ev-tagesschau', [
        el('div', 'ts-nav', [
          tinted(el('div', 'ts-logo', [news, el('span', 'ts-today', 'Today')]), 'backgroundColor', light),
          tinted(el('div', 'ts-items', [
            el('span', '', 'Welt'), el('span', '', 'Geld'), el('span', '', 'Essen'),
          ]), 'backgroundColor', color),
        ]),
        el('div', 'ts-headline', [
          fitBox('ts-headline-box', response, 16, 50),
          el('p', 'ev-meta ts-date', currentDateTime()),
        ]),
        el('div', 'ev-comment ts-comment', [
          avatarImg('ts-avatar'),
          el('div', 'ev-col', [name('ts-name'), fitBox('', answer, 16, 30)]),
        ]),
      ]);
    }

    case 'gutefrage': {
      const title = tinted(el('p', 'gf-header-title', 'Frag ' + player.name + ' etwas!'), 'color', light);
      return el('div', 'ev ev-gutefrage', [
        tinted(el('div', 'gf-header', [title]), 'backgroundColor', color),
        el('div', 'gf-question', [
          tinted(el('div', 'gf-time-bar'), 'backgroundColor', light),
          el('div', 'gf-question-row', [fitBox('', response, 10, 50, true)]),
        ]),
        el('div', 'ev-comment gf-answer', [
          avatarImg('gf-avatar'),
          el('div', 'ev-col', [name('gf-name'), fitBox('', answer, 10, 50)]),
        ]),
      ]);
    }

    case 'gofundme':
      return el('div', 'ev ev-gofundme', [
        tinted(el('div', 'gfm-header', [
          el('div', '', [el('span', 'gfm-go', 'Go'), el('span', 'gfm-fundme', 'FundMe')]),
          icon('menu', 30, 'ion-white'),
        ]), 'backgroundColor', color),
        el('div', 'gfm-title', [fitBox('', response, 10, 50)]),
        el('div', 'gfm-action-row', [
          tinted(el('span', 'gfm-button', 'JETZT\nHELFEN'), 'backgroundColor', light),
        ]),
        el('div', 'ev-comment gfm-comment', [
          avatarImg('gfm-avatar'),
          el('div', 'ev-col', [name('gfm-name'), fitBox('', answer, 10, 50)]),
        ]),
      ]);

    case 'twitter': {
      const hashtag = fitBox('tw-hashtag', response, 10, 40);
      hashtag.style.color = color;
      return el('div', 'ev ev-twitter', [
        el('div', 'ev-comment tw-header', [
          avatarImg('tw-avatar'),
          el('div', 'ev-col', [name('tw-name'), fitBox('', answer, 10, 40)]),
        ]),
        hashtag,
      ]);
    }

    case 'ebay':
      return el('div', 'ev ev-ebay', [
        tinted(el('div', 'eb-bar', [
          el('div', 'eb-search', [
            el('span', 'eb-placeholder', 'Wonach suchst du?'),
            tinted(el('div', 'eb-search-button', [icon('search', 20, 'ion-white')]), 'backgroundColor', light),
          ]),
          icon('cart-outline', 30, 'ion-white eb-cart-icon'),
        ]), 'backgroundColor', color),
        el('div', 'eb-title', [fitBox('', response, 10, 40)]),
        el('div', 'eb-action-row', [el('span', 'eb-cart', 'IN DEN WARENKORB')]),
        el('div', 'ev-comment eb-comment', [
          avatarImg('eb-avatar'),
          el('div', 'ev-col', [name('eb-name'), fitBox('', answer, 10, 35)]),
        ]),
      ]);

    case 'facebook': {
      const photo = el('img', 'fb-image');
      photo.alt = '';
      if (image) photo.src = image;
      photo.addEventListener('load', fitAllVoteTexts);   // Bild ändert die Höhe → Text neu einpassen
      return el('div', 'ev ev-facebook', [
        photo,
        el('div', 'ev-comment fb-caption', [
          avatarImg('fb-avatar'),
          el('div', 'ev-col', [name('fb-name'), fitBox('', response, 10, 35)]),
        ]),
        el('div', 'fb-action-row', [
          icon('chatbubble-outline', 22, 'ion-grey'),
          icon('share-social-outline', 22, 'ion-grey fb-share'),
        ]),
      ]);
    }

    default: // google_maps
      return el('div', 'ev ev-maps', [
        tinted(el('div', 'maps-top', [avatarImg('maps-avatar'), name('maps-name')]), 'backgroundColor', light),
        el('div', 'maps-content', [
          fitBox('maps-answer', answer, 10, 50),
          el('p', 'ev-meta', currentDateTime()),
          el('p', 'ev-meta maps-label', 'Eingecheckt bei:'),
          el('div', 'maps-location', [el('span', 'maps-pin', '📍'), fitBox('', response, 10, 50)]),
        ]),
      ]);
  }
}

function showVotingView(game){
  const myIndex = game.players.findIndex((p) => p.id === socket.id);
  const me = game.players[myIndex];
  if (!me) return;

  stopTimer();
  stopTransition();
  hideAllViews();
  voteWaiting.classList.add('hidden');
  votingHint.classList.remove('hidden');
  votingView.classList.remove('hidden');
  votingContent.classList.remove('hidden');
  document.getElementById('votingTitle').textContent = 'Abstimmen';
  window.scrollTo(0, 0);
  votingTimerUi.ring.setAttribute('stroke', me.color);

  voteList.innerHTML = '';
  voteError.textContent = '';
  voteSubmitted = false;

  const hasTimer = game.timeLeftMs != null;
  const timerEndsAt = hasTimer ? Date.now() + game.timeLeftMs : null;

  const round = game.rounds[game.roundIndex];

  game.evaluationOrder.forEach((entry) => {
    const answerIndex = game.shuffledIndices[entry];
    const author = game.players[answerIndex];
    const imageKey = game.facebookImages?.[answerIndex];

    const item = el('div', 'vote-item');
    const button = el('button', 'vote-card');
    button.type = 'button';

    button.appendChild(buildVoteCardContent(round, {
      player: author,
      answer: game.answers[answerIndex] ?? '',
      response: game.responses[entry] ?? '',
      image: imageKey ? 'facebook_images/' + imageKey + 'Image.png' : null,
      color: author.color,
      light: tinycolor(author.color).lighten(25).brighten(10).toHexString(),
    }));
    item.appendChild(button);

    if (entry === myIndex) {
      button.disabled = true;
      item.appendChild(el('p', 'vote-own', 'Deine eigene Karte'));
    } else {
      button.setAttribute('aria-label', 'Für ' + author.name + ' abstimmen');
      button.onclick = () => submitVote(entry);
    }

    voteList.appendChild(item);
  });

  // erst messen, wenn die Karten sichtbar im Layout sind
  requestAnimationFrame(fitAllVoteTexts);
  startTimer(game.votingDuration, timerEndsAt, votingTimerUi, () => {voteSubmitted = true});

  if (game.voteSubmitted?.[myIndex]) {
    showVoteWaiting();
  }
}

function submitVote(entryIndex) {
  if (voteSubmitted) return;
  voteSubmitted = true;

  socket.timeout(5000).emit('submitVote', { voteIndex: entryIndex }, (err, response) => {
    if (err || !response.ok) {
      voteSubmitted = false;
      voteError.textContent = err ? 'Server nicht erreichbar' : response.error;
      window.scrollTo({ top: 0, behavior: 'smooth' });   // Fehler steht oben in der Kopfkarte
      return;
    }
    showVoteWaiting();
  });
}

function showVoteWaiting(){
  stopTimer();
  stopTransition();
  votingTimerUi.timer.classList.add('hidden');
  votingContent.classList.add('hidden');
  votingHint.classList.add('hidden');
  voteError.textContent = '';
  voteWaiting.classList.remove('hidden');
  document.getElementById('votingTitle').textContent = "Abgestimmt!";
  window.scrollTo(0, 0);
}

// Gleiche Werte wie POINTS_PER_VOTE/POINTS_PER_BURN in src/constants/stats.js (der Browser kann die App-Datei nicht importieren)
const POINTS_PER_VOTE = 80;
const POINTS_PER_BURN = 30;
let tallyRun = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Zeiten wie im EvaluationScreen (startTally / runTally / playTallyReveal)
const TALLY_START_MS = 900 + 500;   // 900 ms Verzögerung + 500 ms Zurückspulen zu Karte 0 (wie beim Host)
const THUMB_STAGGER_MS = 180;       // Abstand zwischen zwei 👍
const THUMB_SPRING_MS = 1330;       // so lange braucht die letzte 👍-Feder (friction 4 / tension 140), bis sie ruht
const POINTS_TOTAL_MS = 350 + 200 + 900 + 3000;   // Leiste einfahren + Pause + Hochzählen + Stehenlassen
// Kartenwechsel: in der App eine Scroll-Bewegung von 350 ms → hier 175 ms raus + 175 ms rein
const CARD_OUT_MS = 175;
const CARD_IN_MS = 175;

async function showVoteResults(game) {
  const run = ++tallyRun;
  stopTimer();
  stopTransition();
  hideAllViews();
  tallyView.classList.remove('hidden');

  const round = game.rounds[game.roundIndex];
  const order = game.evaluationOrder;

  for (let k = 0; k < order.length; k++) {
    if (run !== tallyRun) return;
    const entry = order[k];
    const votes = game.votes[entry] ?? 0;

    tallyProgress.textContent = `Karte ${k + 1} von ${order.length}`;
    // Wrapper ohne overflow:hidden, damit die Pille oben rechts über den Kartenrand ragen kann
    const card = buildTallyCard(game, round, entry);
    const item = el('div', 'tally-item', [card]);
    tallyStage.replaceChildren(item);
    card.querySelectorAll('.fit').forEach(fitText);

    // erste Karte: Startverzögerung; danach nur noch das Reinpoppen (zweite Hälfte des Wechsels)
    await sleep(k === 0 ? TALLY_START_MS : CARD_IN_MS);
    item.appendChild(buildThumbs(votes));
    // 👍 nacheinander, dann warten, bis die letzte Feder ausgeschwungen ist (bei 0 Stimmen sofort weiter)
    await sleep(votes ? (votes - 1) * THUMB_STAGGER_MS + THUMB_SPRING_MS : 0);
    // Punkteleiste unter der Karte (wie tallyPointsBox), zählt nach 350 + 200 ms los
    const points = buildPoints(game, entry, votes);
    tallyStage.appendChild(points);
    await sleep(POINTS_TOTAL_MS);

    // letzte Karte bleibt stehen, danach direkt weiter (wie onShowResult)
    if (k < order.length - 1) {
      item.classList.add('leaving');     // Karte fliegt raus (erste Hälfte des Wechsels)
      points.classList.add('leaving');   // Leiste blendet gleichzeitig aus
      await sleep(CARD_OUT_MS);
    }
  }
  if (run === tallyRun) showGameResults(game);
}

function buildTallyCard(game, round, entry){
  const answerIndex = game.shuffledIndices[entry];
  const author = game.players[answerIndex];
  const imageKey = game.facebookImages?.[answerIndex];
  const card = el('div', 'vote-card tally-card');

  card.appendChild(buildVoteCardContent(round, {
    player: author,
    answer: game.answers[answerIndex] ?? '',
    response: game.responses[entry] ?? '',
    image: imageKey ? 'facebook_images/' + imageKey + 'Image.png' : null,
    color: author.color,
    light: tinycolor(author.color).lighten(25).brighten(10).toHexString(),
  }));

  return card;
}

function buildThumbs(votes) {
  const pill = el('div', 'tally-pill');

  if (votes === 0) {
    pill.appendChild(el('p', 'tally-no-votes', 'Keine Stimmen'));
    return pill;
  }

  for (let j = 0; j < votes; j++) {
    const thumb = el('span', 'tally-thumb', '👍');
    thumb.style.animationDelay = j * THUMB_STAGGER_MS + 'ms';
    pill.appendChild(thumb);
  }
  return pill;
}

function buildPoints(game, entry, votes) {
  const responseAuthor = game.players[entry];
  const answerAuthor = game.players[game.shuffledIndices[entry]];

  return el('div', 'tally-points', [
    el('p', 'tally-label', 'Punkte'),
    buildChip(responseAuthor, votes * POINTS_PER_VOTE, 'primary'),
    buildChip(answerAuthor, votes * POINTS_PER_BURN, 'secondary'),
  ]);
}

function buildChip(player, points, variant) {
  const value = el('p', 'tally-chip-points', '0');
  const chip = el('div', 'tally-chip ' + variant, [
    el('p', 'tally-chip-name', player.name),
    value,
  ]);
  chip.style.setProperty('--chip-color', player.color);

  // Leiste fährt 350 ms ein, dann 200 ms Pause wie in der App
  setTimeout(() => countUp(value, 0, points, 900), 550);
  return chip;
}

function countUp(node, from, target, duration) {
  const start = performance.now();
  const step = (now) => {
    const t = Math.min((now - start) / duration, 1);
    const eased = 1 - (1 - t) ** 3;               // = Easing.out(Easing.cubic)
    node.textContent = Math.round((target-from) * eased + from);
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---------- Ergebnisse (Zwischenstand wie im ResultScreen) ----------

const RESULT_ROW_HEIGHT = 72;     // ROW_HEIGHT im ResultScreen
let resultRun = 0;                // zum Abbrechen, wie tallyRun

// Rang pro Spielerindex (0 = Platz 1); bei Gleichstand entscheidet der Index – wie rankOf in der App
function rankOf(points) {
  const rank = [];
  points
    .map((p, i) => ({ p, i }))
    .sort((a, b) => b.p - a.p || a.i - b.i)
    .forEach((o, r) => { rank[o.i] = r; });
  return rank;
}

function rowOffset(rank) {
  return `translateY(${rank * RESULT_ROW_HEIGHT}px)`;
}

async function showGameResults(game) {
  const run = ++resultRun;
  const isLastRound = game.roundIndex >= game.rounds.length - 1;
  hideAllViews();
  resultView.classList.remove('hidden');
  resultList.replaceChildren();
  resultList.scrollTop = 0;

  // Punkte vor und nach dieser Runde (votes/burns = nur diese Runde)
  const activeTotals = game.players.map((_, i) =>
    game.totalVotes[i] * POINTS_PER_VOTE + game.totalBurns[i] * POINTS_PER_BURN);
  const activePrev = game.players.map((_, i) =>
    (game.totalVotes[i] - game.votes[i]) * POINTS_PER_VOTE +
    (game.totalBurns[i] - game.burns[i]) * POINTS_PER_BURN);

  // In früheren Runden gegangene Spieler hängen hinten an: fester Punktestand, ausgegraut
  const departed = game.departed ?? [];
  const departedPoints = departed.map((d) => d.totalVotes * POINTS_PER_VOTE + d.totalBurns * POINTS_PER_BURN);
  const people = [...game.players, ...departed.map((d) => ({ ...d, left: true }))];
  const totals = [...activeTotals, ...departedPoints];
  const prevTotals = [...activePrev, ...departedPoints];

  const prevRank = rankOf(prevTotals);
  const newRank = rankOf(totals);

  if (isLastRound){
    const ranking = [];
    newRank.forEach((rank, i) => {
      ranking[rank] = { player: people[i], points: totals[i] };
    });
    showPodium(ranking);
    return;
  }

  resultContent.classList.remove('hidden');
  resultHead.classList.remove('hidden');
  podiumContent.classList.add('hidden');

  // Zeilen in Spieler-Reihenfolge; die Platzierung macht nur translateY (wie positions in der App)
  const rows = el('div', 'result-rows');
  rows.style.height = people.length * RESULT_ROW_HEIGHT + 'px';

  const entries = people.map((player, i) => {
    const { name, avatarBox, points } = buildPlayerParts(player, prevTotals[i]);

    const row = el('div', 'resultList-item', [
      el('div', 'listItem-content', [avatarBox, name, points]),
    ]);
    if (player.left) row.classList.add('is-left');   // gegangen: ausgegraut
    row.style.transform = rowOffset(prevRank[i]);   // startet auf dem alten Platz
    rows.appendChild(row);
    return { row, points, avatarBox, i };
  });
  resultList.appendChild(rows);

  // 1. kurz warten, 2. alle Punkte gleichzeitig hochzählen (COUNT_DELAY / COUNT_DURATION)
  await sleep(600);
  if (run !== resultRun) return;
  entries.forEach(({ points, i }) => countUp(points, prevTotals[i], totals[i], 1500));
  await sleep(1500 + 400);
  if (run !== resultRun) return;

  // 3. auf den neuen Platz rutschen; Aufsteiger liegen oben und poppen kurz auf
  entries.forEach(({ row, i }) => {
    const climbs = newRank[i] < prevRank[i];
    row.classList.toggle('climbing', climbs);
    row.style.transform = rowOffset(newRank[i]);
  });
  await sleep(700);
  if (run !== resultRun) return;

  // 4. Pokal für Platz 1
  const winner = entries.find(({ i }) => newRank[i] === 0);
  winner?.avatarBox.appendChild(icon('trophy', 28, 'result-trophy'));

}

function showPodium(ranking){
  
  podiumContent.replaceChildren();
  podiumContent.classList.remove('hidden');
  resultContent.classList.add('hidden');
  resultHead.classList.add('hidden');
  const top3 = ranking.slice(0, 3);
  const rest = ranking.slice(3);

  const podiumBox = el('div', 'podium-box');
  const img = el('img', 'podium-image');
  img.src = 'result/podium.png';
  img.alt = '';
  podiumBox.appendChild(img);
  const PODIUM_CLASSES = ['podium-first', 'podium-second', 'podium-third'];

  top3.forEach((entry, place) => {
    const { name, avatarBox, points } = buildPlayerParts( entry.player, entry.points );
    const podiumPlayer = el('div', 'podium-player ' + PODIUM_CLASSES[place], [avatarBox, name, points]);
    if (entry.player.left) podiumPlayer.classList.add('is-left');
    podiumBox.appendChild(podiumPlayer);
  });

  const list = el('div', 'podium-rest');
  const resultLowerContent = el('div', 'result-lower-content');

  rest.forEach((entry, k) => {
    const { name, avatarBox, points } = buildPlayerParts(entry.player, entry.points );
    const restRow = el('div', 'podium-rest-row', [ el('p', 'podium-placement', (k + 4) + '.'), avatarBox, name, points ]);
    if (entry.player.left) restRow.classList.add('is-left');
    list.appendChild(restRow);
  });

  resultLowerContent.appendChild(list);
  podiumContent.appendChild(podiumBox);
  podiumContent.appendChild(resultLowerContent);
  playConfetti();
}

function buildPlayerParts(player, points){
  const name = el('p', 'result-name', player.name);
  name.style.setProperty('--player-color', player.color);
  const pointsEl = el('p', 'player-points', String(points));
  const avatarBox = el('div', 'result-avatar-box', [avatar(playerImage(player.color), 'player-icon')]);

  return { name, avatarBox, points: pointsEl };
}

function playConfetti(){
  stopConfetti();
  confettiAnim = lottie.loadAnimation({
    container: confettiContainer,
    renderer: 'svg',
    loop: false,
    autoplay: true,
    path: 'result/celebrate.json',
    rendererSettings: { preserveAspectRatio: 'xMidYMid slice' }
  });
}

function stopConfetti() {
  if (confettiAnim) {
    confettiAnim.destroy();
    confettiAnim = null;
  }
}

responseForm.addEventListener('submit', (event) => {
  event.preventDefault();
  submitResponse();
});

socket.on('answerPhaseStarted', (game) => enterAnswerPhase(game));

// Alle Kommentare sind da (oder Zeit um)
socket.on('allResponsesSubmitted', () => {
  showEvaluationWaiting();
});

//Neue Runde
socket.on('nextRoundStarted', (game) => enterGame(game));

// Bei jeder (Neu-)Verbindung: falls wir schon in einem Raum waren, wieder beitreten
socket.on('connect', () => {
  const session = loadSession();
  if (!session) return;

  socket.emit('rejoinRoom', session, (response) => {
    if (!response.ok) {
      clearSession();
      showJoinView(response.error);
      return;
    }
    renderRoom(response.room);
    const phase = response.room.phase;
    if(response.game && (phase === 'result')) {
      showGameResults(response.game);
    } else if(response.game && (phase === 'voting')) {
      showVotingView(response.game);
    } else if (response.game && (phase === 'evaluation')) {
      showEvaluationWaiting();
    } else if (response.game && (phase === 'answer')) {
      enterAnswerPhase(response.game, 0);
    } else if (response.game && phase !== 'lobby') {
      enterGame(response.game, 0);
    } else {
      stopTimer();
      stopTransition();
      showRoomView();
    }
  });
});

joinView.addEventListener('submit', (event) => {
  event.preventDefault();
  joinError.textContent = '';
  joinButton.disabled = true;

  const name = nameInput.value;
  const code = codeInput.value.trim().toUpperCase();

  socket.emit('joinRoom', { name, code }, (response) => {
    if (response.ok) {
      saveSession(response.code, response.playerId);
      showRoomView();
    } else {
      showJoinView(response.error);
    }
  });
});

socket.on('roomUpdate', (room) => {
  renderRoom(room);
});

socket.on('roomClosed', () => {
  clearSession();
  leaveConfirm.classList.add('hidden');
  closeColorPicker();
  showJoinView('Der Host hat den Raum geschlossen');
});

// ---------- Hinweis: ein Mitspieler hat das Spiel verlassen ----------
const leaveToast = document.getElementById('leaveToast');
let leaveToastTimeout = null;

function showLeaveToast(text) {
  leaveToast.textContent = text;
  leaveToast.classList.add('visible');
  clearTimeout(leaveToastTimeout);   // kommt schnell ein zweiter Hinweis, startet die Zeit neu
  leaveToastTimeout = setTimeout(() => leaveToast.classList.remove('visible'), 4000);
}

socket.on('playerLeft', ({ name } = {}) => {
  showLeaveToast(name + ' hat das Spiel verlassen');
});

// Texte zu den Gründen, die der Server bei 'returnedToLobby' mitschicken kann
const LOBBY_REASONS = {
  tooFewPlayers: 'Nicht genug Spieler',
};

socket.on('returnedToLobby', (data) => {
  tallyRun++;
  resultRun++;
  stopConfetti();
  stopTimer();
  stopTransition();
  roomError.textContent = LOBBY_REASONS[data?.reason] ?? '';
  showRoomView();
});

socket.on('disconnect', () => {
  const inRoom = ALL_VIEWS.some((view) => view !== joinView && !view.classList.contains('hidden'));
  if (inRoom) {
    closeColorPicker();
    // Socket.IO verbindet automatisch neu, danach tritt 'connect' wieder bei
    showJoinView(loadSession() ? 'Verbindung verloren – verbinde neu...' : 'Verbindung zum Server verloren');
  }
});

document.getElementById('leaveButton').onclick = () => {
  leaveConfirm.classList.remove('hidden');
};

document.getElementById('confirmNo').onclick = () => {
  leaveConfirm.classList.add('hidden');
};

document.getElementById('confirmYes').onclick = () => {
  leaveConfirm.classList.add('hidden');
  clearSession();
  socket.emit('leaveRoom');
  showJoinView();
};
