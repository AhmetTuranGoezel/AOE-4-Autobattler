"""Shared real-WebGL browser fixtures."""
from http.server import SimpleHTTPRequestHandler
from pathlib import Path

APP = Path(__file__).resolve().parents[1]


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


CLICK_POINT = """id => {
  const v = arcTest.viewer, rect = v.renderer.domElement.getBoundingClientRect();
  const nav = document.querySelector('.navigation-bar')?.getBoundingClientRect();
  let fallback = null;
  v.root.updateMatrixWorld(true); v.camera.updateMatrixWorld(true);
  for (const mesh of v.meshes.filter(m => m.userData.partId === id)) {
    const pos = mesh.geometry.attributes.position, index = mesh.geometry.index;
    const count = index ? index.count : pos.count;
    for (let i=0; i<count-2; i+=Math.max(3, Math.floor(count/600/3)*3)) {
      const points = [0,1,2].map(k => { const j = index ? index.getX(i+k) : i+k; return v.camera.position.clone().set(pos.getX(j),pos.getY(j),pos.getZ(j)); });
      const point = points[0].add(points[1]).add(points[2]).multiplyScalar(1/3).applyMatrix4(mesh.matrixWorld).project(v.camera);
      const x = Math.round(rect.left + (point.x+1)*rect.width/2), y = Math.round(rect.top + (1-point.y)*rect.height/2);
      if (point.z < 1 && x > Math.max(10,rect.left+15) && x < Math.min(innerWidth-10,rect.right-15)
          && y > Math.max(nav?.bottom || 10,rect.top+20) && y < Math.min(innerHeight-10,rect.bottom-55)
          && document.elementFromPoint(x,y) === v.renderer.domElement && v.pick(x,y) === id) {
        fallback ||= {x,y};
        if ([[1,0],[-1,0],[0,1],[0,-1]].every(([dx,dy]) => v.pick(x+dx,y+dy) === id)) return {x,y};
      }
    }
  }
  return fallback;
}"""


def settle_canvas(page):
    page.locator('#model-canvas').scroll_into_view_if_needed()
    page.evaluate("""() => new Promise(resolve => {
      let last = '', stable = 0, frames = 0;
      const check = () => {
        const r = document.getElementById('model-canvas').getBoundingClientRect();
        const value = [scrollX,scrollY,r.x,r.y,r.width,r.height].join(',');
        stable = value === last ? stable + 1 : 0; last = value;
        if (stable >= 3 || ++frames > 120) resolve(); else requestAnimationFrame(check);
      }; requestAnimationFrame(check);
    })""")


def choose_arc(page, ident, name):
    page.locator('#arc-picker-button').click()
    before = page.locator('#model-canvas').bounding_box()
    page.locator('#arc-search').fill(name)
    assert page.locator('[data-arc]:visible').count() == 1
    assert page.locator('#model-canvas').bounding_box() == before, 'Picker moved the model'
    page.locator(f'[data-arc="{ident}"]').click()
    page.wait_for_function('id => arcTest.ready && arcTest.data.id === id', arg=ident, timeout=90000)
    assert page.locator('#arc-picker-menu').is_hidden()
    assert page.locator('#picker-name').inner_text() == name
    assert page.evaluate('arcTest.viewer.renderer.info.render.calls') > 0
    assert page.evaluate('!arcTest.viewer.renderer.getContext().isContextLost()')
