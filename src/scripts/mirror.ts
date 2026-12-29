// Reflections in a lake: the land drawn once more, turned upside down at the level of the water. A point on the water sits
// at the same place in both pictures, so the lake can read its reflection straight from its own place on the screen.
import * as T from 'three';
import { VERT, FRAG } from './ground';

const SHARE = 0.5; // size of the reflection against the picture; ripples hide the difference

export function createMirror(R: T.WebGLRenderer, U: Record<string, T.IUniform>) {
  let to: T.WebGLRenderTarget | null = null, land: T.ShaderMaterial | null = null;
  const eye = new T.PerspectiveCamera(), flip = new T.Matrix4(), scene = new T.Scene();
  eye.matrixAutoUpdate = eye.matrixWorldAutoUpdate = false;

  return {
    draw(m: { mirY: number; ge: T.BufferGeometry }, cam: T.PerspectiveCamera) {
      if (m.mirY < 0 || cam.position.y < m.mirY) return;
      const w = Math.max(1, Math.round(U.res.value.x * SHARE)), h = Math.max(1, Math.round(U.res.value.y * SHARE));
      if (!to) {
        to = new T.WebGLRenderTarget(w, h);
        // the mirrored land is seen inside out, hence its back
        land = new T.ShaderMaterial({ uniforms: { ...U, mir: { value: null } }, vertexShader: VERT, fragmentShader: FRAG, defines: { OCT: 2, MIRROR: 1 }, side: T.BackSide });
        U.mir.value = to.texture;
      }
      to.setSize(w, h);
      cam.updateMatrixWorld();
      flip.set(1, 0, 0, 0, 0, -1, 0, 2 * m.mirY, 0, 0, 1, 0, 0, 0, 0, 1);
      eye.matrixWorld.multiplyMatrices(flip, cam.matrixWorld);
      eye.matrixWorldInverse.copy(cam.matrixWorldInverse).multiply(flip);
      eye.projectionMatrix.copy(cam.projectionMatrix);
      eye.projectionMatrixInverse.copy(cam.projectionMatrixInverse);
      const mesh = new T.Mesh(m.ge, land!), before = R.getRenderTarget();
      mesh.frustumCulled = false;
      scene.clear();
      scene.add(mesh);
      R.setRenderTarget(to);
      R.render(scene, eye);
      R.setRenderTarget(before);
    },
  };
}
