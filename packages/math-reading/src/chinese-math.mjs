// Chinese structural reading for mathematics. Input is KaTeX presentation MathML.
export function attr(node, key) {
  return node.attrs?.find(a => a.name === key)?.value;
}
export function content(node) {
  return node.value ?? node.childNodes.map(content).join('');
}
export const children = node => node.childNodes.filter(c => c.tagName);
const symbols = new Map(Object.entries({
  '■':'黑色方块','\\':'反斜线',
  '∗':'星号','⊥':'垂直符号','⊗':'张量积','⊕':'直和','†':'剑号','∏':'连乘',
  'α':'阿尔法','β':'贝塔','φ':'斐','ρ':'柔','π':'派','τ':'陶','ψ':'普西','ϵ':'艾普西隆',
  'δ':'德尔塔','ζ':'泽塔','σ':'西格玛','ω':'欧米伽','ℓ':'手写体小写 l',
  'Γ':'大写伽马','Ω':'大写欧米伽','Λ':'大写拉姆达','Φ':'大写斐','Δ':'大写德尔塔',
  '>':'大于','<':'小于','≈':'约等于','⊆':'包含于','⊇':'包含','⊊':'真包含于',
  '∩':'交','∪':'并','∉':'不属于','∅':'空集','∖':'差集','⟺':'当且仅当','⟹':'推出',
  '^':'帽子','~':'波浪线',';':'分号','!':'阶乘','%':'百分号','#':'井号','∂':'偏微分符号',
  '⏟':'下花括号','ˉ':'横线',det:'行列式',sin:'正弦',arccos:'反余弦',max:'最大值',Im:'虚部',
  '∈':'属于', '→':'到', '↦':'映到', '∘':'复合', '∑':'求和', '∫':'积分',
  '−':'减', '+':'加', '=':'等于', '≠':'不等于', '≥':'大于等于', '≤':'小于等于',
  '×':'乘', '⋅':'点乘', '/':'除以', '∞':'无穷', '′':'撇', 'λ':'拉姆达', 'θ':'西塔',
  '(':'左括号', ')':'右括号', '[':'左方括号', ']':'右方括号', '{':'左花括号', '}':'右花括号',
  '…':'省略', '⋯':'省略', '⋮':'纵向省略', '⋱':'斜向省略', ',':'，', ':':'冒号', '.':'。',
  '⁡':'', span:'张成空间', dim:'维数', cos:'余弦', min:'最小值', Re:'实部',
}));
const join = parts => parts.filter(Boolean).join(' ').replace(/\s+([，。．])/g, '$1');
export const token = n => ['mo','mi'].includes(n.tagName) ? content(n) : '';
const base = n => n.tagName === 'msup' ? children(n)[0] : n;

export function readFormula(expression, tex = '', { brief = false, profile = {} } = {}) {
  const warnings = new Set();
  const rules = new Set();
  const capitals = new Set(brief ? content(expression).match(/[A-Z]/g) : []);
  const atom = node => ['mi','mn'].includes(node.tagName) && /^[a-zA-Zλθ0-9]$/.test(content(node));
  function power(n) {
    if (n.tagName === 'mn' && content(n) === '2') return '的平方';
    if (content(n) === '′') return '撇';
    if (brief && atom(n)) return '上标 ' + read(n);
    return '上标 ' + read(n) + ' 上标结束';
  }
  function row(nodes) {
    const parts = [];
    for (let i = 0; i < nodes.length; i++) {
      const match = profile.interpret?.(nodes,i,read);
      if (match) {
        rules.add(match.rule);
        parts.push(match.text);
        i += match.length - 1;
        continue;
      }
      const mark = token(nodes[i]);
      if (mark === '−' && (!i || ['(', '[', '=', ',', '+', '×'].includes(token(nodes[i-1])))) {
        parts.push('负');
        continue;
      }
      if (!['∥','∣','|','⟨'].includes(mark)) {
        parts.push(read(nodes[i]));
        continue;
      }
      if (mark === '∥' && /\\parallel\b/.test(tex) && attr(nodes[i], 'fence') !== 'true'
          && nodes[i].tagName === 'mo') {
        parts.push('平行于');
        continue;
      }
      const close = mark === '⟨' ? '⟩' : mark;
      let depth = 0;
      let end = i + 1;
      const commas = [];
      for (; end < nodes.length; end++) {
        const t = token(base(nodes[end]));
        if (depth === 0 && t === close) break;
        if (['(','[','{','⟨'].includes(t)) depth++;
        if ([')',']','}','⟩'].includes(t)) depth--;
        if (!depth && t === ',') commas.push(end);
      }
      if (end === nodes.length || end === i + 1 || (mark === '⟨' && commas.length !== 1)) {
        warnings.add('定界符或参数不明确');
        parts.push(mark === '⟨' ? '左尖括号' : mark === '∥' ? '双竖线' : '竖线');
        continue;
      }
      if (mark === '⟨') {
        const [k] = commas;
        const left = row(nodes.slice(i+1,k));
        const right = row(nodes.slice(k+1,end));
        const standalone = i === 0 || ['=', '+', '−', '(', '≤', '≥'].includes(token(nodes[i-1]));
        if (brief && standalone && k === i+2 && end === k+2 && atom(nodes[i+1]) && atom(nodes[k+1])) {
          parts.push(left + ' 与 ' + right + ' 的内积');
        } else {
          parts.push('内积，第一项 ' + left + '，第二项 ' + right + '，内积结束');
        }
      } else {
        const name = mark === '∥' ? '范数' : '绝对值';
        const inside = row(nodes.slice(i+1,end));
        parts.push(end === i+2 ? inside + ' 的' + name : name + '，' + inside + '，' + name + '结束');
      }
      if (nodes[end].tagName === 'msup') parts.push(power(children(nodes[end])[1]));
      i = end;
    }
    return join(parts);
  }
  function table(node) {
    const rows = children(node).map(children);
    if (attr(node,'columnalign')?.startsWith('right left')) {
      return rows.map(cells => join(cells.map(read))).join('。下一行，');
    }
    const width = rows[0].length;
    const dotted = /[⋯…⋮⋱]/.test(content(node));
    const sparse = rows.some(cells => cells.length !== width || cells.some(cell => !content(cell).trim()));
    const nested = rows.flat().some(cell => children(cell).some(c => c.tagName === 'mtable'));
    const description = (dotted || sparse) && profile.dottedTable?.(rows,read);
    if (description) {
      rules.add('省略阵列');
      return description;
    }
    const uncertain = dotted || sparse || nested;
    if (uncertain) warnings.add('省略或分块排版，需确认维度与含义');
    const name = uncertain ? '阵列' : '矩阵';
    const start = uncertain ? '按排版顺序读阵列' : '矩阵，' + rows.length + ' 行 ' + width + ' 列';
    return start + '。' + rows.map((cells,i) => '第 ' + (i+1) + ' 行，' +
      cells.map(cell => read(cell) || '留空').join('，')).join('。') + '，' + name + '结束';
  }

  function read(node) {
    const list = children(node);
    const [a,b,c] = list;
    const t = content(node).trim();
    switch (node.tagName) {
      case 'mstyle': case 'mrow': case 'mtd': case 'mpadded': return row(list);
      case 'mspace': return '';
      case 'mn': case 'mtext': return t.replaceAll('\u2063','').trim();
      case 'mi': case 'mo': {
        if (!t && node.tagName === 'mo') return '';
        if (t === '\\' && tex.includes('\\backslash')) return '去掉';
        if (profile.symbols?.has(t)) {
          rules.add('教材算子');
          return profile.symbols.get(t);
        }
        if (symbols.has(t)) return symbols.get(t);
        if (/^[a-zA-Z]$/.test(t)) {
          const style = {script:'花体',bold:'粗体'}[attr(node,'mathvariant')] ?? '';
          if (brief && !style && /[a-z]/.test(t) && !capitals.has(t.toUpperCase())) return t;
          return style + (/[A-Z]/.test(t) ? '大写 ' : '小写 ') + t;
        }
        warnings.add('未识别符号 ' + t);
        return t;
      }
      case 'msub': case 'msubsup': case 'munderover': {
        if (token(a) === '∣' && !c) return '限制在 '+read(b)+' 上';
        if (!c && a.tagName === 'mrow' && children(a).length > 1
            && token(children(a).at(-1)) === '∣' && tex.includes('\\right|')) {
          return row(children(a).slice(0,-1))+' 限制在 '+read(b)+' 上';
        }
        if (['∫','∑','∏'].includes(token(a)) && c) {
          if (!content(c).trim()) return read(a)+'，下限 '+read(b)+'，';
          return read(a) + '，下限 ' + read(b) + '，上限 ' + read(c) + '，';
        }
        const sub = read(b).replace(/，\s*/g,' 逗号 ');
        return read(a) + ' 下标 ' + sub + (children(b).length > 1 ? ' 下标结束' : '') + (c ? ' ' + power(c) : '');
      }
      case 'msup': {
        const meaning = profile.superscript?.(a,b);
        if (!meaning) return read(a) + ' ' + power(b);
        rules.add(meaning);
        return read(a)+' 的'+meaning;
      }
      case 'mfrac': return '分式，分子 ' + read(a) + '，分母 ' + read(b) + '，分式结束';
      case 'msqrt': return '根号下 ' + row(list) + '，根号结束';
      case 'mphantom': return '';
      case 'munder':
        if (content(b) === '⏟') return '下花括号，'+read(a)+'，下花括号结束';
        return read(a)+'，下方标注 '+read(b)+'，标注结束';
      case 'mover': return '在 ' + read(a) + ' 上方加' + (content(b) === '‾' ? '横线' : read(b));
      case 'mtable': return table(node);
      default:
        warnings.add('未识别结构 ' + node.tagName);
        return list.length ? row(list) : t;
    }
  }
  const text = read(expression).trim();
  if (!text) warnings.add('没有可读内容');
  return { text: text || '请查阅原式', warnings: [...warnings], rules: [...rules] };
}
