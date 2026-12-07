'use strict';

const fs = require('node:fs');
const path = require('node:path');
const BoltPlate = require('../dist/bolt-plate.js');
const DXF = require('../dist/dxf-export.js');

const inputPath = path.join(__dirname, '../examples/bolt-plate-160x100.json');
const outputPath = path.join(__dirname, '../examples/bolt-plate-160x100.dxf');
const result = BoltPlate.create(JSON.parse(fs.readFileSync(inputPath, 'utf8')));
if (!result.ok) throw new Error(result.errors.map(error => error.message).join('\n'));
fs.writeFileSync(outputPath, DXF.createFromModel(result.model, { showDimensions: true }), 'ascii');
console.log('Generated examples/bolt-plate-160x100.dxf (mm).');
