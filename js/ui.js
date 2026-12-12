// Gemeinsame Bausteine: freundliche leere Zustände, Platzhalter-Kästen (Skeletons)
import { h } from './util.js';

/** Leerer Zustand: Symbol, eine Überschrift, ein kurzer Satz, optional ein Knopf */
export function emptyState({ icon, title, text, action }) {
  return h('div', { class: 'empty' },
    icon ? h('div', { class: 'empty-ic', html: icon }) : null,
    h('b', {}, title), text ? h('p', {}, text) : null,
    action ? h('button', { class: 'btn primary', id: action.id, onclick: action.onclick }, action.label) : null);
}

/** Platzhalter, solange eine Ansicht lädt (kein leerer Bildschirm) */
export function skeleton(rows = 5) {
  return h('div', { class: 'skel', 'aria-hidden': 'true' },
    h('div', { class: 'sk-title' }),
    h('div', { class: 'sk-chips' }, h('i'), h('i'), h('i')),
    ...Array.from({ length: rows }, () => h('div', { class: 'sk-row' })));
}
