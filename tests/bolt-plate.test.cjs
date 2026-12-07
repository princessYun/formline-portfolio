'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const BoltPlate = require('../dist/bolt-plate.js');
const DXF = require('../dist/dxf-export.js');

const example = { width: 160, height: 100, holeDiameter: 12, pitchX: 120, pitchY: 60 };
const fieldNames = Object.keys(example);

// Parse the file format itself, independently of the application's serializer.
function parseDXF(source) {
  assert.equal(typeof source, 'string');
  assert.match(source, /^[\x00-\x7f]*$/, 'The exported DXF must be ASCII');
  assert.match(source, /^0\r?\nSECTION\r?\n/);
  assert.doesNotMatch(source, /NaN|Infinity|undefined/);
  assert.match(source, /0\r?\nEOF\r?\n$/);
  const rows = source.trimEnd().split(/\r?\n/);
  assert.equal(rows.length % 2, 0, 'Every DXF group code needs a value');
  const pairs = [];
  for (let i = 0; i < rows.length; i += 2) {
    assert.match(rows[i].trim(), /^\d+$/, 'DXF group codes must be integers');
    pairs.push([Number(rows[i]), rows[i + 1]]);
  }
  const header = new Map();
  const entities = [];
  let section = null;
  let current = null;
  let variable = null;
  for (let i = 0; i < pairs.length; i++) {
    const [code, value] = pairs[i];
    if (code === 0 && value === 'SECTION') {
      assert.equal(pairs[i + 1][0], 2);
      section = pairs[++i][1];
      continue;
    }
    if (code === 0 && value === 'ENDSEC') {
      if (current) entities.push(current);
      current = null;
      variable = null;
      section = null;
      continue;
    }
    if (section === 'HEADER') {
      if (code === 9) {
        variable = value;
        header.set(variable, []);
      } else if (variable) header.get(variable).push([code, value]);
    } else if (section === 'ENTITIES') {
      if (code === 0) {
        if (current) entities.push(current);
        current = { type: value, groups: [] };
      } else {
        assert.ok(current, 'Entity data must follow an entity type');
        current.groups.push([code, value]);
      }
    }
  }
  return { header, entities };
}

function value(entity, code) {
  const group = entity.groups.find(pair => pair[0] === code);
  assert.ok(group, `${entity.type} is missing group ${code}`);
  return group[1];
}

function coordinate(entity, code) {
  const result = Number(value(entity, code));
  assert.ok(Number.isFinite(result), `Group ${code} must be finite`);
  return result;
}

function layer(entity) { return value(entity, 8); }
function point(entity, xCode, yCode) { return [coordinate(entity, xCode), coordinate(entity, yCode)]; }
function approx(actual, expected, message) {
  const tolerance = Math.max(Math.abs(expected) * 1e-12, 1e-12);
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message || 'coordinate'}: ${actual} != ${expected}`);
}
function pointEqual(actual, expected) {
  assert.equal(actual.length, 2);
  actual.forEach((n, i) => approx(n, expected[i]));
}
function closePoint(actual, expected) {
  return Array.isArray(expected) && expected.length === 2 && actual.every((n, i) =>
    Math.abs(n - expected[i]) <= Math.max(Math.abs(expected[i]) * 1e-12, 1e-12));
}
function sameModelEntity(actual, expected) {
  if (actual.type !== expected.type || layer(actual) !== expected.layer) return false;
  if (actual.type === 'LINE') {
    const a = point(actual, 10, 20), b = point(actual, 11, 21);
    return (closePoint(a, expected.a) && closePoint(b, expected.b)) ||
      (closePoint(a, expected.b) && closePoint(b, expected.a));
  }
  if (actual.type === 'CIRCLE') return closePoint(point(actual, 10, 20), expected.center);
  if (actual.type === 'SOLID') return expected.points.every((p, i) => closePoint(point(actual, 10 + i, 20 + i), p));
  if (actual.type === 'TEXT') {
    const code = Number(value(actual, 72)) === 0 ? [10, 20] : [11, 21];
    return value(actual, 1) === expected.text && closePoint(point(actual, ...code), expected.at);
  }
  return false;
}
function valid(raw = example) {
  const result = BoltPlate.create(raw);
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(result.errors, []);
  assert.ok(result.model);
  return result.model;
}
function invalid(raw, relevantFields) {
  const result = BoltPlate.create(raw);
  assert.equal(result.ok, false);
  assert.equal(result.model, null, 'An invalid update must never keep a stale drawable model');
  assert.ok(Array.isArray(result.errors) && result.errors.length);
  const relevant = result.errors.filter(error => relevantFields.includes(error.field));
  assert.ok(relevant.length, `Expected an error for ${relevantFields.join('/')}`);
  for (const error of result.errors) {
    assert.ok(fieldNames.includes(error.field));
    assert.equal(typeof error.code, 'string');
    assert.ok(error.code.length);
    assert.match(error.message, /[가-힣]/, 'Validation should explain the reason in Korean');
  }
  return result;
}
function outlines(parsed) {
  return parsed.entities.filter(entity => entity.type === 'LINE' && layer(entity) === 'OUTLINE');
}
function circles(parsed) { return parsed.entities.filter(entity => entity.type === 'CIRCLE'); }
function assertUnits(parsed) {
  assert.ok(parsed.header.has('$INSUNITS'), 'DXF must declare millimetres');
  assert.equal(Number(parsed.header.get('$INSUNITS').find(([code]) => code === 70)[1]), 4);
}
function geometry(parsed) {
  return parsed.entities.filter(entity => !['DIMENSION', 'DIM_TEXT'].includes(layer(entity)));
}
function assertOutline(parsed, width, height) {
  const lines = outlines(parsed);
  assert.equal(lines.length, 4);
  const corners = [[-width / 2, -height / 2], [width / 2, -height / 2],
    [width / 2, height / 2], [-width / 2, height / 2]];
  const expectedEdges = corners.map((a, i) => [a, corners[(i + 1) % 4]]);
  for (const entity of lines) {
    const a = point(entity, 10, 20), b = point(entity, 11, 21);
    const edge = expectedEdges.findIndex(([p, q]) =>
      ([a, b].every((v, i) => v.every((n, j) => Math.abs(n - [p, q][i][j]) < 1e-11))) ||
      ([b, a].every((v, i) => v.every((n, j) => Math.abs(n - [p, q][i][j]) < 1e-11))));
    assert.notEqual(edge, -1, `Unexpected or duplicate edge ${JSON.stringify([a, b])}`);
    expectedEdges.splice(edge, 1);
  }
  assert.equal(expectedEdges.length, 0);
}

test('the example and field metadata describe the five physical inputs', () => {
  assert.deepEqual(BoltPlate.example, example);
  assert.ok(Array.isArray(BoltPlate.fields));
  assert.deepEqual(BoltPlate.fields.map(field => field.key || field.id).sort(), fieldNames.slice().sort());
});

test('the example model is a centred 160 x 100 mm plate with four 12 mm holes at 120 x 60 mm pitch', () => {
  const model = valid();
  assert.equal(model.kind, 'boltPlate');
  assert.equal(model.units, 'mm');
  for (const key of fieldNames) assert.equal(model.parameters[key], example[key]);
  assert.deepEqual(model.outline, { x: -80, y: -50, width: 160, height: 100 });
  assert.equal(model.holes.length, 4);
  assert.equal(new Set(model.holes.map(hole => hole.id)).size, 4);
  const holePositions = model.holes.map(hole => [hole.cx, hole.cy, hole.radius]).sort();
  assert.deepEqual(holePositions, [[-60, -30, 6], [-60, 30, 6], [60, -30, 6], [60, 30, 6]].sort());
  assert.ok(Array.isArray(model.entities) && model.entities.length);
});

const invalidValues = [
  ['blank', ''], ['whitespace', '   '], ['non-numeric', 'twelve'],
  ['NaN', NaN], ['positive infinity', Infinity], ['negative infinity', -Infinity],
  ['zero', 0], ['negative', -1]
];
for (const field of fieldNames) for (const [name, input] of invalidValues) {
  test(`${field} rejects ${name}`, () => invalid({ ...example, [field]: input }, [field]));
}

for (const [axis, plateField, pitchField] of [['horizontal', 'width', 'pitchX'], ['vertical', 'height', 'pitchY']]) {
  test(`${axis} holes touching a plate edge are rejected`, () => {
    invalid({ ...example, [pitchField]: example[plateField] - example.holeDiameter },
      [plateField, pitchField, 'holeDiameter']);
  });
  test(`${axis} holes crossing a plate edge are rejected`, () => {
    invalid({ ...example, [pitchField]: example[plateField] - example.holeDiameter + 0.01 },
      [plateField, pitchField, 'holeDiameter']);
  });
  test(`${axis} neighbouring holes touching are rejected`, () => {
    invalid({ ...example, [pitchField]: example.holeDiameter }, [pitchField, 'holeDiameter']);
  });
  test(`${axis} neighbouring holes overlapping are rejected`, () => {
    invalid({ ...example, [pitchField]: example.holeDiameter - 0.01 }, [pitchField, 'holeDiameter']);
  });
  test(`${axis} positive edge clearance is accepted without rounding into a collision`, () => {
    const raw = { ...example, [pitchField]: example[plateField] - example.holeDiameter - 0.000001 };
    const model = valid(raw);
    approx(model.parameters[pitchField], raw[pitchField]);
  });
  test(`${axis} positive hole clearance is accepted without rounding into a collision`, () => {
    const raw = { ...example, [pitchField]: example.holeDiameter + 0.000001 };
    const model = valid(raw);
    approx(model.parameters[pitchField], raw[pitchField]);
  });
}

test('decimal strings from form controls preserve the entered dimensions', () => {
  const raw = { width: '160.25', height: '100.75', holeDiameter: '12.5', pitchX: '120.125', pitchY: '60.375' };
  const model = valid(raw);
  for (const key of fieldNames) approx(model.parameters[key], Number(raw[key]));
});

test('successive edits rebuild geometry without mutating earlier models or reusing an invalid one', () => {
  const first = valid();
  const original = JSON.stringify(first);
  for (const width of [180, 240.5, 200, 160]) {
    const next = valid({ ...example, width });
    assert.equal(next.outline.width, width);
    assert.equal(next.outline.x, -width / 2);
  }
  invalid({ ...example, width: '' }, ['width']);
  const afterInvalid = valid({ ...example, pitchX: 100, pitchY: 40 });
  assert.deepEqual([...new Set(afterInvalid.holes.map(hole => hole.cx))].sort((a, b) => a - b), [-50, 50]);
  assert.equal(JSON.stringify(first), original);
});

test('finite dimensions whose annotated span overflows are rejected before SVG or DXF export', () => {
  const raw = Object.fromEntries(Object.entries(example).map(([key, n]) => [key, n * 7e305]));
  assert.ok(Object.values(raw).every(Number.isFinite), 'Inputs themselves must remain finite');
  const result = invalid(raw, ['width']);
  const reason = result.errors.find(error => error.field === 'width' && error.code === 'precision');
  assert.ok(reason, 'An unrepresentable drawing span needs a precision error');
  assert.match(reason.message, /정밀도/);
});

test('DXF encodes the example outline, four holes, actual pitch, units and dimension labels', () => {
  const parsed = parseDXF(DXF.createFromModel(valid(), { showDimensions: true }));
  assertUnits(parsed);
  assertOutline(parsed, 160, 100);
  const holes = circles(parsed);
  assert.equal(holes.length, 4);
  assert.deepEqual(holes.map(hole => [...point(hole, 10, 20), coordinate(hole, 40)]).sort(),
    [[-60, -30, 6], [-60, 30, 6], [60, -30, 6], [60, 30, 6]].sort());
  const xs = [...new Set(holes.map(hole => coordinate(hole, 10)))].sort((a, b) => a - b);
  const ys = [...new Set(holes.map(hole => coordinate(hole, 20)))].sort((a, b) => a - b);
  assert.equal(xs[1] - xs[0], 120);
  assert.equal(ys[1] - ys[0], 60);
  const labels = parsed.entities.filter(entity => entity.type === 'TEXT' && layer(entity) === 'DIM_TEXT')
    .map(entity => value(entity, 1));
  const individualDiameters = labels.filter(text => text.toLowerCase() === '%%c12').length;
  const groupedDiameter = labels.some(text => /^4\s*[-x×]\s*%%c12$/i.test(text));
  assert.ok(individualDiameters === 4 || groupedDiameter,
    'A diameter callout must identify all four 12 mm holes');
  for (const text of ['160', '100', '120', '60']) assert.ok(labels.includes(text), `Missing dimension ${text}`);
});

test('the tracked sample DXF matches the current example geometry, dimensions and millimetre units', () => {
  // Read the committed artifact directly: regenerating it here would conceal a stale sample.
  const input = JSON.parse(fs.readFileSync(path.join(__dirname, '../examples/bolt-plate-160x100.json'), 'utf8'));
  assert.deepEqual(input, example);
  const model = valid(input);
  const sample = parseDXF(fs.readFileSync(path.join(__dirname, '../examples/bolt-plate-160x100.dxf'), 'utf8'));
  assertUnits(sample);
  assertOutline(sample, 160, 100);
  assert.deepEqual(circles(sample).map(hole => [...point(hole, 10, 20), coordinate(hole, 40)]).sort(),
    model.holes.map(hole => [hole.cx, hole.cy, hole.radius]).sort());
  const physical = model.entities.filter(entity => !['DIMENSION', 'DIM_TEXT'].includes(entity.layer));
  const actual = geometry(sample);
  assert.equal(actual.length, physical.length);
  for (const expected of physical) {
    const index = actual.findIndex(entity => sameModelEntity(entity, expected));
    assert.notEqual(index, -1, `Tracked sample contains stale ${expected.layer} ${expected.type} geometry`);
    actual.splice(index, 1);
  }
  const annotations = sample.entities.filter(entity => entity.type === 'TEXT' && layer(entity) === 'DIM_TEXT')
    .map(entity => value(entity, 1)).sort();
  assert.deepEqual(annotations, model.entities.filter(entity => entity.type === 'TEXT' && entity.layer === 'DIM_TEXT')
    .map(entity => entity.text).sort());
});

test('turning dimensions off preserves actual geometry and omits dimension entities', () => {
  const model = valid();
  const shown = parseDXF(DXF.createFromModel(model, { showDimensions: true }));
  const hidden = parseDXF(DXF.createFromModel(model, { showDimensions: false }));
  assert.ok(shown.entities.some(entity => ['DIMENSION', 'DIM_TEXT'].includes(layer(entity))));
  assert.ok(hidden.entities.every(entity => !['DIMENSION', 'DIM_TEXT'].includes(layer(entity))));
  assert.deepEqual(geometry(hidden), geometry(shown));
  assertOutline(hidden, 160, 100);
  assert.equal(circles(hidden).length, 4);
  assertUnits(hidden);
});

for (const parameters of [example,
  { width: 160.25, height: 100.75, holeDiameter: 12.5, pitchX: 120.125, pitchY: 60.375 },
  { width: 0.016, height: 0.01, holeDiameter: 0.0012, pitchX: 0.012, pitchY: 0.006 },
  { width: 0.000016, height: 0.00001, holeDiameter: 0.0000012, pitchX: 0.000012, pitchY: 0.000006 }]) {
  test(`model entities survive DXF serialization at ${parameters.width} x ${parameters.height} mm`, () => {
    const model = valid(parameters);
    const parsed = parseDXF(DXF.createFromModel(model, { showDimensions: true }));
    assert.equal(parsed.entities.length, model.entities.length);
    const remaining = parsed.entities.slice();
    for (const expected of model.entities) {
      const at = remaining.findIndex(actual => sameModelEntity(actual, expected));
      assert.notEqual(at, -1, `Missing ${expected.layer} ${expected.type}`);
      const actual = remaining.splice(at, 1)[0];
      if (expected.type === 'LINE') {
        const a = point(actual, 10, 20), b = point(actual, 11, 21);
        if (closePoint(a, expected.a)) { pointEqual(a, expected.a); pointEqual(b, expected.b); }
        else { pointEqual(a, expected.b); pointEqual(b, expected.a); }
      } else if (expected.type === 'CIRCLE') {
        pointEqual(point(actual, 10, 20), expected.center);
        approx(coordinate(actual, 40), expected.radius);
      } else if (expected.type === 'SOLID') {
        assert.ok(expected.points.length === 3 || expected.points.length === 4);
        expected.points.forEach((p, i) => pointEqual(point(actual, 10 + i, 20 + i), p));
        if (expected.points.length === 3) pointEqual(point(actual, 13, 23), expected.points[2]);
      } else if (expected.type === 'TEXT') {
        assert.equal(value(actual, 1), expected.text);
        const horizontal = Number(value(actual, 72));
        const alignmentPoint = horizontal === 0 ? point(actual, 10, 20) : point(actual, 11, 21);
        pointEqual(alignmentPoint, expected.at);
        approx(coordinate(actual, 40), expected.height);
        approx(coordinate(actual, 50), expected.rotation);
        const alignments = { left: 0, center: 1, right: 2 };
        if (Object.hasOwn(alignments, expected.align)) assert.equal(horizontal, alignments[expected.align]);
      } else assert.fail(`Unverified model entity type ${expected.type}`);
    }
    assert.equal(remaining.length, 0);
    assertOutline(parsed, parameters.width, parameters.height);
    assert.equal(circles(parsed).length, 4);
    assertUnits(parsed);
  });
}

for (const shape of ['plate', 'cylinder']) {
  test(`the existing ${shape} DXF exporter keeps its original physical outlines`, () => {
    const width = 120, depth = 80, height = 24;
    for (const showDimensions of [true, false]) {
      const parsed = parseDXF(DXF.create({ shape, width, depth, height, showDimensions }));
      assertUnits(parsed);
      const lengths = outlines(parsed).map(entity => {
        const a = point(entity, 10, 20), b = point(entity, 11, 21);
        return Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) * 1e8) / 1e8;
      }).sort((a, b) => a - b);
      const expected = shape === 'plate' ? [width, width, width, width, depth, depth, depth, depth,
        height, height, height, height] : [width, width, width, width, height, height, height, height];
      assert.deepEqual(lengths, expected.sort((a, b) => a - b));
      const round = circles(parsed);
      assert.equal(round.length, shape === 'cylinder' ? 1 : 0);
      if (round.length) approx(coordinate(round[0], 40), width / 2);
      if (!showDimensions) assert.ok(parsed.entities.every(entity => !['DIMENSION', 'DIM_TEXT'].includes(layer(entity))));
    }
  });
}
