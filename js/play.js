(function () {
  "use strict";

  const main = document.getElementById("playerMain");
  const playerId = getPlayerId();
  let state = window.QuizStore.read();
  let lastClosed = null;
  let stopwatch = null;

  function getPlayerId() {
    // В общей игре id живёт в localStorage, чтобы после перезагрузки ученик остался в игре.
    // В демо-режиме — в sessionStorage: каждая вкладка = отдельный ученик.
    const storage = window.QuizStore.remote ? localStorage : sessionStorage;
    let id = storage.getItem("history-quiz-player");
    if (!id) {
      id = window.crypto && typeof window.crypto.randomUUID === "function"
        ? window.crypto.randomUUID()
        : "player-" + Date.now() + "-" + Math.random().toString(16).slice(2);
      storage.setItem("history-quiz-player", id);
    }
    return id;
  }

  function me() {
    return state.players.find((player) => player.id === playerId) || null;
  }

  function render(nextState) {
    state = nextState;
    const player = me();
    // Не перерисовываем форму входа, пока ученик печатает имя.
    if (!player && document.getElementById("playerName")) return;
    stopwatch = null;
    main.textContent = "";
    if (!player) {
      renderJoin();
      return;
    }
    if (state.phase === "lobby") renderWaiting(player);
    else if (state.phase === "question") renderQuestion(player);
    else if (state.phase === "reveal") renderVerdict(player);
    else if (state.phase === "midpoint") renderMidpoint(player);
    else renderFinal(player);
  }

  function card() {
    const node = window.QuizUI.element("section", "player-card");
    main.append(node);
    return node;
  }

  function identity(player, subtitle) {
    const row = window.QuizUI.element("div", "player-identity");
    const text = window.QuizUI.element("div");
    text.append(
      window.QuizUI.element("strong", null, player.name),
      window.QuizUI.element("span", null, subtitle)
    );
    row.append(window.QuizUI.avatar(player), text);
    return row;
  }

  function renderJoin() {
    const wrap = card();
    wrap.append(
      window.QuizUI.element("div", "section-label", "Подключение"),
      window.QuizUI.element("h2", null, "Войдите в игру"),
      window.QuizUI.element("p", null, "Используйте имя и первую букву фамилии — так результат будет легко узнать.")
    );
    const form = document.createElement("form");
    const label = window.QuizUI.element("label", "field-label", "Имя и первая буква фамилии");
    label.htmlFor = "playerName";
    const input = document.createElement("input");
    input.id = "playerName";
    input.className = "name-input";
    input.placeholder = "Например: Анна К.";
    input.autocomplete = "name";
    input.maxLength = 28;
    input.required = true;
    const hint = window.QuizUI.element("p", "field-hint", "Одинаковые имена зарегистрировать нельзя.");
    const error = window.QuizUI.element("div", "form-error");
    error.id = "joinError";
    const button = window.QuizUI.element("button", "primary-action join-button", "Подключиться");
    button.type = "submit";
    form.append(label, input, hint, error, button);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const name = normalizeName(input.value);
      if (!name) {
        error.textContent = "Введите имя и одну букву фамилии, например «Анна К.»";
        return;
      }
      button.disabled = true;
      error.textContent = "";
      const result = await window.QuizStore.join({ id: playerId, name });
      button.disabled = false;
      if (!result.ok) error.textContent = result.error;
    });
    wrap.append(form);
    window.setTimeout(() => input.focus(), 30);
  }

  function normalizeName(value) {
    const parts = value.trim().replace(/\s+/g, " ").split(" ");
    if (parts.length !== 2) return null;
    const first = parts[0].replace(/[^А-ЯЁA-Zа-яёa-z-]/g, "");
    const initial = parts[1].replace(/[^А-ЯЁA-Zа-яёa-z]/g, "");
    if (first.length < 2 || initial.length !== 1) return null;
    const normalizedFirst = first.charAt(0).toLocaleUpperCase("ru") + first.slice(1).toLocaleLowerCase("ru");
    return normalizedFirst + " " + initial.toLocaleUpperCase("ru") + ".";
  }

  function renderWaiting(player) {
    const wrap = card();
    wrap.append(identity(player, "Вы подключены"));
    const waiting = window.QuizUI.element("div", "waiting");
    const content = window.QuizUI.element("div");
    content.append(
      window.QuizUI.element("div", "waiting-mark"),
      window.QuizUI.element("h2", null, "Ждём начала"),
      window.QuizUI.element("p", null, "В игре уже " + state.players.length + " участников. Следите за большим экраном.")
    );
    waiting.append(content);
    wrap.append(waiting);
  }

  function renderQuestion(player) {
    const question = window.QuizStore.currentQuestion(state);
    const answers = window.QuizStore.answersFor(state, state.questionIndex);
    const selected = answers[player.id];
    const closed = window.QuizStore.isQuestionClosed(state);
    lastClosed = closed;
    const shuffled = window.QuizUI.deterministicShuffle(question.options, player.id + ":" + question.id);

    const wrap = card();
    wrap.append(identity(player, "Вопрос " + (state.questionIndex + 1) + " из " + window.QUIZ_DATA.questions.length));
    const head = window.QuizUI.element("div", "mobile-question-head");
    head.append(
      window.QuizUI.element("span", null, "Выберите один ответ")
    );
    stopwatch = window.QuizUI.createStopwatch("stopwatch--mobile");
    stopwatch.update(state);
    head.append(stopwatch.node);
    wrap.append(head, window.QuizUI.element("h2", "mobile-question", question.text));

    const options = window.QuizUI.element("div", "mobile-options");
    shuffled.forEach(({ item, originalIndex }, displayIndex) => {
      const button = window.QuizUI.element("button", "answer-button");
      button.type = "button";
      button.disabled = selected !== undefined || closed;
      if (selected === originalIndex) button.classList.add("is-picked");
      button.append(
        window.QuizUI.element("span", "answer-button__mark", window.QuizUI.letters[displayIndex]),
        window.QuizUI.element("span", null, item)
      );
      button.addEventListener("click", async () => {
        options.querySelectorAll("button").forEach((item) => { item.disabled = true; });
        button.classList.add("is-picked");
        const result = await window.QuizStore.submitAnswer(player.id, originalIndex);
        if (!result.ok) {
          render(window.QuizStore.read());
          const status = document.getElementById("answerStatus");
          if (status) status.textContent = result.error;
        }
      });
      options.append(button);
    });
    wrap.append(options);

    let statusText = "Выберите ответ";
    if (selected !== undefined) statusText = "Ответ принят. Изменить его нельзя.";
    else if (closed) statusText = "Время вышло. Ответы закрыты.";
    const status = window.QuizUI.element("p", "answer-status", statusText);
    status.id = "answerStatus";
    wrap.append(status);
  }

  function renderVerdict(player) {
    const question = window.QuizStore.currentQuestion(state);
    const selected = window.QuizStore.answersFor(state, state.questionIndex)[player.id];
    const correct = selected === question.correct;
    const wrap = card();
    wrap.append(identity(player, "Ответ на вопрос " + (state.questionIndex + 1)));
    const verdict = window.QuizUI.element("div", "verdict");
    const content = window.QuizUI.element("div");
    if (selected === undefined) {
      content.append(
        window.QuizUI.element("div", "verdict__seal", "—"),
        window.QuizUI.element("h2", null, "Время вышло"),
        window.QuizUI.element("p", null, "Ответ не был отправлен.")
      );
    } else {
      content.append(
        window.QuizUI.element("div", "verdict__seal", correct ? "✓" : "×"),
        window.QuizUI.element("h2", null, correct ? "Верно" : "Неверно"),
        window.QuizUI.element("p", null, "Следующий вопрос появится после команды учителя.")
      );
    }
    verdict.append(content);
    wrap.append(verdict);
  }

  function renderMidpoint(player) {
    const wrap = card();
    wrap.append(identity(player, "Половина викторины"));
    const waiting = window.QuizUI.element("div", "waiting");
    const content = window.QuizUI.element("div");
    content.append(
      window.QuizUI.element("div", "waiting-mark"),
      window.QuizUI.element("h2", null, "Промежуточные итоги"),
      window.QuizUI.element("p", null, "Пять лучших результатов сейчас на большом экране.")
    );
    waiting.append(content);
    wrap.append(waiting);
  }

  function renderFinal(player) {
    const wrap = card();
    wrap.append(identity(player, "Викторина завершена"));
    const final = window.QuizUI.element("div", "final-score");
    const content = window.QuizUI.element("div");
    content.append(
      window.QuizUI.element("div", "final-score__value", window.QuizStore.scoreFor(state, player.id) + " / " + window.QUIZ_DATA.questions.length),
      window.QuizUI.element("div", "final-score__label", "правильных ответов"),
      window.QuizUI.element("p", null, "Общие итоги показаны на большом экране.")
    );
    final.append(content);
    wrap.append(final);
  }

  function updateTimer() {
    const nextState = window.QuizStore.read();
    state = nextState;
    if (state.phase !== "question") return;
    const closed = window.QuizStore.isQuestionClosed(state);
    if (closed !== lastClosed) {
      render(state);
      return;
    }
    if (stopwatch) stopwatch.update(state);
  }

  window.QuizStore.subscribe(render);
  window.setInterval(updateTimer, 250);
  (function animate() {
    if (stopwatch) stopwatch.update(window.QuizStore.read());
    window.requestAnimationFrame(animate);
  })();
})();
