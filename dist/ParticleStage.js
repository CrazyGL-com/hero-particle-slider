import { jsx as _jsx } from "react/jsx-runtime";
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from 'react';
import { useHeroAnimationFrame } from '@crazygl/core';
import { useHeroAssetGate } from '@crazygl/core';
const VERT = `#version 300 es
in vec3 a_pos;
in vec3 a_col;
in float a_size;
uniform mat4 u_mvp;
uniform mat4 u_mv;
uniform float u_dpr;
uniform float u_pointScale;
out vec3 v_col;
out float v_fade;
void main() {
	vec4 mv = u_mv * vec4(a_pos, 1.0);
	float depth = -mv.z;                       // positive in front of the camera
	gl_Position = u_mvp * vec4(a_pos, 1.0);
	// Perspective point size: bigger when closer. Near-plane guard avoids blow-up.
	float sz = a_size * u_dpr * u_pointScale * (3.4 / max(depth, 0.25));
	gl_PointSize = clamp(sz, 1.0, 46.0);
	// Atmospheric depth fade: far particles dim toward the background (DOF feel).
	float df = smoothstep(8.5, 2.0, depth);    // 1 near, 0 far
	v_fade = mix(0.28, 1.0, df);
	v_col = a_col;
}`;
const FRAG = `#version 300 es
precision highp float;
in vec3 v_col;
in float v_fade;
out vec4 outColor;
void main() {
	// Soft round sprite with a Gaussian-ish core (premium glow, no hard disc).
	vec2 p = gl_PointCoord * 2.0 - 1.0;
	float r2 = dot(p, p);
	if (r2 > 1.0) discard;
	float a = exp(-r2 * 2.4) * v_fade;
	// Output straight colour; additive blend (SRC_ALPHA, ONE) stacks the glow.
	outColor = vec4(v_col, a);
}`;
const LINE_VERT = `#version 300 es
in vec3 a_pos;
uniform mat4 u_mvp;
uniform mat4 u_mv;
out float v_fade;
void main() {
	vec4 mv = u_mv * vec4(a_pos, 1.0);
	gl_Position = u_mvp * vec4(a_pos, 1.0);
	v_fade = smoothstep(9.0, 2.5, -mv.z);
}`;
const LINE_FRAG = `#version 300 es
precision highp float;
in float v_fade;
uniform vec3 u_col;
out vec4 outColor;
void main() { outColor = vec4(u_col, 0.10 * v_fade); }`;
/* ── tiny smooth value noise (CPU, for shimmer + wave flow) ───────────────── */
function hash2(x, y) {
    let h = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
    return (h - Math.floor(h)) * 2 - 1; // -1..1
}
function vnoise(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash2(xi, yi), b = hash2(xi + 1, yi);
    const c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function hexToRgb(hex) {
    const h = String(hex || '').replace('#', '').trim();
    const f = h.length === 3 ? h.split('').map((x) => x + x).join('') : h.padEnd(6, '0').slice(0, 6);
    const n = parseInt(f, 16);
    if (!Number.isFinite(n))
        return [1, 1, 1];
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
function compile(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        console.error('[particle-slider]', gl.getShaderInfoLog(sh));
        return null;
    }
    return sh;
}
function program(gl, vs, fs) {
    const v = compile(gl, gl.VERTEX_SHADER, vs);
    const f = compile(gl, gl.FRAGMENT_SHADER, fs);
    if (!v || !f)
        return null;
    const p = gl.createProgram();
    gl.attachShader(p, v);
    gl.attachShader(p, f);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        console.error('[particle-slider] link', gl.getProgramInfoLog(p));
        return null;
    }
    return p;
}
/* ── matrices (column-major, like GL) ────────────────────────────────────── */
function perspective(out, fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    out.fill(0);
    out[0] = f / aspect;
    out[5] = f;
    out[10] = (far + near) * nf;
    out[11] = -1;
    out[14] = 2 * far * near * nf;
}
function mul(out, a, b) {
    for (let i = 0; i < 4; i++) {
        const ai0 = a[i], ai1 = a[i + 4], ai2 = a[i + 8], ai3 = a[i + 12];
        out[i] = ai0 * b[0] + ai1 * b[1] + ai2 * b[2] + ai3 * b[3];
        out[i + 4] = ai0 * b[4] + ai1 * b[5] + ai2 * b[6] + ai3 * b[7];
        out[i + 8] = ai0 * b[8] + ai1 * b[9] + ai2 * b[10] + ai3 * b[11];
        out[i + 12] = ai0 * b[12] + ai1 * b[13] + ai2 * b[14] + ai3 * b[15];
    }
}
// model = translate(ox,oy,0) · rotateY(yaw) · rotateX(pitch)
function modelMatrix(out, yaw, pitch, ox, oy) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cx = Math.cos(pitch), sx = Math.sin(pitch);
    out[0] = cy;
    out[1] = sy * sx;
    out[2] = -sy * cx;
    out[3] = 0;
    out[4] = 0;
    out[5] = cx;
    out[6] = sx;
    out[7] = 0;
    out[8] = sy;
    out[9] = -cy * sx;
    out[10] = cy * cx;
    out[11] = 0;
    out[12] = ox;
    out[13] = oy;
    out[14] = 0;
    out[15] = 1;
}
const FORMATIONS = ['sphere', 'galaxy', 'wave', 'vortex', 'logo', 'neural', 'cube', 'rings', 'terrain', 'image',
    'extruded-text', 'matrix', 'helix', 'torus-knot', 'globe'];
export default function ParticleStage(props) {
    const canvasRef = React.useRef(null);
    const globalPointer = React.useRef({ x: 0, y: 0, moved: false });
    const st = React.useRef(null);
    const [assetReady, setAssetReady] = React.useState(false);
    useHeroAssetGate(assetReady);
    // Window-level pointer so the field reacts anywhere on the page.
    React.useEffect(() => {
        const onMove = (e) => {
            globalPointer.current.x = e.clientX;
            globalPointer.current.y = e.clientY;
            globalPointer.current.moved = true;
        };
        window.addEventListener('pointermove', onMove, { passive: true });
        return () => window.removeEventListener('pointermove', onMove);
    }, []);
    /* ── init GL + allocate particle buffers once ──────────────────────────── */
    React.useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas)
            return;
        const gl = canvas.getContext('webgl2', { antialias: false, alpha: true, premultipliedAlpha: false });
        if (!gl) {
            console.error('[particle-slider] no webgl2');
            return;
        }
        const prog = program(gl, VERT, FRAG);
        const lineProg = program(gl, LINE_VERT, LINE_FRAG);
        if (!prog || !lineProg)
            return;
        const count = Math.max(400, Math.min(10000, Math.round(props.particleCount) || 2600));
        const rnd = mulberry32(0x9e3779b1 ^ count);
        const pos = new Float32Array(count * 3);
        const vel = new Float32Array(count * 3);
        const target = new Float32Array(count * 3);
        const col = new Float32Array(count * 3);
        const tcol = new Float32Array(count * 3);
        const size = new Float32Array(count);
        // per-particle stable randoms for variation
        const pr = new Float32Array(count * 4);
        for (let i = 0; i < count; i++) {
            pr[i * 4] = rnd();
            pr[i * 4 + 1] = rnd();
            pr[i * 4 + 2] = rnd();
            pr[i * 4 + 3] = rnd();
            // start as a soft random cloud so the first formation assembles in
            const a = rnd() * Math.PI * 2, b = Math.acos(rnd() * 2 - 1), r = 1.6 + rnd() * 1.2;
            pos[i * 3] = Math.sin(b) * Math.cos(a) * r;
            pos[i * 3 + 1] = Math.cos(b) * r;
            pos[i * 3 + 2] = Math.sin(b) * Math.sin(a) * r;
            size[i] = 0.6 + pr[i * 4] * 0.9;
            col[i * 3] = 0.7;
            col[i * 3 + 1] = 0.8;
            col[i * 3 + 2] = 1.0;
        }
        // GL buffers
        const posBuf = gl.createBuffer();
        const colBuf = gl.createBuffer();
        const sizeBuf = gl.createBuffer();
        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
        gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
        const aPos = gl.getAttribLocation(prog, 'a_pos');
        gl.enableVertexAttribArray(aPos);
        gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, colBuf);
        gl.bufferData(gl.ARRAY_BUFFER, col, gl.DYNAMIC_DRAW);
        const aCol = gl.getAttribLocation(prog, 'a_col');
        gl.enableVertexAttribArray(aCol);
        gl.vertexAttribPointer(aCol, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, sizeBuf);
        gl.bufferData(gl.ARRAY_BUFFER, size, gl.DYNAMIC_DRAW);
        const aSize = gl.getAttribLocation(prog, 'a_size');
        gl.enableVertexAttribArray(aSize);
        gl.vertexAttribPointer(aSize, 1, gl.FLOAT, false, 0, 0);
        gl.bindVertexArray(null);
        // line buffer for the neural formation (bounded edge set)
        const lineBuf = gl.createBuffer();
        const lineVao = gl.createVertexArray();
        gl.bindVertexArray(lineVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, lineBuf);
        const MAX_EDGES = 420;
        const lineVerts = new Float32Array(MAX_EDGES * 6);
        gl.bufferData(gl.ARRAY_BUFFER, lineVerts, gl.DYNAMIC_DRAW);
        const aLPos = gl.getAttribLocation(lineProg, 'a_pos');
        gl.enableVertexAttribArray(aLPos);
        gl.vertexAttribPointer(aLPos, 3, gl.FLOAT, false, 0, 0);
        gl.bindVertexArray(null);
        const U = (p, n) => gl.getUniformLocation(p, n);
        st.current = {
            gl, prog, lineProg, vao, lineVao, posBuf, colBuf, sizeBuf, lineBuf,
            u: {
                mvp: U(prog, 'u_mvp'), mv: U(prog, 'u_mv'), dpr: U(prog, 'u_dpr'), pointScale: U(prog, 'u_pointScale'),
                lmvp: U(lineProg, 'u_mvp'), lmv: U(lineProg, 'u_mv'), lcol: U(lineProg, 'u_col'),
            },
            count, pos, vel, target, col, tcol, size, pr,
            lineVerts, edges: new Int32Array(0), edgeCount: 0, MAX_EDGES,
            yaw: 0, pPitch: 0, pYaw: 0,
            offX: 0, offY: 0, // eased viz offset (opposite the text)
            energy: 1.2, // morph turbulence (decays); 1.2 = assemble-in burst
            curViz: '', flow: 'none',
            smP: { x: 0.5, y: 0.5, active: 0 },
            mvp: new Float32Array(16), mv: new Float32Array(16),
            proj: new Float32Array(16), view: new Float32Array(16), model: new Float32Array(16),
            tmp: new Float32Array(16),
            accent: hexToRgb(props.accent), base: hexToRgb(props.baseColor),
            needTargets: true,
            imgPts: null, imgCols: null,
            textPts: null,
        };
        // view matrix: camera at (0,0,camZ) looking down -z
        const camZ = 4.2;
        st.current.view.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -camZ, 1]);
        return () => {
            gl.deleteBuffer(posBuf);
            gl.deleteBuffer(colBuf);
            gl.deleteBuffer(sizeBuf);
            gl.deleteBuffer(lineBuf);
            gl.deleteVertexArray(vao);
            gl.deleteVertexArray(lineVao);
            gl.deleteProgram(prog);
            gl.deleteProgram(lineProg);
            st.current = null;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [props.particleCount]);
    /* ── (re)build targets when the formation / accent / inputs change ─────── */
    React.useEffect(() => {
        const s = st.current;
        if (!s)
            return;
        s.accent = hexToRgb(props.accent);
        s.base = hexToRgb(props.baseColor);
        s.needTargets = true;
        s.pendingViz = props.viz;
    }, [props.viz, props.accent, props.baseColor, props.logoText]);
    // Sample the mask image → point list (async), then flag a rebuild.
    React.useEffect(() => {
        const s = st.current;
        if (!s || !props.maskImage) {
            setAssetReady(true);
            return;
        }
        let cancelled = false;
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
            if (cancelled)
                return;
            const W = 200, H = Math.max(1, Math.round(W * (img.naturalHeight || 1) / (img.naturalWidth || 1)));
            const cv = document.createElement('canvas');
            cv.width = W;
            cv.height = H;
            const ctx = cv.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(img, 0, 0, W, H);
            let data;
            try {
                data = ctx.getImageData(0, 0, W, H).data;
            }
            catch {
                setAssetReady(true);
                return;
            }
            const pts = [], cols = [];
            const aspect = W / H;
            for (let y = 0; y < H; y++)
                for (let x = 0; x < W; x++) {
                    const idx = (y * W + x) * 4;
                    const a = data[idx + 3];
                    const lum = (data[idx] + data[idx + 1] + data[idx + 2]) / 765;
                    if (a > 70 && lum > 0.12) {
                        pts.push((x / W - 0.5) * 2.2 * aspect, -(y / H - 0.5) * 2.2, (Math.random() - 0.5) * 0.12);
                        cols.push(data[idx] / 255, data[idx + 1] / 255, data[idx + 2] / 255);
                    }
                }
            // shuffle so high counts don't truncate the bottom of the image
            const n = pts.length / 3;
            for (let i = n - 1; i > 0; i--) {
                const j = (Math.random() * (i + 1)) | 0;
                for (let k = 0; k < 3; k++) {
                    const t = pts[i * 3 + k];
                    pts[i * 3 + k] = pts[j * 3 + k];
                    pts[j * 3 + k] = t;
                    const c = cols[i * 3 + k];
                    cols[i * 3 + k] = cols[j * 3 + k];
                    cols[j * 3 + k] = c;
                }
            }
            s.imgPts = new Float32Array(pts);
            s.imgCols = new Float32Array(cols);
            if (s.pendingViz === 'image' || props.viz === 'image')
                s.needTargets = true;
            setAssetReady(true);
        };
        img.onerror = () => { if (!cancelled)
            setAssetReady(true); };
        img.src = props.maskImage;
        return () => { cancelled = true; };
    }, [props.maskImage, props.viz]);
    useHeroAnimationFrame(props.rootRef, ({ delta, elapsed }) => {
        const s = st.current;
        if (!s)
            return;
        const gl = s.gl;
        const canvas = canvasRef.current;
        const reduced = props.reducedMotion;
        const dt = Math.min(0.05, Math.max(0.001, delta));
        const width = Math.max(1, Math.floor(props.size.width || canvas.clientWidth || 1));
        const height = Math.max(1, Math.floor(props.size.height || canvas.clientHeight || 1));
        const dpr = Math.min(2, props.size.dpr || window.devicePixelRatio || 1);
        const bw = Math.round(width * dpr), bh = Math.round(height * dpr);
        if (canvas.width !== bw || canvas.height !== bh) {
            canvas.width = bw;
            canvas.height = bh;
            gl.viewport(0, 0, bw, bh);
        }
        // (re)build targets if the slide / formation changed
        if (s.needTargets) {
            buildTargets(s, s.pendingViz || props.viz, props, reduced);
            s.needTargets = false;
            s.curViz = s.pendingViz || props.viz;
            if (!reduced)
                s.energy = Math.max(s.energy, 1.0); // turbulence burst on morph
        }
        // pointer → smoothed 0..1, then unproject to LOCAL space on the z=0 plane
        const bounds = s.rootRef ? s.rootRef.getBoundingClientRect?.() : props.rootRef.current?.getBoundingClientRect();
        const gp = globalPointer.current;
        let tx = 0.5, ty = 0.5, active = 0;
        if (bounds && gp.moved) {
            tx = (gp.x - bounds.left) / Math.max(1, width);
            ty = (gp.y - bounds.top) / Math.max(1, height);
            active = 1;
        }
        else if (typeof props.input?.x === 'number') {
            tx = props.input.x;
            ty = props.input.y;
            active = props.input.active ? 1 : 0;
        }
        const sm = s.smP;
        const pk = 1 - Math.exp(-dt / 0.05);
        sm.x += (tx - sm.x) * pk;
        sm.y += (ty - sm.y) * pk;
        sm.active += (active - sm.active) * pk;
        // ── orientation: slow yaw + pointer parallax ──────────────────────────
        const aspect = bw / Math.max(1, bh);
        const rot = reduced ? 0 : (props.rotationSpeed ?? 0.5);
        s.yaw += dt * 0.18 * rot;
        // parallax targets from pointer (small tilt)
        const tgtPYaw = (sm.x - 0.5) * 0.55 * (reduced ? 0 : 1);
        const tgtPPitch = (sm.y - 0.5) * 0.4 * (reduced ? 0 : 1);
        s.pYaw += (tgtPYaw - s.pYaw) * (1 - Math.exp(-dt / 0.22));
        s.pPitch += (tgtPPitch - s.pPitch) * (1 - Math.exp(-dt / 0.22));
        // Ease the viz offset (the formation sits OPPOSITE the slide's text).
        const offEase = 1 - Math.exp(-dt / 0.35);
        s.offX += ((props.offsetX || 0) - s.offX) * offEase;
        s.offY += ((props.offsetY || 0) - s.offY) * offEase;
        // Base viewing tilt so planar formations (galaxy / wave / terrain / rings)
        // present their FACE to the camera instead of rendering edge-on.
        const basePitch = 0.42;
        const totalPitch = basePitch + s.pPitch;
        modelMatrix(s.model, s.yaw + s.pYaw, totalPitch, s.offX, s.offY);
        perspective(s.proj, 0.95, aspect, 0.1, 100);
        mul(s.tmp, s.view, s.model); // model-view
        s.mv.set(s.tmp);
        mul(s.mvp, s.proj, s.tmp);
        // ── Cursor as a RAY (camera → cursor) transformed into LOCAL space ──────
        // Previous code intersected a single z=0 plane, so only the equator of a
        // sphere reacted — the front/back face (high |z|) sat far from that plane
        // point and ignored the cursor. Treating the cursor as the full camera ray
        // and using each particle's PERPENDICULAR distance to it makes the whole
        // silhouette under the cursor respond, front face included.
        const camZ = 4.2;
        const tanHalf = Math.tan(0.95 / 2);
        const ndcX = sm.x * 2 - 1, ndcY = -(sm.y * 2 - 1);
        let dwx = ndcX * tanHalf * aspect, dwy = ndcY * tanHalf, dwz = -1;
        const dlen = Math.hypot(dwx, dwy, dwz);
        dwx /= dlen;
        dwy /= dlen;
        dwz /= dlen;
        // R^-1 = R^T (rotation is orthonormal) read straight from the model matrix.
        const m = s.model;
        const ox0 = -s.offX, oy0 = -s.offY, oz0 = camZ; // camera minus offset (world)
        const Olx = m[0] * ox0 + m[1] * oy0 + m[2] * oz0;
        const Oly = m[4] * ox0 + m[5] * oy0 + m[6] * oz0;
        const Olz = m[8] * ox0 + m[9] * oy0 + m[10] * oz0;
        const Dlx = m[0] * dwx + m[1] * dwy + m[2] * dwz;
        const Dly = m[4] * dwx + m[5] * dwy + m[6] * dwz;
        const Dlz = m[8] * dwx + m[9] * dwy + m[10] * dwz;
        // ── simulate ──────────────────────────────────────────────────────────
        const { pos, vel, target, col, tcol, pr, count } = s;
        const energy = s.energy;
        const flow = s.flow;
        const stiff = 26.0; // spring stiffness
        const damp = 2 * Math.sqrt(stiff) * 0.92; // ~critically damped
        const colK = 1 - Math.exp(-dt / 0.5);
        const tsec = elapsed;
        const pMode = props.pointerMode || 'magnetic';
        const pStr = (props.pointerStrength ?? 1) * sm.active;
        const pRad = Math.max(0.15, props.pointerRadius ?? 0.6);
        const pRad2 = pRad * pRad;
        const shimmer = reduced ? 0 : 0.5 + energy * 1.2; // aliveness
        for (let i = 0; i < count; i++) {
            const i3 = i * 3;
            let px = pos[i3], py = pos[i3 + 1], pz = pos[i3 + 2];
            let vx = vel[i3], vy = vel[i3 + 1], vz = vel[i3 + 2];
            const tgx = target[i3], tgy = target[i3 + 1], tgz = target[i3 + 2];
            // critically-damped spring to target
            let ax = (tgx - px) * stiff - vx * damp;
            let ay = (tgy - py) * stiff - vy * damp;
            let az = (tgz - pz) * stiff - vz * damp;
            // always-on shimmer + morph turbulence (curl-ish from value noise)
            if (shimmer > 0.001) {
                const r0 = pr[i * 4], r1 = pr[i * 4 + 1];
                const nx = vnoise(py * 1.5 + tsec * 0.4 + r0 * 9.0, pz * 1.5);
                const ny = vnoise(pz * 1.5 + tsec * 0.35 + r1 * 9.0, px * 1.5);
                const nz = vnoise(px * 1.5 + tsec * 0.45, py * 1.5 + r0 * 9.0);
                ax += nx * shimmer;
                ay += ny * shimmer;
                az += nz * shimmer;
            }
            // formation flow (liquid wave / vortex swirl / matrix drift)
            if (flow === 'wave') {
                const surf = 0.32 * vnoise(px * 1.1 + tsec * 0.5, pz * 1.1 - tsec * 0.35);
                ay += (tgy + surf - py) * 10.0;
            }
            else if (flow === 'swirl' && !reduced) {
                // gentle tangential spin around the z axis (vortex)
                ax += -py * 2.2 - px * 0.4;
                ay += px * 2.2 - py * 0.4;
            }
            else if (flow === 'fall' && !reduced) {
                // vertical shimmer per column (matrix rain — bounded, no wrap streaks)
                const bob = 0.16 * vnoise(px * 3.0 + tsec * 1.5, px * 0.5);
                ay += (tgy + bob - py) * 7.0;
            }
            // pointer force field — PERPENDICULAR distance to the cursor ray, so the
            // whole silhouette under the cursor reacts (front face + back face).
            if (pStr > 0.001) {
                const vx2 = px - Olx, vy2 = py - Oly, vz2 = pz - Olz;
                const tdot = vx2 * Dlx + vy2 * Dly + vz2 * Dlz; // projection onto the ray
                const perpx = vx2 - Dlx * tdot, perpy = vy2 - Dly * tdot, perpz = vz2 - Dlz * tdot;
                const d2 = perpx * perpx + perpy * perpy + perpz * perpz;
                if (d2 < pRad2) {
                    const d = Math.sqrt(d2) + 1e-4;
                    const fall = (1 - d2 / pRad2);
                    const f = fall * fall * 52 * pStr;
                    const nx2 = perpx / d, ny2 = perpy / d, nz2 = perpz / d; // away from the ray
                    if (pMode === 'repel') {
                        ax += nx2 * f;
                        ay += ny2 * f;
                        az += nz2 * f;
                    }
                    else if (pMode === 'attract') {
                        ax -= nx2 * f * 0.75;
                        ay -= ny2 * f * 0.75;
                        az -= nz2 * f * 0.75;
                    }
                    else { // magnetic: swirl around the ray axis (tangent = ray × perp)
                        const tx = Dly * nz2 - Dlz * ny2, ty = Dlz * nx2 - Dlx * nz2, tz = Dlx * ny2 - Dly * nx2;
                        ax += tx * f * 0.95 + nx2 * f * 0.18;
                        ay += ty * f * 0.95 + ny2 * f * 0.18;
                        az += tz * f * 0.95 + nz2 * f * 0.18;
                    }
                }
            }
            vx += ax * dt;
            vy += ay * dt;
            vz += az * dt;
            px += vx * dt;
            py += vy * dt;
            pz += vz * dt;
            pos[i3] = px;
            pos[i3 + 1] = py;
            pos[i3 + 2] = pz;
            vel[i3] = vx;
            vel[i3 + 1] = vy;
            vel[i3 + 2] = vz;
            // ease colour toward target colour
            col[i3] += (tcol[i3] - col[i3]) * colK;
            col[i3 + 1] += (tcol[i3 + 1] - col[i3 + 1]) * colK;
            col[i3 + 2] += (tcol[i3 + 2] - col[i3 + 2]) * colK;
        }
        // decay morph turbulence
        s.energy = Math.max(0, s.energy - dt * 0.9);
        // ── draw ───────────────────────────────────────────────────────────────
        const [bt0, bt1, bt2] = hexToRgb(props.bgTop);
        const [bb0, bb1, bb2] = hexToRgb(props.bgBottom);
        if (props.transparent)
            gl.clearColor(0, 0, 0, 0);
        else
            gl.clearColor((bt0 + bb0) * 0.5 * 0.25, (bt1 + bb1) * 0.5 * 0.25, (bt2 + bb2) * 0.5 * 0.25, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE); // additive glow
        gl.disable(gl.DEPTH_TEST);
        // neural connection lines (under the points)
        if (s.flow === 'neural-lines' && s.edgeCount > 0) {
            const lv = s.lineVerts;
            for (let e = 0; e < s.edgeCount; e++) {
                const a = s.edges[e * 2], b = s.edges[e * 2 + 1];
                lv[e * 6] = pos[a * 3];
                lv[e * 6 + 1] = pos[a * 3 + 1];
                lv[e * 6 + 2] = pos[a * 3 + 2];
                lv[e * 6 + 3] = pos[b * 3];
                lv[e * 6 + 4] = pos[b * 3 + 1];
                lv[e * 6 + 5] = pos[b * 3 + 2];
            }
            gl.useProgram(s.lineProg);
            gl.uniformMatrix4fv(s.u.lmvp, false, s.mvp);
            gl.uniformMatrix4fv(s.u.lmv, false, s.mv);
            gl.uniform3f(s.u.lcol, s.accent[0], s.accent[1], s.accent[2]);
            gl.bindVertexArray(s.lineVao);
            gl.bindBuffer(gl.ARRAY_BUFFER, s.lineBuf);
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, lv, 0, s.edgeCount * 6);
            gl.drawArrays(gl.LINES, 0, s.edgeCount * 2);
            gl.bindVertexArray(null);
        }
        // points
        gl.useProgram(s.prog);
        gl.uniformMatrix4fv(s.u.mvp, false, s.mvp);
        gl.uniformMatrix4fv(s.u.mv, false, s.mv);
        gl.uniform1f(s.u.dpr, dpr);
        gl.uniform1f(s.u.pointScale, Math.max(0.3, props.particleSize ?? 1));
        gl.bindVertexArray(s.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, s.posBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, pos);
        gl.bindBuffer(gl.ARRAY_BUFFER, s.colBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, col);
        gl.drawArrays(gl.POINTS, 0, count);
        gl.bindVertexArray(null);
    });
    return _jsx("canvas", { ref: canvasRef, className: "cps-canvas", "aria-hidden": "true" });
}
/* ── formation builders: fill target[], tcol[], set s.flow ────────────────── */
function buildTargets(s, viz, props, reduced) {
    const { count, target, tcol, pr } = s;
    const accent = hexToRgb(props.accent);
    const base = hexToRgb(props.baseColor);
    s.flow = 'none';
    s.edgeCount = 0;
    const key = FORMATIONS.includes(viz) ? viz : 'sphere';
    const setCol = (i, r, g, b) => { tcol[i * 3] = r; tcol[i * 3 + 1] = g; tcol[i * 3 + 2] = b; };
    const lerpCol = (i, t) => setCol(i, base[0] + (accent[0] - base[0]) * t, base[1] + (accent[1] - base[1]) * t, base[2] + (accent[2] - base[2]) * t);
    if (key === 'sphere') {
        const R = 1.25, GA = Math.PI * (1 + Math.sqrt(5));
        for (let i = 0; i < count; i++) {
            const phi = Math.acos(1 - 2 * (i + 0.5) / count), th = GA * i;
            const sp = Math.sin(phi);
            target[i * 3] = sp * Math.cos(th) * R;
            target[i * 3 + 1] = Math.cos(phi) * R;
            target[i * 3 + 2] = sp * Math.sin(th) * R;
            lerpCol(i, 0.25 + pr[i * 4] * 0.5);
        }
    }
    else if (key === 'galaxy') {
        const arms = 4, twist = 2.6, Rmax = 1.7;
        for (let i = 0; i < count; i++) {
            const arm = i % arms;
            const rr = Math.pow(pr[i * 4], 0.62) * Rmax;
            const ang = (arm / arms) * Math.PI * 2 + rr * twist + (pr[i * 4 + 1] - 0.5) * 0.5;
            const thick = (0.14 + 0.5 / (1 + rr * 3)) * (pr[i * 4 + 2] - 0.5);
            target[i * 3] = Math.cos(ang) * rr;
            target[i * 3 + 1] = thick;
            target[i * 3 + 2] = Math.sin(ang) * rr;
            const core = 1 - Math.min(1, rr / Rmax);
            // warm bright core → cool accent arms
            setCol(i, 1.0 * core + accent[0] * (1 - core), (0.85 * core + accent[1] * (1 - core)), (0.7 * core + accent[2] * (1 - core)));
        }
    }
    else if (key === 'wave' || key === 'terrain') {
        s.flow = key === 'wave' ? 'wave' : 'none';
        const N = Math.ceil(Math.sqrt(count)), span = 2.6;
        for (let i = 0; i < count; i++) {
            const gx = (i % N) / (N - 1), gz = Math.floor(i / N) / Math.max(1, Math.ceil(count / N) - 1);
            const x = (gx - 0.5) * span, z = (gz - 0.5) * span;
            let y;
            if (key === 'terrain')
                y = 0.5 * vnoise(x * 1.1, z * 1.1) + 0.25 * vnoise(x * 2.4 + 5, z * 2.4 + 5);
            else
                y = 0.0; // wave height comes from the flow term
            target[i * 3] = x;
            target[i * 3 + 1] = y - 0.1;
            target[i * 3 + 2] = z;
            const h = key === 'terrain' ? (y + 0.6) / 1.2 : 0.5;
            lerpCol(i, 0.2 + h * 0.7);
        }
    }
    else if (key === 'vortex') {
        s.flow = 'swirl';
        for (let i = 0; i < count; i++) {
            const u = i / count;
            const ang = pr[i * 4] * Math.PI * 2 + u * 14;
            const r = 0.25 + (1 - u) * 1.2 + pr[i * 4 + 1] * 0.12;
            const depth = (u - 0.5) * 2.6;
            target[i * 3] = Math.cos(ang) * r;
            target[i * 3 + 1] = Math.sin(ang) * r;
            target[i * 3 + 2] = depth;
            lerpCol(i, 0.3 + (1 - u) * 0.6);
        }
    }
    else if (key === 'cube') {
        // points on the 12 edges of a cube lattice
        const R = 1.15;
        for (let i = 0; i < count; i++) {
            const edge = i % 12, u = pr[i * 4] * 2 - 1;
            const cz = [[-1, -1, -1, 1, -1, -1], [-1, 1, -1, 1, 1, -1], [-1, -1, 1, 1, -1, 1], [-1, 1, 1, 1, 1, 1], // x edges
                [-1, -1, -1, -1, 1, -1], [1, -1, -1, 1, 1, -1], [-1, -1, 1, -1, 1, 1], [1, -1, 1, 1, 1, 1], // y edges
                [-1, -1, -1, -1, -1, 1], [1, -1, -1, 1, -1, 1], [-1, 1, -1, -1, 1, 1], [1, 1, -1, 1, 1, 1]][edge]; // z edges
            const j = (pr[i * 4 + 1] < 0.12) ? 0 : 1; // a few interior nodes too
            const t = j === 0 ? (pr[i * 4 + 2]) : (u * 0.5 + 0.5);
            target[i * 3] = (cz[0] + (cz[3] - cz[0]) * t) * R + (pr[i * 4 + 2] - 0.5) * 0.02;
            target[i * 3 + 1] = (cz[1] + (cz[4] - cz[1]) * t) * R;
            target[i * 3 + 2] = (cz[2] + (cz[5] - cz[2]) * t) * R;
            lerpCol(i, 0.55 + pr[i * 4] * 0.3);
        }
    }
    else if (key === 'rings') {
        const ringCount = 3;
        const tilts = [[0, 0], [1.1, 0.4], [-0.7, 1.0]];
        for (let i = 0; i < count; i++) {
            const ri = i % ringCount, [tx, tz] = tilts[ri];
            const ang = (i / count) * Math.PI * 2 * 7 + ri;
            const R = 1.05 + ri * 0.12;
            let x = Math.cos(ang) * R, y = Math.sin(ang) * R, z = (pr[i * 4] - 0.5) * 0.04;
            // tilt the ring
            const ny = y * Math.cos(tx) - z * Math.sin(tx);
            let nz = y * Math.sin(tx) + z * Math.cos(tx);
            const nx = x * Math.cos(tz) - ny * Math.sin(tz);
            const ny2 = x * Math.sin(tz) + ny * Math.cos(tz);
            target[i * 3] = nx;
            target[i * 3 + 1] = ny2;
            target[i * 3 + 2] = nz;
            lerpCol(i, 0.4 + ri * 0.18);
        }
    }
    else if (key === 'neural') {
        // sparse 3D cloud + bounded nearest-neighbour edges
        const R = 1.5;
        for (let i = 0; i < count; i++) {
            const a = pr[i * 4] * Math.PI * 2, b = Math.acos(pr[i * 4 + 1] * 2 - 1), r = Math.pow(pr[i * 4 + 2], 0.5) * R;
            target[i * 3] = Math.sin(b) * Math.cos(a) * r;
            target[i * 3 + 1] = Math.cos(b) * r;
            target[i * 3 + 2] = Math.sin(b) * Math.sin(a) * r;
            lerpCol(i, 0.3 + pr[i * 4 + 3] * 0.5);
        }
        // build a bounded edge set from a node subset (cheap, premium-sparse)
        const nodeStride = Math.max(1, Math.floor(count / 240));
        const edges = [];
        for (let i = 0; i < count && edges.length < s.MAX_EDGES * 2; i += nodeStride) {
            let bestJ = -1, bestD = 0.42 * 0.42;
            for (let j = i + nodeStride; j < Math.min(count, i + nodeStride * 30); j += nodeStride) {
                const dx = target[i * 3] - target[j * 3], dy = target[i * 3 + 1] - target[j * 3 + 1], dz = target[i * 3 + 2] - target[j * 3 + 2];
                const d2 = dx * dx + dy * dy + dz * dz;
                if (d2 < bestD) {
                    bestD = d2;
                    bestJ = j;
                }
            }
            if (bestJ >= 0)
                edges.push(i, bestJ);
        }
        s.edges = new Int32Array(edges);
        s.edgeCount = Math.min(s.MAX_EDGES, edges.length / 2);
        s.flow = 'neural-lines';
    }
    else if (key === 'logo' || key === 'extruded-text' || (key === 'image' && !s.imgPts)) {
        // rasterise text to points (also the fallback when an image hasn't loaded).
        // 'extruded-text' gives it real 3D depth instead of a flat sheet.
        const pts = textToPoints(props.logoText || 'CrazyGL');
        const n = pts.length / 2;
        const depth = key === 'extruded-text' ? 0.6 : 0.08;
        for (let i = 0; i < count; i++) {
            const k = (i % n) * 2;
            target[i * 3] = pts[k];
            target[i * 3 + 1] = pts[k + 1];
            target[i * 3 + 2] = (pr[i * 4] - 0.5) * depth;
            // extruded: face particles (|z| large) brighter, interior dimmer for form
            const face = key === 'extruded-text' ? 0.4 + Math.abs(pr[i * 4] - 0.5) * 1.0 : 0.55 + pr[i * 4 + 1] * 0.4;
            lerpCol(i, Math.min(1, face));
        }
        s.textPts = pts;
    }
    else if (key === 'helix') {
        // DNA-style double helix along Y, with rungs between the two strands
        const turns = 4.6, R = 0.5, H = 1.35;
        for (let i = 0; i < count; i++) {
            const t = i / count;
            const y = (t - 0.5) * 2 * H;
            const ang = y * turns;
            const kind = pr[i * 4]; // <0.42 strand A, <0.84 strand B, else rung
            if (kind < 0.84) {
                const phase = kind < 0.42 ? 0 : Math.PI;
                target[i * 3] = Math.cos(ang + phase) * R;
                target[i * 3 + 1] = y;
                target[i * 3 + 2] = Math.sin(ang + phase) * R;
                lerpCol(i, kind < 0.42 ? 0.85 : 0.5);
            }
            else {
                const rt = pr[i * 4 + 1];
                const ax2 = Math.cos(ang) * R, az2 = Math.sin(ang) * R;
                const bx2 = Math.cos(ang + Math.PI) * R, bz2 = Math.sin(ang + Math.PI) * R;
                target[i * 3] = ax2 + (bx2 - ax2) * rt;
                target[i * 3 + 1] = y;
                target[i * 3 + 2] = az2 + (bz2 - az2) * rt;
                lerpCol(i, 0.2 + pr[i * 4 + 2] * 0.2);
            }
        }
    }
    else if (key === 'torus-knot') {
        // parametric (p,q) torus knot — an elegant glowing ribbon
        const p2 = 2, q2 = 3, R = 0.82, rr = 0.34;
        for (let i = 0; i < count; i++) {
            const t = (i / count) * Math.PI * 2;
            const cq = Math.cos(q2 * t), sq = Math.sin(q2 * t);
            const rad = R + rr * cq;
            const jit = (pr[i * 4] - 0.5) * 0.1;
            target[i * 3] = rad * Math.cos(p2 * t) + jit;
            target[i * 3 + 1] = rad * Math.sin(p2 * t) + (pr[i * 4 + 1] - 0.5) * 0.1;
            target[i * 3 + 2] = rr * sq + (pr[i * 4 + 2] - 0.5) * 0.1;
            lerpCol(i, 0.3 + 0.5 * (0.5 + 0.5 * Math.sin(t * 3.0)));
        }
    }
    else if (key === 'globe') {
        // wireframe lat/long globe — particles snap to grid lines, not random
        const R = 1.25, nLat = 13, nLong = 22;
        for (let i = 0; i < count; i++) {
            let lat, lon;
            if (pr[i * 4] < 0.5) {
                lat = (Math.floor(pr[i * 4 + 1] * nLat) / (nLat - 1) - 0.5) * Math.PI;
                lon = pr[i * 4 + 2] * Math.PI * 2;
            }
            else {
                lon = Math.floor(pr[i * 4 + 1] * nLong) / nLong * Math.PI * 2;
                lat = (pr[i * 4 + 2] - 0.5) * Math.PI;
            }
            const cl = Math.cos(lat);
            target[i * 3] = cl * Math.cos(lon) * R;
            target[i * 3 + 1] = Math.sin(lat) * R;
            target[i * 3 + 2] = cl * Math.sin(lon) * R;
            lerpCol(i, 0.35 + pr[i * 4 + 3] * 0.4);
        }
    }
    else if (key === 'matrix') {
        // a wall of vertical data columns (code-matrix); subtle downward drift
        s.flow = 'fall';
        const nCols = Math.max(10, Math.round(Math.sqrt(count) * 1.5));
        for (let i = 0; i < count; i++) {
            const col = i % nCols;
            const colSeed = hash2(col * 1.7, 3.1) * 0.5 + 0.5;
            const x = (col / (nCols - 1) - 0.5) * 2.9;
            const y = (pr[i * 4] - 0.5) * 2.5;
            target[i * 3] = x;
            target[i * 3 + 1] = y;
            target[i * 3 + 2] = (colSeed - 0.5) * 0.5 + (pr[i * 4 + 2] - 0.5) * 0.1;
            // brighter "head" cells scattered down each column
            const head = pr[i * 4 + 1] > 0.86 ? 1.0 : 0.35 + pr[i * 4 + 3] * 0.25;
            lerpCol(i, head);
        }
    }
    else if (key === 'image') {
        const p = s.imgPts, c = s.imgCols;
        const n = p.length / 3;
        for (let i = 0; i < count; i++) {
            const k = (i % n) * 3;
            target[i * 3] = p[k];
            target[i * 3 + 1] = p[k + 1];
            target[i * 3 + 2] = p[k + 2];
            // inherit image colour, lifted a touch for glow
            setCol(i, Math.min(1, c[k] * 1.15 + 0.05), Math.min(1, c[k + 1] * 1.15 + 0.05), Math.min(1, c[k + 2] * 1.15 + 0.05));
        }
    }
}
/* rasterise a short string into normalised point positions [-… , …] */
function textToPoints(text) {
    const W = 420, H = 150;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let fs = 120;
    ctx.font = `800 ${fs}px Inter, system-ui, sans-serif`;
    while (ctx.measureText(text).width > W * 0.9 && fs > 12) {
        fs -= 4;
        ctx.font = `800 ${fs}px Inter, system-ui, sans-serif`;
    }
    ctx.fillText(text, W / 2, H / 2 + 4);
    const data = ctx.getImageData(0, 0, W, H).data;
    const pts = [];
    const step = 2;
    const aspect = W / H;
    for (let y = 0; y < H; y += step)
        for (let x = 0; x < W; x += step) {
            if (data[(y * W + x) * 4] > 110)
                pts.push((x / W - 0.5) * 2.4 * aspect * 0.5, -(y / H - 0.5) * 2.4 * 0.6);
        }
    // shuffle
    const n = pts.length / 2;
    for (let i = n - 1; i > 0; i--) {
        const j = (Math.random() * (i + 1)) | 0;
        const a = pts[i * 2], b = pts[i * 2 + 1];
        pts[i * 2] = pts[j * 2];
        pts[i * 2 + 1] = pts[j * 2 + 1];
        pts[j * 2] = a;
        pts[j * 2 + 1] = b;
    }
    return new Float32Array(pts.length ? pts : [0, 0]);
}
