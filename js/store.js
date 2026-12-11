(function () {
  "use strict";

  const STORAGE_KEY = "history-quiz-demo-v1";
  const CHANNEL_NAME = "history-quiz-demo";
  const channel = "BroadcastChannel" in window ? new BroadcastChannel(CHANNEL_NAME) : null;
  const listeners = new Set();

  function freshState() {
    return {
      version: 1,
      phase: "lobby",
      questionIndex: 0,
      players: [],
      answers: {},
      deadline: null,
      midpointShown: false,
      startedAt: null,
      updatedAt: Date.now()
    };
  }

  function read() {
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (stored && stored.version === 1) return stored;
    } catch (error) {
      console.warn("Quiz state could not be read", error);
    }
    const state = freshState();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return state;
  }

  function notify(state) {
    listeners.forEach((listener) => listener(state));
  }

  function write(state) {
    state.updatedAt = Date.now();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    if (channel) channel.postMessage({ type: "state", updatedAt: state.updatedAt });
    notify(state);
    return state;
  }

  function change(mutator) {
    const state = read();
    const next = mutator(state) || state;
    return write(next);
  }

  function currentQuestion(state) {
    return window.QUIZ_DATA.questions[state.questionIndex] || null;
  }

  function answersFor(state, questionIndex) {
    return state.answers[String(questionIndex)] || {};
  }

  function answeredCount(state) {
    return Object.keys(answersFor(state, state.questionIndex)).length;
  }

  function isQuestionClosed(state, now = Date.now()) {
    if (state.phase !== "question") return true;
    const allAnswered = state.players.length > 0 && answeredCount(state) >= state.players.length;
    return allAnswered || Boolean(state.deadline && now >= state.deadline);
  }

  function scoreFor(state, playerId) {
    return window.QUIZ_DATA.questions.reduce((total, question, index) => {
      const answer = answersFor(state, index)[playerId];
      return total + (answer === question.correct ? 1 : 0);
    }, 0);
  }

  function ranking(state) {
    return state.players
      .map((player) => ({ ...player, score: scoreFor(state, player.id) }))
      .sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt)
      .map((player, index, list) => ({
        ...player,
        place: index > 0 && player.score === list[index - 1].score ? list[index - 1].place : index + 1
      }));
  }

  function join(player) {
    const state = read();
    const normalized = player.name.trim().toLocaleLowerCase("ru");
    const duplicate = state.players.some((item) => item.name.trim().toLocaleLowerCase("ru") === normalized && item.id !== player.id);
    if (duplicate) {
      return { ok: false, error: "Такое имя уже занято. Добавьте другую букву или уточнение." };
    }
    const existing = state.players.find((item) => item.id === player.id);
    if (existing) {
      existing.name = player.name.trim();
      write(state);
      return { ok: true, player: existing };
    }
    const nextPlayer = {
      id: player.id,
      name: player.name.trim(),
      avatar: Math.abs(hash(player.id)) % 8,
      joinedAt: Date.now()
    };
    state.players.push(nextPlayer);
    write(state);
    return { ok: true, player: nextPlayer };
  }

  function submitAnswer(playerId, optionIndex) {
    let result = { ok: false, error: "Ответ не принят" };
    change((state) => {
      if (state.phase !== "question" || isQuestionClosed(state)) {
        result = { ok: false, error: "Время ответа закончилось" };
        return state;
      }
      if (!state.players.some((player) => player.id === playerId)) {
        result = { ok: false, error: "Участник не найден" };
        return state;
      }
      const key = String(state.questionIndex);
      state.answers[key] ||= {};
      if (state.answers[key][playerId] !== undefined) {
        result = { ok: false, error: "Ответ уже зафиксирован" };
        return state;
      }
      state.answers[key][playerId] = optionIndex;
      result = { ok: true };
      return state;
    });
    return result;
  }

  function start() {
    return change((state) => {
      if (!state.players.length) return state;
      state.phase = "question";
      state.questionIndex = 0;
      state.answers = {};
      state.deadline = Date.now() + window.QUIZ_DATA.durationSeconds * 1000;
      state.midpointShown = false;
      state.startedAt = Date.now();
      return state;
    });
  }

  function reveal() {
    return change((state) => {
      if (state.phase !== "question" || !isQuestionClosed(state)) return state;
      state.phase = "reveal";
      state.deadline = null;
      return state;
    });
  }

  function advance() {
    return change((state) => {
      const total = window.QUIZ_DATA.questions.length;
      if (state.phase === "reveal") {
        const midpointIndex = Math.floor(total / 2) - 1;
        if (!state.midpointShown && state.questionIndex === midpointIndex) {
          state.phase = "midpoint";
          state.midpointShown = true;
          return state;
        }
        if (state.questionIndex >= total - 1) {
          state.phase = "final";
          return state;
        }
        state.questionIndex += 1;
        state.phase = "question";
        state.deadline = Date.now() + window.QUIZ_DATA.durationSeconds * 1000;
        return state;
      }
      if (state.phase === "midpoint") {
        state.questionIndex += 1;
        state.phase = "question";
        state.deadline = Date.now() + window.QUIZ_DATA.durationSeconds * 1000;
      }
      return state;
    });
  }

  function reset() {
    return write(freshState());
  }

  function subscribe(listener) {
    listeners.add(listener);
    listener(read());
    return () => listeners.delete(listener);
  }

  function hash(value) {
    let result = 0;
    for (let index = 0; index < value.length; index += 1) {
      result = ((result << 5) - result + value.charCodeAt(index)) | 0;
    }
    return result;
  }

  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY) notify(read());
  });
  if (channel) channel.addEventListener("message", () => notify(read()));

  window.QuizStore = {
    read,
    subscribe,
    join,
    submitAnswer,
    start,
    reveal,
    advance,
    reset,
    currentQuestion,
    answersFor,
    answeredCount,
    isQuestionClosed,
    scoreFor,
    ranking,
    hash
  };
})();
