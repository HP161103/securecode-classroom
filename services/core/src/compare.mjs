// Compares a student's previous findings with their current ones.
// A finding is identified by its type + the code around it, NOT its line number,
// because line numbers change when the student edits their code.

const normalize = (text = "") => text.toLowerCase().replace(/\s+/g, " ").trim();
const fingerprint = (f) => `${f.type}|${normalize(f.snippet)}`;

// If the same issue appears twice, give each copy its own key (#1, #2, ...).
function indexFindings(list) {
  const counts = new Map();
  const out = new Map();
  for (const f of list) {
    const fp = fingerprint(f);
    const n = (counts.get(fp) || 0) + 1;
    counts.set(fp, n);
    out.set(`${fp}#${n}`, f);
  }
  return out;
}

export function compare(previous = [], current = []) {
  const prev = indexFindings(previous);
  const curr = indexFindings(current);

  const fixed = [];        // was there before, gone now
  const stillPresent = []; // in both
  const added = [];        // only in the new scan

  for (const [key, f] of prev) {
    if (!curr.has(key)) fixed.push(f);
  }
  for (const [key, f] of curr) {
    if (prev.has(key)) stillPresent.push(f);
    else added.push(f);
  }

  return { fixed, stillPresent, new: added };
}