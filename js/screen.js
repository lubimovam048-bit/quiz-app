(function () {
  "use strict";

  const main = document.getElementById("screenMain");
  const meta = document.getElementById("screenMeta");
  let state = window.QuizStore.read();
  let stopwatch = null;

  function render(nextState) {
    state = nextState;
    stopwatch = null;
    main.textContent = "";
    if (state.phase === "lobby") renderLobby();
    else if (state.phase === "question") renderQuestion();
    else if (state.phase === "reveal") renderReveal();
    else if (state.phase === "midpoint") renderLeaderboard(false);
    else if (state.phase === "final") renderLeaderboard(true);
    updateLive();
  }

  function panel(className) {
    const node = window.QuizUI.element("section", "screen-panel " + className);
    main.append(node);
    return node;
  }

  function renderLobby() {
    meta.textContent = "Подключение участников";
    const wrap = panel("lobby-layout");

    const join = window.QuizUI.element("section", "join-panel");
    join.append(
      window.QuizUI.element("h2", null, "Подключайтесь к игре"),
      window.QuizUI.element("p", null, "Наведите камеру телефона на код или откройте ссылку вручную.")
    );
    const qr = window.QuizUI.element("div", "qr-box");
    window.QuizUI.renderQr(qr, window.QuizUI.joinUrl());
    const url = window.QuizUI.element("div", "join-url", window.QuizUI.joinUrl().replace(/^https?:\/\//, ""));
    const rules = window.QuizUI.element("div", "rules");
    [
      "Введите имя и первую букву фамилии",
      "На каждый вопрос даётся 30 секунд",
      "Первый выбранный ответ изменить нельзя"
    ].forEach((text) => rules.append(window.QuizUI.element("div", null, text)));
    join.append(qr, url, rules);

    const roster = window.QuizUI.element("section", "roster-panel");
    const heading = window.QuizUI.element("div", "roster-heading");
    heading.append(
      window.QuizUI.element("h2", null, "Участники"),
      window.QuizUI.element("strong", null, String(state.players.length))
    );
    roster.append(heading);

    if (!state.players.length) {
      roster.append(window.QuizUI.element("div", "empty-state", "Пока никого нет.\nПервый участник появится здесь."));
    } else {
      const grid = window.QuizUI.element("div", "avatar-grid");
      state.players.slice(0, 35).forEach((player) => {
        const tile = window.QuizUI.element("div", "person-tile");
        tile.append(window.QuizUI.avatar(player), window.QuizUI.element("span", null, player.name));
        grid.append(tile);
      });
      roster.append(grid);
    }
    wrap.append(join, roster);
  }

  function renderQuestion() {
    const question = window.QuizStore.currentQuestion(state);
    meta.textContent = "Вопрос " + (state.questionIndex + 1) + " из " + window.QUIZ_DATA.questions.length;
    const wrap = panel("question-layout");

    const top = window.QuizUI.element("div", "question-topline");
    top.append(
      window.QuizUI.element("div", "question-number", "Вопрос " + String(state.questionIndex + 1).padStart(2, "0"))
    );
    stopwatch = window.QuizUI.createStopwatch("stopwatch--screen");
    stopwatch.update(state);
    top.append(stopwatch.node);

    const content = window.QuizUI.element("div");
    const hero = window.QuizUI.element("div", "question-hero");
    hero.append(window.QuizUI.element("h2", "question-title", question.text));
    if (question.image) {
      const art = window.QuizUI.element("figure", "question-art");
      const image = document.createElement("img");
      image.src = question.image;
      image.alt = "";
      art.append(image);
      hero.append(art);
      hero.classList.add("has-art");
    }
    content.append(hero);
    const options = window.QuizUI.element("div", "screen-options");
    question.options.forEach((text, index) => {
      const row = window.QuizUI.element("div", "screen-option");
      row.append(
        window.QuizUI.element("span", "option-letter", window.QuizUI.letters[index]),
        window.QuizUI.element("span", null, text)
      );
      options.append(row);
    });
    content.append(options);

    const footer = window.QuizUI.element("div", "question-footer");
    const count = window.QuizUI.element("div", "answered-count");
    const strong = window.QuizUI.element("strong", null, "0");
    strong.id = "screenAnswered";
    const label = window.QuizUI.element("span", null, " из " + state.players.length + " ответили");
    label.id = "screenAnsweredLabel";
    count.append(strong, label);
    const progress = window.QuizUI.element("div", "progress");
    const bar = window.QuizUI.element("span");
    bar.id = "screenProgress";
    progress.append(bar);
    footer.append(count, progress);
    wrap.append(top, content, footer);
  }

  function renderReveal() {
    const question = window.QuizStore.currentQuestion(state);
    meta.textContent = "Правильный ответ";
    const wrap = panel("reveal-layout");
    const content = window.QuizUI.element("div");
    content.append(
      window.QuizUI.element("div", "question-number", "Вопрос " + String(state.questionIndex + 1).padStart(2, "0")),
      window.QuizUI.element("h2", null, "Правильный ответ")
    );
    const answer = window.QuizUI.element("div", "correct-answer");
    answer.append(
      window.QuizUI.element("span", "option-letter", window.QuizUI.letters[question.correct]),
      window.QuizUI.element("strong", null, question.options[question.correct])
    );
    content.append(answer);
    wrap.append(content);
  }

  function renderLeaderboard(final) {
    const rows = window.QuizStore.ranking(state).slice(0, 5);
    meta.textContent = final ? "Итоги викторины" : "Промежуточные результаты";
    const wrap = panel("leaderboard-layout");
    const title = window.QuizUI.element("div", "leaderboard-title");
    title.append(
      window.QuizUI.element("h2", null, final ? "Итоги класса" : "Промежуточный рейтинг"),
      window.QuizUI.element("p", null, final ? "Пять лучших результатов" : "Половина пути пройдена")
    );
    const board = window.QuizUI.element("div", "leaderboard");
    rows.forEach((player) => {
      const row = window.QuizUI.element("div", "leader-row");
      row.append(
        window.QuizUI.element("span", "leader-rank", String(player.place).padStart(2, "0")),
        window.QuizUI.avatar(player),
        window.QuizUI.element("span", "leader-name", player.name),
        window.QuizUI.element("span", "leader-score", player.score + " / " + window.QUIZ_DATA.questions.length)
      );
      board.append(row);
    });
    if (!rows.length) board.append(window.QuizUI.element("div", "empty-state", "Результаты появятся после ответов."));
    wrap.append(title, board);

    if (final) {
      const stats = window.QuizUI.classStatistics(state);
      const summary = window.QuizUI.element("div", "class-result");
      [
        [stats.players, "участников"],
        [stats.percent + "%", "правильных ответов"],
        [stats.right, "верных решений"]
      ].forEach(([value, label]) => {
        const cell = window.QuizUI.element("div");
        cell.append(window.QuizUI.element("strong", null, String(value)), window.QuizUI.element("span", null, label));
        summary.append(cell);
      });
      wrap.append(summary);
    }
  }

  function updateLive() {
    if (state.phase !== "question") return;
    const answered = window.QuizStore.answeredCount(state);
    const count = document.getElementById("screenAnswered");
    const label = document.getElementById("screenAnsweredLabel");
    const progress = document.getElementById("screenProgress");
    if (count) count.textContent = String(answered);
    if (label) label.textContent = " из " + state.players.length + " ответили";
    if (progress) progress.style.width = window.QuizUI.answeredPercent(state) + "%";
  }

  function animate() {
    if (stopwatch) stopwatch.update(window.QuizStore.read());
    window.requestAnimationFrame(animate);
  }

  window.QuizStore.subscribe(render);
  window.requestAnimationFrame(animate);
  window.setInterval(() => {
    state = window.QuizStore.read();
    updateLive();
  }, 250);
})();
