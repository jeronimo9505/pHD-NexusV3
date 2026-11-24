import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const context = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/features/map-analyzer/spectroview/workflow.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, context);
const { preparationKey, modelKey } = context.exports;
const spec = { crop: [100, 200], baseline: { mode: 'arpls', coef: 5 }, model: { peak_models: { 0: { Gaussian: { x0: { value: 150 } } } } }, fit_params: { loss: 'linear' } };
const basePrep = preparationKey('a', spec), baseModel = modelKey('a', spec);
const loss = structuredClone(spec); loss.fit_params.loss = 'huber';
assert.equal(preparationKey('a', loss), basePrep);
assert.equal(modelKey('a', loss), baseModel);
const peak = structuredClone(spec); peak.model.peak_models[0].Gaussian.x0.value = 155;
assert.equal(preparationKey('a', peak), basePrep);
assert.notEqual(modelKey('a', peak), baseModel);
for (const next of [{ ...spec, crop: [110, 200] }, { ...spec, baseline: { mode: null } }]) {
    assert.notEqual(preparationKey('a', next), basePrep);
    assert.notEqual(modelKey('a', next), baseModel);
}
assert.notEqual(preparationKey('b', spec), basePrep);
console.log('PASS workflow: dependency invalidation separates preparation, model and optimizer settings');
