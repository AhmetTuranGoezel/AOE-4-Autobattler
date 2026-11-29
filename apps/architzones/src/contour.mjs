import * as THREE from 'three';

// First render visible ownership, including unselected occluders. Composite only
// the inside border of each visible region, never triangle edges or hidden pixels.
export class Contours {
  constructor() {
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true
    });
    this.materials = new Map();
    this.camera = new THREE.Camera();
    this.pass = new THREE.Scene();
    const shader = new THREE.ShaderMaterial({
      uniforms: { ids: { value: this.target.texture }, stepUV: { value: new THREE.Vector2() } },
      transparent: true, depthWrite: false, depthTest: false, toneMapped: false,
      vertexShader: 'varying vec2 uv0; void main(){ uv0=uv; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: `
        uniform sampler2D ids;
        uniform vec2 stepUV;
        varying vec2 uv0;
        void main() {
          vec3 id = texture2D(ids,uv0).rgb;
          if (dot(id,vec3(1.)) < .5) discard;
          float edge = 0.;
          for (int i=0; i<4; ++i) {
            vec2 delta = i==0 ? vec2(1,0) : i==1 ? vec2(-1,0) : i==2 ? vec2(0,1) : vec2(0,-1);
            edge = max(edge, distance(id, texture2D(ids,uv0 + delta*stepUV).rgb));
          }
          if (edge < .5) discard;
          vec3 color = id.r > .5 ? vec3(.91,.98,1.) : id.g > .5 ? vec3(1.,.76,.24) : vec3(.46,.96,.77);
          gl_FragColor = vec4(color,.86);
        }`
    });
    this.pass.add(new THREE.Mesh(new THREE.PlaneGeometry(2,2), shader));
    this.step = shader.uniforms.stepUV.value;
  }

  mask(material, id) {
    let variants = this.materials.get(material);
    if (!variants) { variants = []; this.materials.set(material, variants); }
    if (!variants[id]) {
      const mask = new THREE.MeshBasicMaterial({
        color: [0x000000,0xff0000,0x00ff00,0x0000ff][id], side: material.side,
        map: material.map, alphaMap: material.alphaMap, opacity: material.opacity,
        alphaTest: Math.max(material.alphaTest, material.transparent ? .05 : 0),
        toneMapped: false
      });
      mask.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', 'gl_FragColor = vec4(diffuse,1.);');
      };
      variants[id] = mask;
    }
    variants[id].clippingPlanes = material.clippingPlanes;
    return variants[id];
  }

  render(viewer, state) {
    const {renderer,scene,camera,meshes,shotOverlay} = viewer;
    if (!meshes.length || !state) return;
    const {width,height} = renderer.domElement;
    this.target.setSize(width,height);
    const px = Math.max(1, Math.round(renderer.getPixelRatio()));
    this.step.set(px/width,px/height);
    const original = meshes.map(m=>m.material);
    const previous = renderer.getRenderTarget(), autoClear = renderer.autoClear, overlay = shotOverlay.visible;
    try {
      meshes.forEach((m,i)=>{
        const key=m.userData.partId;
        const id = key===state.hovered ? 2 : key===state.selected ? 1 : state.highlighted.has(key)||state.affected.has(key) ? 3 : 0;
        m.material = Array.isArray(original[i]) ? original[i].map(mat=>this.mask(mat,id)) : this.mask(original[i],id);
      });
      shotOverlay.visible=false;
      renderer.setRenderTarget(this.target);
      renderer.render(scene,camera);
      renderer.setRenderTarget(previous);
      renderer.autoClear=false;
      renderer.render(this.pass,this.camera);
    } finally {
      meshes.forEach((m,i)=>{m.material=original[i];});
      shotOverlay.visible=overlay;
      renderer.autoClear=autoClear;
      renderer.setRenderTarget(previous);
    }
  }

  releaseModel() {
    for (const variants of this.materials.values()) variants.forEach(m=>m.dispose());
    this.materials.clear();
  }
}
