(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.FormlineBoltPlate = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const fields = Object.freeze([
    { key: 'width', label: '판 폭', defaultValue: 160 },
    { key: 'height', label: '판 높이', defaultValue: 100 },
    { key: 'holeDiameter', label: '볼트 구멍 지름', defaultValue: 12 },
    { key: 'pitchX', label: '가로 중심 간격', defaultValue: 120 },
    { key: 'pitchY', label: '세로 중심 간격', defaultValue: 60 }
  ].map(field => Object.freeze(field)));
  const example = Object.freeze(Object.fromEntries(fields.map(field => [field.key, field.defaultValue])));
  const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

  function create(raw) {
    const parameters = {};
    const errors = [];
    const source = raw && typeof raw === 'object' ? raw : {};
    function error(field, code, message) {
      if (!errors.some(item => item.field === field && item.code === code)) errors.push({ field, code, message });
    }
    function precision(field) {
      error(field, 'precision', '입력 치수의 크기 또는 비율이 숫자 정밀도 범위를 벗어납니다. 치수를 조정해 주세요.');
    }
    for (const field of fields) {
      const value = source[field.key];
      if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
        error(field.key, 'required', field.label + ' 값을 입력해 주세요.');
        continue;
      }
      if (!['string', 'number'].includes(typeof value) ||
          (typeof value === 'string' && !decimal.test(value.trim()))) {
        error(field.key, 'number', field.label + '에는 숫자를 입력해 주세요.');
        continue;
      }
      const number = Number(value);
      if (!Number.isFinite(number)) {
        error(field.key, 'number', field.label + '에는 유한한 숫자를 입력해 주세요.');
      } else if (number <= 0) {
        error(field.key, 'positive', field.label + ' 값은 0보다 커야 합니다.');
      } else parameters[field.key] = number;
    }
    if (errors.length) return { ok: false, errors, model: null };

    const { width: w, height: h, holeDiameter: d, pitchX: px, pitchY: py } = parameters;
    // A symmetric four-hole pattern has centres (±Px/2, ±Py/2).
    // Strict contact checks: Px+D<W, Py+D<H, and Px>D, Py>D.
    // A small rounding uncertainty rejects numerically ambiguous contact rather
    // than silently changing geometry or imposing a manufacturing edge margin.
    function checkSeparation(pitch, field, description) {
      const distance = pitch - d;
      if (distance <= 0) error(field, 'hole-contact', description + '은 구멍 지름보다 커야 합니다. 구멍끼리 닿거나 겹칠 수 없습니다.');
      else if (distance <= Math.max(pitch, d) * Number.EPSILON * 4) precision(field);
    }
    function checkEdge(length, pitch, field, description) {
      const clearance = (length - pitch) - d;
      if (clearance <= 0) error(field, 'edge-contact', description + ' 값은 해당 중심 간격과 구멍 지름의 합보다 커야 합니다. 구멍 가장자리가 판 외곽에 닿거나 벗어날 수 없습니다.');
      else if (clearance <= Math.max(length, pitch, d) * Number.EPSILON * 4) precision(field);
    }
    checkSeparation(px, 'pitchX', '가로 중심 간격');
    checkSeparation(py, 'pitchY', '세로 중심 간격');
    checkEdge(w, px, 'width', '판 폭');
    checkEdge(h, py, 'height', '판 높이');
    if (errors.length) return { ok: false, errors, model: null };

    const halfW = w / 2, halfH = h / 2, halfPX = px / 2, halfPY = py / 2, r = d / 2;
    const textHeight = Math.max(w, h) * 0.022;
    const arrowLength = textHeight * 0.8;
    const offset = textHeight * 4;
    const gap = textHeight * 0.3;
    const overshoot = textHeight * 0.6;
    if (![halfW, halfH, halfPX, halfPY, r, textHeight, arrowLength, offset, gap, overshoot]
      .every(value => Number.isFinite(value) && value > 0) ||
        !(halfPX > r && halfPY > r && halfW - halfPX > r && halfH - halfPY > r)) {
      precision('width');
      return { ok: false, errors, model: null };
    }

    const holes = [[-halfPX, halfPY], [halfPX, halfPY], [halfPX, -halfPY], [-halfPX, -halfPY]]
      .map(([cx, cy], index) => ({ id: 'H' + (index + 1), cx, cy, radius: r }));
    if (holes.some(hole => hole.cx + r === hole.cx || hole.cx - r === hole.cx ||
        hole.cy + r === hole.cy || hole.cy - r === hole.cy)) {
      precision('holeDiameter');
      return { ok: false, errors, model: null };
    }

    const entities = [];
    const bounds = { minX: -halfW, minY: -halfH, maxX: halfW, maxY: halfH };
    let representable = true;
    function include(point) {
      const [x, y] = point;
      if (!Number.isFinite(x) || !Number.isFinite(y)) { representable = false; return; }
      bounds.minX = Math.min(bounds.minX, x); bounds.minY = Math.min(bounds.minY, y);
      bounds.maxX = Math.max(bounds.maxX, x); bounds.maxY = Math.max(bounds.maxY, y);
    }
    function line(layer, a, b) {
      include(a); include(b);
      entities.push({ type: 'LINE', layer, a, b });
    }
    function solid(points) {
      points.forEach(include);
      entities.push({ type: 'SOLID', layer: 'DIMENSION', points });
    }
    function widthOf(text) { return text.replace(/%%c/gi, 'D').length * textHeight * 0.72; }
    function text(at, value, rotation, align) {
      const content = String(value), textWidth = widthOf(content);
      const startX = align === 'left' ? 0 : -textWidth / 2;
      const radians = rotation * Math.PI / 180;
      for (const [x, y] of [[startX, 0], [startX + textWidth, 0], [startX, textHeight], [startX + textWidth, textHeight]]) {
        include([at[0] + x * Math.cos(radians) - y * Math.sin(radians),
          at[1] + x * Math.sin(radians) + y * Math.cos(radians)]);
      }
      entities.push({ type: 'TEXT', layer: 'DIM_TEXT', at, text: content, height: textHeight, rotation, align });
    }
    function arrow(at, direction) {
      const length = Math.hypot(direction[0], direction[1]);
      if (!(length > 0) || !Number.isFinite(length)) { representable = false; return; }
      const dx = direction[0] / length, dy = direction[1] / length;
      const bx = at[0] + dx * arrowLength, by = at[1] + dy * arrowLength;
      const half = arrowLength * 0.19;
      solid([at, [bx - dy * half, by + dx * half], [bx + dy * half, by - dx * half]]);
    }
    function horizontal(x1, x2, referenceY, dimensionY, value) {
      const side = dimensionY > referenceY ? 1 : -1;
      const content = String(value), fits = x2 - x1 >= widthOf(content) + arrowLength * 2 + textHeight;
      line('DIMENSION', [x1, referenceY + side * gap], [x1, dimensionY + side * overshoot]);
      line('DIMENSION', [x2, referenceY + side * gap], [x2, dimensionY + side * overshoot]);
      line('DIMENSION', [fits ? x1 : x1 - arrowLength * 2, dimensionY], [fits ? x2 : x2 + arrowLength * 2, dimensionY]);
      arrow([x1, dimensionY], [fits ? 1 : -1, 0]);
      arrow([x2, dimensionY], [fits ? -1 : 1, 0]);
      const tx = fits ? (x1 + x2) / 2 : x2 + arrowLength * 2 + textHeight * 0.5 + widthOf(content) / 2;
      text([tx, dimensionY + textHeight * 0.5], content, 0, 'center');
    }
    function vertical(y1, y2, referenceX, dimensionX, value) {
      const side = dimensionX > referenceX ? 1 : -1;
      const content = String(value), fits = y2 - y1 >= widthOf(content) + arrowLength * 2 + textHeight;
      line('DIMENSION', [referenceX + side * gap, y1], [dimensionX + side * overshoot, y1]);
      line('DIMENSION', [referenceX + side * gap, y2], [dimensionX + side * overshoot, y2]);
      line('DIMENSION', [dimensionX, fits ? y1 : y1 - arrowLength * 2], [dimensionX, fits ? y2 : y2 + arrowLength * 2]);
      arrow([dimensionX, y1], [0, fits ? 1 : -1]);
      arrow([dimensionX, y2], [0, fits ? -1 : 1]);
      // External vertical labels go below the shape, away from the top dimensions.
      const ty = fits ? (y1 + y2) / 2 : y1 - arrowLength * 2 - textHeight * 0.5 - widthOf(content) / 2;
      text([dimensionX - textHeight * 0.5, ty], content, 90, 'center');
    }

    const corners = [[-halfW, -halfH], [halfW, -halfH], [halfW, halfH], [-halfW, halfH]];
    corners.forEach((corner, index) => line('OUTLINE', corner, corners[(index + 1) % corners.length]));
    // Keep centre crosses local to each hole, including very narrow clearances.
    const crossExtra = Math.min(r * 0.5, (px - d) / 4, (py - d) / 4,
      ((w - px) - d) / 4, ((h - py) - d) / 4);
    const crossRadius = r + crossExtra;
    for (const hole of holes) {
      entities.push({ type: 'CIRCLE', layer: 'HOLES', center: [hole.cx, hole.cy], radius: r });
      include([hole.cx - r, hole.cy - r]); include([hole.cx + r, hole.cy + r]);
      line('CENTER', [hole.cx - crossRadius, hole.cy], [hole.cx + crossRadius, hole.cy]);
      line('CENTER', [hole.cx, hole.cy - crossRadius], [hole.cx, hole.cy + crossRadius]);
    }
    // Overall dimensions and hole pitches occupy opposite sides of the plate.
    horizontal(-halfW, halfW, halfH, halfH + offset, w);
    horizontal(-halfPX, halfPX, -halfPY - r, -halfH - offset, px);
    vertical(-halfH, halfH, -halfW, -halfW - offset, h);
    vertical(-halfPY, halfPY, halfPX + r, halfW + offset, py);

    const callout = '4-%%c' + String(d);
    const start = [halfPX + r / Math.SQRT2, halfPY + r / Math.SQRT2];
    const elbowX = Math.max(bounds.maxX + textHeight * 2, halfW + offset * 1.5);
    const calloutY = bounds.maxY + textHeight * 3;
    const first = [halfW + offset * 0.3, start[1]];
    const second = [halfW + offset * 1.5, halfH + offset * 0.75];
    // Route outside the pitch arrows and below the top dimension before rising
    // beyond all annotation bounds. This also handles unusually short spans.
    const leader = [start, first, second, [elbowX, second[1]], [elbowX, calloutY],
      [elbowX + widthOf(callout) + textHeight, calloutY]];
    for (let index = 0; index < leader.length - 1; index++) line('DIMENSION', leader[index], leader[index + 1]);
    arrow(start, [1, 0]);
    text([elbowX + textHeight * 0.5, calloutY + textHeight * 0.5], callout, 0, 'left');

    if (!representable || !Object.values(bounds).every(Number.isFinite) ||
        !Number.isFinite(bounds.maxX - bounds.minX) ||
        !Number.isFinite((bounds.maxY - bounds.minY) * 1.2) ||
        !(bounds.maxX > bounds.minX) || !(bounds.maxY > bounds.minY)) {
      precision('width');
      return { ok: false, errors, model: null };
    }
    return {
      ok: true,
      errors: [],
      model: {
        kind: 'boltPlate', units: 'mm', parameters,
        outline: { x: -halfW, y: -halfH, width: w, height: h },
        holes, entities, bounds
      }
    };
  }

  return Object.freeze({ fields, example, create });
});
