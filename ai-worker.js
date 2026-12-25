(function () {
  "use strict";

  importScripts("./game-engine.js");

  var Engine = self.EinsteinEngine;

  self.onmessage = function (event) {
    var data = event.data || {};
    var response;

    if (data.type !== "search" || !Engine) {
      return;
    }

    try {
      var board = {
        cells: Int8Array.from(data.cells || []),
        currentPlayer: data.color
      };
      var result = Engine.chooseMove(
        board,
        data.color,
        data.dice,
        data.config
      );
      if (!result || !result.move) {
        response = {
          id: data.id,
          ok: false,
          error: "没有找到合法落点。"
        };
      } else {
        response = {
          id: data.id,
          ok: true,
          result: result
        };
      }
    } catch (error) {
      response = {
        id: data.id,
        ok: false,
        error: error && error.message ? error.message : "搜索失败。"
      };
    }

    self.postMessage(response);
  };
}());
