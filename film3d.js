/* metamotion · product film · three.js sim viewport
 * Replaces the schematic SVG scene. site.js keeps the master clock and DOM
 * overlays (badges, trace, chips) and drives this module via mmFilm3D.seek(ms).
 * Deterministic: pose tracks are keyframed over the same 19 s timeline.
 *
 * Colors are the sRGB equivalents of tokens.css (three.js can't read oklch):
 *   paper #06070E · accent #AD99FB (oklch 74% .14 292) · accent-dim #795BCE
 *   brand violet #8D36ED · brand blue #5070F6 · coral #EA6972 · ink #F1F1F6
 */
import * as THREE from "./public/vendor/three.module.min.js";

(function () {
  "use strict";

  var canvas = document.getElementById("film-canvas");
  var noglEl = document.getElementById("film-nogl");
  if (!canvas) return;

  var DUR = 19000;

  /* ── colors (token equivalents) ─────────────────────────────── */
  var C = {
    paper: 0x06070e,
    wall: 0x0a0a15,
    counter: 0x181824,
    counterEdge: 0x11111b,
    drawer: 0x13131e,
    metalDark: 0x2b2b3a,
    metalMid: 0x3d3d52,
    accent: 0xad99fb,
    accentDim: 0x795bce,
    brandViolet: 0x8d36ed,
    brandBlue: 0x5070f6,
    coral: 0xea6972,
    ink: 0xf1f1f6,
    mug: 0xe4e4ec,
    keyLight: 0xf6efe2
  };

  /* ── fallback ───────────────────────────────────────────────── */
  function fail() {
    canvas.hidden = true;
    if (noglEl) {
      noglEl.hidden = false;
      noglEl.setAttribute("aria-hidden", "false");
    }
  }

  var pendingT = 0;
  var ready = false;

  /* expose the seek surface immediately; buffer until the scene exists */
  window.mmFilm3D = {
    seek: function (ms) {
      pendingT = ms;
      if (ready) renderAt(ms);
    }
  };

  /* ── lazy init when the film scrolls near ───────────────────── */
  var initDone = false;
  function tryInit() {
    if (initDone) return;
    initDone = true;
    try {
      init();
      ready = true;
      renderAt(pendingT);
      window.dispatchEvent(new CustomEvent("mmfilm3d:ready"));
    } catch (err) {
      fail();
    }
  }

  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (e) {
          if (e.isIntersecting) {
            io.disconnect();
            tryInit();
          }
        });
      },
      { rootMargin: "600px 0px" }
    );
    io.observe(canvas);
  } else {
    tryInit();
  }

  /* ── module state (filled by init) ──────────────────────────── */
  var renderer, scene, mainCam, wristCam;
  var jShoulder, jElbow, jWrist, fingerL, fingerR;
  var mug, ghost, slipLine, slipMat, mugBox;
  var keyLight, ambient, rimLight, fillLight;
  var W = 0, H = 0;

  /* layers: 0 = physical world (both cams) · 1 = gizmos (main cam only) */
  var L_GIZMO = 1;

  /* ── layout constants (meters-ish, counter top = y 0) ───────── */
  var MX = -0.55;               /* mug x */
  var MUG_H = 0.22, MUG_R = 0.09;
  var S = { x: 0.62, y: 0.68 }; /* shoulder pivot */
  var L1 = 0.68, L2 = 0.62;     /* link lengths */
  var GRIP_OFF = 0.15;          /* wrist origin → fingertip grip point */

  /* ── 2-link planar IK · elbow-up by default, fingers locked world-down ── */
  function ik(gx, gy, elbowDown) {
    var wx = gx, wy = gy + GRIP_OFF;
    var dx = wx - S.x, dy = wy - S.y;
    var d = Math.min(Math.hypot(dx, dy), L1 + L2 - 0.005);
    d = Math.max(d, Math.abs(L1 - L2) + 0.005);
    var a = Math.acos(Math.max(-1, Math.min(1, (d * d + L1 * L1 - L2 * L2) / (2 * d * L1))));
    var base = Math.atan2(dy, dx);
    var t1a = base + a, t1b = base - a;
    var eyA = S.y + L1 * Math.sin(t1a), eyB = S.y + L1 * Math.sin(t1b);
    var th1 = elbowDown ? (eyA <= eyB ? t1a : t1b) : (eyA >= eyB ? t1a : t1b);
    var ex = S.x + L1 * Math.cos(th1), ey = S.y + L1 * Math.sin(th1);
    var th2 = Math.atan2(wy - ey, wx - ex);
    return { a: th1, b: th2 - th1 };
  }

  /* poses — same beats as the original film · rest parks right of the column */
  var REST   = ik(0.95, 0.62, true);
  var HOVER  = ik(MX, 0.42);
  var GRIP   = ik(MX, 0.18);
  var LIFT   = ik(MX, 0.62);
  var HOVER_O = ik(MX + 0.06, 0.42);
  var GRIP_O  = ik(MX + 0.06, 0.18);
  var LIFT_O  = ik(MX + 0.06, 0.33);

  var T_ARM = [0, 1400, 2000, 2400, 3200, 4200, 5400, 7000, 7600, 7900, 8500, 9600, 11200, 15200, 15800, 16100, 16800, 19000];
  var P_ARM = [REST, HOVER, GRIP, GRIP, LIFT, GRIP, REST, HOVER_O, GRIP_O, GRIP_O, LIFT_O, HOVER_O, REST, HOVER, GRIP, GRIP, LIFT, LIFT];

  /* finger aperture in original degrees: 0 = open, 12 = closed */
  var T_FIN = [0, 1900, 2150, 4400, 4650, 7550, 7800, 8800, 9100, 10400, 15750, 16000, 19000];
  var V_FIN = [0, 0, 12, 12, 0, 0, 7, 7, 2, 0, 0, 12, 12];

  /* mug track: [t, x, y, rotZ, opacity] · centroid rest y = 0.11 */
  var MUG_REST_Y = 0.11;
  var T_MUG = [0, 2400, 3200, 4200, 7900, 8500, 8800, 9400, 14250, 14350, 14550, 16100, 16800, 19000];
  var V_MUG = [
    [MX, MUG_REST_Y, 0, 1],
    [MX, MUG_REST_Y, 0, 1],
    [MX, 0.55, 0, 1],
    [MX, MUG_REST_Y, 0, 1],
    [MX, MUG_REST_Y, 0, 1],
    [MX, 0.20, -0.06, 1],
    [MX + 0.02, 0.17, 0.10, 1],
    [MX + 0.16, MUG_R, -1.48, 1],
    [MX + 0.16, MUG_R, -1.48, 1],
    [MX + 0.16, MUG_R, -1.48, 0],
    [MX, MUG_REST_Y, 0, 1],
    [MX, MUG_REST_Y, 0, 1],
    [MX, 0.55, 0, 1],
    [MX, 0.55, 0, 1]
  ];

  /* ghost replay of the slip (investigation) · x, y, rotZ, opacity */
  var T_GHOST = [0, 11300, 11450, 12100, 12250, 12500, 12650, 13300, 13450, 19000];
  var V_GHOST = [
    [MX, 0.20, -0.06, 0],
    [MX, 0.20, -0.06, 0],
    [MX, 0.20, -0.06, 0.5],
    [MX + 0.16, MUG_R, -1.48, 0.5],
    [MX + 0.16, MUG_R, -1.48, 0],
    [MX, 0.20, -0.06, 0],
    [MX, 0.20, -0.06, 0.5],
    [MX + 0.16, MUG_R, -1.48, 0.5],
    [MX + 0.16, MUG_R, -1.48, 0],
    [MX, 0.20, -0.06, 0]
  ];

  /* slip trajectory line opacity */
  var T_SLIP = [0, 10500, 11000, 13900, 14300, 19000];
  var V_SLIP = [0, 0, 1, 1, 0, 0];

  /* wrist-cam exposure: dark saturation under low lux, comp at 15 s */
  var T_WEXP = [0, 3300, 6300, 14600, 15200, 19000];
  var V_WEXP = [0.85, 0.85, 0.05, 0.05, 0.8, 0.8];

  /* main camera push-in during the investigation */
  var CAM_A = [1.78, 1.18, 2.56];
  var CAM_B = [1.34, 0.98, 2.06];
  var T_CAM = [0, 6400, 10200, 13800, 14400, 19000];
  var V_CAM = [CAM_A, CAM_A, CAM_B, CAM_B, CAM_A, CAM_A];

  /* ── track evaluation · cubic ease-in-out between keys ──────── */
  function easeInOut(p) {
    return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
  }

  function seg(times, t) {
    if (t <= times[0]) return { i: 0, p: 0 };
    var n = times.length;
    if (t >= times[n - 1]) return { i: n - 2, p: 1 };
    for (var i = 0; i < n - 1; i++) {
      if (t < times[i + 1]) {
        return { i: i, p: easeInOut((t - times[i]) / (times[i + 1] - times[i])) };
      }
    }
    return { i: n - 2, p: 1 };
  }

  function trackNum(times, vals, t) {
    var s = seg(times, t);
    return vals[s.i] + (vals[s.i + 1] - vals[s.i]) * s.p;
  }

  function trackArr(times, vals, t, out) {
    var s = seg(times, t);
    var a = vals[s.i], b = vals[s.i + 1];
    for (var k = 0; k < a.length; k++) out[k] = a[k] + (b[k] - a[k]) * s.p;
    return out;
  }

  function lux(t) {
    return t < 3300 ? 240 : t > 6300 ? 18 : 240 + (18 - 240) * ((t - 3300) / 3000);
  }

  /* ── scene construction ─────────────────────────────────────── */
  function mat(color, rough, metal) {
    return new THREE.MeshStandardMaterial({ color: color, roughness: rough, metalness: metal || 0 });
  }

  function init() {
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: false });
    if (!renderer.getContext()) throw new Error("no webgl");
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.autoClear = false;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(C.paper);
    scene.fog = new THREE.Fog(C.paper, 6.5, 12);

    mainCam = new THREE.PerspectiveCamera(40, 880 / 460, 0.1, 30);
    mainCam.layers.enable(L_GIZMO);

    /* environment ------------------------------------------------ */
    var wall = new THREE.Mesh(new THREE.PlaneGeometry(14, 7), mat(C.wall, 0.95));
    wall.position.set(0, 1.6, -1.05);
    wall.receiveShadow = true;
    scene.add(wall);

    var floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 8), mat(0x08080f, 0.95));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.06;
    scene.add(floor);

    var counter = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.12, 1.5), mat(C.counter, 0.6, 0.05));
    counter.position.set(-0.2, -0.06, 0);
    counter.receiveShadow = true;
    scene.add(counter);

    /* drawer unit under the counter, two fronts + bar handles */
    var unit = new THREE.Mesh(new THREE.BoxGeometry(2.74, 0.94, 1.34), mat(C.drawer, 0.85));
    unit.position.set(-0.2, -0.59, -0.04);
    scene.add(unit);
    for (var df = 0; df < 2; df++) {
      var front = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.36, 0.04), mat(0x171722, 0.8));
      front.position.set(-0.2 + (df ? 0.68 : -0.68), -0.34, 0.65);
      scene.add(front);
      var handle = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.3, 10), mat(C.metalMid, 0.4, 0.8));
      handle.rotation.z = Math.PI / 2;
      handle.position.set(front.position.x, -0.26, 0.69);
      scene.add(handle);
    }

    /* drying rack — rails + pins, left of the mug */
    var rack = new THREE.Group();
    var railM = mat(C.metalMid, 0.45, 0.7);
    for (var rr = 0; rr < 2; rr++) {
      var rail = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.5, 8), railM);
      rail.rotation.x = Math.PI / 2;
      rail.position.set((rr - 0.5) * 0.26, 0.028, 0);
      rack.add(rail);
    }
    for (var pp = 0; pp < 6; pp++) {
      var pin = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.17, 8), railM);
      pin.position.set(-0.13, 0.085, -0.21 + pp * 0.084);
      pin.rotation.z = 0.5;
      rack.add(pin);
      var pin2 = pin.clone();
      pin2.position.x = 0.13;
      pin2.rotation.z = -0.5;
      rack.add(pin2);
    }
    var rackFoot = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.012, 0.5), mat(C.metalDark, 0.6, 0.4));
    rackFoot.position.y = 0.006;
    rack.add(rackFoot);
    rack.position.set(-1.12, 0, -0.02);
    rack.traverse(function (o) { o.castShadow = true; });
    scene.add(rack);

    /* mug — body, rim, inner, handle · group origin at centroid */
    mug = buildMug(mat(C.mug, 0.42, 0.02), 1);
    scene.add(mug);

    /* ghost mug for investigation replays — hologram, gizmo layer */
    ghost = buildMug(new THREE.MeshBasicMaterial({ color: C.accent, transparent: true, opacity: 0.4 }), 0);
    ghost.traverse(function (o) { o.layers.set(L_GIZMO); if (o.material) { o.material.transparent = true; o.material.depthWrite = false; } });
    scene.add(ghost);

    /* slip trajectory — dashed coral curve, gizmo layer */
    var curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(MX, 0.22, 0),
      new THREE.Vector3(MX + 0.1, 0.16, 0),
      new THREE.Vector3(MX + 0.17, MUG_R, 0)
    );
    var pts = curve.getPoints(28);
    var slipGeo = new THREE.BufferGeometry().setFromPoints(pts);
    slipMat = new THREE.LineDashedMaterial({ color: C.coral, dashSize: 0.028, gapSize: 0.02, transparent: true, opacity: 0 });
    slipLine = new THREE.Line(slipGeo, slipMat);
    slipLine.computeLineDistances();
    slipLine.layers.set(L_GIZMO);
    scene.add(slipLine);

    /* robot arm ---------------------------------------------------- */
    buildArm();

    /* sim gizmos ---------------------------------------------------- */
    var grid = new THREE.GridHelper(3.6, 24, C.accentDim, 0x22222f);
    grid.position.y = 0.002;
    grid.material.transparent = true;
    grid.material.opacity = 0.34;
    grid.layers.set(L_GIZMO);
    scene.add(grid);

    var axes = new THREE.AxesHelper(0.22);
    axes.position.set(-1.6, 0.004, 0.62);
    axes.layers.set(L_GIZMO);
    scene.add(axes);

    mugBox = new THREE.Box3Helper(new THREE.Box3(), C.accentDim);
    mugBox.material.transparent = true;
    mugBox.material.opacity = 0.65;
    mugBox.layers.set(L_GIZMO);
    scene.add(mugBox);

    /* lights ------------------------------------------------------- */
    ambient = new THREE.AmbientLight(0xbdc4ff, 0.45);
    scene.add(ambient);

    keyLight = new THREE.SpotLight(C.keyLight, 55, 0, 0.72, 0.65, 1.4);
    keyLight.position.set(-0.9, 2.7, 1.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0004;
    var keyTarget = new THREE.Object3D();
    keyTarget.position.set(-0.3, 0, 0);
    scene.add(keyTarget);
    keyLight.target = keyTarget;
    scene.add(keyLight);

    rimLight = new THREE.PointLight(C.brandViolet, 6, 9, 1.8);
    rimLight.position.set(1.7, 1.3, -1.1);
    scene.add(rimLight);

    fillLight = new THREE.PointLight(C.brandBlue, 2.6, 9, 1.8);
    fillLight.position.set(-2.1, 0.9, 1.9);
    scene.add(fillLight);

    /* sizing ------------------------------------------------------- */
    resize();
    if ("ResizeObserver" in window) {
      new ResizeObserver(function () {
        resize();
        if (ready) renderAt(pendingT);
      }).observe(canvas.parentElement);
    } else {
      window.addEventListener("resize", function () {
        resize();
        if (ready) renderAt(pendingT);
      });
    }
  }

  function buildMug(m, shadows) {
    var g = new THREE.Group();
    var body = new THREE.Mesh(new THREE.CylinderGeometry(MUG_R, MUG_R * 0.92, MUG_H, 36, 1, true), m);
    body.material.side = THREE.DoubleSide;
    var bottom = new THREE.Mesh(new THREE.CircleGeometry(MUG_R * 0.92, 36), m);
    bottom.rotation.x = -Math.PI / 2;
    bottom.position.y = -MUG_H / 2 + 0.004;
    bottom.material = m;
    var inner = new THREE.Mesh(new THREE.CircleGeometry(MUG_R * 0.86, 36), m.clone ? m.clone() : m);
    if (inner.material.color) inner.material.color.multiplyScalar(0.55);
    inner.rotation.x = -Math.PI / 2;
    inner.position.y = MUG_H / 2 - 0.035;
    var rim = new THREE.Mesh(new THREE.TorusGeometry(MUG_R * 0.96, 0.006, 10, 40), m);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = MUG_H / 2;
    var handle = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.013, 10, 28, Math.PI * 1.25), m);
    handle.position.set(-MUG_R - 0.012, 0.01, 0);
    handle.rotation.z = Math.PI / 2 + 0.4;
    g.add(body, bottom, inner, rim, handle);
    if (shadows) {
      g.traverse(function (o) {
        o.castShadow = true;
        o.receiveShadow = true;
      });
    }
    return g;
  }

  function buildArm() {
    var linkM = mat(C.metalDark, 0.38, 0.75);
    var jointM = mat(C.metalMid, 0.3, 0.85);
    var ringM = new THREE.MeshStandardMaterial({
      color: C.brandViolet,
      roughness: 0.4,
      metalness: 0.2,
      emissive: C.brandViolet,
      emissiveIntensity: 0.55
    });

    /* pedestal on the counter */
    var basePlate = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.06, 36), linkM);
    basePlate.position.set(S.x, 0.03, 0);
    basePlate.castShadow = true;
    scene.add(basePlate);

    var baseRing = new THREE.Mesh(new THREE.TorusGeometry(0.205, 0.008, 10, 48), ringM);
    baseRing.rotation.x = Math.PI / 2;
    baseRing.position.set(S.x, 0.065, 0);
    scene.add(baseRing);

    var column = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.095, S.y - 0.06, 24), linkM);
    column.position.set(S.x, 0.06 + (S.y - 0.06) / 2, 0);
    column.castShadow = true;
    scene.add(column);

    /* shoulder */
    jShoulder = new THREE.Group();
    jShoulder.position.set(S.x, S.y, 0);
    scene.add(jShoulder);

    var shoulderHub = new THREE.Mesh(new THREE.SphereGeometry(0.085, 24, 18), jointM);
    shoulderHub.castShadow = true;
    jShoulder.add(shoulderHub);
    var shoulderRing = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.007, 10, 40), ringM);
    jShoulder.add(shoulderRing);

    /* upper link along local +X */
    var upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, L1 - 0.12, 6, 18), linkM);
    upper.rotation.z = Math.PI / 2;
    upper.position.x = L1 / 2;
    upper.castShadow = true;
    jShoulder.add(upper);

    /* elbow */
    jElbow = new THREE.Group();
    jElbow.position.x = L1;
    jShoulder.add(jElbow);

    var elbowHub = new THREE.Mesh(new THREE.SphereGeometry(0.068, 24, 18), jointM);
    elbowHub.castShadow = true;
    jElbow.add(elbowHub);
    var elbowRing = new THREE.Mesh(new THREE.TorusGeometry(0.071, 0.006, 10, 40), ringM);
    jElbow.add(elbowRing);

    var fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, L2 - 0.12, 6, 18), linkM);
    fore.rotation.z = Math.PI / 2;
    fore.position.x = L2 / 2;
    fore.castShadow = true;
    jElbow.add(fore);

    /* wrist — orientation locked so the gripper hangs world-down */
    jWrist = new THREE.Group();
    jWrist.position.x = L2;
    jElbow.add(jWrist);

    var wristHub = new THREE.Mesh(new THREE.SphereGeometry(0.05, 20, 16), jointM);
    wristHub.castShadow = true;
    jWrist.add(wristHub);
    var wristRing = new THREE.Mesh(new THREE.TorusGeometry(0.053, 0.005, 10, 36), ringM);
    jWrist.add(wristRing);

    var palm = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.05, 0.06), linkM);
    palm.position.y = -0.055;
    palm.castShadow = true;
    jWrist.add(palm);

    /* wrist camera pod — front-center of the palm, over the grip axis */
    var camPod = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.028, 0.03), jointM);
    camPod.position.set(0, -0.05, 0.052);
    jWrist.add(camPod);
    var camEye = new THREE.Mesh(
      new THREE.CylinderGeometry(0.009, 0.009, 0.012, 12),
      new THREE.MeshStandardMaterial({ color: 0x0a0a12, roughness: 0.15, metalness: 0.3, emissive: C.brandBlue, emissiveIntensity: 0.7 })
    );
    camEye.position.set(0, -0.066, 0.052);
    jWrist.add(camEye);

    /* two-finger parallel gripper */
    var fingerGeo = new THREE.BoxGeometry(0.02, 0.14, 0.032);
    var tipGeo = new THREE.BoxGeometry(0.022, 0.03, 0.036);

    fingerL = new THREE.Group();
    fingerL.position.set(-0.055, -0.075, 0);
    var fL = new THREE.Mesh(fingerGeo, linkM);
    fL.position.y = -0.065;
    fL.castShadow = true;
    var tL = new THREE.Mesh(tipGeo, jointM);
    tL.position.y = -0.135;
    fingerL.add(fL, tL);
    jWrist.add(fingerL);

    fingerR = new THREE.Group();
    fingerR.position.set(0.055, -0.075, 0);
    var fR = new THREE.Mesh(fingerGeo, linkM);
    fR.position.y = -0.065;
    fR.castShadow = true;
    var tR = new THREE.Mesh(tipGeo, jointM);
    tR.position.y = -0.135;
    fingerR.add(fR, tR);
    jWrist.add(fingerR);

    /* wrist camera — looks down through the gripper */
    wristCam = new THREE.PerspectiveCamera(60, 13 / 8, 0.05, 20);
    wristCam.position.set(0, -0.055, 0.05);
    wristCam.rotation.x = -Math.PI / 2 + 0.16;
    jWrist.add(wristCam);
  }

  /* ── sizing ─────────────────────────────────────────────────── */
  function resize() {
    var box = canvas.parentElement.getBoundingClientRect();
    W = Math.max(2, Math.round(box.width));
    H = Math.max(2, Math.round(box.height));
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, H, false);
    mainCam.aspect = W / H;
    mainCam.updateProjectionMatrix();
  }

  /* wrist-cam inset rect · mirrors .stage__caminset CSS (top 8.5% · right 4.5% · width 22% · 13:8) */
  function insetRect() {
    var w = Math.round(W * 0.22);
    var h = Math.round(w * (8 / 13));
    var x = Math.round(W * (1 - 0.045)) - w;
    var yTop = Math.round(H * 0.085);
    return { x: x, y: H - yTop - h, w: w, h: h };
  }

  /* ── frame evaluation ───────────────────────────────────────── */
  var tmp4 = [0, 0, 0, 0];
  var tmp3 = [0, 0, 0];

  function renderAt(t) {
    t = Math.max(0, Math.min(DUR, t));

    /* arm pose — interpolate joint angles between beats */
    var s = seg(T_ARM, t);
    var pa = P_ARM[s.i], pb = P_ARM[s.i + 1];
    var a = pa.a + (pb.a - pa.a) * s.p;
    var b = pa.b + (pb.b - pa.b) * s.p;
    jShoulder.rotation.z = a;
    jElbow.rotation.z = b;
    jWrist.rotation.z = -(a + b); /* fingers stay world-down */

    /* fingers: 0° open → 12° closed */
    var fin = trackNum(T_FIN, V_FIN, t);
    var rot = 0.3 - (fin / 12) * 0.26;
    fingerL.rotation.z = -rot;
    fingerR.rotation.z = rot;

    /* mug + ghost + slip line */
    trackArr(T_MUG, V_MUG, t, tmp4);
    mug.position.set(tmp4[0], tmp4[1], 0);
    mug.rotation.z = tmp4[2];
    mug.visible = tmp4[3] > 0.5; /* the reset blink */

    trackArr(T_GHOST, V_GHOST, t, tmp4);
    ghost.visible = tmp4[3] > 0.01;
    if (ghost.visible) {
      ghost.position.set(tmp4[0], tmp4[1], 0);
      ghost.rotation.z = tmp4[2];
      ghostOpacity(tmp4[3]);
    }

    slipMat.opacity = trackNum(T_SLIP, V_SLIP, t) * 0.9;
    slipLine.visible = slipMat.opacity > 0.01;

    mugBox.box.setFromObject(mug);

    /* lighting follows the lux sweep — dark mood, readable silhouettes */
    var lx = lux(t);
    var f = Math.pow((lx - 18) / (240 - 18), 0.85);
    keyLight.intensity = 10 + 52 * f;
    ambient.intensity = 0.24 + 0.26 * f;
    var mainExp = 0.82 + 0.22 * f;

    /* camera push-in during investigation */
    trackArr(T_CAM, V_CAM, t, tmp3);
    var drift = Math.sin((t / DUR) * Math.PI * 2) * 0.03;
    mainCam.position.set(tmp3[0] + drift, tmp3[1], tmp3[2]);
    mainCam.lookAt(-0.1, 0.34, 0);

    /* render: main pass, then wrist-cam inset */
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, W, H);
    renderer.setClearColor(C.paper, 1);
    renderer.toneMappingExposure = mainExp;
    renderer.clear(true, true, false);
    renderer.render(scene, mainCam);

    var r = insetRect();
    renderer.setScissorTest(true);
    renderer.setScissor(r.x, r.y, r.w, r.h);
    renderer.setViewport(r.x, r.y, r.w, r.h);
    renderer.setClearColor(0x04040a, 1);
    renderer.toneMappingExposure = trackNum(T_WEXP, V_WEXP, t);
    renderer.clear(true, true, false);
    renderer.render(scene, wristCam);
    renderer.setScissorTest(false);
  }

  function ghostOpacity(op) {
    ghost.traverse(function (o) {
      if (o.material) o.material.opacity = op;
    });
  }
})();
