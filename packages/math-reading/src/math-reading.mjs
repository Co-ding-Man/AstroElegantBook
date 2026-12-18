import { readFormula } from './chinese-math.mjs';

// Use row boundaries emitted by the reader. Keep all the spoken text intact.
export function readingSteps(brief) {
  if (brief.includes('。下一行，')) return brief.split(/(?<=。)下一行，/);
  if (/。第 2 行，/.test(brief)) return brief.split(/(?<=。)(?=第 \d+ 行，)/);
  return [];
}

// One reader per book build. Match an editor's note only in its original context.
export function createReader(profileFor = () => ({}), notes = []) {
  const used = new Set();
  for (const note of notes) {
    if (['page','tex','context','text'].some(k => typeof note[k] !== 'string' || !note[k].trim())) {
      throw Error('Incomplete reading note in ' + note.page);
    }
  }
  function read(expression, tex, options = {}) {
    const { page, context = '' } = options;
    const matches = notes.filter(n => n.page === page && n.tex === tex && context.includes(n.context));
    const [note] = matches;
    if (matches.length > 1 || used.has(note)) throw Error('Ambiguous reading note in ' + page);
    if (note) used.add(note);
    const render = brief => readFormula(expression, tex, {
      brief, profile: profileFor({ ...options, brief }),
    });
    const full = render(false);
    const short = render(true);
    const rules = note ? [] : [...new Set([...full.rules, ...short.rules])];
    return {
      text: note?.text ?? full.text,
      brief: note?.text ?? short.text,
      source: note ? '局部标注' : rules.length ? '教材规则' : '通用规则',
      rules,
      warnings: [...new Set([...full.warnings, ...short.warnings])],
      automatic: note && full.text,
    };
  }
  function finish() {
    const stale = notes.find(n => !used.has(n));
    if (stale) throw Error('Unmatched reading note in ' + stale.page + ' near ' + stale.context);
  }
  return { read, finish };
}
