import { io } from 'socket.io-client';
import { SERVER_URL } from './config';

export const socket = io(SERVER_URL, {
  transports: ['websocket'],
  autoConnect: false,   // erst verbinden, wenn jemand "Online" wählt
});

const REQUEST_TIMEOUT = 5000;
// So lange wird höchstens auf den Server gewartet, wenn er gerade erst aufwacht
// (Render schläft nach 15 min ohne Nutzung ein, das Aufwachen dauert ca. 20–60 s)
const CONNECT_TIMEOUT = 60000;

// Alle Anfragen, die gerade auf die Verbindung warten: so können sie abgebrochen werden
const pendingWaits = new Set();

// Wartet, bis der Socket verbunden ist. Ergebnis: 'connected', 'timeout' oder 'cancelled'
const waitForConnection = (timeoutMs) =>
  new Promise((resolve) => {
    if (socket.connected) {
      resolve('connected');
      return;
    }
    if (timeoutMs <= 0) {
      resolve('timeout');
      return;
    }
    // Nach socket.disconnect() (z. B. über den Zurück-Button) versucht Socket.IO es nicht mehr von selbst
    if (!socket.active) socket.connect();

    const finish = (result) => {
      clearTimeout(timer);
      socket.off('connect', onConnect);
      pendingWaits.delete(finish);
      resolve(result);
    };
    const onConnect = () => finish('connected');
    const timer = setTimeout(() => finish('timeout'), timeoutMs);

    socket.on('connect', onConnect);
    pendingWaits.add(finish);
  });

// Bricht alle Anfragen ab, die noch auf die Verbindung warten (z. B. wenn der Spieler zurückgeht).
// Sie liefern dann { ok: false, cancelled: true } und zeigen keine Fehlermeldung an.
export const cancelPendingRequests = () => {
  [...pendingWaits].forEach((finish) => finish('cancelled'));
};

// Schickt eine Anfrage an den Server und wartet auf seine Antwort.
// Gibt immer ein Objekt zurück: die Antwort des Servers ({ ok: true, ... } oder { ok: false, error }),
// { ok: false, unreachable: true }, wenn keine Verbindung besteht bzw. nach 5 s keine Antwort kam,
// oder { ok: false, cancelled: true }, wenn die Anfrage mit cancelPendingRequests() abgebrochen wurde.
//
// waitForServer: true wartet bis zu 60 s darauf, dass der Server erreichbar wird (nur zum Erstellen/Beitreten).
// Mitten im Spiel nicht verwenden: Nach einem Verbindungsabbruch muss zuerst 'rejoinRoom' laufen,
// sonst käme die Anfrage beim Server an, bevor er die neue Verbindung wieder als Spieler kennt.
export const request = async (event, data = {}, { waitForServer = false } = {}) => {
  const connection = await waitForConnection(waitForServer ? CONNECT_TIMEOUT : 0);
  if (connection === 'cancelled') return { ok: false, cancelled: true };
  if (connection !== 'connected') return { ok: false, unreachable: true };

  return new Promise((resolve) => {
    socket.timeout(REQUEST_TIMEOUT).emit(event, data, (err, response) => {
      resolve(err ? { ok: false, unreachable: true } : response);
    });
  });
};
