import { createReader, readingSteps, navigationGroups } from '@eb/math-reading';

// Adapt only the presentation tree to the same reader used by the static preview.
function tree(node) {
  if (node.nodeType === Node.TEXT_NODE) return {value:node.data};
  return {
    source:node,
    tagName:node.localName,
    attrs:Array.from(node.attributes, ({name,value}) => ({name,value})),
    childNodes:Array.from(node.childNodes,tree),
  };
}

function fragment(targets) {
  const math = document.createElementNS('http://www.w3.org/1998/Math/MathML','math');
  math.setAttribute('aria-hidden','true');
  for (const target of targets) {
    if (target.tagName === 'mtd') {
      if (math.childElementCount) {
        const space = document.createElementNS(math.namespaceURI,'mspace');
        space.setAttribute('width','1em');
        math.append(space);
      }
      math.append(...Array.from(target.source.children,n=>n.cloneNode(true)));
    } else math.append(target.source.cloneNode(true));
  }
  return math;
}

function element(tag, text) {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}

export function prepare(panel, prose, rows, { profile, readingContext, notes }) {
  // Opening the dialog moves it out of the settings panel.
  const dialog = panel.querySelector('dialog');
  const page = panel.dataset.page.replace('/index','').split('/').at(-1);
  const formulas = Array.from(prose.querySelectorAll('.katex')).filter(el => !el.closest('.eb-transclude-card'));
  const ready = Array.isArray(rows) && rows.length === formulas.length &&
    rows.every(row => Array.isArray(row) && (row.length === 1 || row.length === 2) &&
      row.every(value => typeof value === 'string' && value.trim()));
  // Development builds and unavailable JSON use the same local rules.
  const reader = ready ? null : createReader(profile,notes.filter(note=>note.page===page));
  const entries = formulas.map((formula,i) => {
    if (ready) {
      const [text,brief=text] = rows[i];
      return {formula,reading:{text,brief}};
    }
    const semantics = formula.querySelector('semantics');
    const tex = semantics.querySelector('annotation').textContent;
    const reading = reader.read(tree(semantics.firstElementChild),tex,readingContext(formula,page));
    return {formula,reading};
  });
  reader?.finish();
  let activeMode = 'original';
  let activeOutline = false;
  let navigation;
  return (mode,outline) => {
    if (mode !== activeMode) {
      for (const entry of entries) {
        const {formula,reading} = entry;
        if (mode === 'original') {
          entry.replacement.remove();
          entry.replacement = null;
          formula.removeAttribute('aria-hidden');
        } else {
          if (!entry.replacement) {
            entry.replacement = element('span','');
            entry.replacement.className = 'eb-sr-only eb-math-text';
          }
          const value = mode === 'brief' ? reading.brief : reading.text;
          if (activeMode === 'original' || reading.brief !== reading.text) {
            entry.replacement.textContent = ' '+value+' ';
          }
          if (activeMode === 'original') {
            formula.setAttribute('aria-hidden','true');
            formula.after(entry.replacement);
          }
        }
      }
      activeMode = mode;
    }
    if (outline === activeOutline) return;
    if (outline) navigation = prepareNavigation(dialog,prose,page,entries,profile);
    else {
      navigation?.();
      navigation = undefined;
    }
    activeOutline = outline;
  };
}

function prepareNavigation(dialog,prose,page,entries,profile) {
  const body = dialog.querySelector('div');
  const previous = dialog.querySelector('[data-prev-formula]');
  const next = dialog.querySelector('[data-next-formula]');
  const position = dialog.querySelector('[data-formula-position]');
  const renderers = new Map();
  const controls = [];
  entries.forEach(({formula,reading},index) => {
    const semantics = formula.querySelector('semantics');
    // Only these MathML elements can yield a group or row boundary.
    if (!semantics.querySelector('mtable,mfrac,msqrt,munder,msub,munderover,msubsup')) return;
    const expr = tree(semantics.firstElementChild);
    const tex = semantics.lastElementChild.textContent;
    const {text,brief} = reading;
    const groups = navigationGroups(expr,tex,profile({page}),true);
    const steps = brief.replace(/\s/g,'').length >= 100 ? readingSteps(brief) : [];
    if (steps.length) {
      const rows = groups.find(g=>g.name==='推导' && g.parts.length===steps.length);
      groups.unshift({context:'',name:'分段阅读',targets:rows?.targets,
        parts:steps.map((s,i)=>['第 '+(i+1)+' 段',s])});
    }
    if (groups.length) {
      const button = element('button','');
      controls.push({formula,button});
      button.type = 'button';
      button.className = 'eb-math-open eb-sr-only';
      button.onfocus = () => {
        formula.classList.add('eb-math-focused');
        formula.scrollIntoView({block:'nearest',inline:'nearest'});
      };
      button.onblur = () => formula.classList.remove('eb-math-focused');
      button.setAttribute('aria-haspopup','dialog');
      const kinds = [...new Set(groups.map(g=>g.name))].join('、');
      button.setAttribute('aria-label','查看结构，本页第 '+(index+1)+' 个公式，'+kinds);
      const expanded = new Set();
      button.onclick = () => showFormula(button);
      renderers.set(button, () => {
        body.replaceChildren();
        const original = formula.cloneNode(true);
        original.classList.remove('eb-math-focused');
        original.setAttribute('aria-hidden','true');
        const preview = element('div','');
        preview.className = 'eb-math-preview';
        preview.append(original);
        const full = document.createElement('details');
        const speech = element('p',text);
        speech.className = 'eb-sr-only';
        full.append(element('summary','查看原式与详读'),preview,speech);
        body.append(full);
        groups.forEach(({context,name,parts,targets},i) => {
          body.append(element('h3',(i+1)+' · '+context+name));
          for (const [j,[label,value]] of parts.entries()) {
            const details = document.createElement('details');
            const reading = element('span',value);
            reading.className = 'eb-sr-only';
            const summary = element('summary',label);
            summary.setAttribute('aria-label',label+'，'+context+name+'，第 '+(i+1)+' 组');
            details.append(summary,reading);
            if (targets) {
              const part = element('div','');
              part.className = 'eb-math-preview';
              part.append(fragment(targets[j]));
              details.append(part);
            } else {
              const progress = document.createElement('progress');
              progress.max = parts.length;
              progress.value = j+1;
              progress.setAttribute('aria-hidden','true');
              details.append(progress);
            }
            body.append(details);
          }
        });
        body.querySelectorAll('details').forEach((detail,i) => {
          detail.open = expanded.has(i);
          detail.addEventListener('toggle', () => {
            if (detail.open) expanded.add(i);
            else expanded.delete(i);
          });
        });
        return kinds;
      });
    }
  });
  // Only one formula participates in sequential Tab navigation. Keep the
  // others in the accessibility tree for screen reader button navigation.
  const buttons = controls.map(entry => entry.button);
  let current;
  function activate(button) {
    if (current) current.tabIndex = -1;
    current = button;
    if (current) current.tabIndex = 0;
  }
  function visibleButtons() {
    return buttons.filter(button => button.getClientRects().length);
  }
  // Closing a native dialog can refocus its original opener before 'close'.
  // Track the formula displayed in the dialog independently of Tab focus.
  let displayed;
  function showFormula(button) {
    const visible = visibleButtons();
    const index = visible.indexOf(button);
    if (index < 0) return;
    displayed = button;
    const kinds = renderers.get(button)();
    previous.setAttribute('aria-disabled',String(index === 0));
    next.setAttribute('aria-disabled',String(index === visible.length-1));
    if (!dialog.open) {
      document.body.append(dialog);
      dialog.showModal();
    }
    position.textContent = '本页可探索公式，第 '+(index+1)+' 个，共 '+visible.length+' 个。'+kinds;
    dialog.scrollTop = 0;
  }
  function move(delta) {
    const visible = visibleButtons();
    const target = visible[visible.indexOf(displayed)+delta];
    if (target) showFormula(target);
  }
  previous.onclick = () => move(-1);
  next.onclick = () => move(1);
  dialog.onclose = () => {
    body.replaceChildren();
    displayed?.focus({preventScroll:true});
    displayed = undefined;
  };
  function refresh() {
    if (!current?.getClientRects().length) activate(visibleButtons()[0]);
  }
  for (const button of buttons) {
    button.tabIndex = -1;
    button.setAttribute('aria-describedby','math-outline-help');
    button.addEventListener('focus', () => activate(button));
    button.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (!['ArrowDown','ArrowUp','Home','End'].includes(event.key)) return;
      event.preventDefault();
      const visible = visibleButtons();
      const index = visible.indexOf(button);
      const next = { ArrowDown:index+1, ArrowUp:index-1, Home:0, End:visible.length-1 };
      visible[next[event.key]]?.focus({preventScroll:true});
    });
  }
  const observer = new MutationObserver(refresh);
  for (const {formula,button} of controls) {
    const text = formula.nextElementSibling;
    const anchor = formula.closest('a,button') ?? (text?.classList.contains('eb-math-text') ? text : formula);
    anchor.after(button);
  }
  if (buttons.length) {
    refresh();
    observer.observe(prose,{subtree:true,attributes:true,attributeFilter:['data-collapsed','hidden','open']});
  }
  return () => {
    observer.disconnect();
    previous.onclick = next.onclick = dialog.onclose = null;
    buttons.forEach(button => button.remove());
  };
}
