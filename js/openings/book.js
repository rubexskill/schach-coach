// Kleines eingebautes Repertoire-Buch: London-System (Weiß) und Caro-Kann (Schwarz).
// Jede Linie ist eine Zugfolge in SAN; hinter „|“ steht die Erklärung für DEINEN Zug (einfach, auf Deutsch).
// Daraus wird beim Start eine Stellungs-Tabelle gebaut (fen4 -> dein Zug + Erklärung).
import { Chess } from '../../vendor/chess.js';

export const SYSTEMS = {
  london: { id: 'london', name: 'London-System', color: 'w', short: 'London' },
  caro: { id: 'caro', name: 'Caro-Kann', color: 'b', short: 'Caro-Kann' },
};

const N = {
  d4: 'Du besetzt die Mitte mit dem d-Bauern. Das ist der Start des London-Systems: Du spielst fast immer die gleichen Züge (d4, Lf4, e3, Sf3, c3, Ld3), egal was der Gegner macht.',
  bf4: 'Der Läufer kommt VOR e3 heraus – sonst sperrst du ihn mit dem e-Bauern ein. Er zielt auf b8 und hilft, das Zentrum zu halten. Das ist das Kennzeichen des London-Systems.',
  e3: 'Stützt den Bauern d4 und öffnet dem Läufer f1 den Weg. Sehr solide.',
  nf3: 'Entwickelt den Springer und kontrolliert e5 und d4. Entwickeln heißt: Figuren schnell ins Spiel bringen.',
  bg3: 'Der Läufer weicht dem Tausch aus und bleibt aktiv. Schlägt Schwarz auf g3, nimmst du mit dem h-Bauern zurück und bekommst eine offene h-Linie.',
  nbd2: 'Der zweite Springer geht nach d2: Er deckt e4 und lässt den c-Bauern frei für c3.',
  c3: 'Typisch London: Die Bauern c3, d4, e3 bilden eine feste „Pyramide“. Außerdem hat die Dame das Feld c2.',
  bd3: 'Die letzte Figur kommt ins Spiel. Der Läufer d3 zielt auf h7 – danach rochierst du. Ein typischer Plan später: Se5.',
  castle: 'Rochade! Dein König ist in Sicherheit und der Turm kommt ins Spiel. Das solltest du immer bald machen.',
  h3: 'Gibt dem Läufer auf f4 ein Rückzugsfeld (h2), falls ein Springer auf h5 oder g4 auftaucht. Ein ruhiger, nützlicher Zug.',
  be2: 'Entwickelt den Läufer und bereitet die Rochade vor.',
  nh4: 'Eine kleine Falle: Der Springer greift den Läufer auf f5 an. Zieht er weg (Lg6), tauschst du den Springer gegen den Läufer und Schwarz bekommt Doppelbauern.',
  bxd6: 'Du tauschst deinen Läufer gegen den starken Läufer von Schwarz. Das ist okay – so verhinderst du, dass er dir die Figur wegnimmt.',

  c6: 'Der Kern des Caro-Kann: Der c-Bauer stützt das Feld d5. So kannst du im nächsten Zug d5 spielen, ohne dass der Bauer ungedeckt ist.',
  d5: 'Jetzt greifst du die Mitte an. Der Bauer d5 ist durch c6 gedeckt – das ist der Unterschied zur französischen Verteidigung.',
  bf5: 'Das Hauptmerkmal: Dein „Problemläufer“ (c8) kommt VOR e6 heraus und wird nicht eingesperrt. Er schaut auf die Diagonale b1–h7.',
  e6: 'Jetzt, wo der Läufer draußen ist, baust du die feste Bauernkette c6–d5–e6 und machst dem König Platz.',
  c5: 'Der typische Konter gegen eine Bauernkette: Du greifst die Spitze der Kette an (d4). So kommst du zu Gegenspiel.',
  nd7: 'Entwickelt den Springer, ohne die Diagonale des Läufers zu blockieren, und deckt e5/f6.',
  ne7: 'Ein Springer auf e7 sperrt dem Läufer c8/f5 nicht den Weg und kann nach g6 oder f5.',
  dxe4: 'Du nimmst den Bauern, dann ist das Zentrum offen. Dein c6-Bauer deckt weiter d5; du kommst später mit …Lf5 an die Diagonale.',
  bg6: 'Der Läufer weicht aus und kontrolliert weiter die lange Diagonale. Schlägt Weiß ihn, nimmst du mit dem h-Bauern zurück und bekommst eine offene h-Linie.',
  h6: 'Verhindert, dass Weiß mit h5 den Läufer jagt und mit h6 etwas Lästiges anstellt. Der Läufer bekommt h7 als sicheres Feld.',
  bh7: 'Der Läufer rettet sich auf h7. Dort ist er sicher und zielt trotzdem auf die lange Diagonale.',
  nf6: 'Entwickelt den Springer mit Druck auf e4/d5 und bereitet die Rochade vor.',
  be7: 'Bereitet die Rochade vor und deckt den König.',
  cxd5: 'Du nimmst mit dem c-Bauern zurück, damit steht dein Bauer auf d5 und du hast ein gesundes Zentrum.',
  nc6: 'Entwickelt den Springer und greift d4 an. Druck auf die Mitte, ohne etwas zu riskieren.',
  bg4: 'Der Läufer geht vor den Bauern e6 heraus und nagelt den Springer f3 an. Typischer Plan: danach e6, Ld6, Rochade.',
  bxf3: 'Tausch: Du holst dir das Läuferpaar-Problem weg und zerstörst den Springer f3. Danach Dxf3 – das ist ruhig und gleich.',
  ld6: 'Der Läufer geht aktiv nach d6. Lxd6 Dxd6 ist für dich in Ordnung.',
  qxd6: 'Du nimmst mit der Dame zurück – ohne Materialverlust. Danach noch rochieren.',
  e5: 'Eine Variante, bei der Schwarz früh in der Mitte etwas Eigenes macht (Fantasy-Variante).',
};

// Weiß: London-System
const LONDON = [
  { name: 'London gegen …d5 mit …Sf6/…e6', moves: ['d4|' + N.d4, 'd5', 'Bf4|' + N.bf4, 'Nf6', 'e3|' + N.e3, 'e6', 'Nf3|' + N.nf3, 'Bd6', 'Bg3|' + N.bg3, 'O-O', 'Nbd2|' + N.nbd2, 'c5', 'c3|' + N.c3, 'Nc6', 'Bd3|' + N.bd3] },
  { name: 'London gegen …Sf6 und …g6', moves: ['d4|' + N.d4, 'Nf6', 'Bf4|' + N.bf4, 'g6', 'e3|' + N.e3, 'Bg7', 'Nf3|' + N.nf3, 'O-O', 'Be2|' + N.be2, 'd6', 'h3|' + N.h3, 'Nbd7', 'O-O|' + N.castle] },
  { name: 'London gegen …c5', moves: ['d4|' + N.d4, 'd5', 'Bf4|' + N.bf4, 'c5', 'e3|' + N.e3, 'Nc6', 'c3|' + N.c3, 'Nf6', 'Nd2|' + N.nbd2, 'e6', 'Ngf3|' + N.nf3, 'Bd6', 'Bxd6|' + N.bxd6, 'Qxd6', 'Bd3|' + N.bd3] },
  { name: 'London gegen …Lf5', moves: ['d4|' + N.d4, 'd5', 'Bf4|' + N.bf4, 'Bf5', 'e3|' + N.e3, 'e6', 'Nf3|' + N.nf3, 'Nf6', 'Nh4|' + N.nh4, 'Bg6', 'Nxg6|Tausch: Du bekommst die Bauernstruktur von Schwarz kaputt (Doppelbauer) und behältst eine gesunde Stellung.', 'hxg6', 'Nd2|' + N.nbd2] },
  { name: 'London gegen …e6', moves: ['d4|' + N.d4, 'e6', 'Bf4|' + N.bf4, 'Nf6', 'e3|' + N.e3, 'd5', 'Nf3|' + N.nf3, 'c5', 'c3|' + N.c3, 'Nc6', 'Nbd2|' + N.nbd2, 'Bd6', 'Bg3|' + N.bg3, 'O-O', 'Bd3|' + N.bd3] },
];

// Schwarz: Caro-Kann gegen 1.e4
const CARO = [
  { name: 'Caro-Kann: Vorstoß-Variante (3.e5)', moves: ['e4', 'c6|' + N.c6, 'd4', 'd5|' + N.d5, 'e5', 'Bf5|' + N.bf5, 'Nf3', 'e6|' + N.e6, 'Be2', 'c5|' + N.c5, 'Be3', 'cxd4|Du tauschst die Spitze der Bauernkette – so öffnest du Linien für deine Figuren.', 'Nxd4', 'Ne7|' + N.ne7, 'O-O', 'Nbc6|' + N.nc6] },
  { name: 'Caro-Kann: klassisch (3.Sc3)', moves: ['e4', 'c6|' + N.c6, 'd4', 'd5|' + N.d5, 'Nc3', 'dxe4|' + N.dxe4, 'Nxe4', 'Bf5|' + N.bf5, 'Ng3', 'Bg6|' + N.bg6, 'h4', 'h6|' + N.h6, 'Nf3', 'Nd7|' + N.nd7, 'h5', 'Bh7|' + N.bh7, 'Bd3', 'Bxd3', 'Qxd3', 'e6|' + N.e6] },
  { name: 'Caro-Kann: Abtauschvariante (3.exd5)', moves: ['e4', 'c6|' + N.c6, 'd4', 'd5|' + N.d5, 'exd5', 'cxd5|' + N.cxd5, 'Bd3', 'Nc6|' + N.nc6, 'c3', 'Nf6|' + N.nf6, 'Bf4', 'Bg4|' + N.bg4, 'Nf3', 'e6|' + N.e6, 'Nbd2', 'Bd6|' + N.ld6, 'Bxd6', 'Qxd6|' + N.qxd6, 'O-O', 'O-O|' + N.castle] },
  { name: 'Caro-Kann: Panov-Angriff (4.c4)', moves: ['e4', 'c6|' + N.c6, 'd4', 'd5|' + N.d5, 'exd5', 'cxd5|' + N.cxd5, 'c4', 'Nf6|' + N.nf6, 'Nc3', 'e6|' + N.e6, 'Nf3', 'Be7|' + N.be7, 'cxd5', 'Nxd5', 'Bd3', 'Nc6|' + N.nc6, 'O-O', 'O-O|' + N.castle] },
  { name: 'Caro-Kann: Zwei Springer (2.Sc3)', moves: ['e4', 'c6|' + N.c6, 'Nc3', 'd5|' + N.d5, 'Nf3', 'Bg4|' + N.bg4, 'h3', 'Bxf3|' + N.bxf3, 'Qxf3', 'e6|' + N.e6, 'd3', 'Nf6|' + N.nf6, 'Bd2', 'Nbd7|' + N.nd7] },
  { name: 'Caro-Kann: Fantasy (3.f3)', moves: ['e4', 'c6|' + N.c6, 'd4', 'd5|' + N.d5, 'f3', 'dxe4|' + N.dxe4, 'fxe4', 'e5|' + N.e5, 'Nf3', 'Bd6', 'Bc4', 'Nf6|' + N.nf6, 'Nc3', 'O-O|' + N.castle] },
];

export const BOOK_LINES = { london: LONDON, caro: CARO };

export const fen4 = (fen) => fen.split(' ').slice(0, 4).join(' ');

let built = null;
/** Stellungs-Tabelle aus den Linien: fen4 -> { uci, san, note, line } für DEINE Züge; dazu Gegnerzüge je Linie */
export function getBook() {
  if (built) return built;
  const mine = { w: new Map(), b: new Map() };
  const lines = [];
  for (const sys of Object.values(SYSTEMS)) {
    for (const ln of BOOK_LINES[sys.id]) {
      const c = new Chess();
      const ucis = []; const sans = []; const notes = {};
      ln.moves.forEach((tok, i) => {
        const [san, note] = tok.split('|');
        const f = fen4(c.fen());
        const mv = c.move(san);
        const uci = mv.from + mv.to + (mv.promotion || '');
        const mine_ = mv.color === sys.color;
        if (mine_) {
          if (!mine[sys.color].has(f)) mine[sys.color].set(f, { uci, san: mv.san, note: note || '', system: sys.id });
          if (note) notes[i] = note;
        }
        ucis.push(uci); sans.push(mv.san);
      });
      lines.push({ system: sys.id, color: sys.color, name: ln.name, ucis, sans, notes });
    }
  }
  built = { mine, lines };
  return built;
}

/** Dein Buchzug in dieser Stellung (oder null) */
export function bookMove(fen, color) {
  return getBook().mine[color].get(fen4(fen)) || null;
}

/** Gegnerzüge, die in den Buch-Linien nach dieser Stellung vorkommen (für Farbe = meine Seite) */
export function bookReplies(fen, color) {
  const b = getBook();
  if (!b.replies) {
    b.replies = { w: new Map(), b: new Map() };
    for (const ln of b.lines) {
      const c = new Chess();
      ln.ucis.forEach((u) => {
        const f = fen4(c.fen()); const mv = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
        if (mv.color !== ln.color) { const m = b.replies[ln.color]; if (!m.has(f)) m.set(f, []); if (!m.get(f).includes(u)) m.get(f).push(u); }
      });
    }
  }
  return b.replies[color].get(fen4(fen)) || [];
}
