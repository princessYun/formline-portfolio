(function (root) {
  'use strict';

  function create(options) {
    const shape = options.shape;
    const width = Number(options.width);
    const sphere = shape === 'sphere';
    const depth = shape === 'cylinder' || sphere ? width : Number(options.depth);
    const height = sphere ? width : Number(options.height);
    if (!['plate', 'cylinder', 'sphere'].includes(shape) ||
        ![width, depth, height].every(value => Number.isFinite(value) && value >= 0.001 && value <= 100000)) {
      throw new RangeError('Dimensions must be between 0.001 and 100000 mm.');
    }

    const dimensioned = options.showDimensions !== false;
    const textHeight = Math.max(width, depth, height) * 0.022;
    const arrow = textHeight * 0.8;
    const extensionGap = textHeight * 0.3;
    const overshoot = textHeight * 0.6;
    const offset = textHeight * 4;
    const spacing = textHeight * 4;
    const label = value => String(value);
    const diameter = value => (sphere ? 'S%%c' : '%%c') + label(value);
    const textWidth = text => text.replace(/%%c/gi, 'D').length * textHeight * 0.68;

    function view(name, w, h, circular) {
      const entities = [];
      const bounds = { minX: 0, minY: 0, maxX: w, maxY: h };
      function point(x, y) {
        bounds.minX = Math.min(bounds.minX, x);
        bounds.minY = Math.min(bounds.minY, y);
        bounds.maxX = Math.max(bounds.maxX, x);
        bounds.maxY = Math.max(bounds.maxY, y);
      }
      function line(layer, x1, y1, x2, y2) {
        entities.push({ type: 'LINE', layer, points: [[x1, y1], [x2, y2]] });
        point(x1, y1); point(x2, y2);
      }
      function solid(points) {
        entities.push({ type: 'SOLID', layer: 'DIMENSION', points });
        points.forEach(([x, y]) => point(x, y));
      }
      function text(layer, x, y, content, rotation) {
        const tw = textWidth(content);
        const radians = rotation * Math.PI / 180;
        for (const [cx, cy] of [[-tw / 2, 0], [tw / 2, 0], [-tw / 2, textHeight], [tw / 2, textHeight]]) {
          point(x + cx * Math.cos(radians) - cy * Math.sin(radians),
            y + cx * Math.sin(radians) + cy * Math.cos(radians));
        }
        entities.push({ type: 'TEXT', layer, x, y, content, rotation });
      }
      function arrowhead(x, y, dx, dy) {
        // The tip touches the extension line; the body extends in (dx,dy).
        const baseX = x + dx * arrow, baseY = y + dy * arrow;
        const half = arrow * 0.19;
        solid([[x, y], [baseX - dy * half, baseY + dx * half],
          [baseX + dy * half, baseY - dx * half]]);
      }
      function horizontal(x1, x2, edgeY, side, content, dimensionY) {
        const y = dimensionY === undefined ? edgeY + side * offset : dimensionY;
        const fits = x2 - x1 >= textWidth(content) + arrow * 2 + textHeight;
        line('DIMENSION', x1, edgeY + side * extensionGap, x1, y + side * overshoot);
        line('DIMENSION', x2, edgeY + side * extensionGap, x2, y + side * overshoot);
        line('DIMENSION', fits ? x1 : x1 - arrow * 2, y, fits ? x2 : x2 + arrow * 2, y);
        arrowhead(x1, y, fits ? 1 : -1, 0);
        arrowhead(x2, y, fits ? -1 : 1, 0);
        const x = fits ? (x1 + x2) / 2 : x2 + arrow * 2 + textHeight * 0.5 + textWidth(content) / 2;
        text('DIM_TEXT', x, y + textHeight * 0.4, content, 0);
      }
      function vertical(y1, y2, edgeX, side, content) {
        const x = edgeX + side * offset;
        const fits = y2 - y1 >= textWidth(content) + arrow * 2 + textHeight;
        line('DIMENSION', edgeX + side * extensionGap, y1, x + side * overshoot, y1);
        line('DIMENSION', edgeX + side * extensionGap, y2, x + side * overshoot, y2);
        line('DIMENSION', x, fits ? y1 : y1 - arrow * 2, x, fits ? y2 : y2 + arrow * 2);
        arrowhead(x, y1, 0, fits ? 1 : -1);
        arrowhead(x, y2, 0, fits ? -1 : 1);
        const y = fits ? (y1 + y2) / 2 : y2 + arrow * 2 + textHeight * 0.5 + textWidth(content) / 2;
        text('DIM_TEXT', x - textHeight * 0.4, y, content, 90);
      }

      if (circular) {
        entities.push({ type: 'CIRCLE', layer: 'OUTLINE', x: w / 2, y: h / 2, radius: w / 2 });
      } else {
        line('OUTLINE', 0, 0, w, 0); line('OUTLINE', w, 0, w, h);
        line('OUTLINE', w, h, 0, h); line('OUTLINE', 0, h, 0, 0);
      }
      if (shape === 'cylinder' || sphere) {
        const reach = textHeight;
        line('CENTER', w / 2, -reach, w / 2, h + reach);
        if (circular) line('CENTER', -reach, h / 2, w + reach, h / 2);
      }
      if (dimensioned) {
        if (circular) {
          // Start at the circle's left/right tangent points and clear the top arc.
          horizontal(0, w, h / 2, 1, diameter(width), h + offset);
        } else {
          horizontal(0, w, 0, -1, shape === 'cylinder' ? diameter(width) : label(w));
          vertical(0, h, name === 'RIGHT' ? w : 0, name === 'RIGHT' ? 1 : -1, label(h));
        }
      }
      text('VIEW_LABEL', w / 2, bounds.minY - textHeight * 2, name, 0);
      return { entities, bounds, x: 0, y: 0 };
    }

    const front = view('FRONT', width, height, sphere);
    const top = view('TOP', width, depth, shape === 'cylinder' || sphere);
    const right = view('RIGHT', depth, height, sphere);
    // Lay out using full annotation bounds so extreme aspect ratios stay separate.
    top.y = front.bounds.maxY + spacing - top.bounds.minY;
    right.x = Math.max(front.bounds.maxX, top.bounds.maxX) + spacing - right.bounds.minX;
    const views = [front, top, right];
    const allBounds = {
      minX: Math.min(...views.map(v => v.bounds.minX + v.x)),
      minY: Math.min(...views.map(v => v.bounds.minY + v.y)),
      maxX: Math.max(...views.map(v => v.bounds.maxX + v.x)),
      maxY: Math.max(...views.map(v => v.bounds.maxY + v.y))
    };

    const rows = [];
    function add(...values) { rows.push(...values); }
    function number(value) {
      if (!Number.isFinite(value)) throw new RangeError('Non-finite DXF coordinate.');
      return Number(value.toFixed(12)).toString();
    }
    add(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009',
      9, '$INSUNITS', 70, 4, 9, '$MEASUREMENT', 70, 1,
      9, '$EXTMIN', 10, number(allBounds.minX), 20, number(allBounds.minY), 30, 0,
      9, '$EXTMAX', 10, number(allBounds.maxX), 20, number(allBounds.maxY), 30, 0,
      0, 'ENDSEC', 0, 'SECTION', 2, 'TABLES');
    add(0, 'TABLE', 2, 'LTYPE', 70, 2,
      0, 'LTYPE', 2, 'CONTINUOUS', 70, 0, 3, 'Solid line', 72, 65, 73, 0, 40, 0,
      0, 'LTYPE', 2, 'CENTER', 70, 0, 3, 'Center line', 72, 65, 73, 4,
      40, number(textHeight * 5), 49, number(textHeight * 3),
      49, number(-textHeight * 0.75), 49, number(textHeight * 0.5), 49, number(-textHeight * 0.75),
      0, 'ENDTAB');
    const layers = ['OUTLINE', 'CENTER', 'DIMENSION', 'DIM_TEXT', 'VIEW_LABEL'];
    add(0, 'TABLE', 2, 'LAYER', 70, layers.length);
    layers.forEach(name => add(0, 'LAYER', 2, name, 70, 0, 62, 7, 6, name === 'CENTER' ? 'CENTER' : 'CONTINUOUS'));
    add(0, 'ENDTAB', 0, 'TABLE', 2, 'STYLE', 70, 1,
      0, 'STYLE', 2, 'STANDARD', 70, 0, 40, 0, 41, 1, 50, 0, 71, 0, 42, number(textHeight),
      3, 'txt', 4, '', 0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
    views.forEach(v => v.entities.forEach(entity => {
      add(0, entity.type, 8, entity.layer);
      if (entity.type === 'LINE') {
        entity.points.forEach(([x, y], index) => add(10 + index, number(x + v.x), 20 + index, number(y + v.y), 30 + index, 0));
      } else if (entity.type === 'SOLID') {
        // R12 SOLID uses four vertices; repeat the final vertex for a triangle.
        const points = [...entity.points, entity.points[2]];
        points.forEach(([x, y], index) => add(10 + index, number(x + v.x), 20 + index, number(y + v.y), 30 + index, 0));
      } else if (entity.type === 'CIRCLE') {
        add(10, number(entity.x + v.x), 20, number(entity.y + v.y), 30, 0, 40, number(entity.radius));
      } else {
        add(10, number(entity.x + v.x), 20, number(entity.y + v.y), 30, 0,
          40, number(textHeight), 1, entity.content, 50, entity.rotation, 7, 'STANDARD', 72, 1,
          11, number(entity.x + v.x), 21, number(entity.y + v.y), 31, 0);
      }
    }));
    add(0, 'ENDSEC', 0, 'EOF');
    return rows.join('\r\n') + '\r\n';
  }

  // Serialize the validated shared 2D model used by the preview. No hole
  // coordinates or measured values are recalculated in this output path.
  function createFromModel(model, options = {}) {
    if (!model || !['boltPlate', 'partOutline'].includes(model.kind) || model.units !== 'mm' || !Array.isArray(model.entities)) {
      throw new TypeError('A validated millimetre outline model is required.');
    }
    const rows = [], add = (...items) => rows.push(...items);
    const numeric = value => {
      if (!Number.isFinite(value)) throw new RangeError('Non-finite model coordinate.');
      return Object.is(value, -0) ? '0' : String(value);
    };
    const point = (base, p) => add(base, numeric(p[0]), base + 10, numeric(p[1]), base + 20, 0);
    const b = model.bounds, unitScale = Math.max(model.parameters.width, model.parameters.height);
    // INSUNITS is a R2000+ header variable. Supply the matching ownership and
    // subclass structure instead of labelling an R12 entity stream as R2000.
    let nextHandle = 0x10;
    const handle = () => (nextHandle++).toString(16).toUpperCase();
    const ids = Object.fromEntries(['root', 'groups', 'layouts', 'plotStyles', 'normalPlotStyle',
      'modelRecord', 'paperRecord', 'modelLayout', 'paperLayout', 'standardStyle'].map(name => [name, handle()]));
    const startTable = (name, count) => {
      const owner = handle();
      add(0, 'TABLE', 2, name, 5, owner, 330, '0', 100, 'AcDbSymbolTable', 70, count);
      if (name === 'DIMSTYLE') add(100, 'AcDbDimStyleTable', 71, count);
      return owner;
    };
    const tableRecord = (type, owner, subclass, id = handle()) => {
      add(0, type, type === 'DIMSTYLE' ? 105 : 5, id, 330, owner,
        100, 'AcDbSymbolTableRecord', 100, subclass);
    };
    const entity = (type, owner, layer, subclass) => add(0, type, 5, handle(), 330, owner,
      100, 'AcDbEntity', 8, layer, 100, subclass);
    add(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1015',
      9, '$DWGCODEPAGE', 3, 'ANSI_1252',
      9, '$INSUNITS', 70, 4, 9, '$MEASUREMENT', 70, 1, 9, '$LUNITS', 70, 2,
      9, '$INSBASE', 10, 0, 20, 0, 30, 0, 9, '$PSTYLEMODE', 290, 1,
      9, '$EXTMIN', 10, numeric(b.minX), 20, numeric(b.minY), 30, 0,
      9, '$EXTMAX', 10, numeric(b.maxX), 20, numeric(b.maxY), 30, 0, 9, '$HANDSEED', 5);
    const handseedIndex = rows.length;
    add('0', 0, 'ENDSEC', 0, 'SECTION', 2, 'CLASSES', 0, 'ENDSEC', 0, 'SECTION', 2, 'TABLES');

    let owner = startTable('VPORT', 1);
    tableRecord('VPORT', owner, 'AcDbViewportTableRecord');
    add(2, '*Active', 70, 0, 10, 0, 20, 0, 11, 1, 21, 1,
      12, numeric(b.minX / 2 + b.maxX / 2), 22, numeric(b.minY / 2 + b.maxY / 2),
      16, 0, 26, 0, 36, 1, 17, 0, 27, 0, 37, 0,
      40, numeric(Math.min(Number.MAX_VALUE, (b.maxY - b.minY) * 1.2)), 41, 1.6, 42, 50,
      43, 0, 44, 0, 50, 0, 51, 0, 71, 0, 72, 1000,
      73, 1, 74, 3, 75, 0, 76, 0, 77, 0, 78, 0, 0, 'ENDTAB');
    owner = startTable('LTYPE', 4);
    for (const name of ['ByBlock', 'ByLayer', 'CONTINUOUS', 'CENTER']) {
      tableRecord('LTYPE', owner, 'AcDbLinetypeTableRecord');
      add(2, name, 70, 0, 3, name === 'CENTER' ? 'Center line' : 'Solid line',
        72, 65, 73, name === 'CENTER' ? 4 : 0, 40, name === 'CENTER' ? numeric(unitScale * 0.1) : 0);
      if (name === 'CENTER') {
        for (const part of [0.06, -0.015, 0.01, -0.015]) add(49, numeric(unitScale * part), 74, 0);
      }
    }
    add(0, 'ENDTAB');
    const layers = ['OUTLINE', 'HOLES', 'CENTER', 'DIMENSION', 'DIM_TEXT'];
    owner = startTable('LAYER', layers.length + 1);
    for (const layer of ['0', ...layers]) {
      tableRecord('LAYER', owner, 'AcDbLayerTableRecord');
      add(2, layer, 70, 0, 62, 7, 6, layer === 'CENTER' ? 'CENTER' : 'CONTINUOUS',
        370, -3, 390, ids.normalPlotStyle);
    }
    add(0, 'ENDTAB');
    owner = startTable('STYLE', 1);
    tableRecord('STYLE', owner, 'AcDbTextStyleTableRecord', ids.standardStyle);
    add(2, 'STANDARD', 70, 0, 40, 0, 41, 1, 50, 0, 71, 0, 42, numeric(unitScale * 0.022),
      3, 'txt', 4, '', 0, 'ENDTAB');
    for (const name of ['VIEW', 'UCS']) { startTable(name, 0); add(0, 'ENDTAB'); }
    owner = startTable('APPID', 1);
    tableRecord('APPID', owner, 'AcDbRegAppTableRecord');
    add(2, 'ACAD', 70, 0, 0, 'ENDTAB');
    owner = startTable('DIMSTYLE', 1);
    tableRecord('DIMSTYLE', owner, 'AcDbDimStyleTableRecord');
    add(2, 'STANDARD', 70, 0, 40, 1, 41, numeric(unitScale * 0.0176),
      140, numeric(unitScale * 0.022), 340, ids.standardStyle, 0, 'ENDTAB');
    owner = startTable('BLOCK_RECORD', 2);
    for (const [name, record, layout] of [['*Model_Space', ids.modelRecord, ids.modelLayout],
      ['*Paper_Space', ids.paperRecord, ids.paperLayout]]) {
      tableRecord('BLOCK_RECORD', owner, 'AcDbBlockTableRecord', record);
      add(2, name, 340, layout);
    }
    add(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'BLOCKS');
    for (const [name, record] of [['*Model_Space', ids.modelRecord], ['*Paper_Space', ids.paperRecord]]) {
      entity('BLOCK', record, '0', 'AcDbBlockBegin');
      add(2, name, 70, 0, 10, 0, 20, 0, 30, 0, 3, name, 1, '');
      entity('ENDBLK', record, '0', 'AcDbBlockEnd');
    }
    add(0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
    for (const e of model.entities) {
      if (options.showDimensions === false && ['DIMENSION', 'DIM_TEXT'].includes(e.layer)) continue;
      if (!layers.includes(e.layer) || !['LINE', 'CIRCLE', 'SOLID', 'TEXT', 'LWPOLYLINE'].includes(e.type)) throw new TypeError('Unsupported model entity.');
      const subclass = { LWPOLYLINE: 'AcDbPolyline', LINE: 'AcDbLine', CIRCLE: 'AcDbCircle', SOLID: 'AcDbTrace', TEXT: 'AcDbText' }[e.type];
      entity(e.type, ids.modelRecord, e.layer, subclass);
      if (e.type === 'LWPOLYLINE') {
        add(90, e.points.length, 70, 1);
        for (const [x, y] of e.points) add(10, numeric(x), 20, numeric(y));
      }
      if (e.type === 'LINE') { point(10, e.a); point(11, e.b); }
      if (e.type === 'CIRCLE') { point(10, e.center); add(40, numeric(e.radius)); }
      if (e.type === 'SOLID') {
        [...e.points, e.points[2]].forEach((p, i) => point(10 + i, p));
      }
      if (e.type === 'TEXT') {
        point(10, e.at); add(40, numeric(e.height), 1, e.text, 50, e.rotation, 7, 'STANDARD', 72, e.align === 'left' ? 0 : 1);
        point(11, e.at);
        add(100, 'AcDbText', 73, 0);
      }
    }
    add(0, 'ENDSEC', 0, 'SECTION', 2, 'OBJECTS');
    const dictionary = (id, parent, entries, type = 'DICTIONARY') => {
      add(0, type, 5, id, 330, parent, 100, 'AcDbDictionary', 280, 0, 281, 1);
      for (const [name, entry] of entries) add(3, name, 350, entry);
    };
    dictionary(ids.root, '0', [['ACAD_GROUP', ids.groups], ['ACAD_LAYOUT', ids.layouts],
      ['ACAD_PLOTSTYLENAME', ids.plotStyles]]);
    dictionary(ids.groups, ids.root, []);
    dictionary(ids.layouts, ids.root, [['Model', ids.modelLayout], ['Layout1', ids.paperLayout]]);
    dictionary(ids.plotStyles, ids.root, [['Normal', ids.normalPlotStyle]], 'ACDBDICTIONARYWDFLT');
    add(100, 'AcDbDictionaryWithDefault', 340, ids.normalPlotStyle,
      0, 'ACDBPLACEHOLDER', 5, ids.normalPlotStyle, 330, ids.plotStyles);
    for (const [name, id, record, order] of [['Model', ids.modelLayout, ids.modelRecord, 0],
      ['Layout1', ids.paperLayout, ids.paperRecord, 1]]) {
      add(0, 'LAYOUT', 5, id, 330, ids.layouts, 100, 'AcDbPlotSettings', 1, '', 4, 'A4', 6, '',
        40, 0, 41, 0, 42, 0, 43, 0, 44, 297, 45, 210,
        46, 0, 47, 0, 48, 0, 49, 0, 140, 0, 141, 0, 142, 1, 143, 1,
        70, name === 'Model' ? 1024 : 0, 72, 1, 73, 0, 74, 5, 7, '', 75, 16,
        76, 0, 77, 2, 78, 300, 147, 1, 148, 0, 149, 0,
        100, 'AcDbLayout', 1, name, 70, 1, 71, order,
        10, 0, 20, 0, 11, 297, 21, 210, 12, 0, 22, 0, 32, 0,
        14, numeric(b.minX), 24, numeric(b.minY), 34, 0,
        15, numeric(b.maxX), 25, numeric(b.maxY), 35, 0,
        146, 0, 13, 0, 23, 0, 33, 0, 16, 1, 26, 0, 36, 0,
        17, 0, 27, 1, 37, 0, 76, 1, 330, record);
    }
    add(0, 'ENDSEC', 0, 'EOF');
    rows[handseedIndex] = nextHandle.toString(16).toUpperCase();
    return rows.join('\r\n') + '\r\n';
  }

  const api = Object.freeze({ create, createFromModel });
  root.FormlineDXF = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window === 'undefined' ? globalThis : window);
