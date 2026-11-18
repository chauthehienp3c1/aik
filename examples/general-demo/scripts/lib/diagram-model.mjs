// Pull the boxes, arrows and annotations out of a Mermaid diagram so each one can be matched to a
// cited statement. This is a small pragmatic reader for the four diagram types the style allows
// (flowchart, sequenceDiagram, stateDiagram, erDiagram); it is not a Mermaid parser. Anything it
// cannot read is returned in `unparsed` so the linter says so instead of passing it silently.
import { diagramType, codeLines } from './mermaid.mjs';

const PAIRS = [['[[', ']]'], ['[(', ')]'], ['((', '))'], ['[/', '/]'], ['[\\', '\\]'], ['{{', '}}'], ['[', ']'], ['(', ')'], ['{', '}'], ['>', ']']];
const EDGE_OP = /\s*(<?[-=.~]{2,}[>ox]?)\s*(?:\|([^|]*)\|)?\s*/y;

const clean = (s) => String(s ?? '').replace(/^["'`]|["'`]$/g, '').replace(/<br\s*\/?>/gi, ' ').replace(/\s+/g, ' ').trim();

function newModel(kind) {
  return { kind, nodes: new Map(), edges: [], groups: [], notes: [], attrs: [], unparsed: [] };
}
function addNode(m, id, label) {
  const cur = m.nodes.get(id);
  if (!cur) m.nodes.set(id, { id, label: label ? clean(label) : id });
  else if (label && cur.label === id) cur.label = clean(label);
}

function readNode(s, pos) {
  const idRe = /\s*([A-Za-z0-9_]+)/y;
  idRe.lastIndex = pos;
  const idm = idRe.exec(s);
  if (!idm) return null;
  let p = idRe.lastIndex;
  let label = null;
  for (const [open, close] of PAIRS) {
    if (s.startsWith(open, p)) {
      let q = p + open.length;
      let text;
      if (s[q] === '"') {
        const end = s.indexOf('"', q + 1);
        if (end === -1) return null;
        text = s.slice(q + 1, end);
        q = end + 1;
        while (q < s.length && /\s/.test(s[q])) q++;
        if (!s.startsWith(close, q)) return null;
        p = q + close.length;
      } else {
        const end = s.indexOf(close, q);
        if (end === -1) return null;
        text = s.slice(q, end);
        p = end + close.length;
      }
      label = text;
      break;
    }
  }
  const cls = /:::[\w-]+/y;
  cls.lastIndex = p;
  if (cls.exec(s)) p = cls.lastIndex;
  return { id: idm[1], label, next: p };
}

function readGroup(s, pos) {
  const group = [];
  let p = pos;
  for (;;) {
    const n = readNode(s, p);
    if (!n) return null;
    group.push(n);
    p = n.next;
    const amp = /\s*&\s*/y;
    amp.lastIndex = p;
    if (amp.exec(s)) { p = amp.lastIndex; continue; }
    return { group, next: p };
  }
}

function flowchart(lines) {
  const m = newModel('flowchart');
  for (const raw of lines.slice(1)) {
    const l = raw.trim();
    if (/^(end$|direction\s|style\s|classDef\s|class\s|linkStyle\s|click\s)/.test(l)) continue;
    const sg = /^subgraph\s+(.*)$/.exec(l);
    if (sg) {
      const lab = /\[(.*)\]\s*$/.exec(sg[1]);
      m.groups.push(clean(lab ? lab[1] : sg[1]));
      continue;
    }
    for (let stmt of l.split(';')) {
      stmt = stmt.trim();
      if (!stmt) continue;
      stmt = stmt
        .replace(/(--|==)\s+([^|>\-=][^|]*?)\s+(-->|==>|---|--o|--x)/g, (_, a, t, b) => `${b}|${t}| `)
        .replace(/-\.\s+([^.|][^|]*?)\s+\.->/g, (_, t) => `-.->|${t}| `);
      let g = readGroup(stmt, 0);
      if (!g) { m.unparsed.push(l); continue; }
      let prev = g.group;
      for (const n of prev) addNode(m, n.id, n.label);
      let p = g.next;
      let ok = true;
      for (;;) {
        EDGE_OP.lastIndex = p;
        const op = EDGE_OP.exec(stmt);
        if (!op) break;
        p = EDGE_OP.lastIndex;
        g = readGroup(stmt, p);
        if (!g) { ok = false; break; }
        for (const n of g.group) addNode(m, n.id, n.label);
        for (const a of prev) for (const b of g.group) m.edges.push({ from: a.id, to: b.id, label: clean(op[2]) });
        prev = g.group;
        p = g.next;
      }
      if (!ok || stmt.slice(p).trim() !== '') m.unparsed.push(l);
    }
  }
  return m;
}

function sequence(lines) {
  const m = newModel('sequence');
  const msg = /^([A-Za-z0-9_]+)\s*(-{1,2}>>|-{1,2}>|-{1,2}x|-{1,2}\))\s*[+-]?\s*([A-Za-z0-9_]+)\s*:\s*(.*)$/;
  for (const raw of lines.slice(1)) {
    const l = raw.trim();
    let x;
    if ((x = /^(?:participant|actor)\s+([A-Za-z0-9_]+)(?:\s+as\s+(.+))?$/.exec(l))) addNode(m, x[1], x[2]);
    else if ((x = msg.exec(l))) {
      addNode(m, x[1]);
      addNode(m, x[3]);
      m.edges.push({ from: x[1], to: x[3], label: clean(x[4]) });
    } else if ((x = /^note\s+(?:left of|right of|over)\s+[^:]+:\s*(.*)$/i.exec(l))) m.notes.push(clean(x[1]));
    else if ((x = /^(?:alt|opt|loop|par|critical|break|else|option|and|rect)\b\s*(.*)$/.exec(l))) { if (x[1] && !/^rgb|^rgba/.test(x[1])) m.notes.push(clean(x[1])); }
    else if (/^(end|activate|deactivate|autonumber|title|box|create|destroy)\b/.test(l)) continue;
    else m.unparsed.push(l);
  }
  return m;
}

function state(lines) {
  const m = newModel('state');
  let inNote = false;
  for (const raw of lines.slice(1)) {
    const l = raw.trim();
    let x;
    if (inNote) { if (/^end note\b/i.test(l)) inNote = false; else m.notes.push(clean(l)); continue; }
    if (/^note\s+(?:left of|right of)\s+\S+\s*$/i.test(l)) { inNote = true; continue; }
    if (/^note\s+(?:left of|right of)\s+\S+\s*:/i.test(l)) { m.notes.push(clean(/:\s*(.*)$/.exec(l)[1])); continue; }
    if (l === '}' || /^direction\s/.test(l) || l === '--') continue;
    if ((x = /^state\s+"([^"]*)"\s+as\s+([\w.-]+)\s*\{?$/.exec(l))) { addNode(m, x[2], x[1]); continue; }
    if ((x = /^state\s+([\w.-]+)\s*\{?$/.exec(l))) { addNode(m, x[1]); continue; }
    if ((x = /^(\[\*\]|[\w.-]+)\s*-->\s*(\[\*\]|[\w.-]+)\s*(?::\s*(.*))?$/.exec(l))) {
      for (const id of [x[1], x[2]]) if (id !== '[*]') addNode(m, id);
      m.edges.push({ from: x[1], to: x[2], label: clean(x[3]) });
      continue;
    }
    if ((x = /^([\w.-]+)\s*:\s*(.+)$/.exec(l))) { addNode(m, x[1]); m.notes.push(`${x[1]}: ${clean(x[2])}`); continue; }
    m.unparsed.push(l);
  }
  return m;
}

function er(lines) {
  const m = newModel('er');
  let entity = null;
  for (const raw of lines.slice(1)) {
    const l = raw.trim();
    let x;
    if (entity) {
      if (l === '}') { entity = null; continue; }
      m.attrs.push(`${entity}.${clean(l)}`);
      continue;
    }
    if ((x = /^([A-Za-z_][\w-]*)\s*\{\s*$/.exec(l))) { entity = x[1]; addNode(m, x[1]); continue; }
    if ((x = /^([A-Za-z_][\w-]*)\s+[|}{o]{1,2}(?:--|\.\.)[|}{o]{1,2}\s+([A-Za-z_][\w-]*)\s*(?::\s*(.*))?$/.exec(l))) {
      addNode(m, x[1]);
      addNode(m, x[2]);
      m.edges.push({ from: x[1], to: x[2], label: clean(x[3]) });
      continue;
    }
    if ((x = /^([A-Za-z_][\w-]*)$/.exec(l))) { addNode(m, x[1]); continue; }
    m.unparsed.push(l);
  }
  return m;
}

/** { kind, nodes: Map(id -> {id,label}), edges: [{from,to,label}], groups, notes, attrs, unparsed } or null when the type is not one we read. */
export function diagramModel(text) {
  const t = diagramType(text);
  const lines = codeLines(text);
  const m = t.kind === 'flowchart' ? flowchart(lines) : t.kind === 'sequence' ? sequence(lines) : t.kind === 'state' ? state(lines) : t.kind === 'er' ? er(lines) : null;
  if (m) m.nodes = new Map([...m.nodes].filter(([id]) => id !== '[*]'));
  return m;
}

/** Lowercased words only, so `out_for_delivery`, "Out for delivery" and `out-for-delivery` all match; a plain plural ("tickets") matches its singular. */
const singular = (w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
export const tokens = (s) => ` ${String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').map(singular).join(' ')} `;

export function mentions(unitText, label) {
  const t = tokens(label);
  return t.trim() !== '' && tokens(unitText).includes(t);
}

/**
 * Which boxes and arrows are not mentioned in any of the cited statements.
 * A box is covered when some cited statement names it; an arrow when one statement names both ends.
 * This checks that every element is *mentioned in a cited claim*, not that the claim supports the arrow.
 */
export function uncoveredElements(model, citedTexts) {
  const label = (id) => model.nodes.get(id)?.label ?? id;
  const nodes = [...model.nodes.values()].filter((n) => !citedTexts.some((t) => mentions(t, n.label) || mentions(t, n.id)));
  const edges = model.edges.filter((e) => {
    const ends = [e.from, e.to].filter((id) => id !== '[*]');
    return !citedTexts.some((t) => ends.every((id) => mentions(t, label(id)) || mentions(t, id)));
  });
  return { nodes, edges };
}
