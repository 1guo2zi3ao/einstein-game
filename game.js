(function () {
  "use strict";

  var Engine = window.EinsteinEngine;
  if (!Engine) {
    return;
  }

  var RED = Engine.COLOR_RED;
  var BLUE = Engine.COLOR_BLUE;
  var WAIT_ROLL = Engine.PHASE_WAIT_ROLL;
  var WAIT_MOVE = Engine.PHASE_WAIT_MOVE;
  var GAME_OVER = Engine.PHASE_GAME_OVER;
  var BOARD_SIZE = Engine.BOARD_SIZE;
  var GAME_MODE_PVE = Engine.GAME_MODE_PVE;
  var GAME_MODE_PVP = Engine.GAME_MODE_PVP;
  var GAME_MODE_AIAI = Engine.GAME_MODE_AIAI;

  var SAVE_KEY = "einstein_tactical_save_v1";
  var META_KEY = "einstein_tactical_meta_v1";
  var SAVE_FILE_NAME = "einstein_save.txt";
  var ROLL_DELAY_MS = 280;
  var UNDO_LIMIT = 200;

  var AI_SPEED_TIMINGS = {
    slow: { rollDelay: 850, paintDelay: 160 },
    normal: { rollDelay: 420, paintDelay: 55 },
    fast: { rollDelay: 140, paintDelay: 20 }
  };

  var WEIGHT_LABELS = {
    piece_base: "棋子基础价值",
    closeness_square: "进度平方奖励",
    closeness_linear: "进度线性奖励",
    nearest_progress: "最近棋子进度",
    second_nearest: "次近棋子进度",
    near_goal: "接近目标奖励",
    capture_edge: "吃子机会",
    number_bias: "编号偏好"
  };

  function $(id) {
    return document.getElementById(id);
  }

  var refs = {
    boardGrid: $("boardGrid"),
    boardArrows: $("boardArrows"),
    moveArrowLine: $("moveArrowLine"),
    resultOverlay: $("resultOverlay"),
    resultEmblem: $("resultEmblem"),
    resultTitle: $("resultTitle"),
    resultReason: $("resultReason"),
    rematchButton: $("rematchButton"),
    resultNewGameButton: $("resultNewGameButton"),
    redPanel: $("redPanel"),
    bluePanel: $("bluePanel"),
    redRole: $("redRole"),
    blueRole: $("blueRole"),
    redSurvivors: $("redSurvivors"),
    blueSurvivors: $("blueSurvivors"),
    turnEyebrow: $("turnEyebrow"),
    turnHeadline: $("turnHeadline"),
    turnPhase: $("turnPhase"),
    turnDot: $("turnDot"),
    matchTurn: $("matchTurn"),
    matchLayout: $("matchLayout"),
    liveStatus: $("liveStatus"),
    statusDot: $("statusDot"),
    turnBadge: $("turnBadge"),
    modePill: $("modePill"),
    difficultyPill: $("difficultyPill"),
    modeDetail: $("modeDetail"),
    diceLabel: $("diceLabel"),
    allowedText: $("allowedText"),
    diceDie: $("diceDie"),
    allowedChips: $("allowedChips"),
    rollButton: $("rollButton"),
    rollButtonText: $("rollButtonText"),
    controlHint: $("controlHint"),
    aiControlBar: $("aiControlBar"),
    aiRunState: $("aiRunState"),
    aiPauseButton: $("aiPauseButton"),
    aiPauseButtonText: $("aiPauseButtonText"),
    aiStepButton: $("aiStepButton"),
    aiSpeedSelect: $("aiSpeedSelect"),
    undoButton: $("undoButton"),
    newGameButton: $("newGameButton"),
    restartButton: $("restartButton"),
    saveButton: $("saveButton"),
    loadButton: $("loadButton"),
    fileInput: $("fileInput"),
    moveCount: $("moveCount"),
    lastMoveContent: $("lastMoveContent"),
    lastMoveMeta: $("lastMoveMeta"),
    moveList: $("moveList"),
    aiDepth: $("aiDepth"),
    aiNodes: $("aiNodes"),
    aiElapsed: $("aiElapsed"),
    aiPanelMeta: $("aiPanelMeta"),
    weightGrid: $("weightGrid"),
    autosaveStatus: $("autosaveStatus"),
    newGameDialog: $("newGameDialog"),
    newGameForm: $("newGameForm"),
    closeNewGameButton: $("closeNewGameButton"),
    cancelNewGameButton: $("cancelNewGameButton"),
    startGameButton: $("startGameButton"),
    sideSection: $("sideSection"),
    sideLegend: $("sideLegend"),
    redSideHint: $("redSideHint"),
    blueSideHint: $("blueSideHint"),
    difficultySection: $("difficultySection"),
    difficultyNote: $("difficultyNote"),
    layoutEditor: $("layoutEditor"),
    layoutLegend: $("layoutLegend"),
    layoutNote: $("layoutNote"),
    layoutSlots: $("layoutSlots"),
    previewBoard: $("previewBoard"),
    previewCode: $("previewCode"),
    defaultLayoutButton: $("defaultLayoutButton"),
    randomLayoutButton: $("randomLayoutButton"),
    resetDialogButton: $("resetDialogButton"),
    helpButton: $("helpButton"),
    helpDialog: $("helpDialog"),
    closeHelpButton: $("closeHelpButton"),
    helpCloseFooter: $("helpCloseFooter"),
    toastRegion: $("toastRegion"),
    liveRegion: $("liveRegion")
  };

  var humanColorInputs = Array.prototype.slice.call(
    document.querySelectorAll('input[name="humanColor"]')
  );
  var gameModeInputs = Array.prototype.slice.call(
    document.querySelectorAll('input[name="gameMode"]')
  );
  var aiDifficultyInputs = Array.prototype.slice.call(
    document.querySelectorAll('input[name="aiDifficulty"]')
  );

  var state = null;
  var gameMode = GAME_MODE_PVE;
  var aiDifficulty = "standard";
  var aiSpeed = "normal";
  var aiPaused = false;
  var undoStack = [];
  var boardCells = [];
  var selectedPiece = null;
  var legalMoves = [];
  var legalMovesForSelected = [];
  var aiThinking = false;
  var isRolling = false;
  var pendingTimer = null;
  var pendingFrame = null;
  var diceAnimationTimer = null;
  var aiWorker = null;
  var aiRequestSerial = 0;
  var aiWorkerUnavailable = false;
  var asyncGeneration = 0;
  var currentRedLayout = [1, 2, 3, 4, 5, 6];
  var currentBlueLayout = [5, 4, 3, 2, 1, 6];
  var dialogRedLayout = [1, 2, 3, 4, 5, 6];
  var dialogBlueLayout = [5, 4, 3, 2, 1, 6];
  var dialogOriginalRedLayout = [1, 2, 3, 4, 5, 6];
  var dialogOriginalBlueLayout = [5, 4, 3, 2, 1, 6];
  var lastAiInfo = null;
  var storageUsable = true;

  function clampNumber(value, fallback) {
    var number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }

  function formatInteger(value) {
    var number = Number(value);
    if (!Number.isFinite(number)) {
      return "--";
    }
    return Math.round(number).toLocaleString("zh-CN");
  }

  function formatElapsedMs(value) {
    var number = clampNumber(value, -1);
    if (number < 0) {
      return "--";
    }
    if (number >= 100) {
      return Math.round(number) + " ms";
    }
    return number.toFixed(1) + " ms";
  }

  function padThree(value) {
    var number = Number.isInteger(value) ? Math.max(0, value) : 0;
    return String(number).padStart(3, "0");
  }

  function padTwo(value) {
    return String(value).padStart(2, "0");
  }

  function clockNow() {
    var now = new Date();
    return (
      padTwo(now.getHours()) + ":" +
      padTwo(now.getMinutes()) + ":" +
      padTwo(now.getSeconds())
    );
  }

  function coordLabel(row, col) {
    return String.fromCharCode(65 + col) + String(Number(row) + 1);
  }

  function coordFromIndex(index) {
    return {
      row: Math.floor(index / BOARD_SIZE),
      col: index % BOARD_SIZE
    };
  }

  function validCoord(row, col) {
    return (
      Number.isInteger(row) &&
      Number.isInteger(col) &&
      row >= 0 &&
      row < BOARD_SIZE &&
      col >= 0 &&
      col < BOARD_SIZE
    );
  }

  function colorChinese(color) {
    return color === BLUE ? "蓝方" : "红方";
  }

  function colorClass(color) {
    return color === BLUE ? "blue" : "red";
  }

  function normalizeGameMode(value) {
    if (value === GAME_MODE_PVP || value === GAME_MODE_AIAI) {
      return value;
    }
    return GAME_MODE_PVE;
  }

  function normalizeAiDifficulty(value) {
    return Object.prototype.hasOwnProperty.call(
      Engine.AI_DIFFICULTIES,
      value
    ) ? value : "standard";
  }

  function normalizeAiSpeed(value) {
    return Object.prototype.hasOwnProperty.call(
      AI_SPEED_TIMINGS,
      value
    ) ? value : "normal";
  }

  function normalizeColor(value) {
    return Number(value) === BLUE ? BLUE : RED;
  }

  function roleLabel(color) {
    if (gameMode === GAME_MODE_PVP) {
      return "人员";
    }
    if (gameMode === GAME_MODE_AIAI) {
      return "AI";
    }
    return state && color === state.humanColor ? "人员" : "计算机";
  }

  function actionActorLabel(color) {
    if (gameMode === GAME_MODE_PVP) {
      return colorChinese(color);
    }
    if (gameMode === GAME_MODE_AIAI) {
      return colorChinese(color) + " AI";
    }
    return state && color === state.humanColor ? "你" : "计算机";
  }

  function layoutCopy(layout) {
    return Array.isArray(layout) ? layout.slice() : [1, 2, 3, 4, 5, 6];
  }

  function isLayoutPermutation(layout) {
    if (!Array.isArray(layout) || layout.length !== Engine.PIECE_COUNT) {
      return false;
    }
    var seen = {};
    for (var i = 0; i < layout.length; i += 1) {
      var number = layout[i];
      if (!Number.isInteger(number) || number < 1 ||
          number > Engine.PIECE_COUNT || seen[number]) {
        return false;
      }
      seen[number] = true;
    }
    return true;
  }

  function fixedLayout(color) {
    var decoded = Engine.layoutDecode(Engine.chooseLayout(color));
    return decoded || [1, 2, 3, 4, 5, 6];
  }

  function layoutFromCode(code) {
    var decoded = Engine.layoutDecode(code);
    return decoded || [1, 2, 3, 4, 5, 6];
  }

  function layoutFromStateColor(sourceState, color) {
    if (!sourceState) {
      return color === BLUE
        ? fixedLayout(BLUE)
        : [1, 2, 3, 4, 5, 6];
    }
    var code = color === BLUE
      ? sourceState.blueLayoutCode
      : sourceState.redLayoutCode;
    return layoutFromCode(code);
  }

  function syncCurrentLayouts() {
    currentRedLayout = layoutFromStateColor(state, RED);
    currentBlueLayout = layoutFromStateColor(state, BLUE);
  }

  function normalizedGameSettings(options) {
    var source = options || {};
    var mode = normalizeGameMode(source.gameMode);
    var difficulty = normalizeAiDifficulty(source.aiDifficulty);
    var speed = normalizeAiSpeed(source.aiSpeed);
    var humanColor = normalizeColor(source.humanColor);
    var hasRed = isLayoutPermutation(source.redLayout);
    var hasBlue = isLayoutPermutation(source.blueLayout);
    var redLayout = hasRed
      ? layoutCopy(source.redLayout)
      : [1, 2, 3, 4, 5, 6];
    var blueLayout = hasBlue
      ? layoutCopy(source.blueLayout)
      : fixedLayout(BLUE);

    if (mode === GAME_MODE_PVE) {
      if (humanColor === RED) {
        blueLayout = fixedLayout(BLUE);
      } else {
        redLayout = fixedLayout(RED);
      }
    } else if (mode === GAME_MODE_AIAI) {
      redLayout = fixedLayout(RED);
      blueLayout = fixedLayout(BLUE);
    }

    return {
      gameMode: mode,
      aiDifficulty: difficulty,
      aiSpeed: speed,
      humanColor: humanColor,
      redLayout: redLayout,
      blueLayout: blueLayout
    };
  }

  function cloneStateSnapshot(source) {
    return {
      board: {
        cells: Int8Array.from(source.board.cells),
        currentPlayer: source.board.currentPlayer
      },
      humanColor: source.humanColor,
      phase: source.phase,
      dice: source.dice,
      winner: source.winner,
      turnNumber: source.turnNumber,
      redLayoutCode: source.redLayoutCode,
      blueLayoutCode: source.blueLayoutCode,
      lastMove: source.lastMove
        ? {
            fromRow: source.lastMove.fromRow,
            fromCol: source.lastMove.fromCol,
            toRow: source.lastMove.toRow,
            toCol: source.lastMove.toCol
          }
        : null,
      winReason: source.winReason,
      history: Array.isArray(source.history)
        ? source.history.map(function (item) {
            return Object.assign({}, item);
          })
        : []
    };
  }

  function pushUndoSnapshot() {
    if (!state) {
      return false;
    }
    undoStack.push(cloneStateSnapshot(state));
    if (undoStack.length > UNDO_LIMIT) {
      undoStack.splice(0, undoStack.length - UNDO_LIMIT);
    }
    return true;
  }

  function findUndoTargetIndex() {
    if (
      !state ||
      state.phase === GAME_OVER ||
      undoStack.length === 0
    ) {
      return -1;
    }
    if (gameMode !== GAME_MODE_PVE) {
      return undoStack.length - 1;
    }
    for (var i = undoStack.length - 1; i >= 0; i -= 1) {
      var snapshot = undoStack[i];
      if (
        snapshot.board.currentPlayer === snapshot.humanColor &&
        snapshot.phase === WAIT_ROLL
      ) {
        return i;
      }
    }
    return -1;
  }

  function canUndo() {
    return findUndoTargetIndex() >= 0;
  }

  function getStorage() {
    if (!storageUsable) {
      return null;
    }
    try {
      return window.localStorage;
    } catch (error) {
      storageUsable = false;
      return null;
    }
  }

  function readStoredSave() {
    var storage = getStorage();
    if (!storage) {
      return null;
    }
    try {
      return storage.getItem(SAVE_KEY);
    } catch (error) {
      storageUsable = false;
      return null;
    }
  }

  function writeStoredSave(text) {
    var storage = getStorage();
    if (!storage) {
      return false;
    }
    try {
      storage.setItem(SAVE_KEY, text);
      return true;
    } catch (error) {
      storageUsable = false;
      return false;
    }
  }

  function removeStoredSave() {
    var storage = getStorage();
    if (!storage) {
      return false;
    }
    try {
      storage.removeItem(SAVE_KEY);
      return true;
    } catch (error) {
      storageUsable = false;
      return false;
    }
  }

  function readStoredMeta() {
    var storage = getStorage();
    if (!storage) {
      return null;
    }
    try {
      var raw = storage.getItem(META_KEY);
      if (!raw) {
        return null;
      }
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") {
        return null;
      }
      return {
        gameMode: normalizeGameMode(parsed.gameMode),
        aiDifficulty: normalizeAiDifficulty(parsed.aiDifficulty),
        aiSpeed: normalizeAiSpeed(parsed.aiSpeed),
        humanColor: normalizeColor(parsed.humanColor),
        redLayout: isLayoutPermutation(parsed.redLayout)
          ? layoutCopy(parsed.redLayout)
          : null,
        blueLayout: isLayoutPermutation(parsed.blueLayout)
          ? layoutCopy(parsed.blueLayout)
          : null
      };
    } catch (error) {
      return null;
    }
  }

  function persistRuntimeMeta() {
    var storage = getStorage();
    if (!storage) {
      return false;
    }
    var redLayout = state
      ? layoutFromStateColor(state, RED)
      : layoutCopy(currentRedLayout);
    var blueLayout = state
      ? layoutFromStateColor(state, BLUE)
      : layoutCopy(currentBlueLayout);
    var meta = {
      gameMode: gameMode,
      aiDifficulty: aiDifficulty,
      aiSpeed: aiSpeed,
      humanColor: state ? state.humanColor : RED,
      redLayout: redLayout,
      blueLayout: blueLayout
    };
    try {
      storage.setItem(META_KEY, JSON.stringify(meta));
      return true;
    } catch (error) {
      storageUsable = false;
      return false;
    }
  }

  function writeAutosave() {
    persistRuntimeMeta();
    if (!state) {
      return;
    }
    if (state.phase === GAME_OVER) {
      removeStoredSave();
      refs.autosaveStatus.textContent = storageUsable
        ? "终局不自动保存"
        : "本地存储不可用";
      return;
    }

    var text;
    try {
      text = Engine.serializeSave(state);
    } catch (error) {
      refs.autosaveStatus.textContent = "自动存档失败";
      return;
    }
    if (writeStoredSave(text)) {
      refs.autosaveStatus.textContent = clockNow() + " 已自动保存";
    } else {
      refs.autosaveStatus.textContent = "本地存储不可用";
    }
  }

  function showToast(message, type) {
    var toast = document.createElement("div");
    toast.className = "toast" + (type ? " is-" + type : "");
    toast.textContent = message;
    refs.toastRegion.appendChild(toast);

    window.requestAnimationFrame(function () {
      toast.classList.add("is-visible");
    });
    window.setTimeout(function () {
      toast.classList.remove("is-visible");
      window.setTimeout(function () {
        if (toast.parentNode) {
          toast.parentNode.removeChild(toast);
        }
      }, 220);
    }, 3400);
  }

  function announce(message) {
    refs.liveRegion.textContent = "";
    window.setTimeout(function () {
      refs.liveRegion.textContent = message;
    }, 20);
  }

  function cancelAsyncTasks() {
    asyncGeneration += 1;
    if (pendingTimer !== null) {
      window.clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    if (pendingFrame !== null) {
      window.cancelAnimationFrame(pendingFrame);
      pendingFrame = null;
    }
    detachAiWorker();
    stopDiceAnimation();
    aiThinking = false;
    isRolling = false;
  }

  function resetInteraction() {
    selectedPiece = null;
    legalMoves = [];
    legalMovesForSelected = [];
  }

  function stopDiceAnimation() {
    if (diceAnimationTimer !== null) {
      window.clearInterval(diceAnimationTimer);
      diceAnimationTimer = null;
    }
  }

  function startDiceAnimation() {
    stopDiceAnimation();
    diceAnimationTimer = window.setInterval(function () {
      refs.diceDie.dataset.dice = String(
        Math.floor(Math.random() * Engine.PIECE_COUNT) + 1
      );
    }, 65);
  }

  function isHumanControlledColor(color) {
    if (gameMode === GAME_MODE_PVP) {
      return true;
    }
    if (gameMode === GAME_MODE_AIAI) {
      return false;
    }
    return Boolean(state && color === state.humanColor);
  }

  function isAiControlledColor(color) {
    return !isHumanControlledColor(color);
  }

  function isCurrentAiTurn() {
    return Boolean(
      state &&
      state.phase !== GAME_OVER &&
      isAiControlledColor(state.board.currentPlayer)
    );
  }

  function currentAiTiming() {
    return AI_SPEED_TIMINGS[aiSpeed] || AI_SPEED_TIMINGS.normal;
  }

  function canHumanRoll() {
    return Boolean(
      state &&
      state.phase === WAIT_ROLL &&
      isHumanControlledColor(state.board.currentPlayer) &&
      !aiThinking &&
      !isRolling
    );
  }

  function canHumanMove() {
    return Boolean(
      state &&
      state.phase === WAIT_MOVE &&
      isHumanControlledColor(state.board.currentPlayer) &&
      !aiThinking &&
      !isRolling
    );
  }

  function buildWeightGrid() {
    var fragment = document.createDocumentFragment();
    Engine.AI_WEIGHT_KEYS.forEach(function (key) {
      var item = document.createElement("div");
      item.className = "weight-item";

      var label = document.createElement("span");
      label.textContent = WEIGHT_LABELS[key] || key;

      var code = document.createElement("code");
      code.textContent = key;

      var value = document.createElement("strong");
      value.textContent = String(Engine.AI_WEIGHT_DEFAULTS[key]);

      item.appendChild(label);
      item.appendChild(code);
      item.appendChild(value);
      fragment.appendChild(item);
    });
    refs.weightGrid.replaceChildren(fragment);
  }

  function buildBoard() {
    var fragment = document.createDocumentFragment();
    var redTarget = Engine.targetCorner(RED);
    var blueTarget = Engine.targetCorner(BLUE);
    boardCells = [];

    for (var row = 0; row < BOARD_SIZE; row += 1) {
      for (var col = 0; col < BOARD_SIZE; col += 1) {
        var index = row * BOARD_SIZE + col;
        var cell = document.createElement("button");
        cell.type = "button";
        cell.className = "cell";
        cell.dataset.row = String(row);
        cell.dataset.col = String(col);
        if ((row + col) % 2 === 1) {
          cell.classList.add("is-dark");
        }
        if (Engine.regionContains(RED, row, col)) {
          cell.classList.add("is-origin-red");
        }
        if (Engine.regionContains(BLUE, row, col)) {
          cell.classList.add("is-origin-blue");
        }

        var coord = document.createElement("span");
        coord.className = "cell-coord";
        coord.setAttribute("aria-hidden", "true");
        coord.textContent = coordLabel(row, col);

        var slot = document.createElement("span");
        slot.className = "piece-slot";
        slot.setAttribute("aria-hidden", "true");

        var marker = document.createElement("span");
        marker.className = "cell-marker";
        marker.setAttribute("aria-hidden", "true");

        cell.appendChild(coord);
        cell.appendChild(slot);

        if (row === redTarget.row && col === redTarget.col) {
          cell.classList.add("is-target-red");
          var redMark = document.createElement("span");
          redMark.className = "target-mark red";
          redMark.setAttribute("aria-hidden", "true");
          redMark.textContent = "R";
          cell.appendChild(redMark);
        }
        if (row === blueTarget.row && col === blueTarget.col) {
          cell.classList.add("is-target-blue");
          var blueMark = document.createElement("span");
          blueMark.className = "target-mark blue";
          blueMark.setAttribute("aria-hidden", "true");
          blueMark.textContent = "B";
          cell.appendChild(blueMark);
        }

        cell.appendChild(marker);
        boardCells[index] = cell;
        fragment.appendChild(cell);
      }
    }

    refs.boardGrid.replaceChildren(fragment);
    refs.moveArrowLine.setAttribute("marker-end", "url(#moveArrowHead)");
  }

  function syncLegalMoves() {
    legalMoves = [];
    legalMovesForSelected = [];
    if (!state || state.phase !== WAIT_MOVE) {
      selectedPiece = null;
      return;
    }

    legalMoves = Engine.generateLegalMoves(
      state.board,
      state.board.currentPlayer,
      state.dice
    );

    if (!selectedPiece) {
      return;
    }
    legalMovesForSelected = legalMoves.filter(function (move) {
      return (
        move.fromRow === selectedPiece.row &&
        move.fromCol === selectedPiece.col &&
        move.pieceNumber === selectedPiece.number
      );
    });
    if (legalMovesForSelected.length === 0) {
      selectedPiece = null;
    }
  }

  function lastMoveCoordinates() {
    if (!state || !state.lastMove) {
      return null;
    }
    var last = state.lastMove;
    if (
      !validCoord(last.fromRow, last.fromCol) ||
      !validCoord(last.toRow, last.toCol)
    ) {
      return null;
    }
    return {
      fromRow: last.fromRow,
      fromCol: last.fromCol,
      toRow: last.toRow,
      toCol: last.toCol
    };
  }

  function renderArrow() {
    var last = lastMoveCoordinates();
    if (!last) {
      refs.boardArrows.hidden = true;
      return;
    }
    refs.moveArrowLine.setAttribute("x1", String(50 + last.fromCol * 100));
    refs.moveArrowLine.setAttribute("y1", String(50 + last.fromRow * 100));
    refs.moveArrowLine.setAttribute("x2", String(50 + last.toCol * 100));
    refs.moveArrowLine.setAttribute("y2", String(50 + last.toRow * 100));
    refs.boardArrows.hidden = false;
  }

  function renderBoard() {
    var player = state.board.currentPlayer;
    var opponent = player === RED ? BLUE : RED;
    var opponentCount = Engine.countPieces(state.board, opponent);
    var targetIndex = Engine.targetCorner(player).index;
    var movableStarts = {};
    var selectedDestinations = {};
    var last = lastMoveCoordinates();
    var humanCanMoveNow = canHumanMove();

    legalMoves.forEach(function (move) {
      movableStarts[move.fromRow + "," + move.fromCol] = true;
    });
    legalMovesForSelected.forEach(function (move) {
      selectedDestinations[move.toIndex] = move;
    });

    refs.boardGrid.classList.toggle("is-locked", !humanCanMoveNow);

    for (var index = 0; index < Engine.CELL_COUNT; index += 1) {
      var row = Math.floor(index / BOARD_SIZE);
      var col = index % BOARD_SIZE;
      var cell = boardCells[index];
      var piece = state.board.cells[index];
      var pieceColor = piece === 0 ? -1 : Engine.pieceColor(piece);
      var pieceNumber = piece === 0 ? 0 : Engine.pieceNumber(piece);
      var key = row + "," + col;
      var isMovable = Boolean(movableStarts[key]);
      var isSelected = Boolean(
        selectedPiece &&
        selectedPiece.row === row &&
        selectedPiece.col === col &&
        selectedPiece.number === pieceNumber
      );
      var destinationMove = selectedDestinations[index] || null;
      var isLegal = Boolean(destinationMove);
      var isCapture = false;
      var isWinning = false;

      if (destinationMove) {
        var captured = destinationMove.capturedPiece;
        var capturedColor = captured === 0 ? -1 : Engine.pieceColor(captured);
        var isOpponentCapture = captured !== 0 && capturedColor !== player;
        isCapture = isOpponentCapture;
        isWinning = (
          destinationMove.toIndex === targetIndex ||
          (isOpponentCapture && opponentCount === 1)
        );
      }

      var isInteractive = humanCanMoveNow && (isMovable || isLegal);
      var isLastFrom = Boolean(
        last && last.fromRow === row && last.fromCol === col
      );
      var isLastTo = Boolean(
        last && last.toRow === row && last.toCol === col
      );

      cell.classList.toggle("is-selected", isSelected);
      cell.classList.toggle("is-legal", isLegal);
      cell.classList.toggle("is-capture", isLegal && isCapture);
      cell.classList.toggle("is-winning", isLegal && isWinning);
      cell.classList.toggle("is-interactive", isInteractive);
      cell.classList.toggle("is-last-from", isLastFrom);
      cell.classList.toggle("is-last-to", isLastTo);
      cell.tabIndex = isInteractive ? 0 : -1;
      cell.setAttribute("aria-disabled", isInteractive ? "false" : "true");
      if (isMovable) {
        cell.setAttribute("aria-pressed", isSelected ? "true" : "false");
      } else {
        cell.removeAttribute("aria-pressed");
      }

      var label = coordLabel(row, col);
      if (index === targetIndex) {
        label += "，" + colorChinese(player) + "目标角";
      }
      if (piece !== 0) {
        label += "，" + colorChinese(pieceColor) + pieceNumber + "号棋子";
      } else {
        label += "，空格";
      }
      if (isSelected) {
        label += "，已选中";
      } else if (isMovable) {
        label += "，可移动";
      }
      if (isLegal) {
        label += isWinning ? "，制胜落点" : (isCapture ? "，吃子落点" : "，可落点");
      }
      if (isLastFrom) {
        label += "，上一步起点";
      }
      if (isLastTo) {
        label += "，上一步终点";
      }
      cell.setAttribute("aria-label", label);

      var slot = cell.querySelector(".piece-slot");
      slot.replaceChildren();
      if (piece !== 0) {
        var pieceElement = document.createElement("span");
        pieceElement.className = "piece " + colorClass(pieceColor);
        if (isMovable) {
          pieceElement.classList.add("is-movable");
        }
        pieceElement.textContent = String(pieceNumber);
        slot.appendChild(pieceElement);
      }
    }

    renderArrow();
  }

  function currentTurnStatus() {
    if (!state) {
      return {
        phase: "",
        live: "",
        thinking: false,
        over: false
      };
    }
    if (state.phase === GAME_OVER) {
      return {
        phase: "终局",
        live: colorChinese(state.winner) +
          (gameMode === GAME_MODE_AIAI ? " AI" : "") + "获胜 · " +
          (state.winReason === "corner" ? "抵达目标角" : "对方棋子全灭"),
        thinking: false,
        over: true
      };
    }

    var active = state.board.currentPlayer;
    var humanTurn = isHumanControlledColor(active);
    var actor = actionActorLabel(active);
    if (isRolling) {
      return {
        phase: "骰子滚动中",
        live: "骰子滚动中，请稍候",
        thinking: true,
        over: false
      };
    }
    if (!humanTurn) {
      if (gameMode === GAME_MODE_AIAI && aiPaused) {
        return {
          phase: aiThinking ? "AI 单步执行中" : "AI 对弈已暂停",
          live: aiThinking
            ? actor + "正在执行单步操作"
            : "AI 对弈已暂停，可继续自动对弈或执行单步",
          thinking: aiThinking,
          over: false
        };
      }
      if (state.phase === WAIT_ROLL) {
        return {
          phase: actor + "准备掷骰",
          live: actor + "正在准备掷骰",
          thinking: true,
          over: false
        };
      }
      return {
        phase: actor + "思考中",
        live: actor + "正在搜索最佳落点",
        thinking: true,
        over: false
      };
    }
    if (state.phase === WAIT_ROLL) {
      return {
        phase: "等待掷骰",
        live: gameMode === GAME_MODE_PVP
          ? "等待" + colorChinese(active) + "掷骰"
          : "等待你掷骰",
        thinking: false,
        over: false
      };
    }

    var allowed = Engine.collectAllowedNumbers(
      state.board,
      active,
      state.dice
    );
    if (selectedPiece) {
      return {
        phase: "已选 " + selectedPiece.number + " 号",
        live: (gameMode === GAME_MODE_PVP
          ? colorChinese(active) + "请选择 "
          : "请选择 ") +
          selectedPiece.number + " 号棋子的落点",
        thinking: false,
        over: false
      };
    }
    var prefix = gameMode === GAME_MODE_PVP
      ? colorChinese(active) + "请"
      : "请";
    return {
      phase: "等待选子",
      live: allowed.length === 0
        ? "当前没有可移动的棋子"
        : allowed.length === 1
          ? prefix + "移动 " + allowed[0] + " 号棋子"
          : prefix + "选择 " + allowed.join(" 或 ") + " 号棋子",
      thinking: false,
      over: false
    };
  }

  function renderHud() {
    var active = state.board.currentPlayer;
    var ongoing = state.phase !== GAME_OVER;

    refs.redRole.textContent = roleLabel(RED);
    refs.blueRole.textContent = roleLabel(BLUE);
    refs.redSurvivors.textContent = String(
      Engine.countPieces(state.board, RED)
    );
    refs.blueSurvivors.textContent = String(
      Engine.countPieces(state.board, BLUE)
    );
    refs.redPanel.classList.toggle("is-active", ongoing && active === RED);
    refs.bluePanel.classList.toggle("is-active", ongoing && active === BLUE);

    refs.matchTurn.textContent = "第 " + state.turnNumber + " 回合";
    refs.matchLayout.textContent =
      "布局 " + padThree(state.redLayoutCode) +
      " / " + padThree(state.blueLayoutCode);

    var difficulty = Engine.aiDifficultyConfig(aiDifficulty);
    if (gameMode === GAME_MODE_PVP) {
      refs.modePill.textContent = "双人对弈";
      refs.difficultyPill.hidden = true;
      refs.modeDetail.textContent = "红蓝双方轮流操作 · 红方先行";
    } else if (gameMode === GAME_MODE_AIAI) {
      refs.modePill.textContent = "AI 对弈";
      refs.difficultyPill.hidden = false;
      refs.difficultyPill.textContent = "AI " + difficulty.label;
      refs.modeDetail.textContent =
        "红蓝 AI 自动对弈 · 红方先行";
    } else {
      refs.modePill.textContent = "人机对弈";
      refs.difficultyPill.hidden = false;
      refs.difficultyPill.textContent = "AI " + difficulty.label;
      refs.modeDetail.textContent =
        "你执" + colorChinese(state.humanColor) + " · 红方先行";
    }

    var turnStatus = currentTurnStatus();
    refs.liveStatus.textContent = turnStatus.live;
    refs.turnPhase.textContent = turnStatus.phase;
    refs.statusDot.classList.toggle("is-thinking", turnStatus.thinking);
    refs.statusDot.classList.toggle("is-over", turnStatus.over);

    if (ongoing) {
      var activeClass = colorClass(active);
      refs.turnEyebrow.textContent =
        Engine.colorName(active) +
        (gameMode === GAME_MODE_AIAI ? " AI" : "") +
        " TO MOVE";
      refs.turnHeadline.textContent = colorChinese(active) + "回合";
      refs.turnDot.dataset.color = activeClass;
      refs.statusDot.dataset.color = activeClass;
      refs.turnBadge.dataset.color = activeClass;
      refs.turnBadge.textContent = colorChinese(active);
    } else {
      refs.turnEyebrow.textContent = "MATCH COMPLETE";
      refs.turnHeadline.textContent = "对局结束";
      refs.turnDot.removeAttribute("data-color");
      refs.statusDot.removeAttribute("data-color");
      refs.turnBadge.dataset.color = "neutral";
      refs.turnBadge.textContent = "终局";
    }
  }

  function renderAllowedChips(allowed) {
    var fragment = document.createDocumentFragment();
    if (allowed.length === 0) {
      var placeholder = document.createElement("span");
      placeholder.className = "allowed-placeholder";
      placeholder.textContent = "—";
      fragment.appendChild(placeholder);
    } else {
      allowed.forEach(function (number) {
        var chip = document.createElement("span");
        chip.className = "allowed-chip";
        chip.textContent = number + " 号";
        fragment.appendChild(chip);
      });
    }
    refs.allowedChips.replaceChildren(fragment);
  }

  function renderDiceAndControls() {
    var active = state.board.currentPlayer;
    var allowed = [];
    var allowedDescription = "等待本回合点数";
    var diceText = "待掷骰";
    var showDice = false;
    var diceValue = state.dice;
    var activeAi = isCurrentAiTurn();
    var activeHuman = isHumanControlledColor(active);

    if (state.phase === GAME_OVER) {
      diceText = "终局";
      allowedDescription = "对局已经结束";
    } else if (isRolling) {
      diceText = "滚动中";
      allowedDescription = "等待骰子停止";
      showDice = true;
      if (!refs.diceDie.dataset.dice) {
        refs.diceDie.dataset.dice = String(
          Math.floor(Math.random() * Engine.PIECE_COUNT) + 1
        );
      }
    } else if (state.phase === WAIT_ROLL) {
      diceText = "待掷骰";
      allowedDescription = "等待本回合点数";
    } else {
      showDice = true;
      allowed = Engine.collectAllowedNumbers(
        state.board,
        active,
        state.dice
      );
      diceText = state.dice + " 点";
      if (allowed.length === 1 && allowed[0] === state.dice) {
        allowedDescription = "同号存活，必须移动 " + state.dice + " 号";
      } else {
        allowedDescription = "同号缺失，可选 " + allowed.join(" / ") + " 号";
      }
    }

    refs.diceLabel.textContent = diceText;
    refs.allowedText.textContent = allowedDescription;
    renderAllowedChips(allowed);

    refs.diceDie.classList.toggle("is-empty", !showDice);
    refs.diceDie.classList.toggle("is-rolling", isRolling);
    refs.diceDie.dataset.color = colorClass(active);
    if (showDice) {
      refs.diceDie.dataset.dice = String(diceValue || 1);
      refs.diceDie.setAttribute(
        "aria-label",
        isRolling ? "骰子滚动中" : "骰子 " + diceValue + " 点"
      );
    } else {
      refs.diceDie.removeAttribute("data-dice");
      refs.diceDie.setAttribute("aria-label", "骰子尚未掷出");
    }

    var disabled = true;
    var text = "掷骰";
    var thinking = false;
    var hint = "";

    if (state.phase === GAME_OVER) {
      text = "对局结束";
      hint = "对局已经结束，可同设置再战或开始新局。";
    } else if (isRolling) {
      text = "掷骰中";
      thinking = true;
      hint = "骰子停止后请选择合法棋子。";
    } else if (activeAi) {
      disabled = true;
      if (gameMode === GAME_MODE_AIAI && aiPaused) {
        thinking = aiThinking;
        if (aiThinking) {
          text = "单步执行中";
          hint = actionActorLabel(active) + "正在执行单步操作。";
        } else {
          text = "AI 已暂停";
          hint = state.phase === WAIT_ROLL
            ? "已暂停，点击“继续”恢复自动对弈，或点击“单步”只掷骰。"
            : "已暂停，点击“继续”恢复自动对弈，或点击“单步”搜索并走一步。";
        }
      } else {
        thinking = true;
        var aiName = gameMode === GAME_MODE_PVE
          ? "计算机"
          : colorChinese(active) + " AI";
        text = state.phase === WAIT_ROLL
          ? aiName + "掷骰"
          : aiName + "思考中";
        hint = state.phase === WAIT_ROLL
          ? aiName + "正在准备掷骰。"
          : aiName + "正在搜索最佳落点。";
      }
    } else if (state.phase === WAIT_ROLL) {
      disabled = false;
      text = "掷骰";
      hint = activeHuman && gameMode === GAME_MODE_PVP
        ? "轮到" + colorChinese(active) + "掷骰。"
        : "等待你掷骰。";
    } else {
      disabled = true;
      text = "请选择落点";
      if (selectedPiece) {
        hint = "已选择 " + selectedPiece.number +
          " 号棋子，请点击高亮落点。";
      } else {
        hint = allowed.length > 0
          ? "请选择 " + allowed.join(" 或 ") + " 号棋子并移动到高亮格。"
          : "当前没有可移动的棋子。";
      }
    }

    refs.rollButton.disabled = disabled;
    refs.rollButton.classList.toggle("is-thinking", thinking);
    refs.rollButton.setAttribute("aria-busy", thinking ? "true" : "false");
    refs.rollButtonText.textContent = text;
    refs.controlHint.textContent = hint;

    var isAiDemo = gameMode === GAME_MODE_AIAI;
    var terminal = state.phase === GAME_OVER;
    refs.aiControlBar.hidden = !isAiDemo;
    refs.aiSpeedSelect.value = aiSpeed;
    refs.aiPauseButton.disabled = !isAiDemo || terminal;
    refs.aiPauseButtonText.textContent = aiPaused ? "继续" : "暂停";
    refs.aiRunState.textContent = terminal
      ? "对局结束"
      : aiPaused
        ? (aiThinking ? "单步执行中" : "已暂停")
        : "自动进行中";
    refs.aiStepButton.disabled = !(
      isAiDemo &&
      aiPaused &&
      !terminal &&
      !aiThinking &&
      pendingTimer === null &&
      pendingFrame === null &&
      !isRolling
    );
    refs.undoButton.disabled = !canUndo();

  }

  function capturedDescription(captured, moverColor) {
    if (!Number.isInteger(captured) || captured === 0) {
      return "";
    }
    var capturedColor = Engine.pieceColor(captured);
    if (capturedColor !== RED && capturedColor !== BLUE) {
      return "";
    }
    var number = Engine.pieceNumber(captured);
    if (capturedColor === moverColor) {
      return "替换己方 " + number + " 号";
    }
    return "吃掉" + colorChinese(capturedColor) + " " + number + " 号";
  }

  function historyMoves() {
    if (!state || !Array.isArray(state.history)) {
      return [];
    }
    return state.history.filter(function (item) {
      return item && item.kind === "move";
    });
  }

  function renderHistory() {
    var moves = historyMoves();
    refs.moveCount.textContent = moves.length + " 手";

    var lastHistory = moves.length > 0 ? moves[moves.length - 1] : null;
    var lastSaved = lastMoveCoordinates();
    var lastSummary = null;

    if (lastHistory) {
      lastSummary = {
        player: lastHistory.player,
        number: lastHistory.pieceNumber,
        from: coordLabel(lastHistory.fromRow, lastHistory.fromCol),
        to: coordLabel(lastHistory.toRow, lastHistory.toCol),
        meta: capturedDescription(
          lastHistory.capturedPiece,
          lastHistory.player
        ) || ("第 " + lastHistory.turn + " 回合")
      };
    } else if (lastSaved) {
      var toIndex = lastSaved.toRow * BOARD_SIZE + lastSaved.toCol;
      var pieceAtDestination = state.board.cells[toIndex];
      var recoveredColor = pieceAtDestination !== 0
        ? Engine.pieceColor(pieceAtDestination)
        : (state.board.currentPlayer === RED ? BLUE : RED);
      var recoveredNumber = pieceAtDestination !== 0
        ? Engine.pieceNumber(pieceAtDestination)
        : 0;
      lastSummary = {
        player: recoveredColor,
        number: recoveredNumber,
        from: coordLabel(lastSaved.fromRow, lastSaved.fromCol),
        to: coordLabel(lastSaved.toRow, lastSaved.toCol),
        meta: "存档恢复 · 第 " + state.turnNumber + " 回合"
      };
    }

    if (lastSummary) {
      refs.lastMoveContent.textContent =
        colorChinese(lastSummary.player) + " · " +
        (lastSummary.number > 0 ? lastSummary.number + "号 " : "") +
        lastSummary.from + "→" + lastSummary.to;
      refs.lastMoveMeta.textContent = lastSummary.meta;
    } else {
      refs.lastMoveContent.textContent = "尚未行棋";
      refs.lastMoveMeta.textContent = "红方先行";
    }

    var fragment = document.createDocumentFragment();
    if (moves.length === 0) {
      var empty = document.createElement("li");
      empty.className = "move-empty";
      empty.textContent = lastSaved
        ? "读取的存档仅保留最近一步，后续行棋会继续记录。"
        : "对局开始后，行棋记录会显示在这里。";
      fragment.appendChild(empty);
    } else {
      for (var i = moves.length - 1; i >= 0; i -= 1) {
        var move = moves[i];
        var item = document.createElement("li");
        item.className = "move-item" + (i === moves.length - 1 ? " is-latest" : "");

        var index = document.createElement("span");
        index.className = "move-index";
        index.textContent = padTwo(i + 1);

        var dot = document.createElement("span");
        dot.className = "move-dot" + (move.player === BLUE ? " blue" : "");
        dot.setAttribute("aria-hidden", "true");

        var copy = document.createElement("div");
        copy.className = "move-copy";
        var main = document.createElement("strong");
        main.textContent =
          move.pieceNumber + "号 " +
          coordLabel(move.fromRow, move.fromCol) + " → " +
          coordLabel(move.toRow, move.toCol);
        var detail = document.createElement("small");
        detail.textContent = capturedDescription(
          move.capturedPiece,
          move.player
        ) || ("第 " + move.turn + " 回合");
        copy.appendChild(main);
        copy.appendChild(detail);

        var actor = document.createElement("span");
        var isHumanMove = isHumanControlledColor(move.player);
        actor.className = "move-actor " +
          (isHumanMove ? "is-human" : "is-computer");
        if (gameMode === GAME_MODE_PVP) {
          actor.textContent = colorChinese(move.player);
        } else if (gameMode === GAME_MODE_AIAI) {
          actor.textContent = colorChinese(move.player) + " AI";
        } else {
          actor.textContent = isHumanMove ? "人员" : "电脑";
        }

        item.appendChild(index);
        item.appendChild(dot);
        item.appendChild(copy);
        item.appendChild(actor);
        fragment.appendChild(item);
      }
    }

    refs.moveList.replaceChildren(fragment);
    refs.moveList.scrollTop = 0;
  }

  function renderAiStats() {
    var difficulty = Engine.aiDifficultyConfig(aiDifficulty);
    if (!lastAiInfo) {
      refs.aiDepth.textContent = "--";
      refs.aiNodes.textContent = "--";
      refs.aiElapsed.textContent = "--";
      refs.aiPanelMeta.textContent = gameMode === GAME_MODE_PVP
        ? "双人对弈不启用 AI 搜索"
        : "深度 " + difficulty.maxDepth +
          " · " + formatInteger(difficulty.nodeLimit) +
          " 节点上限";
      return;
    }

    var elapsed = formatElapsedMs(lastAiInfo.elapsedMs);
    refs.aiDepth.textContent = lastAiInfo.depth + " 层";
    refs.aiNodes.textContent = formatInteger(lastAiInfo.nodes);
    refs.aiElapsed.textContent = elapsed;
    refs.aiPanelMeta.textContent =
      "深度 " + lastAiInfo.depth +
      " · " + formatInteger(lastAiInfo.nodes) +
      " 节点 · " + elapsed;
  }

  function resultReasonText() {
    var winnerName = colorChinese(state.winner);
    var reason;
    if (state.winReason === "corner") {
      var target = Engine.targetCorner(state.winner);
      reason = winnerName + "棋子抵达目标角 " +
        coordLabel(target.row, target.col) + "。";
    } else {
      reason = winnerName + "吃光了对方全部棋子。";
    }
    if (gameMode === GAME_MODE_PVP) {
      reason += "双人对弈结束，" + winnerName + "获胜。";
    } else if (gameMode === GAME_MODE_AIAI) {
      reason += winnerName + " AI 赢得本局。";
    } else if (state.winner === state.humanColor) {
      reason += "你执" + colorChinese(state.humanColor) + "，本局获胜。";
    } else {
      reason += "你执" + colorChinese(state.humanColor) + "，本局落败。";
    }
    return reason;
  }

  function renderResultOverlay() {
    var terminal = state.phase === GAME_OVER;
    var becomingVisible = terminal && refs.resultOverlay.hidden;

    refs.resultOverlay.hidden = !terminal;
    if (!terminal) {
      refs.resultOverlay.removeAttribute("data-color");
      return;
    }

    var winnerClass = colorClass(state.winner);
    refs.resultOverlay.dataset.color = winnerClass;
    refs.resultEmblem.className = "result-emblem " + winnerClass;
    refs.resultEmblem.textContent = state.winner === RED ? "R" : "B";
    refs.resultTitle.textContent =
      colorChinese(state.winner) +
      (gameMode === GAME_MODE_AIAI ? " AI" : "") +
      "获胜";
    refs.resultReason.textContent = resultReasonText();

    if (becomingVisible) {
      window.setTimeout(function () {
        if (state && state.phase === GAME_OVER) {
          refs.rematchButton.focus({ preventScroll: true });
        }
      }, 40);
    }
  }

  function renderAll() {
    if (!state) {
      return;
    }
    syncLegalMoves();
    renderBoard();
    renderHud();
    renderDiceAndControls();
    renderHistory();
    renderAiStats();
    renderResultOverlay();
  }

  function playMove(move, aiInfo) {
    if (!state || !move) {
      return false;
    }
    var mover = state.board.currentPlayer;
    pushUndoSnapshot();
    var result = Engine.applyGameMove(state, {
      fromRow: move.fromRow,
      fromCol: move.fromCol,
      toRow: move.toRow,
      toCol: move.toCol
    });
    if (!result.ok) {
      undoStack.pop();
      if (aiInfo) {
        showToast("计算机走子失败：" + result.error, "error");
      }
      return false;
    }

    if (aiInfo) {
      lastAiInfo = aiInfo;
    }
    resetInteraction();
    writeAutosave();
    renderAll();

    if (result.terminal) {
      announce(
        colorChinese(result.winner) + "获胜。" +
        (result.reason === "corner" ? "抵达目标角。" : "对方棋子全灭。")
      );
    } else {
      announce(
        actionActorLabel(mover) +
        "移动 " + result.move.pieceNumber + " 号棋子，" +
        coordLabel(result.move.fromRow, result.move.fromCol) + " 到 " +
        coordLabel(result.move.toRow, result.move.toCol) + "。"
      );
      if (isCurrentAiTurn()) {
        scheduleAiTurn();
      }
    }
    return true;
  }

  function handleBoardClick(event) {
    var cell = event.target.closest(".cell");
    if (!cell || !canHumanMove()) {
      return;
    }
    var row = Number(cell.dataset.row);
    var col = Number(cell.dataset.col);
    if (!validCoord(row, col)) {
      return;
    }

    if (selectedPiece) {
      var targetMove = legalMovesForSelected.find(function (move) {
        return move.toRow === row && move.toCol === col;
      });
      if (targetMove) {
        playMove(targetMove, null);
        return;
      }
    }

    var movesFromCell = legalMoves.filter(function (move) {
      return move.fromRow === row && move.fromCol === col;
    });
    if (movesFromCell.length === 0) {
      return;
    }

    var index = row * BOARD_SIZE + col;
    var piece = state.board.cells[index];
    if (piece === 0) {
      return;
    }
    var number = Engine.pieceNumber(piece);

    if (
      selectedPiece &&
      selectedPiece.row === row &&
      selectedPiece.col === col &&
      selectedPiece.number === number
    ) {
      resetInteraction();
      renderAll();
      announce("已取消选择。");
      return;
    }

    selectedPiece = {
      row: row,
      col: col,
      number: number
    };
    legalMovesForSelected = movesFromCell;
    renderAll();
    announce("已选择 " + number + " 号棋子。");
  }

  function beginHumanRoll() {
    if (!canHumanRoll()) {
      return;
    }
    pushUndoSnapshot();
    var token = asyncGeneration;
    isRolling = true;
    resetInteraction();
    renderAll();
    startDiceAnimation();

    pendingTimer = window.setTimeout(function () {
      pendingTimer = null;
      stopDiceAnimation();
      if (
        token !== asyncGeneration ||
        !state ||
        state.phase !== WAIT_ROLL ||
        !isHumanControlledColor(state.board.currentPlayer)
      ) {
        return;
      }

      var rolled = Engine.rollDice(state);
      isRolling = false;
      if (!rolled) {
        undoStack.pop();
        showToast("掷骰失败，请重试。", "error");
        renderAll();
        return;
      }
      writeAutosave();
      renderAll();

      var active = state.board.currentPlayer;
      var allowed = Engine.collectAllowedNumbers(
        state.board,
        active,
        state.dice
      );
      var suffix = allowed.length === 1
        ? "请移动 " + allowed[0] + " 号棋子。"
        : "可选 " + allowed.join(" 或 ") + " 号棋子。";
      announce(
        actionActorLabel(active) + "掷出 " + rolled + " 点。" + suffix
      );
    }, ROLL_DELAY_MS);
  }

  function detachAiWorker() {
    if (!aiWorker) {
      return;
    }
    var worker = aiWorker;
    aiWorker = null;
    worker.onmessage = null;
    worker.onerror = null;
    try {
      worker.terminate();
    } catch (error) {
      // The stale request is already detached by asyncGeneration.
    }
  }

  function aiSearchMatches(token, requestId) {
    return Boolean(
      token === asyncGeneration &&
      requestId === aiRequestSerial &&
      state &&
      state.phase === WAIT_MOVE &&
      isCurrentAiTurn()
    );
  }

  function failAiSearch(token, requestId, message) {
    if (
      token !== asyncGeneration ||
      requestId !== aiRequestSerial
    ) {
      return;
    }
    detachAiWorker();
    aiThinking = false;
    if (state) {
      renderAll();
    }
    showToast(
      "计算机搜索失败：" + (message || "未知错误"),
      "error"
    );
  }

  function applyAiSearchResult(token, requestId, search) {
    if (!aiSearchMatches(token, requestId)) {
      if (token === asyncGeneration) {
        aiThinking = false;
        if (state) {
          renderAll();
        }
      }
      return false;
    }
    if (!search || !search.move) {
      failAiSearch(token, requestId, "没有找到合法落点。");
      return false;
    }

    aiThinking = false;
    if (!playMove(search.move, search)) {
      renderAll();
      return false;
    }
    return true;
  }

  function runSyncAiSearch(token, requestId) {
    if (!aiSearchMatches(token, requestId)) {
      if (token === asyncGeneration) {
        aiThinking = false;
        if (state) {
          renderAll();
        }
      }
      return;
    }

    var search;
    try {
      search = Engine.chooseMove(
        state.board,
        state.board.currentPlayer,
        state.dice,
        Engine.aiDifficultyConfig(aiDifficulty)
      );
    } catch (error) {
      failAiSearch(
        token,
        requestId,
        error && error.message ? error.message : "未知错误"
      );
      return;
    }
    applyAiSearchResult(token, requestId, search);
  }

  function finishAiSearch(token) {
    if (
      token !== asyncGeneration ||
      !state ||
      state.phase !== WAIT_MOVE ||
      !isCurrentAiTurn()
    ) {
      if (token === asyncGeneration) {
        aiThinking = false;
        if (state) {
          renderAll();
        }
      }
      return;
    }

    aiRequestSerial += 1;
    var requestId = aiRequestSerial;
    var config = Engine.aiDifficultyConfig(aiDifficulty);

    if (aiWorkerUnavailable || typeof Worker !== "function") {
      runSyncAiSearch(token, requestId);
      return;
    }

    var worker;
    try {
      worker = new Worker("./ai-worker.js");
    } catch (error) {
      aiWorkerUnavailable = true;
      runSyncAiSearch(token, requestId);
      return;
    }

    aiWorker = worker;
    var settled = false;

    function fallbackToSync() {
      if (settled) {
        return;
      }
      settled = true;
      detachAiWorker();
      if (token !== asyncGeneration || requestId !== aiRequestSerial) {
        return;
      }
      aiWorkerUnavailable = true;
      runSyncAiSearch(token, requestId);
    }

    worker.onmessage = function (event) {
      if (settled) {
        return;
      }
      var response = event.data || {};
      if (response.id !== requestId) {
        return;
      }
      settled = true;
      detachAiWorker();
      if (response.ok && response.result && response.result.move) {
        applyAiSearchResult(token, requestId, response.result);
      } else {
        failAiSearch(
          token,
          requestId,
          response.error || "没有找到合法落点。"
        );
      }
    };

    worker.onerror = function (event) {
      if (event && typeof event.preventDefault === "function") {
        event.preventDefault();
      }
      fallbackToSync();
    };

    try {
      worker.postMessage({
        type: "search",
        id: requestId,
        cells: Array.from(state.board.cells),
        color: state.board.currentPlayer,
        dice: state.dice,
        config: config
      });
    } catch (error) {
      fallbackToSync();
    }
  }

  function scheduleAiTurn(options) {
    var scheduleOptions = options || {};
    if (
      !state ||
      state.phase === GAME_OVER ||
      !isCurrentAiTurn() ||
      aiThinking ||
      pendingTimer !== null ||
      pendingFrame !== null ||
      isRolling
    ) {
      return;
    }
    if (
      gameMode === GAME_MODE_AIAI &&
      aiPaused &&
      !scheduleOptions.allowPaused
    ) {
      return;
    }

    var token = asyncGeneration;
    var phase = state.phase;
    var timing = currentAiTiming();
    aiThinking = true;
    renderAll();

    if (phase === WAIT_ROLL) {
      pendingTimer = window.setTimeout(function () {
        pendingTimer = null;
        if (token !== asyncGeneration) {
          return;
        }
        if (
          !state ||
          state.phase !== WAIT_ROLL ||
          !isCurrentAiTurn()
        ) {
          aiThinking = false;
          if (state) {
            renderAll();
          }
          return;
        }

        var active = state.board.currentPlayer;
        pushUndoSnapshot();
        var rolled = Engine.rollDice(state);
        aiThinking = false;
        if (!rolled) {
          undoStack.pop();
          renderAll();
          showToast("计算机掷骰失败。", "error");
          return;
        }

        writeAutosave();
        renderAll();
        announce(actionActorLabel(active) + "掷出 " + rolled + " 点。");

        if (
          scheduleOptions.singleStep &&
          gameMode === GAME_MODE_AIAI &&
          aiPaused
        ) {
          return;
        }
        scheduleAiTurn();
      }, timing.rollDelay);
      return;
    }

    if (phase === WAIT_MOVE) {
      var startAiMove = function () {
        pendingTimer = window.setTimeout(function () {
          pendingTimer = null;
          if (token !== asyncGeneration) {
            return;
          }
          finishAiSearch(token);
        }, timing.paintDelay);
      };

      if (document.hidden) {
        startAiMove();
      } else {
        pendingFrame = window.requestAnimationFrame(function () {
          pendingFrame = null;
          if (token !== asyncGeneration) {
            return;
          }
          startAiMove();
        });
      }
    }
  }

  function startNewGame(options) {
    var settings = normalizedGameSettings(options);
    var humanLayout = settings.humanColor === RED
      ? settings.redLayout.slice()
      : settings.blueLayout.slice();
    var nextState = Engine.createNewGame({
      humanColor: settings.humanColor,
      humanLayout: humanLayout,
      redLayout: settings.redLayout,
      blueLayout: settings.blueLayout
    });
    if (!nextState) {
      showToast("无法创建新对局，请检查布局设置。", "error");
      return false;
    }

    cancelAsyncTasks();
    gameMode = settings.gameMode;
    aiDifficulty = settings.aiDifficulty;
    aiSpeed = settings.aiSpeed;
    aiPaused = false;
    state = nextState;
    undoStack = [];
    lastAiInfo = null;
    syncCurrentLayouts();
    resetInteraction();
    writeAutosave();
    renderAll();

    var announcement;
    if (gameMode === GAME_MODE_PVP) {
      announcement = "新对局开始。红蓝双方轮流操作，红方先行。";
    } else if (gameMode === GAME_MODE_AIAI) {
      announcement = "新对局开始。红蓝 AI 自动对弈，红方先行。";
    } else {
      announcement =
        "新对局开始。你执" + colorChinese(state.humanColor) + "，红方先行。";
    }
    announce(announcement);
    scheduleAiTurn();
    return true;
  }

  function restartCurrentGame() {
    if (!state) {
      return;
    }
    startNewGame({
      gameMode: gameMode,
      aiDifficulty: aiDifficulty,
      aiSpeed: aiSpeed,
      humanColor: state.humanColor,
      redLayout: layoutFromStateColor(state, RED),
      blueLayout: layoutFromStateColor(state, BLUE)
    });
  }

  function undoMove() {
    var targetIndex = findUndoTargetIndex();
    if (targetIndex < 0) {
      showToast("当前没有可悔棋的步骤。", "error");
      return false;
    }

    var snapshot = undoStack[targetIndex];
    cancelAsyncTasks();
    undoStack.splice(targetIndex);
    state = cloneStateSnapshot(snapshot);
    if (gameMode === GAME_MODE_AIAI) {
      aiPaused = true;
    }
    lastAiInfo = null;
    syncCurrentLayouts();
    resetInteraction();
    writeAutosave();
    renderAll();
    announce(
      "已悔棋，回到第 " + state.turnNumber + " 回合，" +
      actionActorLabel(state.board.currentPlayer) + "行动。"
    );
    return true;
  }

  function exportSave() {
    if (!state) {
      return;
    }
    if (state.phase === GAME_OVER) {
      showToast("终局不可保存。", "error");
      return;
    }

    var text;
    try {
      text = Engine.serializeSave(state);
    } catch (error) {
      showToast(
        "保存失败：" + (error && error.message ? error.message : "未知错误"),
        "error"
      );
      return;
    }

    var blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = SAVE_FILE_NAME;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
    showToast("已导出 " + SAVE_FILE_NAME + "。", "success");
  }

  function importSaveFromFile(file) {
    if (!file) {
      return;
    }
    file.text().then(function (text) {
      var loaded;
      try {
        loaded = Engine.parseSave(text);
      } catch (error) {
        showToast(
          "读取失败：" + (error && error.message ? error.message : "存档格式无效。"),
          "error"
        );
        return;
      }

      cancelAsyncTasks();
      state = loaded;
      aiPaused = false;
      undoStack = [];
      syncCurrentLayouts();
      lastAiInfo = null;
      resetInteraction();
      writeAutosave();
      renderAll();
      announce("已读取存档。当前由" +
        colorChinese(state.board.currentPlayer) + "行动。");
      showToast("已读取存档并恢复对局。", "success");
      scheduleAiTurn();
    }).catch(function () {
      showToast("读取文件失败。", "error");
    });
  }

  function openDialog(dialog) {
    if (!dialog || dialog.open) {
      return;
    }
    if (typeof dialog.showModal === "function") {
      dialog.showModal();
    } else {
      dialog.setAttribute("open", "");
    }
  }

  function closeDialog(dialog) {
    if (!dialog || !dialog.open) {
      return;
    }
    if (typeof dialog.close === "function") {
      dialog.close();
    } else {
      dialog.removeAttribute("open");
    }
  }

  function selectedDialogMode() {
    for (var i = 0; i < gameModeInputs.length; i += 1) {
      if (gameModeInputs[i].checked) {
        return normalizeGameMode(gameModeInputs[i].value);
      }
    }
    return GAME_MODE_PVE;
  }

  function selectedDialogDifficulty() {
    for (var i = 0; i < aiDifficultyInputs.length; i += 1) {
      if (aiDifficultyInputs[i].checked) {
        return normalizeAiDifficulty(aiDifficultyInputs[i].value);
      }
    }
    return "standard";
  }

  function selectedDialogColor() {
    for (var i = 0; i < humanColorInputs.length; i += 1) {
      if (humanColorInputs[i].checked) {
        return Number(humanColorInputs[i].value) === BLUE ? BLUE : RED;
      }
    }
    return RED;
  }

  function selectedDialogLayout() {
    return selectedDialogColor() === BLUE
      ? dialogBlueLayout
      : dialogRedLayout;
  }

  function setSelectedDialogLayout(layout) {
    var next = layoutCopy(layout);
    if (selectedDialogColor() === BLUE) {
      dialogBlueLayout = next;
    } else {
      dialogRedLayout = next;
    }
  }

  function ensureDialogLayouts() {
    if (!isLayoutPermutation(dialogRedLayout)) {
      dialogRedLayout = [1, 2, 3, 4, 5, 6];
    }
    if (!isLayoutPermutation(dialogBlueLayout)) {
      dialogBlueLayout = fixedLayout(BLUE);
    }
  }

  function renderLayoutSlots() {
    var activeColor = selectedDialogColor();
    var region = Engine.initialRegion(activeColor);
    var activeLayout = selectedDialogLayout();
    var fragment = document.createDocumentFragment();

    for (var i = 0; i < region.length; i += 1) {
      var position = region[i];
      var number = activeLayout[i];
      var coord = coordLabel(position.row, position.col);

      var button = document.createElement("button");
      button.type = "button";
      button.className = "layout-slot";
      button.dataset.slot = String(i);
      button.setAttribute(
        "aria-label",
        coord + " 出发位，当前 " + number + " 号，点击切换编号"
      );

      var coordText = document.createElement("span");
      coordText.className = "layout-slot-coord";
      coordText.textContent = coord;

      var numberText = document.createElement("span");
      numberText.className = "layout-slot-number";
      numberText.textContent = String(number);

      var hint = document.createElement("span");
      hint.className = "layout-slot-hint";
      hint.textContent = "点击 +1";

      button.appendChild(coordText);
      button.appendChild(numberText);
      button.appendChild(hint);
      fragment.appendChild(button);
    }

    refs.layoutSlots.replaceChildren(fragment);
  }

  function previewDialogLayouts() {
    var mode = selectedDialogMode();
    var selectedColor = selectedDialogColor();
    var redLayout;
    var blueLayout;

    if (mode === GAME_MODE_PVP) {
      redLayout = dialogRedLayout;
      blueLayout = dialogBlueLayout;
    } else if (mode === GAME_MODE_AIAI) {
      redLayout = fixedLayout(RED);
      blueLayout = fixedLayout(BLUE);
    } else {
      redLayout = selectedColor === RED
        ? dialogRedLayout
        : fixedLayout(RED);
      blueLayout = selectedColor === BLUE
        ? dialogBlueLayout
        : fixedLayout(BLUE);
    }

    return {
      red: layoutCopy(redLayout),
      blue: layoutCopy(blueLayout)
    };
  }

  function renderPreview() {
    var layouts = previewDialogLayouts();
    var redRegion = Engine.initialRegion(RED);
    var blueRegion = Engine.initialRegion(BLUE);
    var redTarget = Engine.targetCorner(RED);
    var blueTarget = Engine.targetCorner(BLUE);
    var piecesByIndex = {};

    for (var i = 0; i < Engine.PIECE_COUNT; i += 1) {
      piecesByIndex[redRegion[i].index] = {
        color: RED,
        number: layouts.red[i]
      };
      piecesByIndex[blueRegion[i].index] = {
        color: BLUE,
        number: layouts.blue[i]
      };
    }

    var fragment = document.createDocumentFragment();
    for (var row = 0; row < BOARD_SIZE; row += 1) {
      for (var col = 0; col < BOARD_SIZE; col += 1) {
        var index = row * BOARD_SIZE + col;
        var cell = document.createElement("div");
        cell.className = "mini-cell";
        if ((row + col) % 2 === 1) {
          cell.classList.add("is-dark");
        }
        if (row === redTarget.row && col === redTarget.col) {
          cell.classList.add("is-target-red");
        }
        if (row === blueTarget.row && col === blueTarget.col) {
          cell.classList.add("is-target-blue");
        }

        var piece = piecesByIndex[index];
        if (piece) {
          var marker = document.createElement("span");
          marker.className = "preview-piece " + colorClass(piece.color);
          marker.textContent = String(piece.number);
          marker.title =
            colorChinese(piece.color) + piece.number + "号 " +
            coordLabel(row, col);
          cell.appendChild(marker);
        }
        fragment.appendChild(cell);
      }
    }
    refs.previewBoard.replaceChildren(fragment);
    refs.previewCode.textContent =
      "布局 " + padThree(Engine.layoutEncode(layouts.red)) +
      " / " + padThree(Engine.layoutEncode(layouts.blue));
  }

  function renderNewGameDialog() {
    ensureDialogLayouts();
    var mode = selectedDialogMode();
    var selectedColor = selectedDialogColor();

    refs.sideSection.hidden = mode === GAME_MODE_AIAI;
    refs.difficultySection.hidden = mode === GAME_MODE_PVP;
    refs.layoutEditor.hidden = mode === GAME_MODE_AIAI;

    if (mode === GAME_MODE_PVE) {
      refs.sideLegend.textContent = "执子阵营";
      refs.redSideHint.textContent = selectedColor === RED
        ? "人员执子 · 先手"
        : "计算机执子 · 先手";
      refs.blueSideHint.textContent = selectedColor === BLUE
        ? "人员执子 · 后手"
        : "计算机执子 · 后手";
      refs.layoutLegend.textContent = "人员方出发区编号布局";
      refs.layoutNote.textContent =
        selectedColor === RED
          ? "当前编辑你执红方的六个出发位；蓝方计算机固定使用布局 " +
            padThree(Engine.chooseLayout(BLUE)) + "。"
          : "当前编辑你执蓝方的六个出发位；红方计算机固定使用布局 " +
            padThree(Engine.chooseLayout(RED)) + "。";
    } else if (mode === GAME_MODE_PVP) {
      refs.sideLegend.textContent = "当前编辑阵营";
      refs.redSideHint.textContent = "编辑红方布局 · 先手";
      refs.blueSideHint.textContent = "编辑蓝方布局 · 后手";
      refs.layoutLegend.textContent = selectedColor === BLUE
        ? "蓝方出发区编号布局"
        : "红方出发区编号布局";
      refs.layoutNote.textContent =
        "红蓝双方可分别设置六个出发位；选择重复编号时会自动交换。";
    }

    if (mode === GAME_MODE_AIAI) {
      refs.difficultyNote.textContent =
        "红蓝双方 AI 使用相同难度和固定布局：红方 " +
        padThree(Engine.chooseLayout(RED)) + "，蓝方 " +
        padThree(Engine.chooseLayout(BLUE)) + "。";
    } else {
      refs.difficultyNote.textContent =
        "难度会直接改变期望搜索的深度、节点预算与时间上限。";
    }

    renderLayoutSlots();
    renderPreview();
  }

  function openNewGameDialog() {
    var initialColor = (
      gameMode === GAME_MODE_PVE && state
    ) ? state.humanColor : RED;

    gameModeInputs.forEach(function (input) {
      input.checked = normalizeGameMode(input.value) === gameMode;
    });
    aiDifficultyInputs.forEach(function (input) {
      input.checked = normalizeAiDifficulty(input.value) === aiDifficulty;
    });
    humanColorInputs.forEach(function (input) {
      input.checked = Number(input.value) === initialColor;
    });

    dialogRedLayout = layoutFromStateColor(state, RED);
    dialogBlueLayout = layoutFromStateColor(state, BLUE);
    dialogOriginalRedLayout = dialogRedLayout.slice();
    dialogOriginalBlueLayout = dialogBlueLayout.slice();
    renderNewGameDialog();
    openDialog(refs.newGameDialog);
  }

  function cycleLayoutSlot(slotIndex) {
    if (
      !Number.isInteger(slotIndex) ||
      slotIndex < 0 ||
      slotIndex >= Engine.PIECE_COUNT
    ) {
      return;
    }
    var layout = selectedDialogLayout().slice();
    var currentNumber = layout[slotIndex];
    var nextNumber = currentNumber === Engine.PIECE_COUNT
      ? 1
      : currentNumber + 1;
    var otherIndex = layout.indexOf(nextNumber);
    if (otherIndex >= 0 && otherIndex !== slotIndex) {
      layout[otherIndex] = currentNumber;
    }
    layout[slotIndex] = nextNumber;
    setSelectedDialogLayout(layout);
    renderNewGameDialog();
  }

  function shuffleDialogLayout() {
    var layout = selectedDialogLayout().slice();
    var previous = layout.join(",");
    for (var i = layout.length - 1; i > 0; i -= 1) {
      var j = Math.floor(Math.random() * (i + 1));
      var temp = layout[i];
      layout[i] = layout[j];
      layout[j] = temp;
    }
    if (layout.join(",") === previous) {
      var first = layout[0];
      layout[0] = layout[1];
      layout[1] = first;
    }
    setSelectedDialogLayout(layout);
    renderNewGameDialog();
  }

  function submitNewGameForm(event) {
    event.preventDefault();
    ensureDialogLayouts();
    if (
      !isLayoutPermutation(dialogRedLayout) ||
      !isLayoutPermutation(dialogBlueLayout)
    ) {
      showToast("布局必须由 1 至 6 号各出现一次。", "error");
      return;
    }
    var settings = normalizedGameSettings({
      gameMode: selectedDialogMode(),
      aiDifficulty: selectedDialogDifficulty(),
      aiSpeed: aiSpeed,
      humanColor: selectedDialogColor(),
      redLayout: dialogRedLayout,
      blueLayout: dialogBlueLayout
    });
    closeDialog(refs.newGameDialog);
    startNewGame(settings);
  }

  function restoreInitialState() {
    var meta = readStoredMeta();
    gameMode = meta ? meta.gameMode : GAME_MODE_PVE;
    aiDifficulty = meta ? meta.aiDifficulty : "standard";
    aiSpeed = meta ? meta.aiSpeed : "normal";

    var stored = readStoredSave();
    var hadCorruptSave = false;
    if (stored) {
      try {
        state = Engine.parseSave(stored);
      } catch (error) {
        state = null;
        hadCorruptSave = true;
        removeStoredSave();
      }
    }

    if (state) {
      aiPaused = false;
      undoStack = [];
      lastAiInfo = null;
      syncCurrentLayouts();
      resetInteraction();
      renderAll();
      writeAutosave();
      scheduleAiTurn();
    } else {
      var settings = normalizedGameSettings({
        gameMode: gameMode,
        aiDifficulty: aiDifficulty,
        aiSpeed: aiSpeed,
        humanColor: meta ? meta.humanColor : RED,
        redLayout: meta ? meta.redLayout : null,
        blueLayout: meta ? meta.blueLayout : null
      });
      if (!startNewGame(settings)) {
        showToast("初始化对局失败，请刷新页面重试。", "error");
        return;
      }
    }

    if (hadCorruptSave) {
      showToast("本地自动存档无效，已开始新对局。", "error");
    }
  }

  function bindEvents() {
    refs.boardGrid.addEventListener("click", handleBoardClick);
    refs.rollButton.addEventListener("click", beginHumanRoll);
    refs.newGameButton.addEventListener("click", openNewGameDialog);
    refs.restartButton.addEventListener("click", restartCurrentGame);
    refs.rematchButton.addEventListener("click", restartCurrentGame);
    refs.resultNewGameButton.addEventListener("click", openNewGameDialog);
    refs.saveButton.addEventListener("click", exportSave);
    refs.loadButton.addEventListener("click", function () {
      refs.fileInput.click();
    });
    refs.fileInput.addEventListener("change", function () {
      var file = refs.fileInput.files && refs.fileInput.files[0];
      refs.fileInput.value = "";
      importSaveFromFile(file);
    });
    refs.undoButton.addEventListener("click", undoMove);

    refs.aiPauseButton.addEventListener("click", function () {
      if (
        gameMode !== GAME_MODE_AIAI ||
        !state ||
        state.phase === GAME_OVER
      ) {
        return;
      }
      if (aiPaused) {
        aiPaused = false;
        renderAll();
        announce("AI 对弈已继续。");
        scheduleAiTurn();
      } else {
        aiPaused = true;
        cancelAsyncTasks();
        renderAll();
        announce("AI 对弈已暂停。");
      }
    });

    refs.aiStepButton.addEventListener("click", function () {
      if (
        gameMode !== GAME_MODE_AIAI ||
        !aiPaused ||
        !state ||
        state.phase === GAME_OVER
      ) {
        return;
      }
      scheduleAiTurn({
        allowPaused: true,
        singleStep: true
      });
    });

    refs.aiSpeedSelect.addEventListener("change", function () {
      aiSpeed = normalizeAiSpeed(refs.aiSpeedSelect.value);
      persistRuntimeMeta();
      renderAll();
      announce("AI 对弈节奏已调整为" +
        refs.aiSpeedSelect.options[refs.aiSpeedSelect.selectedIndex].text +
        "。");
    });

    refs.newGameForm.addEventListener("submit", submitNewGameForm);
    refs.closeNewGameButton.addEventListener("click", function () {
      closeDialog(refs.newGameDialog);
    });
    refs.cancelNewGameButton.addEventListener("click", function () {
      closeDialog(refs.newGameDialog);
    });

    humanColorInputs.forEach(function (input) {
      input.addEventListener("change", renderNewGameDialog);
    });
    gameModeInputs.forEach(function (input) {
      input.addEventListener("change", renderNewGameDialog);
    });
    aiDifficultyInputs.forEach(function (input) {
      input.addEventListener("change", renderNewGameDialog);
    });

    refs.layoutSlots.addEventListener("click", function (event) {
      var button = event.target.closest(".layout-slot");
      if (!button) {
        return;
      }
      cycleLayoutSlot(Number(button.dataset.slot));
    });
    refs.defaultLayoutButton.addEventListener("click", function () {
      setSelectedDialogLayout(
        selectedDialogColor() === BLUE
          ? fixedLayout(BLUE)
          : [1, 2, 3, 4, 5, 6]
      );
      renderNewGameDialog();
    });
    refs.randomLayoutButton.addEventListener("click", shuffleDialogLayout);
    refs.resetDialogButton.addEventListener("click", function () {
      dialogRedLayout = dialogOriginalRedLayout.slice();
      dialogBlueLayout = dialogOriginalBlueLayout.slice();
      renderNewGameDialog();
    });

    refs.helpButton.addEventListener("click", function () {
      openDialog(refs.helpDialog);
    });
    refs.closeHelpButton.addEventListener("click", function () {
      closeDialog(refs.helpDialog);
    });
    refs.helpCloseFooter.addEventListener("click", function () {
      closeDialog(refs.helpDialog);
    });

    refs.newGameDialog.addEventListener("click", function (event) {
      if (event.target === refs.newGameDialog) {
        closeDialog(refs.newGameDialog);
      }
    });
    refs.helpDialog.addEventListener("click", function (event) {
      if (event.target === refs.helpDialog) {
        closeDialog(refs.helpDialog);
      }
    });

    document.addEventListener("keydown", function (event) {
      if (
        event.repeat ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        refs.newGameDialog.open ||
        refs.helpDialog.open
      ) {
        return;
      }
      var target = event.target;
      if (
        target &&
        typeof target.closest === "function" &&
        target.closest("input, textarea, select, button, [contenteditable='true']")
      ) {
        return;
      }

      var key = String(event.key || "").toLowerCase();
      if (key === "enter") {
        if (canHumanRoll()) {
          event.preventDefault();
          beginHumanRoll();
        }
      } else if (key === "u") {
        if (canUndo()) {
          event.preventDefault();
          undoMove();
        }
      } else if (key === "n") {
        event.preventDefault();
        openNewGameDialog();
      } else if (key === "s") {
        if (state && state.phase !== GAME_OVER) {
          event.preventDefault();
          exportSave();
        }
      } else if (key === "l") {
        event.preventDefault();
        refs.fileInput.click();
      }
    });
  }

  function init() {
    buildBoard();
    buildWeightGrid();
    bindEvents();
    restoreInitialState();
  }

  init();
}());
