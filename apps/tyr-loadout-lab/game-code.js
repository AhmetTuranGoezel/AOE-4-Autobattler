const gameCodePrefix = 'TYR01_';
const gameBuildLimit = 64 * 1024;
const gameCodeLimit = 96 * 1024;

async function decodeGameCode(input) {
  const code = input.trim();
  if (code.length > gameCodeLimit) throw Error('This game code is too large.');
  if (!code.startsWith(gameCodePrefix)) throw Error('Paste a TYR01_ game build code.');
  const payload = code.slice(gameCodePrefix.length);
  if (!/^[\w-]+={0,2}$/.test(payload)) throw Error('This game code has invalid characters.');
  let bytes;
  try {
    bytes = Uint8Array.from(atob(payload.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  } catch {
    throw Error('This game code has invalid Base64.');
  }
  if (bytes.length < 6) throw Error('This game code is incomplete.');
  const size = new DataView(bytes.buffer).getUint32(0, true);
  if (!size || size > gameBuildLimit) throw Error('This game code has an invalid build size.');
  const data = new Uint8Array(size);
  let written = 0;
  try {
    const stream = new Blob([bytes.subarray(4)]).stream().pipeThrough(new DecompressionStream('deflate'));
    for await (const chunk of stream) {
      if (written + chunk.length > size) throw Error();
      data.set(chunk, written);
      written += chunk.length;
    }
  } catch {
    throw Error('This game code could not be decompressed.');
  }
  if (written !== size) throw Error('This game code has an incorrect build size.');

  const view = new DataView(data.buffer);
  let offset = 0;
  const malformed = () => Error('This game code has an invalid build structure.');
  function take(length) {
    if (length > size - offset) throw malformed();
    const start = offset;
    offset += length;
    return start;
  }
  const int = () => view.getInt32(take(4), true);
  function string() {
    const length = int();
    if (!length) return '';
    const wide = length < 0;
    const width = wide ? 2 : 1;
    const start = take(Math.abs(length) * width);
    if (data[offset - 1] !== 0 || (wide && data[offset - 2] !== 0)) throw malformed();
    const content = data.subarray(start, offset - width);
    const value = new TextDecoder(wide ? 'utf-16le' : 'utf-8', {fatal:true,ignoreBOM:true}).decode(content);
    if (value.includes('\0')) throw malformed();
    return value;
  }
  function array(max, readEntry) {
    const count = int();
    if (count < 0 || count > max) throw malformed();
    return Array.from({length:count}, readEntry);
  }
  const vehicle = string();
  const components = array(3, string);
  const ammo = array(2, string);
  const marker = int();
  const name = string();
  const talentVehicle = string();
  const talentName = string();
  const treeVersion = int();
  const talents = array(512, () => [string(), int()]);
  if (offset !== size || !vehicle || vehicle.toLowerCase() !== talentVehicle.toLowerCase()) throw malformed();
  return {vehicle,components,ammo,marker,name,talentVehicle,talentName,treeVersion,talents};
}

async function encodeGameCode(build) {
  const fields = [];
  function int(value) {
    const field = new Uint8Array(4);
    new DataView(field.buffer).setInt32(0, value, true);
    fields.push(field);
  }
  function string(value) {
    if (!value) return int(0);
    if (value.includes('\0')) throw Error('Build names cannot contain null characters.');
    const wide = /[^\x00-\x7f]/.test(value);
    const length = value.length + 1;
    int(wide ? -length : length);
    const bytes = new Uint8Array(length * (wide ? 2 : 1));
    const view = new DataView(bytes.buffer);
    for (let i = 0; i < value.length; i++) {
      if (wide) view.setUint16(i * 2, value.charCodeAt(i), true);
      else bytes[i] = value.charCodeAt(i);
    }
    fields.push(bytes);
  }
  function array(values, writeEntry) {
    int(values.length);
    values.forEach(writeEntry);
  }
  string(build.vehicle);
  array(build.components, string);
  array(build.ammo, string);
  int(build.marker);
  string(build.name);
  string(build.talentVehicle);
  string(build.talentName);
  int(build.treeVersion);
  array(build.talents, ([tag,rank]) => {string(tag);int(rank);});

  const raw = new Blob(fields);
  if (raw.size > gameBuildLimit) throw Error('This build is too large to export.');
  const compressed = new Uint8Array(await new Response(raw.stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const header = new Uint8Array(4);
  new DataView(header.buffer).setUint32(0, raw.size, true);
  const binary = String.fromCharCode(...header) + Array.from(compressed, byte => String.fromCharCode(byte)).join('');
  return gameCodePrefix + btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function importGameBuild(native, catalog, code) {
  function find(records, tag, type) {
    const record = records.find(item => item.gameTag?.toLowerCase() === tag.toLowerCase());
    if (!record) throw Error('Unknown '+type+' in this catalog: '+tag);
    return record;
  }
  const tank = find(catalog.tanks, native.vehicle, 'tank');
  const empty = tag => !tag || tag.toLowerCase() === 'none';
  const ids = native.components.map(tag => empty(tag) ? '' : find(catalog.components, tag, 'component').id);
  const equipped = ids.filter(Boolean);
  if (equipped.length !== new Set(equipped).size) throw Error('The game code equips the same component twice.');
  while (ids.length < 3) ids.push('');
  const ammo = ['standard', ...native.ammo.map((tag,index) => {
    if (empty(tag)) return 'standard';
    const shell = find(catalog.ammo, tag, 'shell');
    if (index === 0 && shell.id !== 'standard' && !shell.secondary) throw Error(shell.name+' cannot use the secondary slot in this catalog.');
    return shell.id;
  })];
  while (ammo.length < 3) ammo.push('standard');
  const ranks = {};
  for (const [tag,rank] of native.talents) {
    const node = find(tank.tree, tag, 'talent');
    if (Object.hasOwn(ranks,node.id) || rank < 0 || rank > node.ranks.length) throw Error('Invalid rank or repeated talent: '+node.name);
    ranks[node.id] = rank;
  }
  const issues = rankIssues(tank,ranks);
  if (issues.length) throw Error('This allocation conflicts with the catalog. '+issues[0]+'.');
  return {tank:tank.id,name:native.name||native.talentName||tank.name+' build',kit:{ids,ammo,slot:0,gameCode:code},ranks};
}

async function exportGameBuild(build, catalog) {
  const tank = catalog.tanks.find(item => item.id === build.tank);
  if (!tank?.gameTag || !Number.isInteger(tank.treeVersion)) throw Error('This tank has no game build mapping.');
  function tag(records, id, type) {
    const key = records.find(item => item.id === id)?.gameTag;
    if (!key) throw Error('No game mapping for '+type+' '+id+'.');
    return key;
  }
  const components = build.kit.ids.map(id => id ? tag(catalog.components,id,'component') : '');
  const ammo = build.kit.ammo.slice(1).map(id => tag(catalog.ammo,id,'shell'));
  const talents = Object.entries(build.ranks).filter(([,rank]) => rank !== 0)
    .map(([id,rank]) => [tag(tank.tree,id,'talent'),rank]);
  if (talents.some(([,rank]) => !Number.isInteger(rank))) throw Error('Talent ranks must be whole numbers.');
  const code = build.kit.gameCode;
  let source;
  if (typeof code === 'string') {
    try {source = await decodeGameCode(code);} catch {throw Error('The original game code stored with this build is invalid.');}
    if (source.vehicle.toLowerCase() !== tank.gameTag.toLowerCase()) throw Error('The original game code belongs to a different tank.');
  }
  const name = build.name || source?.name || source?.talentName || tank.name+' build';
  const native = {
    vehicle:tank.gameTag,components,ammo,
    marker:source?.marker ?? 0,
    name,talentVehicle:source?.talentVehicle ?? tank.gameTag,
    talentName:source && source.talentName !== source.name ? source.talentName : name,
    treeVersion:tank.treeVersion,talents
  };
  importGameBuild(native,catalog);
  if (source) {
    let original;
    try {original = importGameBuild(source,catalog);} catch {/* A prior catalog may have used different parts or ranks. */}
    if (original) {
      const sameSlots = original.kit.ids.every((id,i) => id === build.kit.ids[i]) &&
        original.kit.ammo.every((id,i) => id === build.kit.ammo[i]);
      const sameRanks = [...new Set([...Object.keys(original.ranks),...Object.keys(build.ranks)])]
        .every(id => (original.ranks[id]||0) === (build.ranks[id]||0));
      if (original.name === name && sameSlots && sameRanks) return code;
    }
  }
  return encodeGameCode(native);
}

let gameImportPreview;
function showGameImport() {
  gameImportPreview = null;
  show('game-import','Import game build',
    '<label class="game-code-field">TYR01 game code<textarea id="game-import-code" rows="4" maxlength="'+gameCodeLimit+'" spellcheck="false" autofocus></textarea></label>'+
    '<div class="buttons">'+control('gamePaste','Paste from clipboard')+control('gamePreview','Preview build')+'</div>'+
    '<p id="game-code-status" role="status"></p><div id="game-import-preview"></div>');
}
async function pasteGameCode() {
  const field = el('game-import-code');
  const before = field.value;
  try {
    const text = await navigator.clipboard.readText();
    if (!field.isConnected || !el('modal').open || field.value !== before) return;
    const codes = text.match(/TYR01_[a-z\d_-]{12,}={0,2}/gi);
    field.value = codes?.length === 1 ? codes[0] : text.trim().slice(0,gameCodeLimit+1);
    await previewGameImport();
  } catch {
    if (!field.isConnected || !el('modal').open) return;
    el('game-code-status').textContent = 'Paste the code into the field using your browser’s Paste command.';
    field.focus();
  }
}
async function previewGameImport() {
  const field = el('game-import-code'), code = field.value.trim();
  const status = el('game-code-status'), preview = el('game-import-preview');
  const current = () => field.isConnected && el('modal').open && field.value.trim() === code;
  gameImportPreview = null;
  preview.replaceChildren();
  status.textContent = '';
  try {
    const native = await decodeGameCode(code);
    if (!current()) return;
    const build = importGameBuild(native,D,code), tank = T(build.tank);
    gameImportPreview = {build,code};
    const selected = tank.tree.filter(node => build.ranks[node.id]);
    const keystones = selected.filter(node => node.keystone).map(node => node.name);
    const normalPoints = selected.reduce((sum,node) => sum + (node.keystone ? 0 : build.ranks[node.id]),0);
    const parts = build.kit.ids.filter(Boolean).map(id => C(id).name).join(', ');
    const shells = build.kit.ammo.slice(1).map(id => A(id).name);
    const hasDraft = Object.values(tree(tank)).some(Boolean) || state.kits[tank.id]?.ids.some(Boolean) ||
      state.kits[tank.id]?.ammo.some(id => id !== 'standard');
    status.textContent = native.treeVersion === tank.treeVersion ? '' : 'This code uses an older or newer talent tree. The preview uses the lab’s catalog.';
    preview.innerHTML = '<div class="game-build-preview"><h3>'+esc(build.name)+'</h3><p>'+esc(tank.name)+' · '+normalPoints+' talent points'+
      (keystones.length?' · Keystone '+esc(keystones.join(', ')):'')+'</p>'+
      '<dl><dt>Components</dt><dd>'+esc(parts || 'Empty slots')+'</dd><dt>Secondary shell</dt><dd>'+esc(shells[0])+
      '</dd><dt>Tertiary shell</dt><dd>'+esc(shells[1])+'</dd></dl>'+
      (hasDraft?'<p>Save &amp; load replaces your current '+esc(tank.name)+' draft.</p>':'')+'</div>'+
      '<div class="buttons">'+control('gameSave','Save build')+control('gameLoad','Save &amp; load')+'</div>';
  } catch (error) {
    if (current()) status.textContent = error.message;
  }
}
function saveGameImport(load) {
  const preview = gameImportPreview;
  if (!preview || preview.code !== el('game-import-code').value.trim()) return;
  const build = {...preview.build,id:uid(),scene:clone(state.scene)};
  state.savedBuilds.push(build);
  U.savedChoice = build.id;
  close();
  if (load) {
    U.selected = true;
    U.workspace = 'tree';
    showingPicker = false;
    keepOpen.clear();
    componentOrder = null;
    loadSavedBuild(build);
  }
  render();
  toast('Imported '+build.name+'.');
}
async function showGameExport(build) {
  show('game-export','Export game build','<p id="game-code-status" role="status">Creating your game code…</p><div id="game-export-result"></div>');
  const result = el('game-export-result'), status = el('game-code-status');
  try {
    const code = await exportGameBuild(build,original);
    if (!result.isConnected || !el('modal').open) return;
    status.textContent = 'Copy this code to Tyr’s build importer.';
    result.innerHTML = '<label class="game-code-field">TYR01 game code<textarea id="game-export-code" rows="4" readonly></textarea></label>'+
      '<div class="buttons">'+control('gameCopy','Copy code')+'</div>';
    el('game-export-code').value = code;
    result.querySelector('button').focus();
  } catch (error) {
    if (result.isConnected && el('modal').open) status.textContent = error.message;
  }
}
async function copyGameCode() {
  const field = el('game-export-code'), status = el('game-code-status');
  try {
    await navigator.clipboard.writeText(field.value);
    status.textContent = 'Game code copied.';
  } catch {
    if (!field.isConnected || !el('modal').open) return;
    field.focus();
    field.select();
    status.textContent = 'Code selected. Use your browser’s Copy command.';
  }
}
