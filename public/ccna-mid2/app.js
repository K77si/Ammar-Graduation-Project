const VIEWS = [
  ["home", "البداية"],
  ["learn", "الشرح"],
  ["bank", "بنك الأسئلة"],
  ["doctor", "اختبار الدكتور"],
  ["net", "شبكة متصلة"],
  ["sheet", "ورقة الغش"],
  ["labs", "العملي"],
];

const state = {
  view: "home",
  chapter: 1,
  kind: "all",
  chapterFilter: 0,
  queue: [],
  index: 0,
  picked: null,
  locked: false,
  sessionCorrect: 0,
  sessionDone: 0,
  review: false,
};

const storeKey = "ccna-mid2-v1";
const memory = JSON.parse(localStorage.getItem(storeKey) || "{\"seen\":{}}");

function saveMemory() {
  localStorage.setItem(storeKey, JSON.stringify(memory));
  renderProgress();
}

function flatQuestions() {
  const list = [];
  for (const q of QUESTIONS) {
    if (q.kind === "chain") {
      q.steps.forEach((step, i) => {
        list.push({
          id: q.id + "-" + i,
          ch: q.ch,
          kind: "chain",
          chainTitle: q.title,
          tag: q.tag || "",
          q: step.q,
          choices: step.choices,
          a: step.a,
          why: step.why,
        });
      });
    } else {
      list.push(q);
    }
  }
  return list;
}

function labStats() {
  if (!memory.labs) memory.labs = {};
  if (typeof TASKS === "undefined") return { done: 0, total: 0, pct: 0 };
  const done = TASKS.filter((task) => memory.labs[task.id] === "ok").length;
  const total = TASKS.length;
  return { done, total, pct: total ? Math.round((done / total) * 100) : 0 };
}

function renderProgress() {
  if (state.view === "labs") {
    const stats = labStats();
    document.getElementById("progress").textContent =
      "العملي " + stats.pct + "%  ·  " + stats.done + " من " + stats.total;
    return;
  }
  const all = flatQuestions();
  const seen = all.filter((q) => memory.seen[q.id]).length;
  const correct = all.filter((q) => memory.seen[q.id] === "ok").length;
  document.getElementById("progress").textContent =
    seen === 0 ? "لسه ما بدأت" : "جاوبت " + seen + " من " + all.length + " · الصح " + correct;
}

function setView(view) {
  state.view = view;
  state.picked = null;
  state.locked = false;
  state.review = false;
  state.reveal = false;
  state.queue = [];
  state.chain = null;
  state.index = 0;
  render();
}

function h(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function btn(label, className, onClick) {
  const node = h("button", className, label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

function renderTabs() {
  const nav = document.getElementById("tabs");
  nav.replaceChildren();
  for (const [id, label] of VIEWS) {
    const b = btn(label, state.view === id ? "active" : "", () => setView(id));
    nav.appendChild(b);
  }
}

function render() {
  renderTabs();
  renderProgress();
  const app = document.getElementById("app");
  app.replaceChildren();
  if (state.view === "home") renderHome(app);
  else if (state.view === "learn") renderLearn(app);
  else if (state.view === "bank") renderBank(app);
  else if (state.view === "doctor") renderDoctor(app);
  else if (state.view === "net") renderNet(app);
  else if (state.view === "labs") renderLabs(app);
  else renderSheet(app);
}

function renderHome(app) {
  const hero = h("section", "hero");
  hero.append(
    h("p", "kicker", "اشرح أولاً، وبعدين اسأل نفسك"),
    h("h2", null, "الفكرة قبل الحفظ"),
    h("p", "lead", "هذي الصفحة بدل الشباتر للميد. كل قاعدة وأمر ومثال رقمي موجود في السلايدات مكتوب هنا، بالترتيب، مع سبب الاستخدام."),
    h("p", null, "اقرأ الفصل من فوق لتحت. الجداول اللي كانت صور في البوربوينت متحولة لجداول مكتوبة. بعد الشرح اختبر نفس الفصل. إذا غلطت ارجع لنقطة الاختبار البرتقالية.")
  );
  app.appendChild(hero);

  const grid = h("div", "grid");
  for (const chapter of CHAPTERS) {
    const card = h("article", "card");
    card.append(
      h("p", "kicker", "الفصل " + chapter.id),
      h("h3", null, chapter.title),
      h("p", null, chapter.idea)
    );
    card.appendChild(btn("افتح الشرح", "primary", () => {
      state.chapter = chapter.id;
      setView("learn");
    }));
    grid.appendChild(card);
  }
  app.appendChild(grid);
}

function renderLearn(app) {
  const bar = h("div", "filters");
  for (const chapter of CHAPTERS) {
    bar.appendChild(btn("ف" + chapter.id + " " + chapter.title, state.chapter === chapter.id ? "on" : "", () => {
      state.chapter = chapter.id;
      render();
    }));
  }
  app.appendChild(bar);

  const chapter = CHAPTERS.find((item) => item.id === state.chapter);
  const sections = chapter.sections.concat((typeof EXTRA !== "undefined" && EXTRA[chapter.id]) || []);
  const hero = h("section", "hero");
  hero.append(
    h("p", "kicker", chapter.en + " · السلايدات " + chapter.slides),
    h("h2", null, "الفصل " + chapter.id + ": " + chapter.title),
    h("p", "lead", chapter.idea),
    h("p", null, chapter.open)
  );
  if (chapter.warn) hero.appendChild(h("p", "exam", chapter.warn));
  const jumps = h("div", "map");
  sections.forEach((section, index) => {
    jumps.appendChild(btn(section.title, "jump", () => {
      document.getElementById("sec-" + index).open = true;
      document.getElementById("sec-" + index).scrollIntoView({ behavior: "smooth", block: "start" });
    }));
  });
  hero.appendChild(jumps);
  hero.appendChild(btn("افتح كل الأقسام", "ghost", () => {
    document.querySelectorAll("details.section").forEach((item) => { item.open = true; });
  }));
  hero.appendChild(btn("اختبر هذا الفصل", "primary", () => {
    state.chapterFilter = chapter.id;
    state.kind = "all";
    startQueue(bankPool().filter((q) => q.ch === chapter.id));
    state.view = "bank";
    render();
  }));
  app.appendChild(hero);

  if (chapter.commands.length) {
    const box = h("section", "hero");
    box.appendChild(h("h2", null, "أوامر الفصل"));
    const table = document.createElement("table");
    const head = document.createElement("tr");
    head.append(h("th", null, "الأمر"), h("th", null, "وش يسوي"));
    table.appendChild(head);
    for (const [command, meaning] of chapter.commands) {
      const row = document.createElement("tr");
      row.append(h("td", "cmdname", command), h("td", null, meaning));
      table.appendChild(row);
    }
    box.appendChild(table);
    app.appendChild(box);
  }

  sections.forEach((section, index) => {
    const details = document.createElement("details");
    details.className = "section";
    details.id = "sec-" + index;
    if (index === 0) details.open = true;
    const summary = document.createElement("summary");
    summary.append(h("span", null, section.title + " "), h("span", "slides", "سلايد " + section.slides));
    details.appendChild(summary);
    for (const block of section.blocks) {
      if (block.t === "p") details.appendChild(h("p", null, block.v));
      else if (block.t === "b") {
        const list = document.createElement("ul");
        for (const item of block.v) list.appendChild(h("li", null, item));
        details.appendChild(list);
      } else if (block.t === "cmd") {
        const pre = document.createElement("pre");
        pre.textContent = block.v;
        details.appendChild(pre);
      } else if (block.t === "exam") {
        const note = h("div", "exam");
        note.append(h("strong", null, "نقطة اختبار. "), document.createTextNode(block.v));
        details.appendChild(note);
      } else if (block.t === "table") {
        const table = document.createElement("table");
        const head = document.createElement("tr");
        for (const name of block.head) head.appendChild(h("th", null, name));
        table.appendChild(head);
        for (const row of block.rows) {
          const tr = document.createElement("tr");
          for (const cell of row) tr.appendChild(h("td", null, cell));
          table.appendChild(tr);
        }
        details.appendChild(table);
      }
    }
    app.appendChild(details);
  });

  const labs = h("section", "hero");
  labs.append(h("h2", null, "سلايدات التطبيق"), h("p", "note", "هذي تمارين Packet Tracer والمعمل. ما فيها قاعدة جديدة. هي نفس الأوامر اللي فوق، مطبقة على شبكة."));
  const list = document.createElement("ul");
  for (const lab of chapter.labs) list.appendChild(h("li", null, lab));
  labs.appendChild(list);
  app.appendChild(labs);
}

function bankPool() {
  return QUESTIONS.filter((q) => q.kind !== "chain");
}

function startQueue(list) {
  state.queue = list.slice();
  state.index = 0;
  state.picked = null;
  state.locked = false;
  state.sessionCorrect = 0;
  state.sessionDone = 0;
  state.review = false;
  state.reveal = false;
}

function renderBank(app) {
  const filters = h("div", "filters");
  const kinds = [["all", "الكل"], ["mcq", "اختيارات"], ["tf", "صح وخطأ"]];
  for (const [id, label] of kinds) {
    filters.appendChild(btn(label, state.kind === id ? "on" : "", () => {
      state.kind = id;
      state.queue = [];
      render();
    }));
  }
  filters.appendChild(btn("كل الفصول", state.chapterFilter === 0 ? "on" : "", () => {
    state.chapterFilter = 0;
    state.queue = [];
    render();
  }));
  for (const chapter of CHAPTERS) {
    filters.appendChild(btn("ف" + chapter.id, state.chapterFilter === chapter.id ? "on" : "", () => {
      state.chapterFilter = chapter.id;
      state.queue = [];
      render();
    }));
  }
  app.appendChild(filters);

  let pool = bankPool();
  if (state.kind !== "all") pool = pool.filter((q) => q.kind === state.kind);
  if (state.chapterFilter) pool = pool.filter((q) => q.ch === state.chapterFilter);

  if (!state.queue.length) {
    const intro = h("section", "hero");
    intro.append(
      h("h2", null, "بنك الأسئلة"),
      h("p", null, pool.length + " سؤال في هذا التصفية. الجواب والسبب يطلع بعد ما تختار."),
      btn("ابدأ", "primary", () => {
        startQueue(pool);
        render();
      })
    );
    app.appendChild(intro);
    return;
  }
  drawQuestion(app, state.queue[state.index], state.queue.length);
}

function renderDoctor(app) {
  const pool = bankPool().filter((q) => q.tag === "doctor");
  if (!state.queue.length || state.queue[0].tag !== "doctor") {
    const intro = h("section", "hero");
    intro.append(
      h("p", "kicker", "من ملف اختبار عبدالهادي"),
      h("h2", null, "15 سؤال بنفس أسلوب التجميعة"),
      h("p", null, "في الاختبار فيه صورتين: منفذ تسلسلي، ولمبة منفذ. الجواب مكتوب في شرح الملف، وحطيته هنا مع السبب. في وضع الاختبار ما تشوف السبب إلا بعد ما تخلّص."),
      btn("تدريب مع السبب", "primary", () => {
        startQueue(pool);
        state.review = false;
        render();
      }),
      btn("اختبار ثم النتيجة", "ghost", () => {
        startQueue(pool);
        state.review = true;
        render();
      })
    );
    app.appendChild(intro);
    return;
  }
  if (state.review && state.index >= state.queue.length) {
    renderExamResult(app);
    return;
  }
  drawQuestion(app, state.queue[state.index], state.queue.length);
}

function renderNet(app) {
  const chains = QUESTIONS.filter((q) => q.kind === "chain");
  if (!state.chain) {
    const hero = h("section", "hero");
    hero.append(
      h("h2", null, "أسئلة شبكة متصلة"),
      h("p", null, "كل سلسلة مخطط واحد. السؤال الثاني يبني على جواب الأول. لا تنتقل إلا بعد ما تجاوب.")
    );
    app.appendChild(hero);
    const grid = h("div", "grid");
    for (const chain of chains) {
      const card = h("article", "card");
      card.append(h("h3", null, chain.title), h("p", null, chain.blurb));
      card.appendChild(btn("ابدأ السلسلة", "primary", () => {
        state.chain = chain;
        state.chainStep = 0;
        state.picked = null;
        state.locked = false;
        state.sessionCorrect = 0;
        state.sessionDone = 0;
        render();
      }));
      grid.appendChild(card);
    }
    app.appendChild(grid);
    return;
  }
  const chain = state.chain;
  const step = chain.steps[state.chainStep];
  const card = h("article", "qcard");
  card.append(
    h("p", "meta", "سلسلة · سؤال " + (state.chainStep + 1) + " من " + chain.steps.length),
    h("h2", null, chain.title)
  );
  card.appendChild(h("div", "scene", chain.scene));
  card.appendChild(h("p", "lead", step.q));
  card.appendChild(choiceList(step, chain.id + "-" + state.chainStep, () => {
    const next = h("div", "row");
    if (state.chainStep < chain.steps.length - 1) {
      next.appendChild(btn("السؤال التالي في الشبكة", "primary", () => {
        state.chainStep += 1;
        state.picked = null;
        state.locked = false;
        render();
      }));
    } else {
      next.appendChild(h("p", "scoreline", "خلصت السلسلة. الصح " + state.sessionCorrect + " من " + chain.steps.length));
      next.appendChild(btn("سلسلة ثانية", "ghost", () => {
        state.chain = null;
        render();
      }));
    }
    card.appendChild(next);
  }));
  app.appendChild(card);
}

function renderExamResult(app) {
  const total = state.queue.length;
  const box = h("section", "hero");
  box.append(
    h("h2", null, "نتيجة الاختبار"),
    h("p", "lead", "صح " + state.sessionCorrect + " من " + total)
  );
  box.appendChild(btn("راجع الأسباب", "primary", () => {
    state.review = false;
    state.reveal = true;
    state.index = 0;
    state.picked = null;
    state.locked = false;
    render();
  }));
  box.appendChild(btn("أعد الاختبار", "ghost", () => {
    state.queue = [];
    render();
  }));
  app.appendChild(box);
}

function drawQuestion(app, q, total) {
  if (!q) {
    const done = h("section", "hero");
    done.append(
      h("h2", null, "خلصت المجموعة"),
      h("p", "lead", "الصح " + state.sessionCorrect + " من " + state.sessionDone),
      btn("مرة ثانية", "primary", () => {
        state.queue = [];
        render();
      })
    );
    app.appendChild(done);
    return;
  }
  const card = h("article", "qcard");
  const kindLabel = q.kind === "tf" ? "صح وخطأ" : "اختيار";
  const from = q.tag === "doctor" ? " · من اختبار الدكتور" : "";
  card.append(
    h("p", "meta", "سؤال " + (state.index + 1) + " من " + total + " · فصل " + q.ch + " · " + kindLabel + from),
    h("h2", null, q.q)
  );
  card.appendChild(choiceList(q, q.id, () => {
    const row = h("div", "row");
    row.appendChild(btn("التالي", "primary", () => advance()));
    card.appendChild(row);
  }));
  if (state.reveal) {
    const why = h("div", "why");
    why.append(h("strong", null, "الجواب. "), document.createTextNode(q.why));
    card.appendChild(why);
    const row = h("div", "row");
    row.appendChild(btn("التالي", "primary", () => advance()));
    card.appendChild(row);
    card.querySelectorAll(".choice").forEach((button) => {
      if (Number(button.dataset.index) === q.a) button.classList.add("good");
      button.disabled = true;
    });
  }
  app.appendChild(card);
}

function advance() {
  state.index += 1;
  state.picked = null;
  state.locked = false;
  render();
}

function choiceList(q, memoryId, afterLock) {
  const wrap = h("div", "choices");
  q.choices.forEach((choice, index) => {
    const letters = ["أ", "ب", "ج", "د"];
    const label = letters[index] + ". " + choice;
    const button = btn(label, "choice", () => {
      if (state.locked && !state.review) return;
      if (state.locked && state.review) return;
      state.picked = index;
      state.locked = true;
      const ok = index === q.a;
      memory.seen[memoryId] = ok ? "ok" : "bad";
      saveMemory();
      state.sessionDone += 1;
      if (ok) state.sessionCorrect += 1;
      paintChoices(wrap, q);
      if (!(state.review && state.view === "doctor")) {
        const why = h("div", "why");
        why.append(h("strong", null, ok ? "صح. " : "الخطأ هنا. "), document.createTextNode(q.why));
        wrap.after(why);
      }
      afterLock();
    });
    button.dataset.index = String(index);
    wrap.appendChild(button);
  });
  if (state.locked) paintChoices(wrap, q);
  return wrap;
}

function paintChoices(wrap, q) {
  [...wrap.children].forEach((button) => {
    const index = Number(button.dataset.index);
    button.classList.remove("good", "bad");
    if (!state.locked) return;
    if (state.review && state.view === "doctor") {
      if (index === state.picked) button.classList.add(index === q.a ? "good" : "bad");
      return;
    }
    if (index === q.a) button.classList.add("good");
    else if (index === state.picked) button.classList.add("bad");
  });
}

function renderSheet(app) {
  const hero = h("section", "hero");
  hero.append(h("h2", null, "ورقة الغش قبل الاختبار"), h("p", null, "هذي الجداول اللي تتكرر في الميد. اقرأها بعد ما تفهم الشرح، مو قبل."));
  app.appendChild(hero);
  for (const block of CHEAT) {
    const box = h("section", "hero");
    box.appendChild(h("h2", null, block.title));
    if (block.note) box.appendChild(h("p", null, block.note));
    const table = document.createElement("table");
    const head = document.createElement("tr");
    for (const name of block.head) head.appendChild(h("th", null, name));
    table.appendChild(head);
    for (const row of block.rows) {
      const tr = document.createElement("tr");
      row.forEach((cell, i) => tr.appendChild(h("td", i === 0 ? "cmdname" : "", cell)));
      table.appendChild(tr);
    }
    box.appendChild(table);
    app.appendChild(box);
  }
}

function renderLabs(app) {
  const stats = labStats();
  const hero = h("section", "hero");
  hero.append(
    h("p", "kicker", "الطريقة ثابتة، والأجهزة تتبدل"),
    h("p", "pct", stats.pct + "%"),
    h("p", null, "أنجزت " + stats.done + " من " + stats.total + " فكرة عملية. النسبة ما تنقص إذا غلطت، وتزيد فقط إذا جاوبت صح.")
  );
  const meter = h("div", "meter");
  const fill = document.createElement("span");
  fill.style.width = stats.pct + "%";
  meter.appendChild(fill);
  hero.appendChild(meter);
  hero.append(
    h("p", null, "في المعمل وفي الاختبار تمشي بهالترتيب على أي جهاز: امسح القديم، سمّ الجهاز، حط العنوان من الجدول وشغّل المنفذ، الساعة فقط على طرف DCE، بعدين الشغل الخاص (VLAN أو مسار أو أمان)، وآخر شيء ping من الطرفين واحفظ.")
  );
  const row = h("div", "row");
  row.appendChild(btn("اختبار مخلوط", "primary", () => startLab(TASKS)));
  row.appendChild(btn("كمّل الناقص", "ghost", () => startLab(TASKS.filter((task) => memory.labs[task.id] !== "ok"))));
  hero.appendChild(row);
  if (state.labEmpty) hero.appendChild(h("p", null, "ما فيه أسئلة ناقصة. كل الأفكار العملية محسوبة في النسبة."));
  app.appendChild(hero);

  if (state.labQueue && state.labQueue.length) {
    drawLab(app);
  }

  const guideTitle = h("section", "hero");
  guideTitle.append(
    h("h2", null, "ترتيب الأوامر إذا جاك المعمل كامل"),
    h("p", null, "تحت كل معمل العناوين، الفكرة، والأوامر كاملة. تغني عن ملفات الوورد. الاختبار فوق يخلط فكرة سويتش مع فكرة راوتر.")
  );
  app.appendChild(guideTitle);
  GUIDES.forEach((guide, index) => {
    const details = document.createElement("details");
    details.className = "section";
    if (index === 0) details.open = true;
    const summary = document.createElement("summary");
    summary.textContent = guide.title;
    details.appendChild(summary);
    if (guide.parts) {
      for (const part of guide.parts) {
        if (part.h) details.appendChild(h("p", null, part.h));
        if (part.p) details.appendChild(h("p", null, part.p));
        if (part.cmd) {
          const pre = document.createElement("pre");
          pre.textContent = part.cmd;
          details.appendChild(pre);
        }
      }
    } else {
      details.appendChild(h("p", null, guide.map));
      details.appendChild(h("p", null, guide.why));
      const pre = document.createElement("pre");
      pre.textContent = guide.cmd;
      details.appendChild(pre);
    }
    app.appendChild(details);
  });
}

function startLab(list) {
  if (!list.length) {
    state.labQueue = null;
    state.labEmpty = true;
    render();
    return;
  }
  state.labEmpty = false;
  state.labQueue = list.slice();
  for (let i = state.labQueue.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const swap = state.labQueue[i];
    state.labQueue[i] = state.labQueue[j];
    state.labQueue[j] = swap;
  }
  state.labIndex = 0;
  state.picked = null;
  state.locked = false;
  state.sessionCorrect = 0;
  state.sessionDone = 0;
  render();
}

function drawLab(app) {
  const task = state.labQueue[state.labIndex];
  if (!task) {
    const done = h("section", "hero");
    const stats = labStats();
    done.append(
      h("h2", null, "خلصت الجولة"),
      h("p", "lead", "صح في هالجولة " + state.sessionCorrect + " من " + state.sessionDone),
      h("p", null, "إنجازك الكلي " + stats.pct + "%")
    );
    app.appendChild(done);
    return;
  }
  const card = h("article", "qcard");
  card.append(
    h("p", "meta", "عملي " + (state.labIndex + 1) + " من " + state.labQueue.length + " · " + task.where),
    h("h2", null, task.q)
  );
  const wrap = h("div", "choices");
  task.choices.forEach((choice, index) => {
    const letters = ["أ", "ب", "ج", "د"];
    const button = btn(letters[index] + ". " + choice, "choice", () => {
      if (state.locked) return;
      state.locked = true;
      state.picked = index;
      const ok = index === task.a;
      if (ok) memory.labs[task.id] = "ok";
      else if (memory.labs[task.id] !== "ok") memory.labs[task.id] = "bad";
      saveMemory();
      const stats = labStats();
      const pct = document.querySelector(".pct");
      if (pct) pct.textContent = stats.pct + "%";
      const meter = document.querySelector(".meter span");
      if (meter) meter.style.width = stats.pct + "%";
      if (pct && pct.nextElementSibling) {
        pct.nextElementSibling.textContent =
          "أنجزت " + stats.done + " من " + stats.total + " فكرة عملية. النسبة ما تنقص إذا غلطت، وتزيد فقط إذا جاوبت صح.";
      }
      state.sessionDone += 1;
      if (ok) state.sessionCorrect += 1;
      [...wrap.children].forEach((item) => {
        const itemIndex = Number(item.dataset.index);
        if (itemIndex === task.a) item.classList.add("good");
        else if (itemIndex === index) item.classList.add("bad");
      });
      const why = h("div", "why");
      why.append(h("strong", null, ok ? "صح. " : "الخطأ هنا. "), document.createTextNode(task.why));
      if (task.cmd) {
        const pre = document.createElement("pre");
        pre.textContent = task.cmd;
        why.appendChild(pre);
      }
      wrap.after(why);
      const next = h("div", "row");
      next.appendChild(btn("التالي", "primary", () => {
        state.labIndex += 1;
        state.locked = false;
        state.picked = null;
        render();
      }));
      card.appendChild(next);
    });
    button.dataset.index = String(index);
    wrap.appendChild(button);
  });
  card.appendChild(wrap);
  app.appendChild(card);
}

function validate() {
  const problems = [];
  for (const q of QUESTIONS) {
    const steps = q.kind === "chain" ? q.steps : [q];
    steps.forEach((step, i) => {
      if (!step.choices || step.a < 0 || step.a >= step.choices.length) {
        problems.push((q.id || "?") + ":" + i);
      }
    });
  }
  if (problems.length) console.error("سؤال ناقص", problems);
}

validate();
render();
