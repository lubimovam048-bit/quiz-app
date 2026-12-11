(function () {
  "use strict";

  // Хранилище игры. Если в js/config.js указан Supabase — общая игра для всех устройств.
  // Иначе — демо-режим: вкладки одного браузера через localStorage.

  const config = window.QUIZ_CONFIG || {};
  const remoteEnabled = Boolean(config.supabaseUrl && config.supabaseAnonKey);
  const listeners = new Set();
  const connectionListeners = new Set();
  let state = freshState();
  let clockOffset = 0;
  let online = !remoteEnabled;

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
      round: 0,
      updatedAt: Date.now()
    };
  }

  function now() {
    return Date.now() + clockOffset;
  }

  function notify() {
    listeners.forEach((listener) => listener(state));
  }

  function setOnline(value) {
    if (online === value) return;
    online = value;
    connectionListeners.forEach((listener) => listener(online));
  }

  // ---------- Чтение состояния ----------

  function read() {
    return state;
  }

  function currentQuestion(current) {
    return window.QUIZ_DATA.questions[current.questionIndex] || null;
  }

  function answersFor(current, questionIndex) {
    return current.answers[String(questionIndex)] || {};
  }

  function answeredCount(current) {
    return Object.keys(answersFor(current, current.questionIndex)).length;
  }

  function isQuestionClosed(current, at = now()) {
    if (current.phase !== "question") return true;
    const allAnswered = current.players.length > 0 && answeredCount(current) >= current.players.length;
    return allAnswered || Boolean(current.deadline && at >= current.deadline);
  }

  function scoreFor(current, playerId) {
    return window.QUIZ_DATA.questions.reduce((total, question, index) => {
      const answer = answersFor(current, index)[playerId];
      return total + (answer === question.correct ? 1 : 0);
    }, 0);
  }

  function ranking(current) {
    return current.players
      .map((player) => ({ ...player, score: scoreFor(current, player.id) }))
      .sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt)
      .map((player, index, list) => ({
        ...player,
        place: index > 0 && player.score === list[index - 1].score ? list[index - 1].place : index + 1
      }));
  }

  function hash(value) {
    let result = 0;
    for (let index = 0; index < value.length; index += 1) {
      result = ((result << 5) - result + value.charCodeAt(index)) | 0;
    }
    return result;
  }

  // ---------- Команды пульта (общая логика) ----------
  // Каждая команда превращается в «патч», который применяет выбранное хранилище.

  const duration = () => window.QUIZ_DATA.durationSeconds;

  function startPatch() {
    return { phase: "question", questionIndex: 0, seconds: duration(), midpointShown: false, started: true, clear: "answers" };
  }

  function closePatch() {
    if (state.phase !== "question" || isQuestionClosed(state)) return null;
    return { phase: "question", questionIndex: state.questionIndex, seconds: 0, midpointShown: state.midpointShown, clear: "none" };
  }

  function revealPatch() {
    if (state.phase !== "question" || !isQuestionClosed(state)) return null;
    return { phase: "reveal", questionIndex: state.questionIndex, seconds: null, midpointShown: state.midpointShown, clear: "none" };
  }

  function advancePatch() {
    const total = window.QUIZ_DATA.questions.length;
    const base = { seconds: null, midpointShown: state.midpointShown, clear: "none", questionIndex: state.questionIndex };
    if (state.phase === "reveal") {
      const midpointIndex = Math.floor(total / 2) - 1;
      if (!state.midpointShown && state.questionIndex === midpointIndex) {
        return { ...base, phase: "midpoint", midpointShown: true };
      }
      if (state.questionIndex >= total - 1) return { ...base, phase: "final" };
      return { ...base, phase: "question", questionIndex: state.questionIndex + 1, seconds: duration() };
    }
    if (state.phase === "midpoint") {
      return { ...base, phase: "question", questionIndex: state.questionIndex + 1, seconds: duration() };
    }
    return null;
  }

  function resetPatch() {
    return { phase: "lobby", questionIndex: 0, seconds: null, midpointShown: false, clear: "all" };
  }

  // ---------- Демо-режим: localStorage ----------

  function createLocalBackend() {
    const STORAGE_KEY = "history-quiz-demo-v1";
    const channel = "BroadcastChannel" in window ? new BroadcastChannel("history-quiz-demo") : null;

    function load() {
      try {
        const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
        if (stored && stored.version === 1) return stored;
      } catch (error) {
        console.warn("Quiz state could not be read", error);
      }
      return freshState();
    }

    function save(next) {
      next.updatedAt = Date.now();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      if (channel) channel.postMessage({ type: "state" });
      state = next;
      notify();
    }

    function refresh() {
      state = load();
      notify();
    }

    window.addEventListener("storage", (event) => {
      if (event.key === STORAGE_KEY) refresh();
    });
    if (channel) channel.addEventListener("message", refresh);
    state = load();

    return {
      async join(player) {
        const next = load();
        const normalized = player.name.trim().toLocaleLowerCase("ru");
        if (next.players.some((item) => item.name.trim().toLocaleLowerCase("ru") === normalized && item.id !== player.id)) {
          return { ok: false, error: "Такое имя уже занято. Добавьте другую букву или уточнение." };
        }
        const existing = next.players.find((item) => item.id === player.id);
        if (existing) existing.name = player.name.trim();
        else next.players.push({ id: player.id, name: player.name.trim(), avatar: player.avatar, joinedAt: Date.now() });
        save(next);
        return { ok: true };
      },
      async submitAnswer(playerId, optionIndex) {
        const next = load();
        if (next.phase !== "question" || isQuestionClosed(next)) return { ok: false, error: "Время ответа закончилось" };
        if (!next.players.some((player) => player.id === playerId)) return { ok: false, error: "Участник не найден" };
        const key = String(next.questionIndex);
        next.answers[key] ||= {};
        if (next.answers[key][playerId] !== undefined) return { ok: false, error: "Ответ уже зафиксирован" };
        next.answers[key][playerId] = optionIndex;
        save(next);
        return { ok: true };
      },
      async apply(patch) {
        const next = load();
        if (patch.clear === "all") next.players = [];
        if (patch.clear === "answers" || patch.clear === "all") next.answers = {};
        next.phase = patch.phase;
        next.questionIndex = patch.questionIndex;
        next.deadline = patch.seconds === null ? null : Date.now() + patch.seconds * 1000;
        next.midpointShown = patch.midpointShown;
        if (patch.started) next.startedAt = Date.now();
        if (patch.clear === "all") next.startedAt = null;
        save(next);
      }
    };
  }

  // ---------- Общая игра: Supabase ----------

  function createRemoteBackend() {
    const gameId = config.gameId || "main";
    if (!window.supabase || typeof window.supabase.createClient !== "function") {
      console.error("Supabase library is not loaded");
      setOnline(false);
      return null;
    }
    const client = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
    let loading = null;

    function toMs(value) {
      return value ? Date.parse(value) : null;
    }

    function applyGame(row) {
      state.phase = row.phase;
      state.questionIndex = row.question_index;
      state.deadline = toMs(row.deadline);
      state.midpointShown = row.midpoint_shown;
      state.startedAt = toMs(row.started_at);
      state.round = row.round;
      state.updatedAt = Date.now();
    }

    function applyPlayer(row) {
      if (row.game_id !== gameId) return;
      const player = { id: row.id, name: row.name, avatar: row.avatar, joinedAt: toMs(row.joined_at) };
      const index = state.players.findIndex((item) => item.id === row.id);
      if (index >= 0) state.players[index] = player;
      else state.players.push(player);
      state.players.sort((a, b) => a.joinedAt - b.joinedAt);
    }

    function applyAnswer(row) {
      if (row.game_id !== gameId) return;
      const key = String(row.question_index);
      state.answers[key] ||= {};
      state.answers[key][row.player_id] = row.option;
    }

    async function syncClock() {
      const before = Date.now();
      const { data, error } = await client.rpc("quiz_now");
      const after = Date.now();
      if (!error && typeof data === "number") clockOffset = data - (before + after) / 2;
    }

    async function load() {
      if (loading) return loading;
      loading = (async () => {
        const [game, players, answers] = await Promise.all([
          client.from("quiz_games").select("*").eq("id", gameId).maybeSingle(),
          client.from("quiz_players").select("*").eq("game_id", gameId).order("joined_at"),
          client.from("quiz_answers").select("*").eq("game_id", gameId)
        ]);
        if (game.error || players.error || answers.error || !game.data) {
          console.error("Quiz state could not be loaded", game.error || players.error || answers.error || "no game row");
          setOnline(false);
          return;
        }
        const next = freshState();
        state = next;
        applyGame(game.data);
        players.data.forEach(applyPlayer);
        answers.data.forEach(applyAnswer);
        setOnline(true);
        notify();
      })().finally(() => { loading = null; });
      return loading;
    }

    client
      .channel("quiz-" + gameId)
      .on("postgres_changes", { event: "*", schema: "public", table: "quiz_games", filter: "id=eq." + gameId }, (payload) => {
        if (!payload.new || !payload.new.id) return;
        if (payload.new.round !== state.round) {
          load();
          return;
        }
        applyGame(payload.new);
        notify();
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "quiz_players", filter: "game_id=eq." + gameId }, (payload) => {
        applyPlayer(payload.new);
        notify();
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "quiz_players", filter: "game_id=eq." + gameId }, (payload) => {
        applyPlayer(payload.new);
        notify();
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "quiz_answers", filter: "game_id=eq." + gameId }, (payload) => {
        applyAnswer(payload.new);
        notify();
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") load();
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") setOnline(false);
      });

    syncClock();
    load();
    // Страховка на случай пропущенных событий.
    window.setInterval(load, 15000);
    window.setInterval(syncClock, 60000);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) load();
    });

    async function rpc(name, args) {
      const { data, error } = await client.rpc(name, args);
      if (error) {
        console.error(name, error);
        return { ok: false, error: "Нет связи с игрой. Попробуйте ещё раз." };
      }
      return data || { ok: true };
    }

    return {
      async join(player) {
        const result = await rpc("quiz_join", { p_game: gameId, p_player: player.id, p_name: player.name, p_avatar: player.avatar });
        if (result.ok) await load();
        return result;
      },
      async submitAnswer(playerId, optionIndex) {
        const result = await rpc("quiz_answer", { p_game: gameId, p_player: playerId, p_question: state.questionIndex, p_option: optionIndex });
        if (result.ok) {
          applyAnswer({ game_id: gameId, question_index: state.questionIndex, player_id: playerId, option: optionIndex });
          notify();
        }
        return result;
      },
      async apply(patch) {
        const result = await rpc("quiz_host", {
          p_game: gameId,
          p_phase: patch.phase,
          p_question: patch.questionIndex,
          p_seconds: patch.seconds,
          p_midpoint: patch.midpointShown,
          p_started: Boolean(patch.started),
          p_clear: patch.clear
        });
        await load();
        return result;
      }
    };
  }

  const backend = (remoteEnabled && createRemoteBackend()) || (remoteEnabled ? null : createLocalBackend());
  const unavailable = async () => ({ ok: false, error: "Нет связи с игрой" });

  function run(patch) {
    if (!patch || !backend) return Promise.resolve();
    return backend.apply(patch);
  }

  window.QuizStore = {
    remote: remoteEnabled,
    read,
    now,
    isOnline: () => online,
    subscribe(listener) {
      listeners.add(listener);
      listener(state);
      return () => listeners.delete(listener);
    },
    onConnection(listener) {
      connectionListeners.add(listener);
      listener(online);
      return () => connectionListeners.delete(listener);
    },
    join(player) {
      if (!backend) return unavailable();
      return backend.join({ ...player, avatar: Math.abs(hash(player.id)) % 8 });
    },
    submitAnswer(playerId, optionIndex) {
      return backend ? backend.submitAnswer(playerId, optionIndex) : unavailable();
    },
    start: () => run(startPatch()),
    closeAnswers: () => run(closePatch()),
    reveal: () => run(revealPatch()),
    advance: () => run(advancePatch()),
    reset: () => run(resetPatch()),
    currentQuestion,
    answersFor,
    answeredCount,
    isQuestionClosed,
    scoreFor,
    ranking,
    hash
  };
})();
