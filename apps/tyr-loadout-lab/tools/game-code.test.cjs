const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {inflateSync, deflateSync} = require('node:zlib');

const app = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(app,file), 'utf8');
const catalog = JSON.parse(read('data/catalog.json'));
const sample = read('tools/fixtures/tricera.tyr').trim();
const sampleBytes = Buffer.from(sample.slice(6), 'base64url');
function pack(raw, size = raw.length) {
  const header = Buffer.alloc(4);
  header.writeUInt32LE(size);
  return 'TYR01_' + Buffer.concat([header,deflateSync(raw)]).toString('base64url');
}
const context = {assert, Blob, CompressionStream, DecompressionStream, Response, atob, btoa, TextDecoder, catalog, sample,
  raw:inflateSync(sampleBytes.subarray(4)), pack};
const test = `
(async () => {
  const native = await decodeGameCode(sample);
  const imported = importGameBuild(native,catalog,sample);
  assert.equal(imported.tank,'sentinel');
  assert.equal(imported.name,'Slow Mana+ Spot-');
  assert.equal(native.treeVersion,19181);
  assert.equal(native.talentName,imported.name);
  assert.equal(native.marker,0);
  assert.equal(native.talents.length,11);
  assert.equal(imported.ranks['sentinel-talent027'],1);
  assert.equal(Object.values(imported.ranks).reduce((a,b)=>a+b),31);
  assert.equal(imported.kit.ids.join(','),'overflowshunt,signatureobscurer,energyexpander');
  assert.equal(imported.kit.ammo.join(','),'standard,unstable,momentum');
  assert.equal(await exportGameBuild(imported,catalog),sample);
  const saved = await decodeGameCode(await exportGameBuild({...imported,name:'装備 🦉'},catalog));
  assert.equal(saved.name,'装備 🦉');
  assert.equal(saved.talentName,saved.name);
  assert.equal(saved.marker,0);
  assert.equal(saved.treeVersion,native.treeVersion);

  const source = await encodeGameCode({...native,marker:2,talentName:'Loadout 3',treeVersion:19180});
  const alternate = importGameBuild(await decodeGameCode(source),catalog,source);
  assert.equal(await exportGameBuild(alternate,catalog),source);
  const changed = await decodeGameCode(await exportGameBuild({...alternate,name:'New'},catalog));
  assert.equal(changed.marker,2);
  assert.equal(changed.talentName,'Loadout 3');
  assert.equal(changed.treeVersion,19181);

  for (const tank of catalog.tanks) {
    const kit = {ids:['','coreinjector',''],ammo:['standard','standard','abilityresource'],slot:2};
    const ranks = exampleRanks(tank);
    const code = await exportGameBuild({tank:tank.id,name:tank.name,kit,ranks},catalog);
    const decoded = await decodeGameCode(code);
    const restored = importGameBuild(decoded,catalog,code);
    assert.equal(decoded.vehicle,tank.gameTag);
    assert.equal(decoded.treeVersion,tank.treeVersion);
    assert.equal(restored.tank,tank.id);
    assert.deepEqual(restored.kit.ids,kit.ids);
    assert.deepEqual(restored.kit.ammo,kit.ammo);
    assert.deepEqual(restored.ranks,ranks);
  }
  await assert.rejects(decodeGameCode('TYR99_foo'),/TYR01/);
  await assert.rejects(decodeGameCode('TYR01_**'),/invalid characters/);
  await assert.rejects(decodeGameCode(sample.slice(0,-8)),/decompressed/);
  await assert.rejects(decodeGameCode(pack(raw,8)),/decompressed/);
  await assert.rejects(decodeGameCode(pack(raw,raw.length+1)),/incorrect build size/);
  await assert.rejects(decodeGameCode(pack(raw,1024*1024)),/invalid build size/);
  await assert.rejects(decodeGameCode(pack(raw.subarray(0,-1))),/invalid build structure/);
  const trailing = new Uint8Array(raw.length+1);
  trailing.set(raw);
  await assert.rejects(decodeGameCode(pack(trailing)),/invalid build structure/);
  assert.throws(() => importGameBuild({...native,components:['Gameplay.Components.Unknown']},catalog),/Unknown component/);
  assert.throws(() => importGameBuild({...native,talents:[native.talents[0],native.talents[0]]},catalog),/repeated talent/);
})()`;
vm.runInNewContext(read('engine.js')+'\n'+read('game-code.js')+'\n'+test,context)
  .then(() => console.log('Passed TYR01 sample, native metadata, all-tank round trips and malformed code checks.'))
  .catch(error => {console.error(error);process.exitCode=1;});
