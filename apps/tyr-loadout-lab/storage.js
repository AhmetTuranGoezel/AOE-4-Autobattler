// Persist edits by stable record ID and field so untouched official values can update.
const collections = ['tanks','components','ammo'];
const safePath = key => typeof key === 'string' && key.length > 0 && !['__proto__','constructor','prototype'].includes(key);
const copyData = value => JSON.parse(JSON.stringify(value));

function catalogEdits(official, edited) {
  const edits = [];
  function compare(before, after, path) {
    if (before === after) return;
    if (after && typeof after === 'object' && before && typeof before === 'object') {
      if (Array.isArray(after) && Array.isArray(before)) {
        if (path.length === 1 || path.at(-1) === 'tree') {
          const previous = new Map(before.map(item => [item.id,item]));
          for (const item of after) compare(previous.get(item.id),item,[...path,item.id]);
          return;
        }
        if (JSON.stringify(before) === JSON.stringify(after)) return;
      } else if (!Array.isArray(before) && !Array.isArray(after)) {
        for (const key of Object.keys(after)) compare(before[key],after[key],[...path,key]);
        return;
      }
    }
    edits.push({path,value:after,custom:before === undefined && path.length === 2});
  }
  for (const key of collections) compare(official[key],edited[key],[key]);
  return edits;
}

function applyCatalogEdits(db, edits) {
  const unresolved = [];
  for (const edit of edits) {
    const path = edit.path;
    if (!Array.isArray(path) || path.length < 2 || !collections.includes(path[0]) || !path.every(safePath)) throw Error('Invalid override path.');
    let parent = db;
    for (const key of path.slice(0,-1)) {
      parent = Array.isArray(parent) ? parent.find(x=>x.id===key) : parent?.[key];
      if (!parent) break;
    }
    const key = path.at(-1);
    if (!parent) { unresolved.push(edit); continue; }
    if (Array.isArray(parent)) {
      const index = parent.findIndex(x=>x.id===key);
      if (edit.value?.id !== key) throw Error('Invalid custom record.');
      if (index >= 0) parent[index] = copyData(edit.value);
      else if (edit.custom || key.startsWith('custom-')) parent.push(copyData(edit.value));
      else unresolved.push(edit);
    } else parent[key] = copyData(edit.value);
  }
  return unresolved;
}

function packPlanner(s,official) {
  const {db,version,unresolved=[],...profile} = s;
  return {...profile,version:4,sourceCL:official.cl,overrides:[...catalogEdits(official,db),...unresolved]};
}

function repairAllocation(tank, wanted) {
  const ranks = {};
  const nodes = [...tank.tree].sort((a,b)=>a.tier-b.tier || a.row-b.row);
  // Same-tier prerequisites can appear after their dependent in display order.
  let added;
  do {
    added = false;
    for (const node of nodes) {
      const target = Math.min(node.ranks.length,Math.max(0,Math.floor(wanted[node.id] || 0)));
      while ((ranks[node.id] || 0) < target) {
        const candidate = {...ranks,[node.id]:(ranks[node.id] || 0)+1};
        if (rankIssues(tank,candidate).length) break;
        ranks[node.id] = candidate[node.id];
        added = true;
      }
    }
  } while (added);
  return ranks;
}

function hydratePlanner(input, official, legacy) {
  const data = copyData(input);
  const prior = data.version === 3;
  if (!prior && data.version !== 4) throw Error('Unsupported build file version.');
  if (prior && data.db?.cl !== legacy.cl) throw Error('Unknown legacy catalog version.');
  const edits = prior ? catalogEdits(legacy,data.db) : data.overrides;
  delete data.overrides;
  data.db = copyData(official);
  data.unresolved = applyCatalogEdits(data.db,edits);
  data.version = 3; // The advanced editor works on an in-memory v3-shaped view.
  data.notices ??= [];
  function note(message) { if (!data.notices.includes(message)) data.notices.push(message); }
  if (data.unresolved.length) note('Some custom edits refer to retired records. Their values are retained in your backup.');
  const tanks = new Map(data.db.tanks.map(t=>[t.id,t]));
  const components = new Set(data.db.components.map(c=>c.id));
  const shells = new Map(data.db.ammo.map(a=>[a.id,a]));
  function repair(tankID, ranks, kit, title) {
    const tank = tanks.get(tankID);
    if (!tank) {note(title+' uses a retired tank. Its build data is retained.'); return;}
    if (ranks && (prior || data.sourceCL !== official.cl)) {
      const valid = repairAllocation(tank,ranks);
      for (const [id,r] of Object.entries(ranks)) {
        if (r !== (valid[id] || 0)) note(title+' · '+(tank.tree.find(n=>n.id===id)?.name || id)+' adjusted from '+r+' to '+(valid[id] || 0)+' points.');
        ranks[id] = valid[id] || 0;
        if (!ranks[id]) delete ranks[id];
      }
    }
    if (!kit) return;
    kit.ids = kit.ids.map(id=>{
      if (!id || components.has(id)) return id;
      note(title+' · removed component '+id+' is unavailable.'); return '';
    });
    kit.ammo = kit.ammo.map((id,i)=>{
      if (shells.has(id) && (id==='standard' || i===2 || (i===1 && shells.get(id).secondary))) return id;
      note(title+' · '+id+' is unavailable in this slot. Standard ammunition selected.');return 'standard';
    });
  }
  for (const id of new Set([...Object.keys(data.ranks),...Object.keys(data.kits)])) repair(id,data.ranks[id],data.kits[id],tanks.get(id)?.name || id);
  if (!data.resetUndo || typeof data.resetUndo!=='object' || Array.isArray(data.resetUndo)) delete data.resetUndo;
  for (const [id,ranks] of Object.entries(data.resetUndo || {})) {
    if (!tanks.has(id) || !ranks || typeof ranks!=='object' || Array.isArray(ranks) ||
        Object.values(ranks).some(r=>!Number.isInteger(r)||r<0) || Object.values(data.ranks[id] || {}).some(Boolean)) delete data.resetUndo[id];
    else repair(id,ranks,null,tanks.get(id).name+' reset');
  }
  if (data.matchProfiles) {
    if (typeof data.matchProfiles!=='object' || Array.isArray(data.matchProfiles)) delete data.matchProfiles;
    else for (const [id,profile] of Object.entries(data.matchProfiles)) {
      if (!profile || typeof profile!=='object' || Array.isArray(profile)) delete data.matchProfiles[id];
      else for (const [key,value] of Object.entries(profile)) {
        if (!safePath(key) || !Number.isFinite(value) || value<0 || value>1e8) delete profile[key];
      }
    }
  }
  for (const build of data.savedBuilds) repair(build.tank,build.ranks,build.kit,build.name);
  if (!tanks.has(data.ui.tank)) data.ui.tank=data.db.tanks[0].id;
  if (!components.has(data.ui.mod)) data.ui.mod=data.db.components[0].id;
  data.ui.compareIds=(data.ui.compareIds || ['','','','']).map(id=>tanks.has(id)?id:'');
  data.ui.excludedComponents=(data.ui.excludedComponents || []).filter(id=>components.has(id));
  if (data.ui.selected===undefined) data.ui.selected=prior;
  data.sourceCL=official.cl;
  return data;
}

function restorePlanner(fresh,official,legacy,embedded,key) {
  try {
    const current=localStorage.getItem(key);
    const previous=localStorage.getItem('tyr-loadout-lab.3.'+(embedded.key || 'release40062'));
    const input=current ? JSON.parse(current) : embedded.state || (previous && JSON.parse(previous));
    if (input) {
      const migrated=hydratePlanner(input,official,legacy);
      if(!current && previous && !embedded.state) {
        try {
          localStorage.setItem(key,JSON.stringify(packPlanner(migrated,official)));
          localStorage.removeItem('tyr-loadout-lab.3.'+(embedded.key || 'release40062'));
        } catch {storageError=true;}
      }
      return migrated;
    }
  } catch (err) {
    // Keep the original bytes recoverable before the first new save.
    try { const raw=localStorage.getItem(key); if(raw)localStorage.setItem(key+'.recovery',raw); } catch {storageError=true;}
    fresh.notices=['Could not read the previous profile. '+err.message];
  }
  return fresh;
}

function validateBackup(input) {
  if (input.version===3) {validate(input);return input;}
  const candidate=hydratePlanner(input,original,read('legacy'));
  // Retired tanks stay in the backup and cannot be opened until available again.
  const active=new Set(candidate.db.tanks.map(t=>t.id));
  validate({...candidate,savedBuilds:candidate.savedBuilds.filter(b=>active.has(b.tank)),
    ranks:Object.fromEntries(Object.entries(candidate.ranks).filter(([id])=>active.has(id))),
    kits:Object.fromEntries(Object.entries(candidate.kits).filter(([id])=>active.has(id)))});
  return input;
}

