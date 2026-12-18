import { attr, children, content, readFormula } from './chinese-math.mjs';

const operators = new Map([['∑','求和'], ['∏','连乘'], ['∫','积分']]);

// Keep the full formula alongside this index. Presentation MathML does not
// reliably delimit the summand or integrand following an operator.
export function navigationGroups(expression, tex, profile = {}, includeTargets = false) {
  const groups = [];
  const speak = node => readFormula(node,tex,{profile}).text;
  function visit(node, context = '', siblings = [], index = -1) {
    const list = children(node);
    const [a,b,c] = list;
    function group(name, parts, targets) {
      groups.push({name,context,parts,...(includeTargets ? {targets} : {})});
    }
    if (node.tagName === 'mfrac') {
      group('分式',[['分子',speak(a)],['分母',speak(b)]],[[a],[b]]);
      visit(a,context+'分子内的');
      visit(b,context+'分母内的');
      return;
    }
    if (node.tagName === 'msqrt') group('平方根',[['根号内',speak({...node,tagName:'mrow'})]],[list]);
    if (['munder','msub','munderover','msubsup'].includes(node.tagName) && a.tagName === 'mo') {
      const name = operators.get(content(a));
      if (name) {
        const parts = [];
        if (content(b).trim()) parts.push([c && content(c).trim() ? '下限' : '下方条件',speak(b)]);
        if (c && content(c).trim()) parts.push(['上限',speak(c)]);
        const targets = [b,c].filter(n=>n && content(n).trim()).map(n=>[n]);
        // Only accept simple factors up to a definite boundary in this row.
        // In particular, do not guess the scope of sums with + or −.
        const factors = [];
        for (const next of siblings.slice(index+1)) {
          if (next.tagName === 'mspace') continue;
          if (['=', '≤', '≥', '，', '．', ',', ')', '⟩', '}'].includes(content(next))) break;
          if (!['mi','mn','msub','msup','msubsup','mfrac','msqrt'].includes(next.tagName)
              || /[∑∏∫]/.test(content(next))) {
            factors.length = 0;
            break;
          }
          factors.push(next);
        }
        if (factors.length && (name !== '积分' || (factors.length === 1 && factors[0].tagName === 'mi'))) {
          const label = name === '积分' ? '被积函数' : name === '求和' ? '求和项' : '连乘因子';
          parts.push([label,speak({tagName:'mrow',childNodes:factors})]);
          targets.push(factors);
        }
        if (parts.length) group(name,parts,targets);
      }
    }
    if (node.tagName === 'mtable') {
      const align = attr(node,'columnalign') ?? '';
      const rows = list.map(children);
      const width = rows[0]?.length;
      const matrix = align.startsWith('center') && width && !tex.includes('\\begin{gathered}')
        && !/[⋯…⋮⋱]/.test(content(node)) && rows.every(row => row.length === width
          && row.every(cell => content(cell).trim() && !containsTable(cell)));
      if (matrix) {
        const cells = rows.map(row => row.map(speak));
        group('矩阵',[
          ...cells.map((row,i) => ['第 '+(i+1)+' 行',row.map((v,j)=>'第 '+(j+1)+' 列，'+v).join('。')]),
          ...cells[0].map((_,j) => ['第 '+(j+1)+' 列',cells.map((row,i)=>'第 '+(i+1)+' 行，'+row[j]).join('。')]),
        ],[...rows,...rows[0].map((_,j)=>rows.map(row=>row[j]))]);
      } else if (align.startsWith('right left') || align === 'left left') {
        const cases = align === 'left left';
        group(cases ? '分段条件' : '推导', rows.map((row,i) => [
          '第 '+(i+1)+(cases ? ' 种情况' : ' 行'),
          row.filter(cell=>content(cell).trim()).map(speak).join(cases ? '，' : ' '),
        ]),rows);
        rows.forEach((row,i) => row.forEach(cell =>
          visit(cell,context+'第 '+(i+1)+(cases ? ' 种情况内的' : ' 行内的'))));
        return;
      }
    }
    if (node.tagName !== 'mphantom') {
      const row = ['mrow','mtd','mstyle'].includes(node.tagName) ? list : [];
      list.forEach((child,i) => visit(child,context,row,i));
    }
  }
  visit(expression);
  return groups;
}

function containsTable(node) {
  return node.tagName === 'mtable' || children(node).some(containsTable);
}
