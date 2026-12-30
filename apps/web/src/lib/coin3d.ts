// 동전 던지기용 3D 동전 그리기 (카툰 클래식).
//
// 외부 3D 라이브러리 없이 WebGL 만으로 그린다 — 동전 하나 때문에 큰 의존성을 들이지 않으려는 것.
// 1) 2D 캔버스에 "높낮이 지도"(테·구슬 테두리·둘레 글자·팀 이름이 솟은 정도)를 그리고
// 2) 원판 두 장 + 둥근 모서리 + 옆면 띠로 된 동전 모형에 입힌 뒤
// 3) 셰이더가 만화처럼 칠한다: 밝기를 세 단계로 끊고, 솟은 무늬는 밝게 채우고,
//    무늬 경계와 동전 윤곽에 먹선을 긋고, 비스듬한 반짝임 두 줄을 얹는다.
//
// 앞면에는 팀 A, 뒷면에는 팀 B 이름이 새겨진다. 위로 나온 면의 팀이 블루 진영.

export interface CoinOptions {
  /** 동전 반지름(CSS px) */
  radius: number;
  /** 두께의 절반(CSS px) */
  half: number;
  /** 무늬 해상도(한 변 px). 큰 동전은 1024, 작은 동전은 512 */
  textureSize: number;
  /** 앞면·뒷면에 새길 팀 이름 */
  teamA: string;
  teamB: string;
  /** 캔버스의 CSS 크기 */
  width: number;
  height: number;
  /** 동전이 놓이는 자리 — 캔버스 가운데에서 위로 몇 px (아래면 음수) */
  offsetY: number;
  /** 카메라 거리(px). 작을수록 원근이 세다 */
  distance: number;
}

export interface CoinRenderer {
  /** spinDeg: 뒤집힌 각도(도), lift: 위로 뜬 높이(px), scale: 크기 배율, glint: 반짝임 진행(0~1) */
  draw(spinDeg: number, lift: number, scale: number, glint: number): void;
  /** 글꼴이 늦게 도착했을 때 팀 이름을 다시 새긴다 */
  retexture(): void;
  dispose(): void;
}

/** 멈춰 있을 때의 자세 — 살짝 눕히고 비틀어서 옆면 두께가 보이게 한다 */
const REST_TILT_DEG = -24;
const REST_ROLL_DEG = -7;

const TAU = Math.PI * 2;

/** 글자가 주어진 폭에 들어가도록 글꼴 크기를 정해 ctx.font 에 넣고, 그 크기를 돌려준다 */
function fitFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  px: number,
  maxWidth: number,
): number {
  // 팀 이름이 길면 칸에 들어갈 때까지 글자를 줄인다(너무 작아지지는 않게)
  let size = px;
  for (let i = 0; i < 12; i++) {
    ctx.font = `900 ${size}px "Noto Sans KR", system-ui, sans-serif`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size *= 0.9;
  }
  return size;
}

/** 한 면의 높낮이 지도를 만든다. 밝을수록 솟은 곳. */
function paintFace(team: string, size: number): Uint8Array {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  const out = new Uint8Array(size * size * 4);
  if (!ctx) return out;
  const m = size / 2;
  const k = size / 1024;
  const gray = (g: number) => `rgb(${g},${g},${g})`;

  // 안쪽 판(낮은 면)
  ctx.fillStyle = gray(105);
  ctx.fillRect(0, 0, size, size);
  // 솟은 테
  ctx.strokeStyle = gray(240);
  ctx.lineWidth = 62 * k;
  ctx.beginPath();
  ctx.arc(m, m, m - 31 * k, 0, TAU);
  ctx.stroke();
  // 테 안쪽 가는 줄
  ctx.strokeStyle = gray(170);
  ctx.lineWidth = 7 * k;
  ctx.beginPath();
  ctx.arc(m, m, 434 * k, 0, TAU);
  ctx.stroke();
  // 구슬 테두리
  ctx.fillStyle = gray(215);
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * TAU;
    ctx.beginPath();
    ctx.arc(
      m + Math.cos(a) * (m - 98 * k),
      m + Math.sin(a) * (m - 98 * k),
      7.5 * k,
      0,
      TAU,
    );
    ctx.fill();
  }
  // 둘레 글자 — 위는 BLUE SIDE, 아래는 NEXUS
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = gray(228);
  const arcText = (text: string, radius: number, px: number, top: boolean) => {
    ctx.font = `700 ${px * k}px Georgia, "Times New Roman", serif`;
    const step = (px * 0.86) / radius;
    for (let j = 0; j < text.length; j++) {
      const off = (j - (text.length - 1) / 2) * step;
      ctx.save();
      ctx.translate(m, m);
      ctx.rotate(top ? off : -off);
      ctx.translate(0, top ? -radius * k : radius * k);
      ctx.fillText(text.charAt(j), 0, 0);
      ctx.restore();
    }
  };
  arcText("BLUE SIDE", 318, 62, true);
  arcText("\u2605 NEXUS \u2605", 322, 50, false);
  // 가운데 팀 이름과 밑줄
  ctx.fillStyle = gray(240);
  fitFont(ctx, team, 178 * k, 600 * k);
  ctx.fillText(team, m, m + 6 * k);
  ctx.fillStyle = gray(215);
  ctx.fillRect(m - 95 * k, m + 128 * k, 190 * k, 9 * k);

  // 상자 흐림 한 번 — 솟은 무늬 가장자리에 좁은 경사면을 만든다.
  // 셰이더는 이 경사(높이 변화)가 큰 곳에 먹선을 긋는다.
  const src = ctx.getImageData(0, 0, size, size).data;
  const n = size * size;
  const height = new Float32Array(n);
  const temp = new Float32Array(n);
  for (let p = 0; p < n; p++) height[p] = (src[p * 4] ?? 0) / 255;
  const r = Math.max(1, Math.round(2 * k));
  const span = 2 * r + 1;
  const clamp = (v: number) => Math.min(size - 1, Math.max(0, v));
  for (let y = 0; y < size; y++) {
    const row = y * size;
    let sum = 0;
    for (let q = -r; q <= r; q++) sum += height[row + clamp(q)] ?? 0;
    for (let x = 0; x < size; x++) {
      temp[row + x] = sum / span;
      sum +=
        (height[row + clamp(x + r + 1)] ?? 0) -
        (height[row + clamp(x - r)] ?? 0);
    }
  }
  for (let x = 0; x < size; x++) {
    let sum = 0;
    for (let q = -r; q <= r; q++) sum += temp[clamp(q) * size + x] ?? 0;
    for (let y = 0; y < size; y++) {
      height[y * size + x] = sum / span;
      sum +=
        (temp[clamp(y + r + 1) * size + x] ?? 0) -
        (temp[clamp(y - r) * size + x] ?? 0);
    }
  }
  for (let p = 0; p < n; p++) {
    const v = Math.max(0, Math.min(255, (height[p] ?? 0) * 255));
    out[p * 4] = v;
    out[p * 4 + 1] = v;
    out[p * 4 + 2] = v;
    out[p * 4 + 3] = 255;
  }
  return out;
}

/** 동전 모형의 꼭짓점. 한 꼭짓점 = 위치3 + 법선3 + UV2 + 종류1 (0 앞면, 1 뒷면, 2 옆면, 3 모서리) */
function buildMesh(radius: number, half: number): Float32Array {
  const SEG = 128;
  const bevel = Math.min(half * 0.45, radius * 0.03);
  const v: number[] = [];
  const push = (
    px: number,
    py: number,
    pz: number,
    nx: number,
    ny: number,
    nz: number,
    u: number,
    w: number,
    kind: number,
  ) => v.push(px, py, pz, nx, ny, nz, u, w, kind);

  for (let f = 0; f < 2; f++) {
    const z = f ? -half : half;
    const nz = f ? -1 : 1;
    const inner = radius - bevel;
    // 뒷면은 위아래를 뒤집어 입힌다 — 동전이 뒤집혔을 때 글자가 바로 보이도록
    const uv = (x: number, y: number): [number, number] => [
      0.5 + (x / radius) * 0.5,
      f ? 0.5 - (y / radius) * 0.5 : 0.5 + (y / radius) * 0.5,
    ];
    for (let i = 0; i < SEG; i++) {
      const a0 = (i / SEG) * TAU;
      const a1 = ((i + 1) / SEG) * TAU;
      const c0 = Math.cos(a0);
      const s0 = Math.sin(a0);
      const c1 = Math.cos(a1);
      const s1 = Math.sin(a1);
      // 원판(부채꼴 한 조각)
      const fan: Array<[number, number]> = [
        [0, 0],
        [c0 * inner, s0 * inner],
        [c1 * inner, s1 * inner],
      ];
      for (const [x, y] of fan) {
        const [u, w] = uv(x, y);
        push(x, y, z, 0, 0, nz, u, w, f);
      }
      // 둥근 모서리(면 → 옆면)
      const zb = z - nz * bevel;
      const quad: Array<[number, number, number, number, number, boolean]> = [
        [c0 * inner, s0 * inner, z, c0, s0, true],
        [c0 * radius, s0 * radius, zb, c0, s0, false],
        [c1 * inner, s1 * inner, z, c1, s1, true],
        [c1 * inner, s1 * inner, z, c1, s1, true],
        [c0 * radius, s0 * radius, zb, c0, s0, false],
        [c1 * radius, s1 * radius, zb, c1, s1, false],
      ];
      for (const [x, y, pz, c, s, top] of quad) {
        const [u, w] = uv(x, y);
        push(
          x,
          y,
          pz,
          c * (top ? 0.35 : 0.9),
          s * (top ? 0.35 : 0.9),
          nz * (top ? 0.94 : 0.44),
          u,
          w,
          3,
        );
      }
    }
  }
  // 옆면 띠
  const zt = half - bevel;
  for (let i = 0; i < SEG; i++) {
    const a0 = (i / SEG) * TAU;
    const a1 = ((i + 1) / SEG) * TAU;
    const strip: Array<[number, number, number]> = [
      [a0, zt, 1],
      [a0, -zt, 0],
      [a1, zt, 1],
      [a1, zt, 1],
      [a0, -zt, 0],
      [a1, -zt, 0],
    ];
    for (const [a, pz, w] of strip) {
      const c = Math.cos(a);
      const s = Math.sin(a);
      push(c * radius, s * radius, pz, c, s, 0, a / TAU, w, 2);
    }
  }
  return new Float32Array(v);
}

const VERTEX_SHADER = `
attribute vec3 aP, aN; attribute vec2 aUv; attribute float aK;
uniform mat3 uR; uniform float uS, uLift, uD, uOff; uniform vec2 uHalf;
varying vec3 vN, vP; varying vec2 vUv; varying float vK;
void main() {
  vec3 p = uR * aP * uS + vec3(0.0, uLift, 0.0);
  vN = uR * aN; vP = p; vUv = aUv; vK = aK;
  // 원근 — 카메라에 가까울수록 크게
  float w = (uD - p.z) / uD;
  gl_Position = vec4(p.x / uHalf.x, (p.y + uOff) / uHalf.y, -p.z / 2000.0 * w, w);
}`;

const FRAGMENT_SHADER = `
precision highp float;
uniform sampler2D uT0, uT1; uniform float uD, uGlint, uTexel, uCtr, uRad;
varying vec3 vN, vP; varying vec2 vUv; varying float vK;
const vec3 BASE = vec3(1.0, 0.70, 0.10);   // 바탕 노랑
const vec3 HI = vec3(1.0, 0.88, 0.36);     // 솟은 무늬
const vec3 INK = vec3(0.30, 0.13, 0.02);   // 먹선
void main() {
  vec3 N = normalize(vN);
  vec3 V = normalize(vec3(0.0, 0.0, uD) - vP);
  // 밝기를 세 단계로 끊는다. 그늘은 회색이 아니라 따뜻한 주황 갈색으로.
  float l = dot(N, normalize(vec3(-0.45, 0.7, 0.75)));
  float band = l > 0.60 ? 1.0 : (l > 0.22 ? 0.78 : 0.56);
  vec3 tint = mix(vec3(1.0), vec3(1.0, 0.80, 0.55), (1.0 - band) / 0.44);
  vec3 col;
  if (vK < 1.5) {
    // 앞면·뒷면 — 높낮이 지도에서 높이와 경사를 읽는다
    vec2 e = vec2(uTexel, 0.0);
    float h; float hx; float hy;
    if (vK < 0.5) {
      h = texture2D(uT0, vUv).r;
      hx = texture2D(uT0, vUv + e.xy).r - texture2D(uT0, vUv - e.xy).r;
      hy = texture2D(uT0, vUv + e.yx).r - texture2D(uT0, vUv - e.yx).r;
    } else {
      h = texture2D(uT1, vUv).r;
      hx = texture2D(uT1, vUv + e.xy).r - texture2D(uT1, vUv - e.xy).r;
      hy = texture2D(uT1, vUv + e.yx).r - texture2D(uT1, vUv - e.yx).r;
    }
    col = mix(BASE, HI, smoothstep(0.50, 0.56, h)) * band * tint;
    // 솟은 무늬의 경계마다 먹선(그늘 쪽이 조금 더 진하다)
    float edge = smoothstep(0.045, 0.075, length(vec2(hx, hy)));
    col = mix(col, INK, edge * ((hx * -0.6 + hy * 0.8) > 0.0 ? 1.0 : 0.8));
    // 면 가장자리 먹선
    col = mix(col, INK, smoothstep(0.958, 0.966, length(vUv - 0.5) * 2.0));
    // 화면에 고정된 비스듬한 반짝임 두 줄 — 멈춘 뒤에는 한 번 훑고 지나간다
    vec2 sp = (vP.xy - vec2(0.0, uCtr)) / uRad;
    float sv = sp.x * 0.8 + sp.y * 0.6 - (uGlint > 0.001 && uGlint < 0.999 ? mix(-1.9, 1.9, uGlint) : -0.42);
    float shine = step(abs(sv), 0.075) + step(abs(sv - 0.17), 0.028);
    col = mix(col, vec3(1.0, 0.99, 0.9), clamp(shine, 0.0, 1.0) * 0.55 * step(0.59, l));
  } else if (vK < 2.5) {
    // 옆면 — 톱니 대신 굵은 줄무늬
    col = BASE * (0.80 + 0.20 * step(0.0, sin(vUv.x * 6.2831853 * 48.0))) * vec3(1.0, 0.86, 0.7) * band * tint;
  } else {
    // 모서리는 통째로 먹선(동전 윤곽)
    col = INK;
  }
  // 옆으로 돌아간 면의 끝도 먹선으로 닫는다
  col = mix(col, INK, 1.0 - smoothstep(0.14, 0.18, abs(dot(N, V))));
  gl_FragColor = vec4(col, 1.0);
}`;

/** 캔버스에 동전을 그릴 준비를 한다. WebGL 을 못 쓰는 환경이면 null. */
export function createCoinRenderer(
  canvas: HTMLCanvasElement,
  options: CoinOptions,
): CoinRenderer | null {
  const gl = canvas.getContext("webgl", {
    antialias: true,
    alpha: true,
    premultipliedAlpha: false,
  });
  if (!gl) return null;

  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
  };
  const vs = compile(gl.VERTEX_SHADER, VERTEX_SHADER);
  const fs = compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  const program = gl.createProgram();
  if (!vs || !fs || !program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  const mesh = buildMesh(options.radius, options.half);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW);
  const STRIDE = 9 * 4;
  const attrs: Array<[string, number, number]> = [
    ["aP", 3, 0],
    ["aN", 3, 12],
    ["aUv", 2, 24],
    ["aK", 1, 32],
  ];
  for (const [name, count, offset] of attrs) {
    const loc = gl.getAttribLocation(program, name);
    if (loc < 0) continue;
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, count, gl.FLOAT, false, STRIDE, offset);
  }
  const uniform = (name: string) => gl.getUniformLocation(program, name);

  let textures: WebGLTexture[] = [];
  const upload = (team: string) => {
    const size = options.textureSize;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    // 캔버스는 위가 0, WebGL 은 아래가 0 — 뒤집어 올려야 글자가 바로 선다
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      size,
      size,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      paintFace(team, size),
    );
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR_MIPMAP_LINEAR,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  };
  const retexture = () => {
    for (const t of textures) gl.deleteTexture(t);
    textures = [upload(options.teamA), upload(options.teamB)].filter(
      (t): t is WebGLTexture => t !== null,
    );
  };
  retexture();

  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0, 0, 0, 0);
  const vertexCount = mesh.length / 9;
  const rad = (deg: number) => (deg * Math.PI) / 180;
  // 3x3 행렬 곱(행 우선)
  const mul = (a: number[], b: number[]) => {
    const o: number[] = [];
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++)
        o[i * 3 + j] =
          (a[i * 3] ?? 0) * (b[j] ?? 0) +
          (a[i * 3 + 1] ?? 0) * (b[3 + j] ?? 0) +
          (a[i * 3 + 2] ?? 0) * (b[6 + j] ?? 0);
    return o;
  };
  const rotX = (t: number) => {
    const c = Math.cos(t);
    const s = Math.sin(t);
    return [1, 0, 0, 0, c, -s, 0, s, c];
  };
  const rotZ = (t: number) => {
    const c = Math.cos(t);
    const s = Math.sin(t);
    return [c, -s, 0, s, c, 0, 0, 0, 1];
  };

  return {
    retexture,
    draw(spinDeg, lift, scale, glint) {
      // 자세 = 눕힘 · 비틀림 · 뒤집힘
      const m = mul(
        mul(rotX(rad(REST_TILT_DEG)), rotZ(rad(REST_ROLL_DEG))),
        rotX(rad(spinDeg)),
      );
      // WebGL 은 열 우선이라 전치해서 넘긴다
      const columns = [0, 3, 6, 1, 4, 7, 2, 5, 8].map((i) => m[i] ?? 0);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix3fv(uniform("uR"), false, new Float32Array(columns));
      gl.uniform1f(uniform("uS"), scale);
      gl.uniform1f(uniform("uLift"), lift);
      gl.uniform1f(uniform("uCtr"), lift);
      gl.uniform1f(uniform("uRad"), options.radius * scale);
      gl.uniform1f(uniform("uD"), options.distance);
      gl.uniform1f(uniform("uOff"), options.offsetY);
      gl.uniform2f(uniform("uHalf"), options.width / 2, options.height / 2);
      gl.uniform1f(uniform("uGlint"), glint);
      gl.uniform1f(uniform("uTexel"), 1.5 / options.textureSize);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, textures[0] ?? null);
      gl.uniform1i(uniform("uT0"), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, textures[1] ?? null);
      gl.uniform1i(uniform("uT1"), 1);
      gl.drawArrays(gl.TRIANGLES, 0, vertexCount);
    },
    dispose() {
      for (const t of textures) gl.deleteTexture(t);
      textures = [];
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
  };
}

/**
 * 던진 뒤 진행률(0~1)에 따른 동전 자세.
 * 위로 던져 올라갔다 떨어지고(포물선), 닿으면서 살짝 튀고, 마지막에 흔들리다 눕는다.
 */
export function coinPose(
  progress: number,
  endDeg: number,
  liftPx: number,
  bouncePx: number,
): { spinDeg: number; lift: number; scale: number } {
  const u = Math.max(0, Math.min(1, progress));
  let spinDeg: number;
  if (u < 0.84) spinDeg = (endDeg - 22) * (u / 0.84);
  else if (u < 0.91) spinDeg = endDeg - 22 + 35 * ((u - 0.84) / 0.07);
  else if (u < 0.96) spinDeg = endDeg + 13 - 18 * ((u - 0.91) / 0.05);
  else spinDeg = endDeg - 5 + 5 * ((u - 0.96) / 0.04);
  let lift: number;
  if (u < 0.86) {
    const x = u / 0.86;
    lift = liftPx * 4 * x * (1 - x);
  } else {
    lift = bouncePx * Math.sin((Math.PI * (u - 0.86)) / 0.14);
  }
  return { spinDeg, lift, scale: 1 + (0.22 * lift) / liftPx };
}
