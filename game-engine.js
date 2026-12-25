(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.EinsteinEngine = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var BOARD_SIZE = 5;
  var CELL_COUNT = 25;
  var PIECE_COUNT = 6;
  var LAYOUT_COUNT = 720;
  var COLOR_RED = 0;
  var COLOR_BLUE = 1;
  var GAME_MODE_PVE = "pve";
  var GAME_MODE_PVP = "pvp";
  var GAME_MODE_AIAI = "aiai";

  var PHASE_IDLE = -1;
  var PHASE_WAIT_ROLL = 0;
  var PHASE_WAIT_MOVE = 1;
  var PHASE_GAME_OVER = 2;

  var MOVE_OK = 0;
  var MOVE_OUT_OF_BOARD = 1;
  var MOVE_EMPTY_SOURCE = 2;
  var MOVE_WRONG_COLOR = 3;
  var MOVE_NUMBER_NOT_ALLOWED = 4;
  var MOVE_BAD_DIRECTION = 5;

  var AI_WIN_SCORE = 1.0e12;
  var AI_SEARCH_NODE_LIMIT = 300000;
  var AI_TIME_LIMIT_SECONDS = 0.60;
  var AI_MAX_SEARCH_DEPTH = 12;
  var AI_DIFFICULTIES = Object.freeze({
    easy: Object.freeze({
      key: "easy",
      label: "入门",
      maxDepth: 2,
      nodeLimit: 25000,
      timeLimitSeconds: 0.12
    }),
    standard: Object.freeze({
      key: "standard",
      label: "标准",
      maxDepth: 4,
      nodeLimit: AI_SEARCH_NODE_LIMIT,
      timeLimitSeconds: AI_TIME_LIMIT_SECONDS
    }),
    hard: Object.freeze({
      key: "hard",
      label: "挑战",
      maxDepth: 5,
      nodeLimit: 700000,
      timeLimitSeconds: 1.10
    })
  });

  var AI_WEIGHT_KEYS = [
    "piece_base",
    "closeness_square",
    "closeness_linear",
    "nearest_progress",
    "second_nearest",
    "near_goal",
    "capture_edge",
    "number_bias"
  ];

  var AI_WEIGHT_DEFAULTS = {
    piece_base: 429,
    closeness_square: 43,
    closeness_linear: 31,
    nearest_progress: 274,
    second_nearest: 37,
    near_goal: 39,
    capture_edge: -171,
    number_bias: -48
  };

  var AI_WEIGHT_MIN = {
    piece_base: 300,
    closeness_square: 0,
    closeness_linear: 0,
    nearest_progress: 0,
    second_nearest: 0,
    near_goal: 0,
    capture_edge: -500,
    number_bias: -200
  };

  var AI_WEIGHT_MAX = {
    piece_base: 3000,
    closeness_square: 100,
    closeness_linear: 160,
    nearest_progress: 1000,
    second_nearest: 500,
    near_goal: 1200,
    capture_edge: 500,
    number_bias: 200
  };

  var REGIONS = [
    [0, 1, 2, 5, 6, 10],
    [24, 23, 22, 19, 18, 14]
  ];
  var TARGET_INDEX = [24, 0];
  var FACTORIAL = [120, 24, 6, 2, 1, 1];
  var DIRECTION_STEPS = [
    [
      { dr: 0, dc: 1 },
      { dr: 1, dc: 0 },
      { dr: 1, dc: 1 }
    ],
    [
      { dr: 0, dc: -1 },
      { dr: -1, dc: 0 },
      { dr: -1, dc: -1 }
    ]
  ];

  var ROW_OF = new Uint8Array(CELL_COUNT);
  var COL_OF = new Uint8Array(CELL_COUNT);
  var DISTANCE = [new Uint8Array(CELL_COUNT), new Uint8Array(CELL_COUNT)];
  var CLOSENESS = [new Uint8Array(CELL_COUNT), new Uint8Array(CELL_COUNT)];
  var NEIGHBORS = [[], []];
  var NOW = typeof performance !== "undefined" &&
    typeof performance.now === "function"
    ? function () { return performance.now(); }
    : function () { return Date.now(); };

  (function prepareTables() {
    var color;
    var index;
    var row;
    var col;

    for (index = 0; index < CELL_COUNT; index += 1) {
      row = Math.floor(index / BOARD_SIZE);
      col = index % BOARD_SIZE;
      ROW_OF[index] = row;
      COL_OF[index] = col;

      DISTANCE[COLOR_RED][index] =
        (BOARD_SIZE - 1 - row) + (BOARD_SIZE - 1 - col);
      DISTANCE[COLOR_BLUE][index] = row + col;
      CLOSENESS[COLOR_RED][index] =
        (BOARD_SIZE * 2 - 2) - DISTANCE[COLOR_RED][index];
      CLOSENESS[COLOR_BLUE][index] =
        (BOARD_SIZE * 2 - 2) - DISTANCE[COLOR_BLUE][index];
    }

    for (color = 0; color <= 1; color += 1) {
      for (index = 0; index < CELL_COUNT; index += 1) {
        var targets = [];
        var direction;
        for (direction = 0; direction < 3; direction += 1) {
          var nextRow = ROW_OF[index] +
            DIRECTION_STEPS[color][direction].dr;
          var nextCol = COL_OF[index] +
            DIRECTION_STEPS[color][direction].dc;
          if (nextRow >= 0 && nextRow < BOARD_SIZE &&
              nextCol >= 0 && nextCol < BOARD_SIZE) {
            targets.push(nextRow * BOARD_SIZE + nextCol);
          }
        }
        NEIGHBORS[color][index] = targets;
      }
    }
  }());

  function pieceColor(piece) {
    if (piece > 0) {
      return COLOR_RED;
    }
    if (piece < 0) {
      return COLOR_BLUE;
    }
    return -1;
  }

  function pieceNumber(piece) {
    return piece < 0 ? -piece : piece;
  }

  function colorName(color) {
    return color === COLOR_RED ? "RED" : "BLUE";
  }

  function createBoard() {
    return {
      cells: new Int8Array(CELL_COUNT),
      currentPlayer: COLOR_RED
    };
  }

  function cloneBoard(board) {
    return {
      cells: board.cells.slice(),
      currentPlayer: board.currentPlayer
    };
  }

  function indexToPosition(index) {
    return {
      index: index,
      row: Math.floor(index / BOARD_SIZE),
      col: index % BOARD_SIZE
    };
  }

  function positionToIndex(row, col) {
    return row * BOARD_SIZE + col;
  }

  function inBoard(row, col) {
    return row >= 0 && row < BOARD_SIZE &&
      col >= 0 && col < BOARD_SIZE;
  }

  function regionContains(color, row, col) {
    if (color !== COLOR_RED && color !== COLOR_BLUE) {
      return false;
    }
    return REGIONS[color].indexOf(positionToIndex(row, col)) >= 0;
  }

  function initialRegion(color) {
    var source = REGIONS[color === COLOR_BLUE ? COLOR_BLUE : COLOR_RED];
    return source.map(indexToPosition);
  }

  function layoutDecode(code) {
    var available = [1, 2, 3, 4, 5, 6];
    var count = PIECE_COUNT;
    var layout = [];
    var i;

    if (!Number.isInteger(code) || code < 0 || code >= LAYOUT_COUNT) {
      return null;
    }
    for (i = 0; i < PIECE_COUNT; i += 1) {
      var index = Math.floor(code / FACTORIAL[i]);
      code %= FACTORIAL[i];
      if (index < 0 || index >= count) {
        return null;
      }
      layout.push(available[index]);
      available.splice(index, 1);
      count -= 1;
    }
    return layout;
  }

  function layoutEncode(layout) {
    var available = [1, 2, 3, 4, 5, 6];
    var used = [false, false, false, false, false, false, false];
    var count = PIECE_COUNT;
    var code = 0;
    var i;

    if (!Array.isArray(layout) || layout.length !== PIECE_COUNT) {
      return -1;
    }
    for (i = 0; i < PIECE_COUNT; i += 1) {
      var number = layout[i];
      var index;
      if (!Number.isInteger(number) || number < 1 || number > PIECE_COUNT ||
          used[number]) {
        return -1;
      }
      used[number] = true;
      index = available.indexOf(number);
      if (index < 0) {
        return -1;
      }
      code += index * FACTORIAL[i];
      available.splice(index, 1);
      count -= 1;
    }
    return count === 0 ? code : -1;
  }

  function boardPlaceLayout(board, color, layout) {
    var sign = color === COLOR_RED ? 1 : -1;
    var region = REGIONS[color];
    var i;
    for (i = 0; i < PIECE_COUNT; i += 1) {
      board.cells[region[i]] = sign * layout[i];
    }
    return board;
  }

  function targetCorner(color) {
    return indexToPosition(TARGET_INDEX[color === COLOR_BLUE
      ? COLOR_BLUE
      : COLOR_RED]);
  }

  function distanceToGoal(color, row, col) {
    if (color === COLOR_RED) {
      return (BOARD_SIZE - 1 - row) + (BOARD_SIZE - 1 - col);
    }
    return row + col;
  }

  function countPieces(board, color) {
    var cells = board.cells || board;
    var count = 0;
    var i;
    for (i = 0; i < CELL_COUNT; i += 1) {
      if (cells[i] !== 0 && pieceColor(cells[i]) === color) {
        count += 1;
      }
    }
    return count;
  }

  function findPiece(board, color, number) {
    var cells = board.cells || board;
    var i;
    for (i = 0; i < CELL_COUNT; i += 1) {
      var piece = cells[i];
      if (piece !== 0 && pieceColor(piece) === color &&
          pieceNumber(piece) === number) {
        return indexToPosition(i);
      }
    }
    return null;
  }

  function collectAllowedNumbers(board, color, dice) {
    var allowed = [];
    var number;

    if ((color !== COLOR_RED && color !== COLOR_BLUE) ||
        !Number.isInteger(dice) || dice < 1 || dice > PIECE_COUNT) {
      return allowed;
    }
    if (findPiece(board, color, dice)) {
      allowed.push(dice);
      return allowed;
    }
    for (number = dice - 1; number >= 1; number -= 1) {
      if (findPiece(board, color, number)) {
        allowed.push(number);
        break;
      }
    }
    for (number = dice + 1; number <= PIECE_COUNT; number += 1) {
      if (findPiece(board, color, number)) {
        allowed.push(number);
        break;
      }
    }
    return allowed;
  }

  function makeMoveObject(cells, fromIndex, toIndex, pieceNumberValue) {
    return {
      fromIndex: fromIndex,
      toIndex: toIndex,
      fromRow: ROW_OF[fromIndex],
      fromCol: COL_OF[fromIndex],
      toRow: ROW_OF[toIndex],
      toCol: COL_OF[toIndex],
      pieceNumber: pieceNumberValue,
      capturedPiece: cells[toIndex]
    };
  }

  function generateLegalMoves(board, color, dice) {
    var cells = board.cells || board;
    var allowed;
    var moves = [];
    var i;

    if ((color !== COLOR_RED && color !== COLOR_BLUE) ||
        !Number.isInteger(dice) || dice < 1 || dice > PIECE_COUNT) {
      return moves;
    }
    allowed = collectAllowedNumbers(cells, color, dice);
    for (i = 0; i < allowed.length; i += 1) {
      var piece = findPiece(cells, color, allowed[i]);
      var targets;
      var j;
      if (!piece) {
        continue;
      }
      targets = NEIGHBORS[color][piece.index];
      for (j = 0; j < targets.length; j += 1) {
        moves.push(makeMoveObject(cells, piece.index, targets[j],
          allowed[i]));
      }
    }
    return moves;
  }

  function moveErrorMessage(status) {
    switch (status) {
    case MOVE_OUT_OF_BOARD:
      return "起点或终点超出 5×5 棋盘范围。";
    case MOVE_EMPTY_SOURCE:
      return "起点格没有棋子。";
    case MOVE_WRONG_COLOR:
      return "不能移动对方阵营的棋子。";
    case MOVE_NUMBER_NOT_ALLOWED:
      return "棋子编号不符合本回合骰子的选子规则。";
    case MOVE_BAD_DIRECTION:
      return "移动方向不合法，或一次移动了多格、原地不动。";
    case MOVE_OK:
    default:
      return "";
    }
  }

  function validateMove(board, color, dice, fromRow, fromCol,
                         toRow, toCol) {
    var cells = board.cells || board;
    var result = {
      ok: false,
      status: MOVE_OK,
      error: "",
      move: null
    };
    var fromIndex;
    var toIndex;
    var piece;
    var number;
    var allowed;
    var direction;

    if (!inBoard(fromRow, fromCol) || !inBoard(toRow, toCol)) {
      result.status = MOVE_OUT_OF_BOARD;
      result.error = moveErrorMessage(result.status);
      return result;
    }
    fromIndex = positionToIndex(fromRow, fromCol);
    toIndex = positionToIndex(toRow, toCol);
    piece = cells[fromIndex];
    if (piece === 0) {
      result.status = MOVE_EMPTY_SOURCE;
      result.error = moveErrorMessage(result.status);
      return result;
    }
    if (pieceColor(piece) !== color) {
      result.status = MOVE_WRONG_COLOR;
      result.error = moveErrorMessage(result.status);
      return result;
    }
    number = pieceNumber(piece);
    allowed = collectAllowedNumbers(cells, color, dice);
    if (allowed.indexOf(number) < 0) {
      result.status = MOVE_NUMBER_NOT_ALLOWED;
      result.error = moveErrorMessage(result.status);
      return result;
    }
    for (direction = 0; direction < 3; direction += 1) {
      var nextRow = fromRow + DIRECTION_STEPS[color][direction].dr;
      var nextCol = fromCol + DIRECTION_STEPS[color][direction].dc;
      if (nextRow === toRow && nextCol === toCol) {
        result.ok = true;
        result.status = MOVE_OK;
        result.move = makeMoveObject(cells, fromIndex, toIndex, number);
        return result;
      }
    }
    result.status = MOVE_BAD_DIRECTION;
    result.error = moveErrorMessage(result.status);
    return result;
  }

  function checkWinnerAfterMove(board, mover, destinationIndex) {
    if (destinationIndex === TARGET_INDEX[mover]) {
      return mover;
    }
    if (countPieces(board, mover === COLOR_RED ? COLOR_BLUE : COLOR_RED) === 0) {
      return mover;
    }
    return -1;
  }

  function applyMove(board, move) {
    var cells = board.cells || board;
    var mover = board.currentPlayer;
    var piece = cells[move.fromIndex];
    var winner = -1;
    var reason = null;

    cells[move.fromIndex] = 0;
    cells[move.toIndex] = piece;
    if (checkWinnerAfterMove(board, mover, move.toIndex) >= 0) {
      winner = mover;
      reason = move.toIndex === TARGET_INDEX[mover] ? "corner" : "pieces";
      board.currentPlayer = mover;
      return {
        terminal: true,
        winner: winner,
        reason: reason
      };
    }
    board.currentPlayer = mover === COLOR_RED ? COLOR_BLUE : COLOR_RED;
    return {
      terminal: false,
      winner: -1,
      reason: null
    };
  }

  function chooseLayout(color) {
    if (color === COLOR_RED) {
      return 153;
    }
    if (color === COLOR_BLUE) {
      return 566;
    }
    return -1;
  }

  function stateInit() {
    return {
      board: createBoard(),
      humanColor: COLOR_RED,
      phase: PHASE_IDLE,
      dice: 0,
      winner: -1,
      turnNumber: 0,
      redLayoutCode: 0,
      blueLayoutCode: 0,
      lastMove: null,
      winReason: null,
      history: []
    };
  }

  function createNewGame(options) {
    var settings = options || {};
    var humanColor = settings.humanColor === undefined
      ? COLOR_RED
      : settings.humanColor;
    var humanLayout = settings.humanLayout || [1, 2, 3, 4, 5, 6];
    var state;
    var humanCode;
    var computerColor;
    var computerCode;
    var computerLayout;
    var redLayout;
    var blueLayout;
    var redCode;
    var blueCode;

    if (humanColor !== COLOR_RED && humanColor !== COLOR_BLUE) {
      return null;
    }
    humanCode = layoutEncode(humanLayout);
    if (humanCode < 0) {
      return null;
    }
    computerColor = humanColor === COLOR_RED ? COLOR_BLUE : COLOR_RED;
    computerCode = chooseLayout(computerColor);
    computerLayout = layoutDecode(computerCode);
    if (!computerLayout) {
      return null;
    }
    if (Array.isArray(settings.redLayout)) {
      redCode = layoutEncode(settings.redLayout);
      if (redCode < 0) {
        return null;
      }
      redLayout = settings.redLayout.slice();
    } else if (humanColor === COLOR_RED) {
      redCode = humanCode;
      redLayout = humanLayout.slice();
    } else {
      redCode = computerCode;
      redLayout = computerLayout;
    }
    if (Array.isArray(settings.blueLayout)) {
      blueCode = layoutEncode(settings.blueLayout);
      if (blueCode < 0) {
        return null;
      }
      blueLayout = settings.blueLayout.slice();
    } else if (humanColor === COLOR_BLUE) {
      blueCode = humanCode;
      blueLayout = humanLayout.slice();
    } else {
      blueCode = computerCode;
      blueLayout = computerLayout;
    }

    state = stateInit();
    boardPlaceLayout(state.board, COLOR_RED, redLayout);
    boardPlaceLayout(state.board, COLOR_BLUE, blueLayout);
    state.board.currentPlayer = COLOR_RED;
    state.humanColor = humanColor;
    state.phase = PHASE_WAIT_ROLL;
    state.dice = 0;
    state.winner = -1;
    state.turnNumber = 1;
    state.redLayoutCode = redCode;
    state.blueLayoutCode = blueCode;
    state.history = [{
      kind: "start",
      player: humanColor,
      turn: 0
    }];
    return state;
  }

  function aiDifficultyConfig(value) {
    var key = Object.prototype.hasOwnProperty.call(AI_DIFFICULTIES, value)
      ? value
      : "standard";
    var source = AI_DIFFICULTIES[key];
    return {
      key: source.key,
      label: source.label,
      maxDepth: source.maxDepth,
      nodeLimit: source.nodeLimit,
      timeLimitSeconds: source.timeLimitSeconds
    };
  }

  function setDice(state, dice) {
    if (!state || state.phase !== PHASE_WAIT_ROLL ||
        !Number.isInteger(dice) || dice < 1 || dice > PIECE_COUNT) {
      return false;
    }
    state.dice = dice;
    state.phase = PHASE_WAIT_MOVE;
    return true;
  }

  function rollDice(state, rng) {
    var generator = typeof rng === "function" ? rng : Math.random;
    var value = Math.floor(generator() * PIECE_COUNT) + 1;
    if (value < 1) {
      value = 1;
    } else if (value > PIECE_COUNT) {
      value = PIECE_COUNT;
    }
    return setDice(state, value) ? value : 0;
  }

  function applyGameMove(state, rawMove) {
    var mover = state.board.currentPlayer;
    var validation;
    var move;
    var result;

    if (!rawMove) {
      return {
        ok: false,
        status: MOVE_OUT_OF_BOARD,
        error: moveErrorMessage(MOVE_OUT_OF_BOARD)
      };
    }
    if (state.phase !== PHASE_WAIT_MOVE) {
      return {
        ok: false,
        status: MOVE_NUMBER_NOT_ALLOWED,
        error: "当前阶段不能走棋。"
      };
    }
    validation = validateMove(
      state.board,
      mover,
      state.dice,
      rawMove.fromRow,
      rawMove.fromCol,
      rawMove.toRow,
      rawMove.toCol
    );
    if (!validation.ok) {
      return validation;
    }
    move = validation.move;
    result = applyMove(state.board, move);
    state.lastMove = {
      fromIndex: move.fromIndex,
      toIndex: move.toIndex,
      fromRow: move.fromRow,
      fromCol: move.fromCol,
      toRow: move.toRow,
      toCol: move.toCol,
      pieceNumber: move.pieceNumber,
      capturedPiece: move.capturedPiece,
      player: mover
    };
    if (!Array.isArray(state.history)) {
      state.history = [];
    }
    state.history.push({
      kind: "move",
      turn: state.turnNumber,
      player: mover,
      pieceNumber: move.pieceNumber,
      fromRow: move.fromRow,
      fromCol: move.fromCol,
      toRow: move.toRow,
      toCol: move.toCol,
      capturedPiece: move.capturedPiece,
      terminal: result.terminal,
      reason: result.reason
    });

    if (result.terminal) {
      state.phase = PHASE_GAME_OVER;
      state.winner = result.winner;
      state.winReason = result.reason;
      state.dice = 0;
      state.board.currentPlayer = mover;
    } else {
      state.phase = PHASE_WAIT_ROLL;
      state.dice = 0;
      state.winner = -1;
      state.winReason = null;
      state.turnNumber += 1;
    }
    return {
      ok: true,
      terminal: result.terminal,
      winner: result.winner,
      reason: result.reason,
      mover: mover,
      move: move
    };
  }

  function clampWeights(source) {
    var input = source || AI_WEIGHT_DEFAULTS;
    var weights = {};
    var i;
    for (i = 0; i < AI_WEIGHT_KEYS.length; i += 1) {
      var key = AI_WEIGHT_KEYS[i];
      var value = Number(input[key]);
      if (!Number.isFinite(value)) {
        value = AI_WEIGHT_DEFAULTS[key];
      }
      value = Math.round(value);
      if (value < AI_WEIGHT_MIN[key]) {
        value = AI_WEIGHT_MIN[key];
      } else if (value > AI_WEIGHT_MAX[key]) {
        value = AI_WEIGHT_MAX[key];
      }
      weights[key] = value;
    }
    return weights;
  }

  function updateTwoNearest(value, nearestState) {
    if (value > nearestState.first) {
      nearestState.second = nearestState.first;
      nearestState.first = value;
    } else if (value > nearestState.second) {
      nearestState.second = value;
    }
  }

  function countCaptureEdgesFast(cells, attacker) {
    var count = 0;
    var index;
    var i;
    for (index = 0; index < CELL_COUNT; index += 1) {
      var piece = cells[index];
      if (piece === 0 || pieceColor(piece) !== attacker) {
        continue;
      }
      var targets = NEIGHBORS[attacker][index];
      for (i = 0; i < targets.length; i += 1) {
        var target = cells[targets[i]];
        if (target !== 0 && pieceColor(target) !== attacker) {
          count += 1;
        }
      }
    }
    return count;
  }

  function evaluatePositionFast(cells, perspective, weights,
                                redCount, blueCount) {
    var ownCount = redCount;
    var opponentCount = blueCount;
    var nearestOwn = 0;
    var secondOwn = 0;
    var nearestOpponent = 0;
    var secondOpponent = 0;
    var nearGoalOwn = 0;
    var nearGoalOpponent = 0;
    var score = 0.0;
    var ownNearestState = { first: 0, second: 0 };
    var opponentNearestState = { first: 0, second: 0 };
    var index;

    if (ownCount === undefined || opponentCount === undefined) {
      ownCount = 0;
      opponentCount = 0;
      for (index = 0; index < CELL_COUNT; index += 1) {
        var counted = cells[index];
        var countedColor = pieceColor(counted);
        if (counted === 0) {
          continue;
        }
        if (countedColor === perspective) {
          ownCount += 1;
        } else {
          opponentCount += 1;
        }
      }
    }

    for (index = 0; index < CELL_COUNT; index += 1) {
      var piece = cells[index];
      var color;
      var distance;
      var closeness;
      var pieceValue;

      if (piece === 0) {
        continue;
      }
      color = pieceColor(piece);
      distance = DISTANCE[color][index];
      closeness = CLOSENESS[color][index];
      pieceValue =
        weights.piece_base +
        closeness * closeness * weights.closeness_square +
        closeness * weights.closeness_linear +
        (pieceNumber(piece) - 3.5) * weights.number_bias;

      if (color === perspective) {
        score += pieceValue;
        updateTwoNearest(closeness, ownNearestState);
        if (distance <= 2) {
          nearGoalOwn += 1;
        }
      } else {
        score -= pieceValue;
        updateTwoNearest(closeness, opponentNearestState);
        if (distance <= 2) {
          nearGoalOpponent += 1;
        }
      }
    }

    if (opponentCount === 0) {
      return AI_WIN_SCORE;
    }
    if (ownCount === 0) {
      return -AI_WIN_SCORE;
    }

    nearestOwn = ownNearestState.first;
    secondOwn = ownNearestState.second;
    nearestOpponent = opponentNearestState.first;
    secondOpponent = opponentNearestState.second;
    score += (nearestOwn - nearestOpponent) * weights.nearest_progress;
    score += (secondOwn - secondOpponent) * weights.second_nearest;
    score += (nearGoalOwn - nearGoalOpponent) * weights.near_goal;
    score += (countCaptureEdgesFast(cells, perspective) -
      countCaptureEdgesFast(cells,
        perspective === COLOR_RED ? COLOR_BLUE : COLOR_RED)) *
      weights.capture_edge;
    return score;
  }

  function evaluatePosition(board, perspective, sourceWeights) {
    var cells = board.cells || board;
    if ((perspective !== COLOR_RED && perspective !== COLOR_BLUE) ||
        cells.length !== CELL_COUNT) {
      return 0.0;
    }
    return evaluatePositionFast(cells, perspective,
      clampWeights(sourceWeights));
  }

  function terminalScore(winner, aiColor) {
    return winner === aiColor ? AI_WIN_SCORE : -AI_WIN_SCORE;
  }

  function rootMovePriority(color, move) {
    var priority = 0;
    var fromDistance = DISTANCE[color][move.fromIndex];
    var toDistance = DISTANCE[color][move.toIndex];
    var captured = move.capturedPiece;

    priority += (fromDistance - toDistance) * 20;
    if (captured !== 0) {
      var capturedColor = pieceColor(captured);
      var capturedNumber = pieceNumber(captured);
      if (capturedColor === color) {
        priority -= 800 + capturedNumber * 20;
      } else {
        priority += 1200 + capturedNumber * 20;
      }
    }
    return priority;
  }

  function fillPositions(cells, color, positions) {
    var i;
    for (i = 0; i < positions.length; i += 1) {
      positions[i] = -1;
    }
    for (i = 0; i < CELL_COUNT; i += 1) {
      var piece = cells[i];
      if (piece !== 0 && pieceColor(piece) === color) {
        positions[pieceNumber(piece)] = i;
      }
    }
  }

  function chanceSearch(cells, side, remainingPlies, context,
                        redCount, blueCount, depth) {
    var total = 0.0;
    var positions = context.positionBuffers[depth];
    var moveBuffer = context.moveBuffers[depth];
    var dice;

    if (remainingPlies <= 0) {
      return evaluatePositionFast(cells, context.aiColor,
        context.weights, redCount, blueCount);
    }

    context.nodes += 1;
    if (context.nodeLimit > 0 && context.nodes >= context.nodeLimit) {
      context.aborted = true;
      return evaluatePositionFast(cells, context.aiColor,
        context.weights, redCount, blueCount);
    }
    if (context.useClock && (context.nodes & 127) === 0 &&
        NOW() >= context.deadline) {
      context.aborted = true;
      return evaluatePositionFast(cells, context.aiColor,
        context.weights, redCount, blueCount);
    }

    fillPositions(cells, side, positions);

    for (dice = 1; dice <= PIECE_COUNT; dice += 1) {
      var allowed = [];
      var number;
      var moveCount = 0;
      var best = side === context.aiColor ? -Infinity : Infinity;
      var i;
      var d;

      if (positions[dice] >= 0) {
        allowed.push(dice);
      } else {
        for (number = dice - 1; number >= 1; number -= 1) {
          if (positions[number] >= 0) {
            allowed.push(number);
            break;
          }
        }
        for (number = dice + 1; number <= PIECE_COUNT; number += 1) {
          if (positions[number] >= 0) {
            allowed.push(number);
            break;
          }
        }
      }

      if (allowed.length === 0) {
        total += side === context.aiColor ? -AI_WIN_SCORE : AI_WIN_SCORE;
        continue;
      }

      for (i = 0; i < allowed.length; i += 1) {
        var fromIndex = positions[allowed[i]];
        var targets = NEIGHBORS[side][fromIndex];
        for (d = 0; d < targets.length; d += 1) {
          var offset = moveCount * 4;
          var toIndex = targets[d];
          moveBuffer[offset] = fromIndex;
          moveBuffer[offset + 1] = toIndex;
          moveBuffer[offset + 2] = allowed[i];
          moveBuffer[offset + 3] = cells[toIndex];
          moveCount += 1;
        }
      }

      for (i = 0; i < moveCount; i += 1) {
        var base = i * 4;
        var moveFrom = moveBuffer[base];
        var moveTo = moveBuffer[base + 1];
        var captured = moveBuffer[base + 3];
        var piece = cells[moveFrom];
        var nextCells = cells;
        var nextRed = redCount;
        var nextBlue = blueCount;
        var opponent = side === COLOR_RED ? COLOR_BLUE : COLOR_RED;
        var terminal;
        var value;

        nextCells[moveTo] = piece;
        nextCells[moveFrom] = 0;
        if (captured > 0) {
          nextRed -= 1;
        } else if (captured < 0) {
          nextBlue -= 1;
        }
        terminal = moveTo === TARGET_INDEX[side] ||
          (opponent === COLOR_RED ? nextRed : nextBlue) === 0;

        if (terminal) {
          value = terminalScore(side, context.aiColor);
        } else {
          value = chanceSearch(nextCells, opponent, remainingPlies - 1,
            context, nextRed, nextBlue, depth - 1);
        }
        nextCells[moveFrom] = piece;
        nextCells[moveTo] = captured;

        if (context.aborted) {
          return evaluatePositionFast(cells, context.aiColor,
            context.weights, redCount, blueCount);
        }
        if (side === context.aiColor) {
          if (value > best) {
            best = value;
          }
        } else if (value < best) {
          best = value;
        }
      }
      total += best;
    }

    return total / PIECE_COUNT;
  }

  function normalizeSearchConfig(config) {
    var input = config || {};
    var maxDepth = Number.isFinite(Number(input.maxDepth))
      ? Math.round(Number(input.maxDepth))
      : 4;
    var nodeLimit = Number.isFinite(Number(input.nodeLimit))
      ? Math.round(Number(input.nodeLimit))
      : AI_SEARCH_NODE_LIMIT;
    var timeLimit = Number.isFinite(Number(input.timeLimitSeconds))
      ? Number(input.timeLimitSeconds)
      : AI_TIME_LIMIT_SECONDS;

    if (maxDepth < 1) {
      maxDepth = 1;
    } else if (maxDepth > AI_MAX_SEARCH_DEPTH) {
      maxDepth = AI_MAX_SEARCH_DEPTH;
    }
    if (nodeLimit <= 0) {
      nodeLimit = AI_SEARCH_NODE_LIMIT;
    }
    if (timeLimit < 0) {
      timeLimit = AI_TIME_LIMIT_SECONDS;
    }
    return {
      maxDepth: maxDepth,
      nodeLimit: nodeLimit,
      timeLimitSeconds: timeLimit
    };
  }

  function chooseMoveWithWeights(board, color, dice, sourceWeights, config) {
    var cells;
    var weights;
    var safeConfig;
    var rootMoves;
    var order = [];
    var bestMove = null;
    var bestScore = -Infinity;
    var startedAt = NOW();
    var i;
    var context;

    if (!board || !board.cells ||
        (color !== COLOR_RED && color !== COLOR_BLUE) ||
        !Number.isInteger(dice) || dice < 1 || dice > PIECE_COUNT) {
      return null;
    }
    cells = board.cells;
    weights = clampWeights(sourceWeights);
    safeConfig = normalizeSearchConfig(config);
    rootMoves = generateLegalMoves(board, color, dice);
    if (rootMoves.length === 0) {
      return null;
    }
    if (rootMoves.length === 1) {
      return {
        move: rootMoves[0],
        score: evaluatePositionFast(cells, color, weights),
        nodes: 0,
        elapsedMs: Math.max(0, NOW() - startedAt),
        aborted: false,
        depth: safeConfig.maxDepth
      };
    }

    var redCount = countPieces(board, COLOR_RED);
    var blueCount = countPieces(board, COLOR_BLUE);
    var opponentCount = color === COLOR_RED ? blueCount : redCount;

    for (i = 0; i < rootMoves.length; i += 1) {
      var candidate = rootMoves[i];
      var captured = candidate.capturedPiece;
      var opponentLost = captured !== 0 &&
        pieceColor(captured) !== color;
      if (candidate.toIndex === TARGET_INDEX[color] ||
          (opponentLost && opponentCount === 1)) {
        return {
          move: candidate,
          score: AI_WIN_SCORE,
          nodes: 0,
          elapsedMs: Math.max(0, NOW() - startedAt),
          aborted: false,
          depth: safeConfig.maxDepth
        };
      }
      order.push(i);
    }

    for (i = 1; i < order.length; i += 1) {
      var key = order[i];
      var keyPriority = rootMovePriority(color, rootMoves[key]);
      var j = i - 1;
      while (j >= 0 &&
             rootMovePriority(color, rootMoves[order[j]]) < keyPriority) {
        order[j + 1] = order[j];
        j -= 1;
      }
      order[j + 1] = key;
    }

    context = {
      aiColor: color,
      nodes: 0,
      nodeLimit: safeConfig.nodeLimit,
      aborted: false,
      useClock: safeConfig.timeLimitSeconds > 0,
      deadline: startedAt + safeConfig.timeLimitSeconds * 1000,
      weights: weights,
      positionBuffers: [],
      moveBuffers: []
    };
    for (i = 0; i <= safeConfig.maxDepth; i += 1) {
      context.positionBuffers.push(new Int16Array(PIECE_COUNT + 1));
      context.moveBuffers.push(new Int16Array(12 * 4));
    }

    var searchCells = cells.slice();
    for (i = 0; i < order.length; i += 1) {
      var move = rootMoves[order[i]];
      var movedPiece = searchCells[move.fromIndex];
      var capturedPiece = searchCells[move.toIndex];
      var nextRed = redCount;
      var nextBlue = blueCount;
      var opponent = color === COLOR_RED ? COLOR_BLUE : COLOR_RED;
      var terminal;
      var score;

      if (context.aborted && bestMove !== null) {
        break;
      }
      searchCells[move.toIndex] = movedPiece;
      searchCells[move.fromIndex] = 0;
      if (capturedPiece > 0) {
        nextRed -= 1;
      } else if (capturedPiece < 0) {
        nextBlue -= 1;
      }
      terminal = move.toIndex === TARGET_INDEX[color] ||
        (opponent === COLOR_RED ? nextRed : nextBlue) === 0;
      if (terminal) {
        score = terminalScore(color, color);
      } else {
        score = chanceSearch(searchCells, opponent,
          safeConfig.maxDepth - 1, context,
          nextRed, nextBlue, safeConfig.maxDepth - 1);
      }
      searchCells[move.fromIndex] = movedPiece;
      searchCells[move.toIndex] = capturedPiece;

      if (bestMove === null || score > bestScore) {
        bestScore = score;
        bestMove = move;
      }
      if (context.aborted) {
        break;
      }
    }

    if (!bestMove) {
      bestMove = rootMoves[order[0]];
    }
    return {
      move: bestMove,
      score: bestScore,
      nodes: context.nodes,
      elapsedMs: Math.max(0, NOW() - startedAt),
      aborted: context.aborted,
      depth: safeConfig.maxDepth
    };
  }

  function chooseMove(board, color, dice, config) {
    return chooseMoveWithWeights(
      board,
      color,
      dice,
      AI_WEIGHT_DEFAULTS,
      config
    );
  }

  function trimLine(value) {
    return String(value).replace(/^\s+|\s+$/g, "");
  }

  function parseStrictInteger(text) {
    var trimmed = trimLine(text);
    if (!/^[+-]?\d+$/.test(trimmed)) {
      return null;
    }
    var value = Number(trimmed);
    if (!Number.isSafeInteger(value) ||
        value < -1000000000 || value > 1000000000) {
      return null;
    }
    return value;
  }

  function serializeSave(state) {
    var lines;
    var last;
    var row;
    var col;

    if (!state || (state.phase !== PHASE_WAIT_ROLL &&
                   state.phase !== PHASE_WAIT_MOVE)) {
      throw new Error("只有进行中的对局才能存档。");
    }
    last = state.lastMove || {
      fromRow: -1,
      fromCol: -1,
      toRow: -1,
      toCol: -1
    };
    lines = [
      "EINSTEIN_SAVE_V1",
      "human_color=" + state.humanColor,
      "current_player=" + state.board.currentPlayer,
      "phase=" + state.phase,
      "dice=" + state.dice,
      "winner=" + state.winner,
      "turn=" + state.turnNumber,
      "red_layout_code=" + state.redLayoutCode,
      "blue_layout_code=" + state.blueLayoutCode,
      "last_x0=" + last.fromRow,
      "last_y0=" + last.fromCol,
      "last_x1=" + last.toRow,
      "last_y1=" + last.toCol,
      "board="
    ];
    for (row = 0; row < BOARD_SIZE; row += 1) {
      var values = [];
      for (col = 0; col < BOARD_SIZE; col += 1) {
        values.push(String(state.board.cells[row * BOARD_SIZE + col]));
      }
      lines.push(values.join(" "));
    }
    lines.push("END");
    return lines.join("\n") + "\n";
  }

  function validateLoadedState(state) {
    var seen = [
      [false, false, false, false, false, false, false],
      [false, false, false, false, false, false, false]
    ];
    var counts = [0, 0];
    var index;
    var last = state.lastMove;

    if (state.humanColor !== COLOR_RED &&
        state.humanColor !== COLOR_BLUE) {
      return false;
    }
    if (state.board.currentPlayer !== COLOR_RED &&
        state.board.currentPlayer !== COLOR_BLUE) {
      return false;
    }
    if (state.phase !== PHASE_WAIT_ROLL &&
        state.phase !== PHASE_WAIT_MOVE) {
      return false;
    }
    if (state.phase === PHASE_WAIT_ROLL && state.dice !== 0) {
      return false;
    }
    if (state.phase === PHASE_WAIT_MOVE &&
        (state.dice < 1 || state.dice > PIECE_COUNT)) {
      return false;
    }
    if (state.winner !== -1 || state.turnNumber < 1) {
      return false;
    }
    if (state.redLayoutCode < 0 ||
        state.redLayoutCode >= LAYOUT_COUNT ||
        state.blueLayoutCode < 0 ||
        state.blueLayoutCode >= LAYOUT_COUNT) {
      return false;
    }
    if (last !== null) {
      if (!inBoard(last.fromRow, last.fromCol) ||
          !inBoard(last.toRow, last.toCol)) {
        return false;
      }
    }

    for (index = 0; index < CELL_COUNT; index += 1) {
      var piece = state.board.cells[index];
      if (piece === 0) {
        continue;
      }
      if (!Number.isInteger(piece) || piece < -PIECE_COUNT ||
          piece > PIECE_COUNT) {
        return false;
      }
      var color = pieceColor(piece);
      var number = pieceNumber(piece);
      if (number < 1 || number > PIECE_COUNT ||
          seen[color][number]) {
        return false;
      }
      seen[color][number] = true;
      counts[color] += 1;
    }

    if (counts[COLOR_RED] === 0 || counts[COLOR_BLUE] === 0) {
      return false;
    }
    if (state.board.cells[24] > 0 || state.board.cells[0] < 0) {
      return false;
    }
    if (state.phase === PHASE_WAIT_MOVE) {
      var allowed = collectAllowedNumbers(state.board,
        state.board.currentPlayer, state.dice);
      if (allowed.length === 0 ||
          generateLegalMoves(state.board, state.board.currentPlayer,
            state.dice).length === 0) {
        return false;
      }
    }
    return true;
  }

  function parseSave(text) {
    var normalized;
    var lines;
    var cursor = 0;
    var values = {};
    var keys = [
      "human_color",
      "current_player",
      "phase",
      "dice",
      "winner",
      "turn",
      "red_layout_code",
      "blue_layout_code",
      "last_x0",
      "last_y0",
      "last_x1",
      "last_y1"
    ];
    var i;
    var state;
    var board;
    var rows = [];

    if (typeof text !== "string") {
      throw new Error("存档格式无效。");
    }
    normalized = text.replace(/\r\n?/g, "\n");
    lines = normalized.split("\n");
    if (lines.length === 0 ||
        trimLine(lines[cursor]) !== "EINSTEIN_SAVE_V1") {
      throw new Error("存档格式无效。");
    }
    cursor += 1;

    for (i = 0; i < keys.length; i += 1) {
      var key = keys[i];
      var line = cursor < lines.length ? trimLine(lines[cursor]) : "";
      var prefix = key + "=";
      var parsed;
      if (line.indexOf(prefix) !== 0) {
        throw new Error("存档格式无效。");
      }
      parsed = parseStrictInteger(line.slice(prefix.length));
      if (parsed === null) {
        throw new Error("存档格式无效。");
      }
      values[key] = parsed;
      cursor += 1;
    }

    if (cursor >= lines.length ||
        trimLine(lines[cursor]) !== "board=") {
      throw new Error("存档格式无效。");
    }
    cursor += 1;

    for (i = 0; i < BOARD_SIZE; i += 1) {
      var rowText = cursor < lines.length ? trimLine(lines[cursor]) : "";
      var tokens = rowText === "" ? [] : rowText.split(/\s+/);
      var row = [];
      var col;
      if (tokens.length !== BOARD_SIZE) {
        throw new Error("存档棋盘数据无效。");
      }
      for (col = 0; col < BOARD_SIZE; col += 1) {
        var cell = parseStrictInteger(tokens[col]);
        if (cell === null || cell < -PIECE_COUNT || cell > PIECE_COUNT) {
          throw new Error("存档棋盘数据无效。");
        }
        row.push(cell);
      }
      rows.push(row);
      cursor += 1;
    }

    if (cursor >= lines.length || trimLine(lines[cursor]) !== "END") {
      throw new Error("存档结束标记无效。");
    }
    cursor += 1;
    for (i = cursor; i < lines.length; i += 1) {
      if (trimLine(lines[i]) !== "") {
        throw new Error("存档包含多余内容。");
      }
    }

    board = {
      cells: new Int8Array(CELL_COUNT),
      currentPlayer: values.current_player
    };
    for (var rowIndex = 0; rowIndex < BOARD_SIZE; rowIndex += 1) {
      for (var colIndex = 0; colIndex < BOARD_SIZE; colIndex += 1) {
        board.cells[rowIndex * BOARD_SIZE + colIndex] =
          rows[rowIndex][colIndex];
      }
    }

    state = {
      board: board,
      humanColor: values.human_color,
      phase: values.phase,
      dice: values.dice,
      winner: values.winner,
      turnNumber: values.turn,
      redLayoutCode: values.red_layout_code,
      blueLayoutCode: values.blue_layout_code,
      lastMove: null,
      winReason: null,
      history: []
    };
    if (!(values.last_x0 === -1 &&
          values.last_y0 === -1 &&
          values.last_x1 === -1 &&
          values.last_y1 === -1)) {
      state.lastMove = {
        fromRow: values.last_x0,
        fromCol: values.last_y0,
        toRow: values.last_x1,
        toCol: values.last_y1
      };
    }

    if (!validateLoadedState(state)) {
      throw new Error("存档内容不合法。");
    }
    state.history = [{
      kind: "load",
      player: state.humanColor,
      turn: state.turnNumber
    }];
    return state;
  }

  return Object.freeze({
    BOARD_SIZE: BOARD_SIZE,
    CELL_COUNT: CELL_COUNT,
    PIECE_COUNT: PIECE_COUNT,
    LAYOUT_COUNT: LAYOUT_COUNT,
    COLOR_RED: COLOR_RED,
    COLOR_BLUE: COLOR_BLUE,
    GAME_MODE_PVE: GAME_MODE_PVE,
    GAME_MODE_PVP: GAME_MODE_PVP,
    GAME_MODE_AIAI: GAME_MODE_AIAI,
    PHASE_IDLE: PHASE_IDLE,
    PHASE_WAIT_ROLL: PHASE_WAIT_ROLL,
    PHASE_WAIT_MOVE: PHASE_WAIT_MOVE,
    PHASE_GAME_OVER: PHASE_GAME_OVER,
    MOVE_OK: MOVE_OK,
    MOVE_OUT_OF_BOARD: MOVE_OUT_OF_BOARD,
    MOVE_EMPTY_SOURCE: MOVE_EMPTY_SOURCE,
    MOVE_WRONG_COLOR: MOVE_WRONG_COLOR,
    MOVE_NUMBER_NOT_ALLOWED: MOVE_NUMBER_NOT_ALLOWED,
    MOVE_BAD_DIRECTION: MOVE_BAD_DIRECTION,
    AI_WEIGHT_KEYS: AI_WEIGHT_KEYS.slice(),
    AI_WEIGHT_DEFAULTS: Object.freeze(
      Object.assign({}, AI_WEIGHT_DEFAULTS)),
    AI_SEARCH_DEFAULTS: Object.freeze({
      maxDepth: 4,
      nodeLimit: AI_SEARCH_NODE_LIMIT,
      timeLimitSeconds: AI_TIME_LIMIT_SECONDS
    }),
    AI_DIFFICULTIES: AI_DIFFICULTIES,
    aiDifficultyConfig: aiDifficultyConfig,
    pieceColor: pieceColor,
    pieceNumber: pieceNumber,
    colorName: colorName,
    createBoard: createBoard,
    cloneBoard: cloneBoard,
    initialRegion: initialRegion,
    regionContains: regionContains,
    layoutDecode: layoutDecode,
    layoutEncode: layoutEncode,
    boardPlaceLayout: boardPlaceLayout,
    targetCorner: targetCorner,
    distanceToGoal: distanceToGoal,
    countPieces: countPieces,
    findPiece: findPiece,
    collectAllowedNumbers: collectAllowedNumbers,
    generateLegalMoves: generateLegalMoves,
    validateMove: validateMove,
    moveErrorMessage: moveErrorMessage,
    applyMove: applyMove,
    checkWinnerAfterMove: checkWinnerAfterMove,
    stateInit: stateInit,
    createNewGame: createNewGame,
    chooseLayout: chooseLayout,
    setDice: setDice,
    rollDice: rollDice,
    applyGameMove: applyGameMove,
    clampWeights: clampWeights,
    evaluatePosition: evaluatePosition,
    chooseMoveWithWeights: chooseMoveWithWeights,
    chooseMove: chooseMove,
    serializeSave: serializeSave,
    parseSave: parseSave,
    validateLoadedState: validateLoadedState
  });
});
