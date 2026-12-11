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
    classStatistics
  };
})();
