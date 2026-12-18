import { content, token } from '@eb/math-reading';

export const profile = () => ({
  symbols: new Map([['gcd', '最大公因数'], ['≡', '同余于'], ['⋅', '乘']]),
  interpret(nodes, i) {
    const node = nodes[i];
    if (token(node) === '∣') return { rule: 'divides', text: '整除', length: 1 };
    if (node.tagName === 'mrow' && content(node) === 'mod')
      return { rule: 'modulus', text: '模', length: 1 };
  },
});
export const readingContext = (_formula, page) => ({ page });
export const notes = [];
