import { remainingMeshes, nextSurface } from './target-setup.mjs';
import * as THREE from 'three';
import { OrbitControls } from '../vendor/three/OrbitControls.js';
import { GLTFLoader } from '../vendor/three/GLTFLoader.js';
import { GROUP_COLORS, shouldSelectPointer, visiblePart } from './combat.mjs';
import { analyzeMultiplier, MULTIPLIER_COLORS } from './damage-guide.mjs';
import { technicalPart } from './spatial-combat.mjs';

export class ArcViewer {
  constructor(container, onSelect, onHover = () => {}) {
    this.container = container;
    this.onSelect = onSelect;
    this.onHover = onHover;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.01, 1000);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.35;
    this.renderer.localClippingEnabled = true;
    const canvas = this.renderer.domElement;
    canvas.id = 'model-canvas';
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', 'Interactive ARC model. Drag to orbit, scroll or pinch to zoom, right drag or two fingers to pan. Use the part list for keyboard selection.');
    container.prepend(canvas);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = false;
    this.controls.listenToKeyEvents(canvas);
    this.controls.addEventListener('change', () => { this.clearHover(); this.render(); });
    this.scene.add(new THREE.HemisphereLight(0xdfefff, 0x474249, 2.6));
    const key = new THREE.DirectionalLight(0xffe0ad, 3.5);
    key.position.set(4, 7, 5);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x94c8ff, 2.5);
    rim.position.set(-5, 3, -4);
    this.scene.add(rim);
    this.raycaster = new THREE.Raycaster();
    this.nodes = new Map();
    this.meshes = [];
    this.simulationMeshes = [];
    this.shotOverlay = new THREE.Group();
    this.scene.add(this.shotOverlay);
    this.clip = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0);
    // Render a depth-tested selection ID mask, not the mesh's tessellation edges.
    this.highlightTarget = new THREE.WebGLRenderTarget(1, 1, {
      minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true
    });
    this.highlightTarget.texture.generateMipmaps = false;
    this.highlightMaterials = [0x000000, 0xff0000, 0x00ff00, 0x0000ff].map(color =>
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, toneMapped: false }));
    this.highlightMaterial = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: { mask: { value: this.highlightTarget.texture }, texel: { value: new THREE.Vector2(1, 1) } },
      vertexShader: `
        varying vec2 uvMask;
        void main() { uvMask = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
      fragmentShader: `
        uniform sampler2D mask;
        uniform vec2 texel;
        varying vec2 uvMask;
        float marked(vec3 m) { return max(m.r, max(m.g, m.b)); }
        void main() {
          vec3 center = texture2D(mask, uvMask).rgb;
          bool inside = marked(center) > 0.5;
          vec3 ids = center;
          if (!inside) {
            ids = max(ids, texture2D(mask, uvMask + vec2(texel.x, 0.0)).rgb);
            ids = max(ids, texture2D(mask, uvMask - vec2(texel.x, 0.0)).rgb);
            ids = max(ids, texture2D(mask, uvMask + vec2(0.0, texel.y)).rgb);
            ids = max(ids, texture2D(mask, uvMask - vec2(0.0, texel.y)).rgb);
          }
          if (marked(ids) < 0.5) discard;
          vec3 color = ids.r > 0.5 ? vec3(0.94, 0.98, 1.0) :
                       ids.g > 0.5 ? vec3(1.0, 0.79, 0.36) : vec3(0.35, 0.96, 0.77);
          float alpha = inside ? 0.045 : (ids.r > 0.5 ? 0.57 : ids.g > 0.5 ? 0.47 : 0.40);
          gl_FragColor = vec4(color, alpha);
        }
      `
    });
    this.highlightScene = new THREE.Scene();
    const highlightQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.highlightMaterial);
    highlightQuad.frustumCulled = false;
    this.highlightScene.add(highlightQuad);
    this.highlightCamera = new THREE.Camera();
    this.pointers = new Set();
    canvas.addEventListener('pointerdown', e => {
      this.clearHover();
      this.pointers.add(e.pointerId);
      if (this.pointers.size > 1 && this.pointer) this.pointer.multi = true;
      if (this.pointers.size === 1) this.pointer = { x: e.clientX, y: e.clientY, pointerId: e.pointerId, button: e.button, multi: false, distance: 0 };
    });
    canvas.addEventListener('pointermove', e => {
      if (this.pointer) this.pointer.distance = Math.max(this.pointer.distance, Math.hypot(this.pointer.x - e.clientX, this.pointer.y - e.clientY));
      if (!this.pointers.size && !e.buttons && e.pointerType !== 'touch') {
        this.hoverPoint = { x: e.clientX, y: e.clientY };
        if (!this.hoverFrame) this.hoverFrame = requestAnimationFrame(() => {
          this.hoverFrame = null;
          const point = this.hoverPoint;
          if (!point || this.pointers.size) return;
          const id = this.pick(point.x, point.y);
          canvas.style.cursor = id ? 'pointer' : '';
          this.onHover(id, point);
        });
      }
    });
    canvas.addEventListener('pointerup', e => {
      if (this.pointer?.distance <= 5 && shouldSelectPointer(this.pointer, { x: e.clientX, y: e.clientY, pointerId: e.pointerId })) {
        const hit = this.pick(e.clientX, e.clientY);
        if (hit) onSelect(hit, this.lastHit);
      }
      this.pointers.delete(e.pointerId);
      if (!this.pointers.size) this.pointer = null;
    });
    canvas.addEventListener('pointercancel', e => { this.pointers.delete(e.pointerId); this.pointer = null; this.clearHover(); });
    canvas.addEventListener('pointerleave', () => this.clearHover());
    canvas.addEventListener('wheel', () => this.clearHover(), { passive: true });
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); container.dispatchEvent(new CustomEvent('viewererror', { detail: 'Graphics context lost. Reload to restore the model; the part list remains available.' })); });
    this.resize = new ResizeObserver(() => {
      const { width, height } = container.getBoundingClientRect();
      if (!width || !height) return;
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(width, height);
      this.render();
    });
    this.resize.observe(container);
  }

  disposeModel() {
    this.clearHover();
    this.drawPlacement(null);
    this.simulationMeshes.forEach(m => m.material.dispose());
    this.simulationMeshes = [];
    this.loadToken = Symbol();
    if (!this.root) return;
    this.scene.remove(this.root);
    const textures = new Set(), geometries = new Set(), materials = new Set();
    this.root.traverse(obj => {
      if (!obj.isMesh) return;
      geometries.add(obj.geometry);
      for (const mat of [obj.userData.original, obj.userData.colorMaterial, obj.userData.responseMaterial].flat().filter(Boolean)) {
        materials.add(mat);
        for (const value of Object.values(mat)) if (value?.isTexture) textures.add(value);
      }
    });
    geometries.forEach(x => x.dispose()); materials.forEach(x => x.dispose());
    textures.forEach(x => { x.source?.data?.close?.(); x.dispose(); });
    this.root = null; this.nodes.clear(); this.meshes = [];
  }

  async load(data, onProgress = () => {}) {
    this.disposeModel();
    const token = this.loadToken = Symbol();
    const gltf = await new GLTFLoader().loadAsync(data.model, e => onProgress(e.total ? Math.round(e.loaded / e.total * 100) : null));
    if (this.loadToken !== token) {
      gltf.scene.traverse(o => { if (o.isMesh) { o.geometry.dispose(); for (const m of [o.material].flat()) { for (const v of Object.values(m)) if (v?.isTexture) { v.source?.data?.close?.(); v.dispose(); } m.dispose(); } } });
      return false;
    }
    this.root = gltf.scene;
    this.data = data;
    const byId = new Map(data.parts.map(p => [p.id, p]));
    this.root.traverse(node => {
      if (node.userData.partId) {
        if (!byId.has(node.userData.partId)) throw new Error(`Unmapped model node ${node.name}`);
        this.nodes.set(node.userData.partId, node);
      }
    });
    this.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.root), center = box.getCenter(new THREE.Vector3());
    this.radius = box.getSize(new THREE.Vector3()).length() / 2;
    this.root.position.sub(center);
    this.root.updateMatrixWorld(true);
    this.nodes.forEach((node, id) => {
      node.userData.basePosition = node.position.clone();
      const localCenter = new THREE.Box3().setFromObject(node).getCenter(new THREE.Vector3());
      node.userData.explodeDirection = localCenter.length() > 0.001 ? localCenter.normalize() : new THREE.Vector3(0, 1, 0);
      node.traverse(mesh => {
        if (!mesh.isMesh) return;
        mesh.userData.partId = id;
        const originals = [mesh.material].flat().map(material => {
          const copy = material.clone();
          // Complex Unreal emission groups do not survive glTF channel conversion.
          // Keep the reconstructed surface maps, without displaying packed normals as glow.
          if (copy.emissive) { copy.emissive.setHex(0); copy.emissiveIntensity = 0; copy.userData.baseEmissive = new THREE.Color(0); copy.userData.baseIntensity = 0; }
          return copy;
        });
        mesh.userData.original = Array.isArray(mesh.material) ? originals : originals[0];
        mesh.material = mesh.userData.original;
        mesh.userData.colorMaterial = new THREE.MeshStandardMaterial({ color: GROUP_COLORS[byId.get(id).resistanceGroup] || GROUP_COLORS.Unknown, roughness: 0.72, metalness: 0.12, side: THREE.DoubleSide });
        mesh.userData.responseMaterial = new THREE.MeshBasicMaterial({ color: MULTIPLIER_COLORS.unknown, side: THREE.DoubleSide, toneMapped: false });
        mesh.userData.responseMaterial.onBeforeCompile = shader => {
          shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 analysisNormal;').replace('#include <begin_vertex>', '#include <begin_vertex>\nanalysisNormal = normalize(normalMatrix * normal);');
          shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 analysisNormal;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 0.64 + 0.36 * abs(dot(normalize(analysisNormal), normalize(vec3(0.4,0.8,1.0))));');
        };
        for (const material of originals) { material.side = THREE.DoubleSide; material.clippingPlanes = []; }
        this.meshes.push(mesh);
        const simulation = new THREE.Mesh(mesh.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
        simulation.userData.partId = id;
        simulation.matrixAutoUpdate = false;
        simulation.matrix.copy(mesh.matrixWorld);
        simulation.matrixWorld.copy(mesh.matrixWorld);
        this.simulationMeshes.push(simulation);
      });
    });
    const expected = data.parts.filter(p => p.geometry);
    if (expected.some(p => !this.nodes.has(p.id))) throw new Error('The loaded model is missing expected mapped parts.');
    this.scene.add(this.root);
    this.controls.minDistance = this.radius * 0.12;
    this.controls.maxDistance = this.radius * 12;
    this.resetCamera();
    return true;
  }

  clearHover() {
    if (this.hoverFrame) cancelAnimationFrame(this.hoverFrame);
    this.hoverFrame = null;
    this.hoverPoint = null;
    this.renderer.domElement.style.cursor = '';
    this.onHover(null);
  }

  update(state, weapon) {
    if (!this.root) return;
    this.state = state;
    const parts = new Map(this.data.parts.map(p => [p.id, p]));
    this.clip.constant = state.cutaway ? this.radius * state.cutPosition : this.radius * 2;
    this.nodes.forEach((node, id) => {
      node.visible = visiblePart(parts.get(id), state);
      node.position.copy(node.userData.basePosition).addScaledVector(node.userData.explodeDirection, state.explode * this.radius * 0.8);
    });
    this.meshes.forEach(mesh => {
      if (weapon) {
        const result = analyzeMultiplier(parts.get(mesh.userData.partId), weapon, this.data, state.damageType, state.explosiveFlag);
        mesh.userData.responseMaterial.color.set(result.color);
        mesh.userData.multiplier = result.factor;
      }
      mesh.material = state.mode === 'damage' ? mesh.userData.responseMaterial : state.mode === 'hitzones' ? mesh.userData.colorMaterial : mesh.userData.original;
      for (const mat of [mesh.material].flat()) {
        mat.clippingPlanes = state.cutaway ? [this.clip] : [];
        if (mat.emissive) {
          mat.emissive.copy(mat.userData.baseEmissive || new THREE.Color(0));
          mat.emissiveIntensity = mat.userData.baseIntensity ?? 0.28;
        }
      }
    });
    this.root.updateMatrixWorld(true);
    this.render();
  }

  cameraView() {
    const r = this.radius || 1;
    return { target: this.controls.target.clone().divideScalar(r).toArray(),
      offset: this.camera.position.clone().sub(this.controls.target).divideScalar(r).toArray() };
  }

  restoreCameraView(view, fullAssembly = false) {
    if (!view) return;
    const offset = new THREE.Vector3().fromArray(view.offset);
    if (fullAssembly) offset.setLength(Math.max(2.6, Math.min(5, offset.length())));
    this.controls.target.fromArray(fullAssembly ? [0, 0, 0] : view.target).multiplyScalar(this.radius);
    this.camera.position.copy(this.controls.target).addScaledVector(offset, this.radius);
    this.controls.update(); this.render();
  }

  pick(x, y) {
    if (!this.root) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.raycaster.setFromCamera(new THREE.Vector2((x - rect.left) / rect.width * 2 - 1, -(y - rect.top) / rect.height * 2 + 1), this.camera);
    const hits = this.raycaster.intersectObjects(this.meshes).filter(hit => {
      const part = this.data.parts.find(p => p.id === hit.object.userData.partId);
      if (!this.state?.technical && technicalPart(part)) return false;
      let node = hit.object;
      while (node) { if (!node.visible) return false; node = node.parent; }
      return !this.state?.cutaway || this.clip.distanceToPoint(hit.point) >= 0;
    });
    const first = hits[0];
    const simulation = first && this.simulationMeshes.find(m => m.geometry === first.object.geometry && m.userData.partId === first.object.userData.partId);
    const assemblyPoint = first ? first.point.clone().applyMatrix4(first.object.matrixWorld.clone().invert()).applyMatrix4(simulation?.matrixWorld || first.object.matrixWorld) : null;
    this.lastHit = first ? { point: assemblyPoint.toArray(), direction: this.raycaster.ray.direction.toArray(), origin: this.raycaster.ray.origin.toArray() } : null;
    return hits[0]?.object.userData.partId || null;
  }

  surfaceBehind(aim, removed) {
    const d = new THREE.Vector3().fromArray(aim.direction).normalize();
    const origin = new THREE.Vector3().fromArray(aim.point).addScaledVector(d, -this.radius * 1e-6);
    const hits = new THREE.Raycaster(origin, d).intersectObjects(remainingMeshes(this.simulationMeshes, removed), false);
    const hit = nextSurface(hits, new Map(this.data.parts.map(p => [p.id, p])));
    return hit && { id: hit.object.userData.partId, point: hit.point.toArray() };
  }

  traceShot(point, direction, removed) {
    const d = new THREE.Vector3().fromArray(direction).normalize();
    const origin = new THREE.Vector3().fromArray(point).addScaledVector(d, -(this.radius * 3));
    const ray = new THREE.Raycaster(origin, d);
    return ray.intersectObjects(remainingMeshes(this.simulationMeshes, removed), false).map(h => ({ id: h.object.userData.partId, distance: h.distance, point: h.point.toArray() }));
  }

  blastSamples(point, radius, removed) {
    const assembly = remainingMeshes(this.simulationMeshes, removed);
    const origin = new THREE.Vector3().fromArray(point), samples = [], ray = new THREE.Raycaster();
    const sphere = new THREE.Sphere(origin, radius);
    const candidates = assembly.filter(m => {
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      return new THREE.Box3().copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld).intersectsSphere(sphere);
    });
    for (const mesh of candidates) {
      const pos = mesh.geometry.attributes.position, index = mesh.geometry.index;
      const count = (index ? index.count : pos.count) / 3;
      const stride = Math.max(1, Math.ceil(count / 24));
      for (let i = 0; i < count; i += stride) {
        const vertices = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(pos, index ? index.getX(i * 3 + k) : i * 3 + k).applyMatrix4(mesh.matrixWorld));
        const triangle = new THREE.Triangle(...vertices), target = triangle.getMidpoint(new THREE.Vector3());
        const distance = origin.distanceTo(target);
        let exposed = false;
        if (distance <= radius && distance > 1e-7) {
          ray.set(origin, target.clone().sub(origin).normalize());
          ray.near = 0.00001; ray.far = Math.max(0, distance - 0.0002);
          exposed = ray.intersectObjects(assembly, false).length === 0;
        } else if (distance <= 1e-7) exposed = true;
        samples.push({ id: mesh.userData.partId, distance, exposed, weight: triangle.getArea() * Math.min(stride, count - i) });
      }
    }
    return samples;
  }

  drawPlacement(placement, radius = null) {
    this.shotOverlay?.children.slice().forEach(o => { o.geometry?.dispose(); o.material?.dispose(); this.shotOverlay.remove(o); });
    if (!placement) { this.render(); return; }
    const point = new THREE.Vector3().fromArray(placement.point), d = new THREE.Vector3().fromArray(placement.direction).normalize();
    const geometry = new THREE.BufferGeometry().setFromPoints([point.clone().addScaledVector(d, -this.radius * 2), point.clone().addScaledVector(d, this.radius * 2)]);
    this.shotOverlay.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0xffd15c, depthTest: false })));
    const marker = new THREE.Mesh(new THREE.SphereGeometry(this.radius * 0.018, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false }));
    marker.position.copy(point); marker.renderOrder = 20; this.shotOverlay.add(marker);
    if (radius > 0) {
      const blast = new THREE.Mesh(new THREE.SphereGeometry(radius, 28, 16), new THREE.MeshBasicMaterial({ color: 0xff9454, wireframe: true, transparent: true, opacity: 0.25, depthWrite: false }));
      blast.position.copy(point); this.shotOverlay.add(blast);
    }
    this.render();
  }

  resetCamera() {
    const r = this.radius || 2;
    this.controls.target.set(0, 0, 0);
    const vertical = THREE.MathUtils.degToRad(this.camera.fov);
    const horizontal = 2 * Math.atan(Math.tan(vertical / 2) * this.camera.aspect);
    const direction = new THREE.Vector3(1.55, 1, 1.9).normalize();
    this.root.updateMatrixWorld(true);
    const rotation = new THREE.Matrix4().lookAt(direction, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
    const inverse = rotation.clone().invert();
    let distance = 0;
    // Fit actual assembled primitives rather than the empty corners of the whole ARC's box.
    const p = new THREE.Vector3();
    for (const mesh of this.simulationMeshes) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      const box = mesh.geometry.boundingBox;
      for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
        p.set(x,y,z).applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse);
        distance = Math.max(distance, Math.abs(p.x) / Math.tan(horizontal / 2) + p.z, Math.abs(p.y) / Math.tan(vertical / 2) + p.z);
      }
    }
    this.camera.position.copy(direction).multiplyScalar(distance * 1.08);
    this.camera.near = r / 1000;
    this.camera.far = r * 100;
    this.camera.updateProjectionMatrix();
    this.controls.update(); this.render();
  }

  focusPart(id) {
    const node = this.nodes.get(id);
    if (!node) return;
    const box = new THREE.Box3().setFromObject(node), size = box.getSize(new THREE.Vector3()).length();
    const center = box.getCenter(new THREE.Vector3());
    const direction = this.camera.position.clone().sub(this.controls.target).normalize();
    this.controls.target.copy(center);
    this.camera.position.copy(center).addScaledVector(direction, Math.max(size * 2, this.radius * 0.4));
    this.controls.update(); this.render();
  }

  zoom(factor) { this.camera.position.sub(this.controls.target).multiplyScalar(factor).add(this.controls.target); this.controls.update(); this.render(); }
  render() {
    const renderer = this.renderer;
    renderer.render(this.scene, this.camera);
    const state = this.state;
    if (!this.root || !state) return;
    const highlighted = new Set([...(state.highlighted || []), ...(state.affected || [])]);
    if (![state.selected, state.hovered, ...highlighted].some(id => this.nodes.get(id)?.visible)) return;

    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    if (size.x < 1 || size.y < 1) return;
    if (this.highlightTarget.width !== size.x || this.highlightTarget.height !== size.y)
      this.highlightTarget.setSize(size.x, size.y);
    const pixel = renderer.getPixelRatio();
    this.highlightMaterial.uniforms.texel.value.set(pixel / size.x, pixel / size.y);
    const previousTarget = renderer.getRenderTarget(), autoClear = renderer.autoClear;
    const overlayVisible = this.shotOverlay.visible;
    const originalMaterials = new Map();
    try {
      for (const material of this.highlightMaterials) material.clippingPlanes = state.cutaway ? [this.clip] : [];
      for (const mesh of new Set(this.meshes)) {
        originalMaterials.set(mesh, mesh.material);
        const id = mesh.userData.partId;
        mesh.material = this.highlightMaterials[id === state.selected ? 1 : id === state.hovered ? 2 : highlighted.has(id) ? 3 : 0];
      }
      // Unselected geometry writes depth too, so hidden cores cannot show through intact covers.
      this.shotOverlay.visible = false;
      renderer.autoClear = true;
      renderer.setRenderTarget(this.highlightTarget);
      renderer.render(this.scene, this.camera);
    } finally {
      for (const [mesh, material] of originalMaterials) mesh.material = material;
      this.shotOverlay.visible = overlayVisible;
      renderer.setRenderTarget(previousTarget);
      renderer.autoClear = autoClear;
    }
    try {
      renderer.autoClear = false;
      renderer.render(this.highlightScene, this.highlightCamera);
    } finally { renderer.autoClear = autoClear; }
  }
}
