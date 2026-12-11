(function () {
  "use strict";

  const avatarMarks = ["✦", "♜", "⚔", "✒", "⚜", "◆", "☼", "⌘"];
  const letters = ["А", "Б", "В", "Г"];

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function avatar(player) {
    const node = element("span", "avatar", avatarMarks[player.avatar % avatarMarks.length]);
    node.setAttribute("aria-hidden", "true");
    return node;
  }

  function secondsLeft(state) {
    if (state.phase !== "question") return 0;
    if (window.QuizStore.isQuestionClosed(state)) return 0;
    return Math.max(0, Math.ceil((state.deadline - window.QuizStore.now()) / 1000));
  }

  function answeredPercent(state) {
    if (!state.players.length) return 0;
    return Math.min(100, Math.round(window.QuizStore.answeredCount(state) / state.players.length * 100));
  }

  function joinUrl() {
    const base = new URL("play.html", window.location.href);
    base.search = "";
    base.hash = "";
    return base.href;
  }

  function renderQr(container, value) {
    container.textContent = "";
    try {
      if (typeof window.qrcode !== "function") throw new Error("QR library unavailable");
      const qr = window.qrcode(0, "M");
      qr.addData(value);
      qr.make();
      container.innerHTML = qr.createImgTag(7, 0);
      const image = container.querySelector("img");
      if (image) image.alt = "QR-код для подключения к викторине";
    } catch (error) {
      const fallback = element("div", "muted", "QR-код появится при подключении к интернету");
      fallback.style.textAlign = "center";
      fallback.style.fontSize = ".78rem";
      container.append(fallback);
    }
  }

  function deterministicShuffle(items, seed) {
    const result = items.map((item, originalIndex) => ({ item, originalIndex }));
    let value = Math.abs(window.QuizStore.hash(seed)) || 1;
    for (let index = result.length - 1; index > 0; index -= 1) {
      value = (value * 9301 + 49297) % 233280;
      const target = Math.floor(value / 233280 * (index + 1));
      [result[index], result[target]] = [result[target], result[index]];
    }
    return result;
  }

  function classStatistics(state) {
    const totalQuestions = window.QUIZ_DATA.questions.length;
    const possible = state.players.length * totalQuestions;
    const right = state.players.reduce((sum, player) => sum + window.QuizStore.scoreFor(state, player.id), 0);
    return {
      players: state.players.length,
      right,
      possible,
      percent: possible ? Math.round(right / possible * 100) : 0
    };
  }


  // Секундомер: циферблат с делениями, тающий сектор и плавная стрелка.
  const SVG_NS = "http://www.w3.org/2000/svg";

  function svg(tag, attrs) {
    const node = document.createElementNS(SVG_NS, tag);
    Object.entries(attrs || {}).forEach(([key, value]) => node.setAttribute(key, value));
    return node;
  }

  function createStopwatch(className) {
    const cx = 60;
    const cy = 74;
    const r = 46;
    const wrap = element("div", "stopwatch" + (className ? " " + className : ""));
    wrap.setAttribute("role", "timer");
    const root = svg("svg", { viewBox: "0 0 120 128", "aria-hidden": "true" });

    root.append(
      svg("rect", { class: "stopwatch__crown", x: 52, y: 4, width: 16, height: 9, rx: 2.5 }),
      svg("rect", { class: "stopwatch__stem", x: 56.5, y: 12, width: 7, height: 9 }),
      svg("rect", { class: "stopwatch__button", x: 92, y: 22, width: 10, height: 7, rx: 2, transform: "rotate(45 97 25.5)" }),
      svg("circle", { class: "stopwatch__case", cx, cy, r: r + 9 }),
      svg("circle", { class: "stopwatch__face", cx, cy, r: r + 3 })
    );
    const sector = svg("path", { class: "stopwatch__sector" });
    root.append(sector);
    for (let tick = 0; tick < 60; tick += 1) {
      const major = tick % 5 === 0;
      const angle = tick * 6 * Math.PI / 180;
      const outer = r + 1;
      const inner = r - (major ? 8 : 4);
      root.append(svg("line", {
        class: major ? "stopwatch__tick stopwatch__tick--major" : "stopwatch__tick",
        x1: cx + outer * Math.sin(angle), y1: cy - outer * Math.cos(angle),
        x2: cx + inner * Math.sin(angle), y2: cy - inner * Math.cos(angle)
      }));
    }
    const hand = svg("g", { class: "stopwatch__hand" });
    hand.append(
      svg("line", { x1: cx, y1: cy + 9, x2: cx, y2: cy - r + 5 }),
      svg("circle", { class: "stopwatch__cap", cx, cy, r: 4.5 })
    );
    root.append(hand);
    wrap.append(root);

    let lastSecond = null;

    function draw(fraction) {
      const f = Math.max(0, Math.min(1, fraction));
      const angle = f * 2 * Math.PI;
      if (f >= 0.9995) {
        sector.setAttribute("d", `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r} Z`);
      } else if (f <= 0) {
        sector.setAttribute("d", "");
      } else {
        const x = cx + r * Math.sin(angle);
        const y = cy - r * Math.cos(angle);
        sector.setAttribute("d", `M ${cx} ${cy} L ${cx} ${cy - r} A ${r} ${r} 0 ${f > 0.5 ? 1 : 0} 1 ${x} ${y} Z`);
      }
      hand.setAttribute("transform", `rotate(${f * 360} ${cx} ${cy})`);
    }

    function update(state) {
      const total = window.QUIZ_DATA.durationSeconds * 1000;
      const closed = state.phase !== "question" || window.QuizStore.isQuestionClosed(state);
      const left = closed || !state.deadline ? 0 : Math.max(0, state.deadline - window.QuizStore.now());
      draw(left / total);
      const seconds = Math.ceil(left / 1000);
      wrap.classList.toggle("is-urgent", seconds > 0 && seconds <= 10);
      wrap.classList.toggle("is-over", seconds === 0);
      if (seconds !== lastSecond) {
        lastSecond = seconds;
        wrap.setAttribute("aria-label", seconds ? "Осталось " + seconds + " секунд" : "Время вышло");
      }
    }

    draw(1);
    return { node: wrap, update };
  }

  // Плашка «нет связи» на любой странице, где она есть.
  document.addEventListener("DOMContentLoaded", () => {
    const badge = document.getElementById("offlineBadge");
    if (badge) window.QuizStore.onConnection((online) => { badge.hidden = online; });
  });

  window.QuizUI = {
    element,
    avatar,
    letters,
    secondsLeft,
    answeredPercent,
    joinUrl,
    renderQr,
    deterministicShuffle,
    classStatistics,
    createStopwatch
  };
})();
