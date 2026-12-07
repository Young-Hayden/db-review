(function () {
  'use strict';

  const STORE_KEY = 'db-blank-review-v1';
  const FILTERS = [
    { id: 'all', label: '全部' },
    { id: 'new', label: '未复习' },
    { id: 'wrong', label: '错题' },
    { id: 'known', label: '已掌握' },
  ];

  // 把 "{{答案}}" 模板拆成文本片段与答案
  function parse(t) {
    const parts = [];
    const answers = [];
    let last = 0;
    for (const m of t.matchAll(/\{\{(.+?)\}\}/g)) {
      parts.push(t.slice(last, m.index));
      answers.push(m[1]);
      last = m.index + m[0].length;
    }
    parts.push(t.slice(last));
    return { parts, answers };
  }

  function esc(s) {
    return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  function shuffle(items) {
    const a = items.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  const $ = (id) => document.getElementById(id);
  const els = {
    totalQ: $('total-q'),
    totalBlank: $('total-blank'),
    bar: $('bar'),
    progress: $('progress'),
    heroStat: $('hero-stat'),
    sectionChips: $('section-chips'),
    filterChips: $('filter-chips'),
    search: $('search'),
    searchInput: $('search-input'),
    searchToggle: $('search-toggle'),
    shuffle: $('shuffle'),
    hint: $('hint'),
    list: $('list'),
    empty: $('empty'),
    toTop: $('to-top'),
  };

  // 题号按章节顺序自动生成
  const questions = [];
  SECTIONS.forEach((section, i) => {
    section.questions.forEach((t) => {
      const extra = { n: questions.length + 1, section: i + 1, t, search: t.replace(/[{}]/g, '').toLowerCase() };
      questions.push(Object.assign(extra, parse(t)));
    });
  });
  const byNumber = new Map(questions.map((q) => [q.n, q]));

  const saved = load();
  const state = {
    mode: saved.mode === 'show' ? 'show' : 'hide', // hide = 自测：点击空格才显示答案；show = 背题：答案直接显示
    status: saved.status || {}, // { 题号: 'known' | 'wrong' }
    revealed: new Set(), // 本次已点开的空，记作 "题号:序号"
    section: 0, // 0 表示全部章节
    filter: 'all',
    query: '',
    shuffle: false,
  };
  // 题目有增减或本地数据异常时，丢弃无效的记录
  Object.keys(state.status).forEach((n) => {
    const valid = state.status[n] === 'known' || state.status[n] === 'wrong';
    if (!byNumber.has(Number(n)) || !valid) delete state.status[n];
  });

  function load() {
    try {
      return JSON.parse(localStorage.getItem(STORE_KEY)) || {};
    } catch (e) {
      return {};
    }
  }

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ mode: state.mode, status: state.status, hinted: saved.hinted }));
    } catch (e) {
      // 写入失败（如隐私模式）只影响下次打开，不影响本次使用
    }
  }

  const statusOf = (q) => state.status[q.n];
  const inSection = (q) => !state.section || q.section === state.section;
  const hasHidden = (q) => state.mode === 'hide' && q.answers.some((_, i) => !state.revealed.has(q.n + ':' + i));

  function matches(q) {
    if (!inSection(q)) return false;
    const st = statusOf(q);
    if (state.filter === 'new' && st) return false;
    if ((state.filter === 'wrong' || state.filter === 'known') && st !== state.filter) return false;
    return !state.query || q.search.includes(state.query);
  }

  // ---------- 渲染 ----------

  function renderChips() {
    els.sectionChips.innerHTML =
      '<button type="button" class="chip" data-section="0" aria-pressed="true">全部章节</button>' +
      SECTIONS.map(
        (s, i) =>
          `<button type="button" class="chip" data-section="${i + 1}" aria-pressed="false">${s.no} ${esc(s.short)}<span class="bad-cnt" hidden></span></button>`
      ).join('');
    els.filterChips.innerHTML = FILTERS.map(
      (f) => `<button type="button" class="chip" data-filter="${f.id}" aria-pressed="${f.id === 'all'}">${f.label}<span class="cnt"></span></button>`
    ).join('');
  }

  // 章节标签上的错题数、状态标签上的数量（随当前章节变化）
  function paintChips() {
    const tally = { all: 0, new: 0, wrong: 0, known: 0 };
    questions.forEach((q) => {
      if (inSection(q)) tally[statusOf(q) || 'new'] += 1;
    });
    tally.all = tally.new + tally.wrong + tally.known;

    els.sectionChips.querySelectorAll('[data-section]').forEach((chip) => {
      const id = Number(chip.dataset.section);
      chip.setAttribute('aria-pressed', id === state.section);
      if (!id) return;
      const items = questions.filter((q) => q.section === id);
      const known = items.filter((q) => statusOf(q) === 'known').length;
      const wrong = items.filter((q) => statusOf(q) === 'wrong').length;
      const done = known === items.length;
      const badge = chip.querySelector('.bad-cnt');
      badge.textContent = done ? '✓' : wrong || '';
      badge.hidden = !done && !wrong;
      badge.classList.toggle('is-ok', done);
      chip.title = `已掌握 ${known} / ${items.length}`;
    });

    els.filterChips.querySelectorAll('[data-filter]').forEach((chip) => {
      const id = chip.dataset.filter;
      chip.setAttribute('aria-pressed', id === state.filter);
      chip.querySelector('.cnt').textContent = tally[id];
    });
  }

  function paintStats() {
    const marks = Object.values(state.status);
    const wrong = marks.filter((s) => s === 'wrong').length;
    els.progress.style.width = `${(marks.length / questions.length) * 100}%`;
    els.bar.setAttribute('aria-valuenow', String(marks.length));
    els.heroStat.textContent = `已复习 ${marks.length} / ${questions.length} · 错题 ${wrong}`;
  }

  function paintSummary() {
    paintChips();
    paintStats();
  }

  function blankHTML(q, i) {
    const answer = esc(q.answers[i]);
    if (state.mode === 'show' || state.revealed.has(q.n + ':' + i)) return `<span class="ans">${answer}</span>`;
    return `<button type="button" class="blank" data-blank="${q.n}:${i}" aria-label="显示第 ${i + 1} 个空的答案">？</button>`;
  }

  function textHTML(q) {
    return q.parts.map((part, i) => esc(part) + (q.answers[i] === undefined ? '' : blankHTML(q, i))).join('');
  }

  function cardHTML(q) {
    const st = statusOf(q);
    const note = NOTES[q.n] ? `<p class="note"><b>提示</b>${esc(NOTES[q.n])}</p>` : '';
    return `<li class="q${st ? ' is-' + st : ''}${matches(q) ? '' : ' is-stale'}" id="q${q.n}" data-n="${q.n}">
      <p class="q-text"><span class="num">${q.n}</span>${textHTML(q)}</p>
      ${note}
      <div class="q-foot">
        <button type="button" class="mini" data-act="flip" hidden></button>
        <button type="button" class="st" data-act="known" aria-pressed="${st === 'known'}">✓ 会了</button>
        <button type="button" class="st" data-act="wrong" aria-pressed="${st === 'wrong'}">✗ 没记住</button>
      </div>
    </li>`;
  }

  function emptyMessage() {
    if (state.query) return '没有找到包含这些关键字的题目';
    if (state.filter === 'wrong') return '还没有错题，继续保持';
    if (state.filter === 'known') return '还没有标记为“会了”的题目';
    return '这一组题目都已复习过';
  }

  function renderList() {
    const shown = questions.filter(matches);
    const ordered = state.shuffle ? shuffle(shown) : shown;
    let html = '';
    let prevSection = 0;
    ordered.forEach((q) => {
      // 按顺序浏览时，在每章第一题前显示章标题
      if (!state.shuffle && q.section !== prevSection) {
        const s = SECTIONS[q.section - 1];
        html += `<li class="divider">${s.no}、${esc(s.title)}</li>`;
        prevSection = q.section;
      }
      html += cardHTML(q);
    });
    els.list.innerHTML = html;
    shown.forEach(paintCard);
    els.empty.hidden = shown.length > 0;
    els.empty.textContent = emptyMessage();
  }

  function paintCard(q) {
    const card = document.getElementById('q' + q.n);
    const st = statusOf(q);
    card.className = `q${st ? ' is-' + st : ''}${matches(q) ? '' : ' is-stale'}`;
    card.querySelectorAll('.st').forEach((b) => b.setAttribute('aria-pressed', b.dataset.act === st));
    const flip = card.querySelector('.mini');
    const hiddenSome = hasHidden(q);
    // 多空题随时可整题显示；单空题在点开后再给一个“重新隐藏”
    const showFlip = state.mode === 'hide' && (q.answers.length > 1 || !hiddenSome);
    flip.hidden = !showFlip;
    if (showFlip) flip.textContent = hiddenSome ? '显示答案' : '重新隐藏';
  }

  function paintHint() {
    els.hint.hidden = state.mode !== 'hide' || Boolean(saved.hinted);
  }

  function setMode(mode) {
    state.mode = mode;
    save();
    document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mode === mode));
    renderList();
    paintHint();
  }

  // ---------- 交互 ----------

  function questionOf(el) {
    return byNumber.get(Number(el.closest('[data-n]').dataset.n));
  }

  function openBlank(btn) {
    const q = questionOf(btn);
    const i = Number(btn.dataset.blank.split(':')[1]);
    state.revealed.add(q.n + ':' + i);
    btn.outerHTML = `<span class="ans">${esc(q.answers[i])}</span>`;
    paintCard(q);
    if (!saved.hinted) {
      saved.hinted = true;
      save();
      paintHint();
    }
  }

  function flip(q) {
    const open = hasHidden(q);
    q.answers.forEach((_, i) => {
      if (open) state.revealed.add(q.n + ':' + i);
      else state.revealed.delete(q.n + ':' + i);
    });
    document.getElementById('q' + q.n).querySelector('.q-text').innerHTML = '<span class="num">' + q.n + '</span>' + textHTML(q);
    paintCard(q);
  }

  function toggleStatus(q, act) {
    if (statusOf(q) === act) delete state.status[q.n];
    else state.status[q.n] = act;
    save();
    paintCard(q);
    paintSummary();
  }

  els.list.addEventListener('click', (e) => {
    const blank = e.target.closest('.blank');
    if (blank) {
      openBlank(blank);
      return;
    }
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const q = questionOf(btn);
    if (btn.dataset.act === 'flip') flip(q);
    else toggleStatus(q, btn.dataset.act);
  });

  document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

  els.sectionChips.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-section]');
    if (!chip) return;
    state.section = Number(chip.dataset.section);
    paintChips();
    renderList();
  });

  els.filterChips.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-filter]');
    if (!chip) return;
    state.filter = chip.dataset.filter;
    paintChips();
    renderList();
  });

  els.shuffle.addEventListener('click', () => {
    state.shuffle = !state.shuffle;
    els.shuffle.setAttribute('aria-pressed', state.shuffle);
    renderList();
  });

  els.searchToggle.addEventListener('click', () => {
    const open = els.search.hidden;
    els.search.hidden = !open;
    els.searchToggle.setAttribute('aria-expanded', open);
    if (open) {
      els.searchInput.focus();
    } else if (state.query) {
      state.query = '';
      els.searchInput.value = '';
      renderList();
    }
  });

  els.searchInput.addEventListener('input', () => {
    state.query = els.searchInput.value.trim().toLowerCase();
    renderList();
  });

  $('replay').addEventListener('click', () => {
    state.revealed.clear();
    renderList();
    window.scrollTo(0, 0);
  });

  $('reset').addEventListener('click', () => {
    if (!window.confirm('清空所有题目的“会了 / 没记住”记录？')) return;
    state.status = {};
    state.revealed.clear();
    save();
    renderList();
    paintSummary();
  });

  els.toTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  window.addEventListener('scroll', () => els.toTop.classList.toggle('is-shown', window.scrollY > 400), { passive: true });

  // ---------- 启动 ----------

  els.totalQ.textContent = questions.length;
  els.totalBlank.textContent = questions.reduce((sum, q) => sum + q.answers.length, 0);
  els.bar.setAttribute('aria-valuemax', String(questions.length));
  document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mode === state.mode));
  renderChips();
  paintSummary();
  paintHint();
  renderList();

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
  }
})();
