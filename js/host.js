(function () {
  "use strict";

  const statusNode = document.getElementById("hostStatus");
  const classNode = document.getElementById("hostClass");
  const mainAction = document.getElementById("hostMainAction");
  const resetButton = document.getElementById("resetGame");
  const resetDialog = document.getElementById("resetDialog");
  const confirmReset = document.getElementById("confirmReset");
  let state = window.QuizStore.read();

  function render(nextState) {
    state = nextState;
    renderStatus();
    renderClass();
    configureAction();
  }

  function label(text) {
    return window.QuizUI.element("div", "section-label", text);
  }

  function renderStatus() {
    statusNode.textContent = "";
    statusNode.append(label(phaseLabel()));

    const heading = window.QuizUI.element("h2", null, phaseHeading());
    const description = window.QuizUI.element("p", null, phaseDescription());
    statusNode.append(heading, description);

    const grid = window.QuizUI.element("div", "host-status__grid");
    const values = statusValues();
    values.forEach(([value, caption]) => {
      const metric = window.QuizUI.element("div", "metric");
      metric.append(
        window.QuizUI.element("strong", null, String(value)),
        window.QuizUI.element("span", null, caption)
      );
      grid.append(metric);
    });
    statusNode.append(grid);

    if (state.phase === "question" || state.phase === "reveal") {
      const question = window.QuizStore.currentQuestion(state);
      statusNode.append(window.QuizUI.element("div", "host-status__question", question.text));
    }
  }

  function renderClass() {
    classNode.textContent = "";
    const grid = window.QuizUI.element("div", "host-class-grid");
    const answered = state.phase === "question" || state.phase === "reveal" ? window.QuizStore.answeredCount(state) : 0;
    const values = [
      [state.players.length, "участников подключено"],
      [answered, "ответили на текущий вопрос"]
    ];
    values.forEach(([value, caption]) => {
      const cell = window.QuizUI.element("div");
      cell.append(
        window.QuizUI.element("strong", null, String(value)),
        window.QuizUI.element("span", null, caption)
      );
      grid.append(cell);
    });
    classNode.append(grid);
    if (!state.players.length) {
      const note = window.QuizUI.element("p", "muted", "Откройте большой экран: там находится QR-код для входа.");
      note.style.margin = "18px 0 0";
      classNode.append(note);
    }
  }

  function configureAction() {
    mainAction.disabled = false;
    if (state.phase === "lobby") {
      mainAction.textContent = state.players.length ? "Начать викторину" : "Ждём участников";
      mainAction.disabled = !state.players.length;
    } else if (state.phase === "question") {
      if (window.QuizStore.isQuestionClosed(state)) {
        mainAction.textContent = "Показать правильный ответ";
      } else {
        mainAction.textContent = "Ответы принимаются";
        mainAction.disabled = true;
      }
    } else if (state.phase === "reveal") {
      const last = state.questionIndex >= window.QUIZ_DATA.questions.length - 1;
      const midpoint = !state.midpointShown && state.questionIndex === Math.floor(window.QUIZ_DATA.questions.length / 2) - 1;
      mainAction.textContent = last ? "Показать итоги" : midpoint ? "Показать промежуточный рейтинг" : "Следующий вопрос";
    } else if (state.phase === "midpoint") {
      mainAction.textContent = "Продолжить викторину";
    } else {
      mainAction.textContent = "Викторина завершена";
      mainAction.disabled = true;
    }
  }

  function phaseLabel() {
    return {
      lobby: "Подготовка",
      question: "Идёт вопрос",
      reveal: "Ответ открыт",
      midpoint: "Середина игры",
      final: "Итоги"
    }[state.phase];
  }

  function phaseHeading() {
    if (state.phase === "lobby") return "Собираем класс";
    if (state.phase === "question") return window.QuizStore.isQuestionClosed(state) ? "Приём ответов завершён" : "Ученики отвечают";
    if (state.phase === "reveal") return "Правильный ответ на экране";
    if (state.phase === "midpoint") return "Промежуточный рейтинг";
    return "Викторина завершена";
  }

  function phaseDescription() {
    if (state.phase === "lobby") return "Когда подключится хотя бы один ученик, можно начинать. Опоздавшие смогут войти позднее.";
    if (state.phase === "question") return window.QuizStore.isQuestionClosed(state)
      ? "Ответы закрыты. Покажите правильный вариант, когда будете готовы."
      : "Правильный ответ откроется только по вашей команде.";
    if (state.phase === "reveal") return "Ученики видят только отметку «верно» или «неверно».";
    if (state.phase === "midpoint") return "На большом экране показаны пять лучших результатов.";
    return "На большом экране показан итоговый топ-5 и общий результат класса.";
  }

  function statusValues() {
    if (state.phase === "lobby") {
      return [
        [state.players.length, "участников"],
        [window.QUIZ_DATA.questions.length, "вопросов"],
        [window.QUIZ_DATA.durationSeconds, "секунд на ответ"]
      ];
    }
    if (state.phase === "question") {
      return [
        [(state.questionIndex + 1) + " / " + window.QUIZ_DATA.questions.length, "вопрос"],
        [window.QuizUI.secondsLeft(state), "секунд осталось"],
        [window.QuizStore.answeredCount(state) + " / " + state.players.length, "ответили"]
      ];
    }
    if (state.phase === "reveal") {
      return [
        [(state.questionIndex + 1) + " / " + window.QUIZ_DATA.questions.length, "вопрос"],
        [window.QuizStore.answeredCount(state), "ответов получено"],
        [state.players.length, "участников"]
      ];
    }
    const stats = window.QuizUI.classStatistics(state);
    return [
      [stats.players, "участников"],
      [state.questionIndex + 1, "вопросов пройдено"],
      [stats.percent + "%", "верных ответов"]
    ];
  }

  function updateLive() {
    if (state.phase !== "question") return;
    const nextState = window.QuizStore.read();
    const closedBefore = window.QuizStore.isQuestionClosed(state);
    const closedNow = window.QuizStore.isQuestionClosed(nextState);
    state = nextState;
    if (closedBefore !== closedNow) {
      render(state);
      return;
    }
    renderStatus();
    renderClass();
    configureAction();
  }

  mainAction.addEventListener("click", () => {
    if (state.phase === "lobby") window.QuizStore.start();
    else if (state.phase === "question" && window.QuizStore.isQuestionClosed(state)) window.QuizStore.reveal();
    else if (state.phase === "reveal" || state.phase === "midpoint") window.QuizStore.advance();
  });

  resetButton.addEventListener("click", () => {
    if (typeof resetDialog.showModal === "function") resetDialog.showModal();
    else if (window.confirm("Удалить участников и ответы текущей игры?")) window.QuizStore.reset();
  });

  confirmReset.addEventListener("click", () => {
    window.QuizStore.reset();
  });

  window.QuizStore.subscribe(render);
  window.setInterval(updateLive, 250);
})();
