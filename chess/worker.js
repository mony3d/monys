importScripts('engine.js?v=1');
onmessage = function (e) {
  var d = e.data;
  postMessage({ id: d.id, move: Chess.bestFromFEN(d.fen, d.level) });
};
