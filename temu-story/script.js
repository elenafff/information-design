// Why is this phone case only $1.89?
//
// The story has three zones (see index.html):
//   left   = narration steps
//   center = the story stage (section 3): a 3D phone, later the box
//   right  = the data panel (section 4): the chart for the current step
//
// Every text step has data-scene and data-step. When a step reaches the middle
// of the screen, the controller (section 6) looks it up in the story map
// (section 5) and tells the stage AND the panel where to go.
// Scrolling back up runs the same code, so everything "rewinds".
// All numbers come from the CSV files in data/. Nothing is typed in by hand.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as d3 from 'd3';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger.js';

gsap.registerPlugin(ScrollTrigger);

// =========================================================
// 1. Settings and small helpers
// =========================================================

// Set to true to see the trigger lines on the page (handy for checking timing).
const SHOW_MARKERS = false;

// People who turn on "reduce motion" in their system settings get
// instant changes instead of animations.
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const DURATION = reduceMotion ? 0 : 0.9; // seconds, for stage animations

// Same breakpoint as the phone layout in style.css
const isNarrow = () => window.matchMedia('(max-width: 44rem)').matches;

const PHONE_CASE_ID = 'ELEC-06'; // the phone case in prices.csv

// The three stores, in a fixed order. Colors come from style.css (.bar-temu etc.).
const STORES = [
  { key: 'temu', name: 'Temu' },
  { key: 'amazon', name: 'Amazon' },
  { key: 'walmart', name: 'Walmart' }
];

const formatOneDecimal = d3.format('.1f');

// 51 -> "51M", 133.6 -> "133.6M"
function formatMillions(value) {
  return `${d3.format('~f')(Math.round(value * 10) / 10)}M`;
}

// -12.3 -> "12.3% cheaper", 4.5 -> "4.5% more expensive"
function describePct(value) {
  return value < 0
    ? `${formatOneDecimal(-value)}% cheaper`
    : `${formatOneDecimal(value)}% more expensive`;
}

// "OBD2 Diagnostic Scanner Code Reader Tool" -> "OBD2 Diagnostic Scanner"
function shortName(product) {
  return product.item_name.split(' ').slice(0, 3).join(' ');
}

// One source line from the "source" column of some CSV rows.
// Long links are shortened to the website name: "https://www.example.com/a/b" -> "example.com"
// One receipt line's value, as printed: "$1.89", "+$0.38", "8% → 2%", or "TODO"
// (receipt.csv keeps values as text: some are numbers, some ranges, some TODO)
function receiptValue(row, index) {
  if (row.value === 'TODO') return '?';   // not calculated yet: shown as an open question
  if (row.unit === 'usd') return `${index === 0 ? '' : '+'}$${Number(row.value).toFixed(2)}`;
  return row.value.replace('->', '→');
}

// "Real cost": the dollar lines added up, plus "?" while some lines are still TODO
function receiptTotal(rows) {
  const dollars = d3.sum(rows.filter(d => d.unit === 'usd' && d.value !== 'TODO'), d => Number(d.value));
  const missing = rows.some(d => d.value === 'TODO');
  return { text: `$${dollars.toFixed(2)}${missing ? ' + ?' : ''}`, missing };
}

function sourceLine(rows) {
  const shorten = text => text.replace(/https?:\/\/(www\.)?([^/\s]+)\S*/g, '$2');
  const sources = [...new Set(rows.map(d => shorten(d.source)))];
  return `Source: ${sources.join('; ')}`;
}

// =========================================================
// 2. Load the data
// =========================================================
async function loadData() {
  const [products, metrics, delivery, superBowl, pdd, study, production, deMinimis, tariffs, doorstep, receipt, losses] = await Promise.all([
    // d3.autoType turns "1.89" into the number 1.89
    d3.csv('data/prices.csv', d3.autoType),
    // temu_metrics has periods like "2023-01": keep them as text, only convert the values
    d3.csv('data/temu_metrics.csv', d => ({
      ...d,
      scene: Number(d.scene),
      value_low: Number(d.value_low),
      value_high: Number(d.value_high),
      value_used: Number(d.value_used)
    })),
    d3.csv('data/delivery_eta.csv', d3.autoType),
    d3.csv('data/super_bowl_ads.csv', d3.autoType),
    d3.csv('data/pdd_financials.csv', d3.autoType),
    d3.csv('data/price_gap_by_category.csv', d3.autoType),
    d3.csv('data/china_production.csv', d3.autoType),
    d3.csv('data/de_minimis.csv', d3.autoType),
    d3.csv('data/tariff_timeline.csv'), // dates stay as text, e.g. "2025-02-01"
    d3.csv('data/doorstep.csv', d3.autoType),
    d3.csv('data/receipt.csv'), // values stay as text: "1.89", "8% -> 2%", "TODO"
    d3.csv('data/temu_profit_loss.csv', d3.autoType)
  ]);

  // Numbers used in several places
  const phoneCase = products.find(d => d.item_id === PHONE_CASE_ID);

  // U.S. monthly users, the three moments in the story (Scene 2)
  const usersRows = ['2023-01', '2024-01', '2024-2025 peak'].map(period =>
    metrics.find(d => d.metric === 'U.S. monthly active users' && d.period === period));

  // Average delivery days per store, over all products (Scene 3)
  const averageDays = Object.fromEntries(STORES.map(store =>
    [store.key, d3.mean(products, d => d[`${store.key}_eta_days`])]));

  // Temu's promised delivery range for parcels flown from China
  const temuAirDelivery = delivery.find(d => d.platform === 'Temu' && d.shipping_mode.startsWith('Cross-border'));

  // Temu's GMV (value of everything sold) by year (Scene 4)
  const gmvRows = metrics.filter(d => d.metric === 'GMV');

  // Price gap by how the item ships (Scene 8b): flown from China vs a U.S. warehouse
  const fulfillment = d3.rollups(products, items => ({
    type: items[0].temu_fulfillment_type,
    count: items.length,
    averageGap: d3.mean(items, d => d.pct_diff_vs_amazon), // negative = Temu cheaper
    averageDays: d3.mean(items, d => d.temu_eta_days)
  }), d => d.temu_fulfillment_type).map(([, summary]) => summary);

  // Factory margins (Scene 6): a normal factory vs a supplier on Temu
  const productionRow = name => production.find(d => d.metric === name);
  const marginRows = [
    { ...productionRow('Normal factory profit margin'), name: 'A normal factory' },
    { ...productionRow('Supplier net margin on Temu fully managed model'), name: 'A supplier selling on Temu', isTemu: true }
  ];

  return { products, metrics, phoneCase, usersRows, gmvRows, averageDays, temuAirDelivery, superBowl, pdd, study, production, marginRows, deMinimis, tariffs, fulfillment, delivery, doorstep, receipt, losses };
}

// =========================================================
// 3. The story stage (center): a 3D phone with a drawn screen
// =========================================================
function createStage(data) {
  const stageElement = document.querySelector('.story-stage');
  const canvas = document.querySelector('#stage-canvas');

  // Colors used on the phone screen and the box label (the same as style.css)
  const ORANGE = '#fb6a10';
  const ORANGE_LIGHT = '#ffe1cb';
  const INK = '#1d1712';
  const MUTED = '#7a6a5d';
  const GREEN = '#2f8f4e';

  // ---------- 3a. Renderer, scene, camera, lights ----------
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);

  // Flat print lighting: a strong, slightly blue "ambient" light fills every
  // side, so faces turned away from the sun get an ink-blue tint instead of
  // going dark; one light from the top right makes the lit faces a bit
  // brighter. No rim light, no glow: it should look like a screen print.
  // The two lights add up to about 1 on a lit face, so colors show as they
  // are (brighter than 1 washes them out: brown turns orange).
  scene.add(new THREE.AmbientLight(0xdfe3f2, 0.75));
  const keyLight = new THREE.DirectionalLight(0xffffff, 0.45);
  // From the upper left, like the sunlight in the scene pictures (Scenes 8, 9)
  keyLight.position.set(-4, 5, 6);
  scene.add(keyLight);

  // ---------- 3b. The phone ----------
  // Sizes in 3D units. The screen picture (3c) has the same proportions.
  const PHONE = { width: 3, height: 6.2, depth: 0.22, corner: 0.42 };
  const SCREEN = { width: 2.76, height: 5.98 };

  // Nested groups, so each job has its own "handle":
  //   phoneRoot -> moved and scaled by the story moments (3e)
  //     sway    -> gentle idle movement (3f)
  //       body, buttons, screen
  const phoneRoot = new THREE.Group();
  const sway = new THREE.Group();
  phoneRoot.add(sway);
  scene.add(phoneRoot);

  // "Hero" phone (Scene 2, step 4, next to the flywheel): 0 = normal, 1 = big,
  // turned so you see its side, standing above a soft ground shadow.
  // GSAP animates heroState.on; the animation loop (3f) applies it.
  const heroState = { on: 0 };
  const HERO_TURN = -0.5;          // radians around the vertical axis (about 29 degrees)
  const HERO_HEIGHT = 0.74;        // the phone fills 74% of the stage height

  // The shadow: a soft blue oval (a canvas gradient), like the flat
  // see-through blue shadows in the scene pictures
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = shadowCanvas.height = 128;
  const shadowPaint = shadowCanvas.getContext('2d');
  const shadowGradient = shadowPaint.createRadialGradient(64, 64, 0, 64, 64, 64);
  shadowGradient.addColorStop(0, 'rgba(31, 63, 191, 1)');
  shadowGradient.addColorStop(0.55, 'rgba(31, 63, 191, 0.55)');
  shadowGradient.addColorStop(1, 'rgba(31, 63, 191, 0)');
  shadowPaint.fillStyle = shadowGradient;
  shadowPaint.fillRect(0, 0, 128, 128);
  const phoneShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(shadowCanvas), transparent: true, opacity: 0, depthWrite: false })
  );
  phoneShadow.visible = false;
  phoneRoot.add(phoneShadow);   // not in sway: the shadow stays on the ground

  // Body: a rounded rectangle, pushed out into 3D with soft (beveled) edges
  const outline = new THREE.Shape();
  const w = PHONE.width / 2;
  const h = PHONE.height / 2;
  const r = PHONE.corner;
  outline.moveTo(-w + r, -h);
  outline.lineTo(w - r, -h);
  outline.quadraticCurveTo(w, -h, w, -h + r);
  outline.lineTo(w, h - r);
  outline.quadraticCurveTo(w, h, w - r, h);
  outline.lineTo(-w + r, h);
  outline.quadraticCurveTo(-w, h, -w, h - r);
  outline.lineTo(-w, -h + r);
  outline.quadraticCurveTo(-w, -h, -w + r, -h);

  const bodyGeometry = new THREE.ExtrudeGeometry(outline, {
    depth: PHONE.depth,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.05,
    bevelSegments: 4,
    curveSegments: 16
  });
  bodyGeometry.center(); // put the middle of the phone at (0, 0, 0)

  // This code-built phone is a backup: when the Spline phone (3b-3) has loaded,
  // these parts are hidden. If the file can't load, you still see this one.
  const backupPhoneParts = [];

  const bodyMaterial = new THREE.MeshStandardMaterial({ color: 0x1d1712, roughness: 0.35, metalness: 0.3 });
  const bodyMesh = new THREE.Mesh(bodyGeometry, bodyMaterial);
  sway.add(bodyMesh);
  backupPhoneParts.push(bodyMesh);

  // Side buttons: small details that make it read as a phone
  const buttonGeometry = new THREE.BoxGeometry(0.06, 0.5, 0.1);
  [[w + 0.04, 1.6], [-w - 0.04, 1.9], [-w - 0.04, 1.2]].forEach(([x, y]) => {
    const button = new THREE.Mesh(buttonGeometry, bodyMaterial);
    button.position.set(x, y, 0);
    sway.add(button);
    backupPhoneParts.push(button);
  });

  // ---------- 3c. The screen: a picture drawn with the 2D canvas API ----------
  // The picture is redrawn whenever screenState changes, and used as a texture.
  const screenCanvas = document.createElement('canvas');
  screenCanvas.width = 600;  // 600 x 1300 has the same proportions as SCREEN
  screenCanvas.height = 1300;
  const ctx = screenCanvas.getContext('2d');

  const screenTexture = new THREE.CanvasTexture(screenCanvas);
  screenTexture.colorSpace = THREE.SRGBColorSpace;
  screenTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();

  const screenMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(SCREEN.width, SCREEN.height),
    // "Basic" material ignores the lights, so the screen glows like a real screen
    new THREE.MeshBasicMaterial({ map: screenTexture, transparent: true, toneMapped: false })
  );
  screenMesh.position.z = PHONE.depth / 2 + 0.06; // just in front of the body
  sway.add(screenMesh);

  // ---------- 3b-3. Models made in Spline (models/objects.glb) ----------
  // The file holds three objects: Phone, Box and Barrier. The Phone and the
  // Barrier are used; the Box is kept in `models` for a next step.
  // Note: the loader turns spaces in names into underscores
  // ("Phone Screen" in Spline is "Phone_Screen" here).
  //
  // Spline measures in "pixels". 0.02 turns them into the units used here:
  // the Spline phone is 150 wide, and 150 * 0.02 = 3 = PHONE.width.
  const SPLINE_SCALE = 0.02;
  const models = {};

  // Print look: every part keeps its own color from Spline, but gets a
  // matte material (Lambert = no shiny highlights).
  function makeMatte(root) {
    root.traverse(child => {
      if (child.isMesh) {
        child.material = new THREE.MeshLambertMaterial({ color: child.material.color.clone() });
      }
    });
  }

  function useSplinePhone(phone) {
    // A wrapper group holds the size change and the centering
    const phoneModel = new THREE.Group();
    phoneModel.scale.setScalar(SPLINE_SCALE);
    phoneModel.add(phone);
    makeMatte(phoneModel);

    // Center the phone on (0, 0, 0), using the case (the main body).
    // First update the positions: the file's own (1% size) values are stale.
    phoneModel.updateMatrixWorld(true);
    const caseBox = new THREE.Box3().setFromObject(phone.getObjectByName('Phone_Case'));
    const center = caseBox.getCenter(new THREE.Vector3());
    phoneModel.position.sub(center);
    phoneModel.updateMatrixWorld(true);

    // Put the drawn screen (3c) exactly on the Spline screen area, and hide
    // the Spline screen itself (it is only a plain cream rectangle).
    const splineScreen = phone.getObjectByName('Phone_Screen');
    const screenBox = new THREE.Box3().setFromObject(splineScreen);
    const screenSize = screenBox.getSize(new THREE.Vector3());
    const screenCenter = screenBox.getCenter(new THREE.Vector3());
    splineScreen.visible = false;
    screenMesh.position.set(screenCenter.x, screenCenter.y, screenBox.max.z + 0.01);
    screenMesh.scale.set(screenSize.x / SCREEN.width, screenSize.y / SCREEN.height, 1);

    backupPhoneParts.forEach(part => { part.visible = false; });
    sway.add(phoneModel);
  }

  // The customs barrier (Scene 8). It stands at the #barrier-spot marker
  // (see index.html), and its arm turns up (open) or down (closed).
  //   show: 0 = hidden, 1 = standing at the gate
  //   lift: 0 = arm down across the road, 1 = arm up
  const barrierState = { show: 0, lift: 0 };
  const BARRIER_LIFT_ANGLE = THREE.MathUtils.degToRad(75);
  const barrierRoot = new THREE.Group();  // moved to the marker every frame (3f)
  barrierRoot.visible = false;
  scene.add(barrierRoot);
  let barrierArm = null;                  // set when the file has loaded

  function useSplineBarrier(barrier) {
    // In Spline the post's bottom is 313 left of and 117 below the Barrier's
    // own center. Move it so the bottom of the post is at (0, 0, 0):
    // then "stand on the road" just means "put it at the marker".
    barrier.position.set(313, 117, 0);
    const barrierModel = new THREE.Group();
    // A negative x scale mirrors it: in Spline the arm points right,
    // here it must point left, toward the box waiting at the gate.
    barrierModel.scale.set(-SPLINE_SCALE, SPLINE_SCALE, SPLINE_SCALE);
    barrierModel.add(barrier);
    makeMatte(barrierModel);
    addInkOutlines(barrierModel);
    barrierRoot.add(barrierModel);
    barrierArm = barrier.getObjectByName('Barrier_Arm');
  }

  new GLTFLoader().load(
    'models/objects.glb',
    gltf => {
      // Spline also exports its own lights: remove them, the stage has its own (3a)
      const splineLights = [];
      gltf.scene.traverse(child => { if (child.isLight) splineLights.push(child); });
      splineLights.forEach(light => light.removeFromParent());

      ['Phone', 'Box', 'Barrier'].forEach(name => { models[name] = gltf.scene.getObjectByName(name); });
      if (models.Phone) useSplinePhone(models.Phone);
      if (models.Barrier) useSplineBarrier(models.Barrier);
    },
    undefined,
    error => console.warn('Could not load models/objects.glb, showing the backup phone.', error)
  );

  // Ink outlines: a thin ink line along the hard edges of every part,
  // like the line work in the mood board. (Edges where faces meet at more
  // than 30 degrees; smooth curves get no line.)
  const inkLine = new THREE.LineBasicMaterial({ color: 0x14204a });
  function addInkOutlines(root) {
    const meshes = [];
    root.traverse(child => { if (child.isMesh) meshes.push(child); });
    meshes.forEach(mesh => {
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 30), inkLine));
    });
  }

  // ---------- 3b-2. The box (the main character from Scene 6 on) ----------
  // A cardboard box with four top flaps, packing tape and a shipping label.
  //   boxRoot -> moved and scaled by the story moments
  //     boxSway -> gentle idle movement
  //       walls, flaps, tape, label, and the phone case inside
  const BOX = { width: 2.6, height: 1.6, depth: 1.9, wall: 0.04 };
  const boxRoot = new THREE.Group();
  const boxSway = new THREE.Group();
  boxRoot.add(boxSway);
  boxRoot.scale.setScalar(0.001); // hidden until Scene 6
  scene.add(boxRoot);

  // A flat cast shadow under the box, so it sits IN the scene pictures
  // (Scenes 8 and 9) instead of floating on top of them. Like the shadows in
  // the pictures: one see-through blue shape, pushed away from the light.
  const boxShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ color: 0x1f3fbf, transparent: true, opacity: 0, depthWrite: false })
  );
  boxShadow.rotation.x = -Math.PI / 2;   // lying flat, on the ground
  boxRoot.add(boxShadow);

  // boxState is animated by GSAP; the animation loop (3f) applies it to the meshes
  //   show:   0..1, the box grows in
  //   drop:   0 = the case floats above the box, 1 = it lies inside
  //   closed: 0 = flaps open, 1 = flaps shut (the short side flaps fold first)
  //   tape:   0..1, the tape runs across the top, then the label appears
  //   map:    0 = on the conveyor belt, 1 = on the map (Scene 7), smaller
  //   flight: 0..1, how far along the flight path (0 = China, 1 = U.S.)
  //   customs: 0 = where map/flight put it, 1 = waiting at the customs gate (Scene 8)
  //   door:    0 = where the steps before put it, 1 = on your doormat (Scene 9)
  //   receipt: 0 = where the steps before put it, 1 = above the receipt (Scene 10)
  const boxState = { show: 0, drop: 0, closed: 0, tape: 0, map: 0, flight: 0, customs: 0, door: 0, receipt: 0 };
  const BOX_HIDDEN = { show: 0, drop: 0, closed: 0, tape: 0, map: 0, flight: 0, customs: 0, door: 0, receipt: 0 };

  // Cardboard: a brown picture with faint corrugation stripes and darker edges
  function makeCardboardTexture() {
    const size = 256;
    const cardboardCanvas = document.createElement('canvas');
    cardboardCanvas.width = size;
    cardboardCanvas.height = size;
    const c = cardboardCanvas.getContext('2d');
    // Natural brown cardboard, with faint vertical stripes (the corrugation)
    c.fillStyle = '#c8935a';
    c.fillRect(0, 0, size, size);
    for (let x = 0; x < size; x += 8) {
      c.fillStyle = x % 16 === 0 ? 'rgba(140, 95, 52, 0.10)' : 'rgba(255, 230, 190, 0.08)';
      c.fillRect(x, 0, 4, size);
    }
    c.strokeStyle = 'rgba(140, 95, 52, 0.55)';
    c.lineWidth = 6;
    c.strokeRect(3, 3, size - 6, size - 6);
    const texture = new THREE.CanvasTexture(cardboardCanvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }
  // Lambert = matte, no shiny highlights (the print look)
  const cardboard = new THREE.MeshLambertMaterial({ map: makeCardboardTexture() });
  const cardboardInside = new THREE.MeshLambertMaterial({ color: '#8c5f34' });

  function addPanel(parent, size, position, material = cardboard) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
    mesh.position.set(...position);
    parent.add(mesh);
    return mesh;
  }

  // Bottom and four walls (thin panels, so the box is open and hollow)
  const { width: W, height: H, depth: D, wall: T } = BOX;
  addPanel(boxSway, [W, T, D], [0, -H / 2, 0], cardboardInside);
  addPanel(boxSway, [W, H, T], [0, 0, D / 2]);
  addPanel(boxSway, [W, H, T], [0, 0, -D / 2]);
  addPanel(boxSway, [T, H, D], [-W / 2, 0, 0]);
  addPanel(boxSway, [T, H, D], [W / 2, 0, 0]);

  // Flaps: each one turns around a hinge on a top edge.
  // openAngle is how far it turns to stand open, leaning outward.
  function addFlap(hingePosition, size, offset, axis, openAngle) {
    const hinge = new THREE.Group();
    hinge.position.set(...hingePosition);
    addPanel(hinge, size, offset);
    boxSway.add(hinge);
    return { hinge, axis, openAngle };
  }
  const sideFlaps = [
    addFlap([-W / 2, H / 2, 0], [W * 0.3, T, D], [W * 0.15, 0, 0], 'z', 2.0),
    addFlap([W / 2, H / 2, 0], [W * 0.3, T, D], [-W * 0.15, 0, 0], 'z', -2.0)
  ];
  // The long flaps sit one wall-thickness higher, on top of the side flaps
  const longFlaps = [
    addFlap([0, H / 2 + T, D / 2], [W, T, D / 2], [0, 0, -D / 4], 'x', 2.0),
    addFlap([0, H / 2 + T, -D / 2], [W, T, D / 2], [0, 0, D / 4], 'x', -2.0)
  ];

  // Packing tape: along the seam on top, and down both sides
  const tapeMaterial = new THREE.MeshStandardMaterial({ color: '#e7cf9d', roughness: 0.35, metalness: 0.05 });
  const TAPE = { width: 0.42, thick: 0.012, side: 0.55 };
  const tapeTop = new THREE.Mesh(new THREE.BoxGeometry(W + 0.03, TAPE.thick, TAPE.width), tapeMaterial);
  tapeTop.geometry.translate((W + 0.03) / 2, 0, 0); // grows from the left edge
  tapeTop.position.set(-(W + 0.03) / 2, H / 2 + T * 1.6, 0);
  boxSway.add(tapeTop);
  const tapeSides = [-1, 1].map(side => {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(TAPE.thick, TAPE.side, TAPE.width), tapeMaterial);
    strip.geometry.translate(0, -TAPE.side / 2, 0); // hangs down from the top edge
    strip.position.set(side * (W / 2 + T / 2 + 0.004), H / 2 + T, 0);
    boxSway.add(strip);
    return strip;
  });

  // Shipping label on the front: drawn on a canvas, like the phone screen
  function makeLabelTexture() {
    const labelCanvas = document.createElement('canvas');
    labelCanvas.width = 360;
    labelCanvas.height = 240;
    const c = labelCanvas.getContext('2d');
    c.fillStyle = '#ffffff';
    c.fillRect(0, 0, 360, 240);
    c.fillStyle = INK;
    c.font = '700 34px Inter, sans-serif';
    c.fillText('SHIP TO: YOU', 22, 52);
    c.font = '500 24px Inter, sans-serif';
    c.fillStyle = MUTED;
    c.fillText('United States', 22, 88);
    // A barcode made of random-width bars
    let x = 22;
    while (x < 330) {
      const barWidth = 2 + Math.floor(Math.random() * 5);
      c.fillStyle = INK;
      c.fillRect(x, 120, barWidth, 90);
      x += barWidth + 2 + Math.floor(Math.random() * 4);
    }
    const texture = new THREE.CanvasTexture(labelCanvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }
  const labelMaterial = new THREE.MeshBasicMaterial({ map: makeLabelTexture(), transparent: true, opacity: 0, toneMapped: false });
  const label = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.8), labelMaterial);
  label.position.set(-0.45, -0.15, D / 2 + T / 2 + 0.006);
  label.rotation.z = 0.04;
  boxSway.add(label);
  document.fonts.ready.then(() => { labelMaterial.map = makeLabelTexture(); labelMaterial.needsUpdate = true; });

  // Your phone case: a small orange rounded slab that drops into the box
  const caseShape = new THREE.Shape();
  {
    const w = 0.62;
    const h = 1.25;
    const r = 0.12;
    caseShape.moveTo(-w / 2 + r, -h / 2);
    caseShape.lineTo(w / 2 - r, -h / 2);
    caseShape.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
    caseShape.lineTo(w / 2, h / 2 - r);
    caseShape.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
    caseShape.lineTo(-w / 2 + r, h / 2);
    caseShape.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
    caseShape.lineTo(-w / 2, -h / 2 + r);
    caseShape.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  }
  const phoneCaseMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(caseShape, { depth: 0.08, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 3 }),
    new THREE.MeshStandardMaterial({ color: ORANGE, roughness: 0.5 })
  );
  boxSway.add(phoneCaseMesh);
  addInkOutlines(boxSway);

  // ---------- 3b-4. Phone cases riding the belt (Scene 6) ----------
  // Copies of the same case, standing up and turned a little so you see
  // they are 3D. They move left to right behind the box (3f), and appear
  // with the factory (factoryState.show, animated by GSAP in goTo).
  const BELT_CASES = 7;
  const BELT_SPEED = 0.7;     // 3D units per second
  const factoryState = { show: 0 };
  const beltCases = new THREE.Group();
  const beltCaseMaterial = new THREE.MeshLambertMaterial({ color: ORANGE });
  for (let i = 0; i < BELT_CASES; i += 1) {
    const beltCase = new THREE.Mesh(phoneCaseMesh.geometry, beltCaseMaterial);
    beltCase.rotation.set(0.15, -0.7, 0);
    beltCases.add(beltCase);
  }
  addInkOutlines(beltCases);
  beltCases.visible = false;
  scene.add(beltCases);

  const clamp01 = value => Math.min(1, Math.max(0, value));

  // Apply boxState to the meshes (called every frame by the animation loop)
  let boxSizeOnMap = 1; // set by the animation loop (3f)
  function applyBoxState() {
    boxRoot.scale.setScalar(Math.max(0.001, boxState.show * boxSizeOnMap));

    // Side flaps close in the first half, long flaps in the second half
    const sideClose = clamp01(boxState.closed * 2);
    const longClose = clamp01(boxState.closed * 2 - 1);
    sideFlaps.forEach(f => { f.hinge.rotation[f.axis] = f.openAngle * (1 - sideClose); });
    longFlaps.forEach(f => { f.hinge.rotation[f.axis] = f.openAngle * (1 - longClose); });

    // Tape: down the left side, across the top, down the right side, then the label
    tapeSides[0].scale.y = Math.max(0.001, clamp01(boxState.tape / 0.2));
    tapeTop.scale.x = Math.max(0.001, clamp01((boxState.tape - 0.2) / 0.5));
    tapeSides[1].scale.y = Math.max(0.001, clamp01((boxState.tape - 0.7) / 0.15));
    [tapeTop, ...tapeSides].forEach(t => { t.visible = boxState.tape > 0; });
    labelMaterial.opacity = clamp01((boxState.tape - 0.85) / 0.15);

    // The case floats above the open box, standing up, then drops in and lies flat
    const drop = boxState.drop;
    // (lying flat, the case is 1.25 long: centered, it fits inside the 1.9-deep box)
    phoneCaseMesh.position.set(THREE.MathUtils.lerp(-0.31, 0, drop), THREE.MathUtils.lerp(H / 2 + 1.3, -H / 2 + 0.12, drop), 0);
    phoneCaseMesh.rotation.set(THREE.MathUtils.lerp(0.1, -Math.PI / 2, drop), 0, THREE.MathUtils.lerp(-0.15, 0, drop));
  }

  // What the screen shows. GSAP animates these numbers (see 3e).
  //   ads:          how many Temu ads have popped into the feed (0 to 6)
  //   product:      0 = feed, 1 = product page
  //   tap:          0..1, the finger tap on the ad
  //   users:        monthly users shown in the banner (millions)
  //   priceGlow:    0..1, highlight around the price
  //   deliveryGlow: 0..1, highlight around the delivery line
  //   buyTap:       0..1, the finger tap on the Buy button
  //   bought:       0 = "Buy now", 1 = "Order placed ✓"
  const screenState = { ads: 0, product: 0, tap: 0, users: 0, priceGlow: 0, deliveryGlow: 0, buyTap: 0, bought: 0 };
  let screenNeedsDrawing = true;
  const markScreen = () => { screenNeedsDrawing = true; };

  const SW = screenCanvas.width;
  const SH = screenCanvas.height;

  // Temu ads that pop into the feed. The text comes from the story (Scene 1).
  // The "hot" ad is the phone case, with its real price from prices.csv.
  // pop = the order they appear in (0 first). The phone case ad comes last.
  const ads = [
    { title: 'Spin the wheel!', note: '3 free spins left', pop: 0 },
    { title: 'Up to 90% off', note: 'Today only', pop: 3 },
    { title: `Phone case $${data.phoneCase.temu_price_usd.toFixed(2)}`, note: 'Shop now', hot: true, pop: 5 },
    { title: 'Deal ends in 09:59', note: 'Hurry', pop: 1 },
    { title: 'New user gift', note: 'Claim now', pop: 4 },
    { title: 'Lightning deals', note: 'Shop now', pop: 2 }
  ];

  // The normal feed underneath: posts from friends (simple shapes)
  const posts = [
    { photo: '#cfe3ee', hill: '#9cc3a5' },
    { photo: '#eadfd0', hill: '#c9b08f' },
    { photo: '#dfe8d2', hill: '#8fb07e' }
  ];
  const AD_TOP = 190;
  const AD_HEIGHT = 140;
  const AD_GAP = 22;
  const hotAdIndex = ads.findIndex(ad => ad.hot);
  const hotAdCenterY = AD_TOP + hotAdIndex * (AD_HEIGHT + AD_GAP) + AD_HEIGHT / 2;

  function roundedRect(x, y, width, height, radius) {
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, radius);
  }

  // Draws text over several lines if it is too wide; returns the y after the last line
  function wrapText(text, x, y, maxWidth, lineHeight) {
    const words = text.split(' ');
    let line = '';
    words.forEach(word => {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && line) {
        ctx.fillText(line, x, y);
        line = word;
        y += lineHeight;
      } else {
        line = test;
      }
    });
    ctx.fillText(line, x, y);
    return y + lineHeight;
  }

  function drawStatusBar() {
    ctx.fillStyle = INK;
    ctx.font = '600 30px Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('9:41', 56, 68);
    roundedRect(SW / 2 - 70, 30, 140, 44, 22); // camera notch
    ctx.fill();
  }

  function drawPosts() {
    posts.forEach((post, i) => {
      const y = AD_TOP + i * 420;
      // Avatar and name
      ctx.beginPath();
      ctx.arc(76, y + 36, 30, 0, Math.PI * 2);
      ctx.fillStyle = '#e4ddd4';
      ctx.fill();
      roundedRect(124, y + 18, 190, 18, 9);
      ctx.fill();
      roundedRect(124, y + 46, 120, 14, 7);
      ctx.fillStyle = '#efe9e2';
      ctx.fill();
      // Photo: sky, a hill and a sun
      ctx.save();
      roundedRect(32, y + 86, SW - 64, 260, 22);
      ctx.clip();
      ctx.fillStyle = post.photo;
      ctx.fillRect(32, y + 86, SW - 64, 260);
      ctx.beginPath();
      ctx.moveTo(32, y + 346);
      ctx.quadraticCurveTo(SW * 0.45, y + 160, SW - 32, y + 300);
      ctx.lineTo(SW - 32, y + 346);
      ctx.fillStyle = post.hill;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(SW - 130, y + 150, 34, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();
      // Like and comment buttons
      [56, 112].forEach(x => {
        ctx.beginPath();
        ctx.arc(x, y + 378, 14, 0, Math.PI * 2);
        ctx.fillStyle = '#e4ddd4';
        ctx.fill();
      });
    });
  }

  function drawFeed() {
    drawStatusBar();
    ctx.font = '800 44px Archivo, sans-serif';
    ctx.fillText('For you', 44, 150);

    drawPosts();

    ads.forEach((ad, i) => {
      // Each ad pops in when screenState.ads passes its turn: fades in and grows from 85%
      const shown = Math.min(1, Math.max(0, screenState.ads - ad.pop));
      if (shown <= 0) return;
      const y = AD_TOP + i * (AD_HEIGHT + AD_GAP);
      ctx.save();
      ctx.globalAlpha *= shown;
      const grow = 0.85 + 0.15 * shown;
      ctx.translate(SW / 2, y + AD_HEIGHT / 2);
      ctx.scale(grow, grow);
      ctx.translate(-SW / 2, -(y + AD_HEIGHT / 2));
      ctx.shadowColor = 'rgba(29, 23, 18, 0.18)';
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 8;
      roundedRect(32, y, SW - 64, AD_HEIGHT, 26);
      ctx.fillStyle = ad.hot ? ORANGE : '#fff3e9';
      ctx.fill();
      ctx.shadowColor = 'transparent';

      roundedRect(56, y + 28, 84, 84, 18); // product picture
      ctx.fillStyle = ad.hot ? '#ffffff' : ORANGE_LIGHT;
      ctx.fill();

      ctx.fillStyle = ad.hot ? '#ffffff' : INK;
      ctx.font = '700 34px Inter, sans-serif';
      ctx.fillText(ad.title, 166, y + 64);
      ctx.font = '500 26px Inter, sans-serif';
      ctx.fillStyle = ad.hot ? '#ffffff' : MUTED;
      ctx.fillText(ad.note, 166, y + 104);
      ctx.restore();
    });

    // The finger tap on the phone case ad: a dark circle that grows and fades
    if (screenState.tap > 0) {
      ctx.globalAlpha *= screenState.tap;
      ctx.beginPath();
      ctx.arc(SW * 0.62, hotAdCenterY, 40 + screenState.tap * 16, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(29, 23, 18, 0.35)';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = INK;
      ctx.stroke();
    }
  }

  function drawProductPage() {
    drawStatusBar();

    // Banner: U.S. monthly users (from temu_metrics.csv)
    if (screenState.users > 0) {
      roundedRect(32, 96, SW - 64, 64, 18);
      ctx.fillStyle = ORANGE_LIGHT;
      ctx.fill();
      ctx.fillStyle = '#9a3a00';
      ctx.font = '700 28px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${formatMillions(screenState.users)} monthly users in the U.S.`, SW / 2, 139);
      ctx.textAlign = 'left';
    }

    // Product picture: a phone case drawing
    roundedRect(32, 184, SW - 64, 440, 30);
    ctx.fillStyle = ORANGE_LIGHT;
    ctx.fill();
    roundedRect(SW / 2 - 100, 220, 200, 370, 44);
    ctx.fillStyle = ORANGE;
    ctx.fill();
    ctx.lineWidth = 14;
    ctx.strokeStyle = '#ff9a55';
    roundedRect(SW / 2 - 93, 227, 186, 356, 38);
    ctx.stroke();
    roundedRect(SW / 2 - 76, 246, 86, 86, 22); // camera hole
    ctx.fillStyle = ORANGE_LIGHT;
    ctx.fill();

    // Countdown timer
    roundedRect(32, 646, 330, 50, 12);
    ctx.fillStyle = INK;
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 26px Inter, sans-serif';
    ctx.fillText('Lightning deal · 09:59', 52, 680);

    // Price, with an optional highlight (Scene 3)
    if (screenState.priceGlow > 0) {
      ctx.save();
      ctx.globalAlpha *= screenState.priceGlow;
      roundedRect(22, 712, 300, 124, 20);
      ctx.fillStyle = ORANGE_LIGHT;
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = ORANGE;
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = ORANGE;
    ctx.font = '800 100px Archivo, sans-serif';
    ctx.fillText(`$${data.phoneCase.temu_price_usd.toFixed(2)}`, 40, 812);

    // Product name (from prices.csv)
    ctx.fillStyle = INK;
    ctx.font = '500 30px Inter, sans-serif';
    wrapText(data.phoneCase.item_name, 40, 890, SW - 80, 40);

    // Delivery line, with an optional highlight (Scene 3)
    const delivery = data.temuAirDelivery;
    if (screenState.deliveryGlow > 0) {
      ctx.save();
      ctx.globalAlpha *= screenState.deliveryGlow;
      roundedRect(22, 966, SW - 44, 70, 16);
      ctx.fillStyle = ORANGE_LIGHT;
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = ORANGE;
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = INK;
    ctx.font = `${screenState.deliveryGlow > 0.5 ? 700 : 500} 30px Inter, sans-serif`;
    ctx.fillText(`Delivery: ${delivery.min_days}–${delivery.max_days} days`, 40, 1012);

    // Buy button: orange "Buy now" turns into green "Order placed ✓" (Scene 4)
    roundedRect(32, 1130, SW - 64, 96, 48);
    ctx.fillStyle = d3.interpolateRgb(ORANGE, GREEN)(screenState.bought);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 38px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.save();
    ctx.globalAlpha *= 1 - screenState.bought;
    ctx.fillText('Buy now', SW / 2, 1192);
    ctx.restore();
    ctx.save();
    ctx.globalAlpha *= screenState.bought;
    ctx.fillText('Order placed ✓', SW / 2, 1192);
    ctx.restore();
    ctx.textAlign = 'left';

    // The finger tap on the Buy button
    if (screenState.buyTap > 0) {
      ctx.save();
      ctx.globalAlpha *= screenState.buyTap;
      ctx.beginPath();
      ctx.arc(SW / 2, 1178, 40 + screenState.buyTap * 16, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(29, 23, 18, 0.35)';
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawScreen() {
    ctx.clearRect(0, 0, SW, SH);
    ctx.save();
    // The screen has rounded corners: draw only inside this shape
    roundedRect(0, 0, SW, SH, 70);
    ctx.clip();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, SW, SH);

    // The feed fades out while the product page fades in
    if (screenState.product < 1) {
      ctx.save();
      ctx.globalAlpha = 1 - screenState.product;
      drawFeed();
      ctx.restore();
    }
    if (screenState.product > 0) {
      ctx.save();
      ctx.globalAlpha = screenState.product;
      drawProductPage();
      ctx.restore();
    }

    // Home bar at the bottom
    roundedRect(SW / 2 - 90, SH - 34, 180, 10, 5);
    ctx.fillStyle = INK;
    ctx.fill();
    ctx.restore();
  }

  // The web fonts may load after the first drawing: redraw when they are ready
  document.fonts.ready.then(markScreen);

  // ---------- 3d. Fit the camera to the stage size ----------
  let boxRestY = 0; // where the box stands on the belt, set every frame (3f)
  const view = { width: 1, height: 1 }; // what the camera sees at depth 0, in 3D units
  function resize() {
    const width = stageElement.clientWidth;
    const height = stageElement.clientHeight;
    renderer.setSize(width, height, false); // false: style.css controls the CSS size
    camera.aspect = width / height;

    // Move the camera back until the phone fills at most 78% of the height
    // and 44% of the width (room for the price tags on both sides).
    const visibleHeight = Math.max(PHONE.height / 0.78, PHONE.width / 0.44 / camera.aspect);
    view.height = visibleHeight;
    view.width = visibleHeight * camera.aspect;
    camera.position.z = visibleHeight / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    camera.updateProjectionMatrix();
  }

  // The belt (Scene 6) is the #conveyor element on the factory picture.
  // Its top edge, in 3D units: things on the belt stand on it.
  const conveyorElement = document.querySelector('#conveyor');
  function beltTopY() {
    const belt = conveyorElement.getBoundingClientRect();
    return screenToWorld(belt.left, belt.top).y;
  }

  new ResizeObserver(resize).observe(stageElement);
  resize();

  // ---------- 3d-2. From the map's flight path to 3D positions (Scene 7) ----------
  // The flight path is drawn in the map's SVG. To make the 3D box follow it,
  // take a point on the path, find where it is on screen, and turn that into
  // a 3D position (the box sits at depth 0, where the camera's view is view.width wide).
  const flightPath = document.querySelector('#flight-path');
  const flightLength = flightPath.getTotalLength();
  function screenToWorld(screenX, screenY) {
    const stageBox = stageElement.getBoundingClientRect();
    return {
      x: ((screenX - stageBox.left) / stageBox.width - 0.5) * view.width,
      y: (0.5 - (screenY - stageBox.top) / stageBox.height) * view.height
    };
  }
  function mapPosition(progress) {
    const point = flightPath.getPointAtLength(Math.min(1, Math.max(0, progress)) * flightLength);
    const onScreen = new DOMPoint(point.x, point.y).matrixTransform(flightPath.getScreenCTM());
    return screenToWorld(onScreen.x, onScreen.y);
  }
  // Where the box waits at customs (Scene 8): the .customs-spot marker in index.html
  const customsSpot = document.querySelector('#customs-spot');
  function customsPosition() {
    const spot = customsSpot.getBoundingClientRect();
    return screenToWorld(spot.left, spot.top);
  }
  // Where the barrier stands at customs (Scene 8): the .barrier-spot marker
  const barrierSpot = document.querySelector('#barrier-spot');
  function barrierPosition() {
    const spot = barrierSpot.getBoundingClientRect();
    return screenToWorld(spot.left, spot.top);
  }
  // How big the barrier is: the arm (about 720 Spline units long) reaches
  // from the post to the side of the box waiting at the gate, wherever the
  // two marks are in the picture. BOX_SIZE_AT_CUSTOMS: the box's size there (3f).
  const BOX_SIZE_AT_CUSTOMS = 0.55;
  function barrierScale(atGate) {
    const atBox = customsPosition();
    const boxHalfWidth = (BOX.width * BOX_SIZE_AT_CUSTOMS) / 2;
    const armLength = Math.max(0.5, atGate.x - atBox.x - boxHalfWidth);
    return armLength / (720 * SPLINE_SCALE);
  }
  // Where the box waits above the receipt (Scene 10): the .receipt-spot marker in index.html
  const receiptSpot = document.querySelector('#receipt-spot');
  const BOX_SIZE_AT_RECEIPT = 0.42;
  function receiptPosition() {
    const spot = receiptSpot.getBoundingClientRect();
    return screenToWorld(spot.left, spot.top);
  }

  // Where the box lands at your door (Scene 9): standing on the doormat in the house SVG
  const doorSpot = document.querySelector('#door-spot');
  const BOX_SIZE_AT_DOOR = 0.6;
  function doorPosition() {
    const spot = doorSpot.getBoundingClientRect();
    const onMat = screenToWorld(spot.left, spot.top);
    // Lift the box so its bottom rests on the mat. Less than half its height:
    // the box is tipped toward you, so its front edge hangs lower than its middle.
    return { x: onMat.x, y: onMat.y + (BOX.height * BOX_SIZE_AT_DOOR) * 0.3 };
  }

  // ---------- 3e. Story moments ----------
  // Each moment describes what the stage looks like. goTo() animates to it.
  const users = data.usersRows.map(d => d.value_used);
  // Used by the moments after Scene 4: the phone has flown away, the box is packed
  const after4 = { phone: 'away', screen: { product: 1, users: users[2], priceGlow: 0, deliveryGlow: 0, bought: 1 } };
  const PACKED = { show: 1, drop: 1, closed: 1, tape: 1, map: 0, flight: 0, customs: 0 };
  const AT_CUSTOMS = { ...PACKED, map: 1, flight: 1, customs: 1 };
  const AT_DOOR = { ...AT_CUSTOMS, door: 1 };
  const AT_RECEIPT = { ...AT_DOOR, receipt: 1 };
  // The end: the box opens and your case rises out of it
  const OPENED = { ...AT_RECEIPT, drop: 0, closed: 0, tape: 0 };
  const moments = {
    // Scene 1: a normal feed, then Temu ads pop in (slowly, one by one)
    '1-1': { phone: true, screen: { ads: 0, product: 0, users: 0, priceGlow: 0, deliveryGlow: 0 } },
    // 1-1b: the Temu ad catches your attention
    '1-1b': { phone: true, screen: { ads: 6, product: 0, users: 0, priceGlow: 0, deliveryGlow: 0 }, seconds: 2.6 },
    '1-2': { phone: true, screen: { ads: 6, product: 0, users: 0, priceGlow: 0, deliveryGlow: 0 } },
    '1-3': { phone: true, screen: { ads: 6, product: 0, users: 0, priceGlow: 0, deliveryGlow: 0 } },
    '1-4': { phone: true, screen: { ads: 6, product: 0, users: 0, priceGlow: 0, deliveryGlow: 0 } },
    '1-5': { phone: true, screen: { ads: 6, product: 0, users: 0, priceGlow: 0, deliveryGlow: 0 } },
    '2-1': { phone: true, screen: { product: 1, users: users[0], priceGlow: 0, deliveryGlow: 0 } },
    '2-2': { phone: true, screen: { product: 1, users: users[1], priceGlow: 0, deliveryGlow: 0 } },
    '2-3': { phone: true, screen: { product: 1, users: users[2], priceGlow: 0, deliveryGlow: 0 } },
    '2-4': { phone: true, phoneHero: true, screen: { product: 1, users: users[2], priceGlow: 0, deliveryGlow: 0 } },
    '3-1': { phone: true, screen: { product: 1, users: users[2], priceGlow: 1, deliveryGlow: 0 }, tags: 'price' },
    '3-2': { phone: true, screen: { product: 1, users: users[2], priceGlow: 1, deliveryGlow: 0 }, tags: 'price' },
    '3-3': { phone: true, screen: { product: 1, users: users[2], priceGlow: 1, deliveryGlow: 0 }, tags: 'price' },
    '3-4': { phone: true, screen: { product: 1, users: users[2], priceGlow: 1, deliveryGlow: 0 }, tags: 'price' },
    '3-5': { phone: true, screen: { product: 1, users: users[2], priceGlow: 0, deliveryGlow: 1 }, tags: 'delivery' },
    '3-6': { phone: true, screen: { product: 1, users: users[2], priceGlow: 0, deliveryGlow: 0 }, tags: 'dim' },
    // Scenes that are not built yet: the phone steps aside, a note explains
    // Scene 4: tap Buy, the order is placed, then the phone flies away
    '4-1': { phone: true, screen: { product: 1, users: users[2], priceGlow: 0, deliveryGlow: 0, bought: 1 } },
    '4-2': { phone: true, screen: { product: 1, users: users[2], priceGlow: 0, deliveryGlow: 0, bought: 1 } },
    '4-3': { phone: 'away', screen: { product: 1, users: users[2], priceGlow: 0, deliveryGlow: 0, bought: 1 } },
    // Scene 5: the supply chain diagram (2D, see index.html)
    '5-1': { phone: 'away', screen: { product: 1, users: users[2], priceGlow: 0, deliveryGlow: 0, bought: 1 }, chain: 'usual' },
    '5-2': { phone: 'away', screen: { product: 1, users: users[2], priceGlow: 0, deliveryGlow: 0, bought: 1 }, chain: 'temu' },
    // Scene 6: the factory; the box appears open, then the case is packed
    '6-1': { phone: 'away', screen: { product: 1, users: users[2], priceGlow: 0, deliveryGlow: 0, bought: 1 }, factory: true },
    '6-2': { phone: 'away', screen: { product: 1, users: users[2], priceGlow: 0, deliveryGlow: 0, bought: 1 }, factory: true,
      box: { show: 1, drop: 0, closed: 0, tape: 0 } },
    '6-3': { phone: 'away', screen: { product: 1, users: users[2], priceGlow: 0, deliveryGlow: 0, bought: 1 }, factory: true,
      box: { show: 1, drop: 1, closed: 1, tape: 1 } },
    // Scene 7: the box flies along the path on the map; other parcels join from step 2
    '7-1': { ...after4, map: 'route', box: { ...PACKED, map: 1, flight: 0.3 } },
    '7-2': { ...after4, map: 'parcels', box: { ...PACKED, map: 1, flight: 0.52 } },
    '7-3': { ...after4, map: 'parcels', box: { ...PACKED, map: 1, flight: 0.74 } },
    '7-4': { ...after4, map: 'parcels', box: { ...PACKED, map: 1, flight: 1 } },
    // Scene 8: customs. 8a: the gate is open, "$0 duty". 8b: the gate comes down,
    // "De minimis ended", the price tag gets "+ duty", then the two ways to ship.
    '8-1': { ...after4, customs: ['gate-open', 'stamp-free'], box: AT_CUSTOMS },
    '8-2': { ...after4, customs: ['stamp-ended'], box: AT_CUSTOMS },
    '8-3': { ...after4, customs: ['stamp-ended', 'tag-duty'], box: AT_CUSTOMS },
    '8-4': { ...after4, customs: ['stamp-ended', 'tag-duty', 'show-routes'], box: AT_CUSTOMS },
    // Scene 9: the box lands on your doormat; then packaging piles up; then a refund note
    '9-1': { ...after4, doorstep: [], box: AT_DOOR },
    '9-2': { ...after4, doorstep: ['show-waste'], box: AT_DOOR },
    '9-3': { ...after4, doorstep: ['show-waste', 'show-refund'], box: AT_DOOR },
    // Scene 10: the receipt prints under the box, line by line; at the end the box opens
    '10-1': { ...after4, receipt: { printed: 1 }, box: AT_RECEIPT },
    '10-2': { ...after4, receipt: { printed: Infinity }, box: AT_RECEIPT },
    '10-3': { ...after4, receipt: { printed: Infinity, total: true }, box: AT_RECEIPT },
    '10-4': { ...after4, receipt: { printed: Infinity, total: true }, box: OPENED },
    // Steps without a stage of their own (none left): the box waits on the doormat
    empty: { ...after4, doorstep: [], box: AT_DOOR }
  };

  // The 2D labels on the stage
  const tagElements = {
    amazon: document.querySelector('#tag-amazon'),
    walmart: document.querySelector('#tag-walmart')
  };
  const chipsElement = document.querySelector('.strategy-chips');
  const chainElement = document.querySelector('#supply-chain');
  const factoryElement = document.querySelector('#factory');
  const mapElement = document.querySelector('#flight-map');
  const customsElement = document.querySelector('#customs');
  const doorstepElement = document.querySelector('#doorstep');
  const storyElement = document.querySelector('.story');
  // The receipt's lines, from receipt.csv (printed one by one in goTo)
  const receiptElement = document.querySelector('#receipt');
  const receiptLines = d3.select('#receipt-lines').selectAll('li')
    .data(data.receipt)
    .join(enter => {
      const li = enter.append('li').attr('class', 'receipt-line');
      li.append('span').attr('class', 'receipt-line-name');
      li.append('span').attr('class', 'receipt-line-value');
      return li;
    });
  receiptLines.select('.receipt-line-name').text(d => d.line_item);
  receiptLines.select('.receipt-line-value')
    .classed('is-todo', d => d.value === 'TODO')
    .text((d, i) => receiptValue(d, i));
  const total = receiptTotal(data.receipt);
  document.querySelector('#receipt-total').textContent = total.text;
  document.querySelector('#receipt-footnote').textContent = total.missing ? '? = not yet known, not counted in this total' : '';
  let receiptTimers = [];
  const DOORSTEP_CLASSES = ['show-waste', 'show-refund'];
  const CUSTOMS_CLASSES = ['gate-open', 'stamp-free', 'stamp-ended', 'tag-duty', 'show-routes'];
  // Filled in from the CSV files: the price on the tag, the days on the two route cards
  document.querySelector('#customs-tag-price').textContent = `$${data.phoneCase.temu_price_usd.toFixed(2)}`;
  const etaRange = mode => {
    const row = data.delivery.find(d => d.platform === 'Temu' && d.shipping_mode.startsWith(mode));
    return `${row.min_days}–${row.max_days} days`;
  };
  document.querySelector('#route-days-air').textContent = etaRange('Cross-border');
  document.querySelector('#route-days-local').textContent = etaRange('U.S. local');
  // With reduced motion, the small parcels stand still, spread along the route
  if (reduceMotion) mapElement.querySelector('svg').pauseAnimations();
  // The price at the end of the Temu lane, from prices.csv
  document.querySelector('#chain-price').textContent = `$${data.phoneCase.temu_price_usd.toFixed(2)}`;
  const noteElement = document.querySelector('#stage-note');

  // Fill a price tag with prices ('price') or delivery times ('delivery')
  function setTagContent(storeKey, mode) {
    const tag = tagElements[storeKey];
    const value = tag.querySelector('.price-tag-value');
    const note = tag.querySelector('.price-tag-note');
    if (mode === 'delivery') {
      value.textContent = `${formatOneDecimal(data.averageDays[storeKey])} days`;
      note.textContent = 'average delivery';
    } else {
      value.textContent = `$${data.phoneCase[`${storeKey}_price_usd`].toFixed(2)}`;
      note.textContent = 'same kind of case';
    }
  }

  let screenTween = null;
  let boxTween = null;

  function goTo(momentName, noteText = '') {
    const moment = moments[momentName];

    // Where the phone is: on stage (true), or shrunk and flown off to the top right ('away')
    const place = moment.phone === 'away'
      ? { x: 3.5, y: 6, scale: 0.2, tilt: -0.6 }
      : { x: 0, y: 0, scale: 1, tilt: 0 };
    const ease = 'power2.inOut';
    const phoneDelay = moment.phone === 'away' && !reduceMotion ? 0.3 : 0;
    // overwrite: true stops every older phone tween at once, also one that is
    // still waiting for its delay (otherwise a fast scroll past several steps
    // can let an old, delayed "fly away" start last and win)
    gsap.to(phoneRoot.scale, { x: place.scale, y: place.scale, z: place.scale, duration: DURATION * 1.4, delay: phoneDelay, ease, overwrite: true });
    gsap.to(phoneRoot.position, { x: place.x, y: place.y, duration: DURATION * 1.4, delay: phoneDelay, ease: 'power2.in', overwrite: true });
    gsap.to(phoneRoot.rotation, { z: place.tilt, duration: DURATION * 1.4, delay: phoneDelay, ease, overwrite: true });
    gsap.to(heroState, { on: moment.phoneHero ? 1 : 0, duration: reduceMotion ? 0 : DURATION * 1.4, ease, overwrite: true });

    // The screen. After Scene 1, the feed is always full of ads (ads: 6).
    // Opening the product page from the feed starts with a tap on the ad.
    if (screenTween) screenTween.kill();
    const target = { ads: 6, tap: 0, buyTap: 0, bought: 0, ...moment.screen };
    const opening = target.product === 1 && screenState.product < 0.5;
    const buying = target.bought === 1 && screenState.bought < 0.5;
    if (buying && !opening && !reduceMotion) {
      // Tap the Buy button, then the button turns green
      screenTween = gsap.timeline({ onUpdate: markScreen })
        .to(screenState, { priceGlow: 0, deliveryGlow: 0, duration: 0.3 })
        .to(screenState, { buyTap: 1, duration: 0.3, ease: 'power1.out' })
        .to(screenState, { buyTap: 0, duration: 0.25 })
        .to(screenState, { ...target, duration: 0.5, ease: 'power2.inOut' });
    } else if (opening && !reduceMotion) {
      screenTween = gsap.timeline({ onUpdate: markScreen })
        .to(screenState, { ads: 6, duration: Math.max(0, 6 - screenState.ads) * 0.2 }) // finish the ads first
        .to(screenState, { tap: 1, duration: 0.3, ease: 'power1.out' })
        .to(screenState, { tap: 0, duration: 0.25 })
        .to(screenState, { ...target, duration: 0.7, ease: 'power2.inOut' });
    } else {
      // Ads popping in one by one move at an even speed ('none'); other changes ease in and out
      const popping = target.ads !== screenState.ads;
      screenTween = gsap.to(screenState, {
        ...target,
        duration: reduceMotion ? 0 : (moment.seconds || DURATION),
        ease: popping ? 'none' : 'power2.inOut',
        onUpdate: markScreen,
        onComplete: markScreen
      });
    }
    markScreen();

    // Price tags (Scene 3)
    const tags = moment.tags || 'hidden';
    Object.keys(tagElements).forEach(storeKey => {
      if (tags !== 'hidden') setTagContent(storeKey, tags === 'delivery' ? 'delivery' : 'price');
      tagElements[storeKey].classList.toggle('is-visible', tags === 'price' || tags === 'delivery');
      tagElements[storeKey].classList.toggle('is-dim', tags === 'dim');
    });

    // Strategy chips (Scene 2, step 4)
    chipsElement.classList.toggle('is-visible', Boolean(moment.chips));

    // Supply chain diagram (Scene 5): 'usual' builds the long chain, 'temu' adds the short one
    chainElement.classList.toggle('is-visible', Boolean(moment.chain));
    chainElement.classList.toggle('show-temu', moment.chain === 'temu');

    // Factory with the conveyor belt (Scene 6)
    factoryElement.classList.toggle('is-visible', Boolean(moment.factory));
    gsap.to(factoryState, { show: moment.factory ? 1 : 0, duration: reduceMotion ? 0 : 0.5, ease: moment.factory ? 'back.out(1.7)' : 'power2.in', overwrite: 'auto' });

    // Receipt (Scene 10): print the first moment.receipt.printed lines, one after another
    receiptElement.classList.toggle('is-visible', Boolean(moment.receipt));
    const printed = moment.receipt ? moment.receipt.printed : 0;
    receiptTimers.forEach(clearTimeout);
    receiptTimers = [];
    let newLines = 0;
    receiptLines.each(function (d, i) {
      const line = this;
      const shouldShow = i < printed;
      if (shouldShow && !line.classList.contains('is-printed')) {
        // Wait for the box to arrive (first time), then one line every 0.45 s
        const delay = reduceMotion ? 0 : (boxState.receipt < 1 ? 1200 : 200) + newLines * 450;
        newLines += 1;
        receiptTimers.push(setTimeout(() => line.classList.add('is-printed'), delay));
      } else if (!shouldShow) {
        line.classList.remove('is-printed');
      }
    });
    receiptElement.classList.toggle('show-total', Boolean(moment.receipt && moment.receipt.total));

    // Front door (Scene 9): each word in moment.doorstep is a class on #doorstep (see style.css)
    doorstepElement.classList.toggle('is-visible', Boolean(moment.doorstep));
    // The front door picture is portrait: the stage takes its shape (style.css)
    storyElement.classList.toggle('is-portrait', Boolean(moment.doorstep));
    DOORSTEP_CLASSES.forEach(name => doorstepElement.classList.toggle(name, (moment.doorstep || []).includes(name)));

    // Customs (Scene 8): each word in moment.customs is a class on #customs (see style.css)
    customsElement.classList.toggle('is-visible', Boolean(moment.customs));
    // Poster style test: the customs scene fills the stage, without a frame
    stageElement.classList.toggle('is-poster', Boolean(moment.customs));
    CUSTOMS_CLASSES.forEach(name => customsElement.classList.toggle(name, (moment.customs || []).includes(name)));

    // The 3D barrier: it pops up with the customs scene, and its arm
    // is up while 'gate-open' is in moment.customs, down otherwise.
    const barrierTarget = {
      show: moment.customs ? 1 : 0,
      lift: (moment.customs || []).includes('gate-open') ? 1 : 0
    };
    gsap.to(barrierState, { show: barrierTarget.show, duration: reduceMotion ? 0 : 0.5, ease: barrierTarget.show ? 'back.out(1.7)' : 'power2.in', overwrite: 'auto' });
    gsap.to(barrierState, { lift: barrierTarget.lift, duration: reduceMotion ? 0 : 0.8, delay: reduceMotion ? 0 : 0.2, ease: barrierTarget.lift ? 'power2.out' : 'bounce.out', overwrite: 'auto' });

    // Map with the flight path (Scene 7); 'parcels' adds the other parcels on the route
    mapElement.classList.toggle('is-visible', Boolean(moment.map));
    mapElement.classList.toggle('show-parcels', moment.map === 'parcels');

    // The box. Packing goes in order: the case drops in, the flaps close, the tape runs.
    if (boxTween) boxTween.kill();
    const boxTarget = { ...BOX_HIDDEN, ...moment.box };
    const packing = boxTarget.tape === 1 && boxState.tape < 1;
    const unpacking = boxTarget.show === 1 && boxTarget.tape === 0 && boxState.tape > 0;
    if (reduceMotion) {
      Object.assign(boxState, boxTarget);
    } else if (packing) {
      boxTween = gsap.timeline()
        .to(boxState, { show: 1, duration: boxState.show < 1 ? 0.5 : 0, ease: 'back.out(1.6)' })
        .to(boxState, { drop: 1, duration: 0.6, ease: 'bounce.out' })
        .to(boxState, { closed: 1, duration: 0.9, ease: 'power2.inOut' })
        .to(boxState, { tape: 1, duration: 0.8, ease: 'power1.inOut' })
        // (if the reader scrolled fast past Scene 6, the box then lifts onto the map)
        .to(boxState, { map: boxTarget.map, flight: boxTarget.flight, customs: boxTarget.customs, door: boxTarget.door, receipt: boxTarget.receipt, duration: boxTarget.map ? 1.6 : 0, ease: 'power1.inOut' });
    } else if (unpacking) {
      // The end: move into place, the tape comes off, the flaps open, the case rises out
      boxTween = gsap.timeline()
        .to(boxState, { map: boxTarget.map, flight: boxTarget.flight, customs: boxTarget.customs, door: boxTarget.door, receipt: boxTarget.receipt, duration: 0.6, ease: 'power1.inOut' })
        .to(boxState, { tape: 0, duration: 0.5, ease: 'power1.inOut' })
        .to(boxState, { closed: 0, duration: 0.8, ease: 'power2.inOut' })
        .to(boxState, { drop: 0, duration: 0.8, ease: 'back.out(1.4)' });
    } else if (['map', 'flight', 'customs', 'door', 'receipt'].some(key => boxTarget[key] !== boxState[key])) {
      // Flying: a slower, even movement along the path
      boxTween = gsap.to(boxState, { ...boxTarget, duration: 1.6, ease: 'power1.inOut' });
    } else {
      boxTween = gsap.to(boxState, {
        ...boxTarget,
        duration: DURATION,
        ease: boxTarget.show > boxState.show ? 'back.out(1.6)' : 'power2.inOut'
      });
    }

    // Note for scenes that are not built yet
    noteElement.textContent = noteText;
    noteElement.classList.toggle('is-visible', noteText !== '');
  }

  // ---------- 3f. Animation loop: about 60 times per second ----------
  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const time = clock.getElapsedTime();
    // A slow, gentle sway so the phone feels like an object, not a picture
    const swayY = reduceMotion ? 0 : Math.sin(time * 0.6) * 0.14;
    const swayX = reduceMotion ? 0 : Math.sin(time * 0.4) * 0.04;

    // Hero phone: bigger (as big as the stage allows, 74% of its height),
    // turned to show its side, lifted a little above its shadow
    const hero = heroState.on;
    const heroScale = Math.min(
      HERO_HEIGHT * view.height / PHONE.height,
      0.72 * view.width / PHONE.width              // never wider than the stage (with room for the turn)
    );
    const phoneSize = THREE.MathUtils.lerp(1, heroScale, hero);
    sway.scale.setScalar(phoneSize);
    sway.rotation.y = swayY * (1 - 0.5 * hero) + HERO_TURN * hero;
    sway.rotation.x = swayX + 0.06 * hero;
    sway.position.y = 0.04 * view.height * hero;
    // The shadow is there whenever the phone is on the stage (stronger for
    // the hero phone); it fades out as the phone shrinks and flies away
    const onStage = THREE.MathUtils.clamp((phoneRoot.scale.x - 0.4) / 0.6, 0, 1);
    phoneShadow.material.opacity = (0.2 + 0.12 * hero) * onStage;
    phoneShadow.visible = phoneShadow.material.opacity > 0.01;
    phoneShadow.scale.set(PHONE.width * 1.7 * phoneSize, PHONE.width * 0.32 * phoneSize, 1);
    phoneShadow.position.set(0, sway.position.y - PHONE.height / 2 * phoneSize - 0.35 * phoneSize, -1);
    // The box: a slow turn, so you can see it is a 3D box
    // Between the belt (map 0) and the map (map 1): blend the two positions,
    // with a small hop in the middle, and shrink the box to fit the map
    // On the belt (Scene 6), the box stands on the belt's top edge
    boxRestY = beltTopY() + BOX.height / 2 + 0.25;
    const onMap = boxState.map > 0 ? mapPosition(boxState.flight) : { x: 0, y: boxRestY };
    const hop = Math.sin(boxState.map * Math.PI) * 0.8;
    boxRoot.position.x = THREE.MathUtils.lerp(0, onMap.x, boxState.map);
    boxRoot.position.y = THREE.MathUtils.lerp(boxRestY, onMap.y, boxState.map) + hop;
    // On the map, the box leans into the direction it flies
    let lean = 0;
    if (boxState.map > 0) {
      const ahead = mapPosition(boxState.flight + 0.02);
      lean = Math.atan2(ahead.y - onMap.y, ahead.x - onMap.x) * 0.5 * boxState.map;
    }
    // At customs (Scene 8): blend toward the customs spot, upright again, a bit bigger
    if (boxState.customs > 0) {
      const atGate = customsPosition();
      boxRoot.position.x = THREE.MathUtils.lerp(boxRoot.position.x, atGate.x, boxState.customs);
      boxRoot.position.y = THREE.MathUtils.lerp(boxRoot.position.y, atGate.y, boxState.customs) + Math.sin(boxState.customs * Math.PI) * 0.6;
      lean *= 1 - boxState.customs;
    }
    // At your door (Scene 9): it drops from above onto the doormat
    if (boxState.door > 0) {
      const atDoor = doorPosition();
      boxRoot.position.x = THREE.MathUtils.lerp(boxRoot.position.x, atDoor.x, boxState.door);
      boxRoot.position.y = THREE.MathUtils.lerp(boxRoot.position.y, atDoor.y, boxState.door) + Math.sin(boxState.door * Math.PI) * 1.2;
    }
    // Above the receipt (Scene 10): it rises up from the doormat
    if (boxState.receipt > 0) {
      const atReceipt = receiptPosition();
      boxRoot.position.x = THREE.MathUtils.lerp(boxRoot.position.x, atReceipt.x, boxState.receipt);
      boxRoot.position.y = THREE.MathUtils.lerp(boxRoot.position.y, atReceipt.y, boxState.receipt);
    }
    boxRoot.rotation.set(0.38, -0.55, lean);
    boxSizeOnMap = THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(THREE.MathUtils.lerp(1, 0.42, boxState.map), BOX_SIZE_AT_CUSTOMS, boxState.customs),
        BOX_SIZE_AT_DOOR,
        boxState.door
      ),
      BOX_SIZE_AT_RECEIPT,
      boxState.receipt
    );
    if (!reduceMotion) {
      boxSway.rotation.y = Math.sin(time * 0.5) * 0.18;
    }
    applyBoxState();

    // The box's cast shadow: only on the ground of the scene pictures
    const onGround = Math.max(boxState.customs, boxState.door) * (1 - boxState.receipt);
    boxShadow.material.opacity = 0.35 * onGround;
    boxShadow.visible = onGround > 0.01;
    boxShadow.scale.set(BOX.width * 1.15, BOX.depth * 1.1, 1);
    boxShadow.position.set(BOX.width * 0.22, -BOX.height / 2 - 0.02, BOX.depth * 0.1);

    // Phone cases riding the belt (Scene 6): each one moves right and comes
    // back in on the left. They stand on the belt, behind the box (z < 0).
    beltCases.visible = factoryState.show > 0.001;
    if (beltCases.visible) {
      const span = view.width + 2;                       // a little wider than the stage
      const spacing = span / BELT_CASES;
      const moved = reduceMotion ? 0 : time * BELT_SPEED;
      const beltY = beltTopY();
      beltCases.children.forEach((beltCase, i) => {
        const x = ((i * spacing + moved) % span) - span / 2;
        // 1.25 tall: its middle is 0.62 above the belt; pops up as the factory appears
        beltCase.position.set(x, beltY + 0.62 * factoryState.show, -0.5);
        beltCase.scale.setScalar(0.8 * factoryState.show);
      });
    }

    // The customs barrier (Scene 8): stand on the marker, sized to the stage
    barrierRoot.visible = barrierArm !== null && barrierState.show > 0.001;
    if (barrierRoot.visible) {
      const atGate = barrierPosition();
      barrierRoot.position.set(atGate.x, atGate.y, 0);
      barrierRoot.scale.setScalar(barrierState.show * barrierScale(atGate));
      barrierRoot.rotation.set(0.25, -0.45, 0); // turned a little, so you see it is 3D
      barrierArm.rotation.z = barrierState.lift * BARRIER_LIFT_ANGLE;
    }

    if (screenNeedsDrawing) {
      drawScreen();
      screenTexture.needsUpdate = true;
      screenNeedsDrawing = false;
    }
    renderer.render(scene, camera);
  });

  return { goTo };
}

// =========================================================
// 4. The data panel (right): one view at a time
// =========================================================
// Every chart below has the same three functions:
//   show(step)     draw the chart for this step (with transitions)
//   hide()         fade the chart out
//   describe(step) the title, source line and screen-reader description

// ---------- 4a-1. Big number (Scenes 1 and 4) ----------
// Shows one number large, with a meter for percentages.
// Each "stat" is: { title, label, value, low, high, unit, period, note, source }

// The stats used in the story. The numbers come from the CSV files;
// only the words around them are written here.
function buildStats(data) {
  const fromMetric = (row, words) => ({
    ...words,
    value: row.value_used,
    low: row.value_low,
    high: row.value_high,
    unit: row.unit,
    period: row.period,
    note: row.note || words.note,
    source: sourceLine([row])
  });
  const metric = (scene, name, period) => data.metrics.find(d =>
    d.scene === scene && d.metric === name && (!period || d.period === period));

  return {
    // Scene 1
    aware: fromMetric(metric(1, 'U.S. adults aware of Temu'), {
      title: 'How many Americans know Temu',
      label: 'of U.S. adults know Temu'
    }),
    metaAds: fromMetric(metric(1, 'Meta active ads (U.S.)'), {
      title: 'Temu ads running on Meta (U.S.)',
      label: 'active Temu ads on Facebook and Instagram'
    }),
    google: fromMetric(metric(1, 'Share of U.S. Google Shopping ad impressions'), {
      title: "Temu's share of Google Shopping ads (U.S.)",
      label: 'of Google Shopping ad impressions, at its peak'
    }),
    // Scene 4
    yourOrder: {
      title: 'Your order',
      label: data.phoneCase.item_name,
      value: data.phoneCase.temu_price_usd,
      low: data.phoneCase.temu_price_usd,
      high: data.phoneCase.temu_price_usd,
      unit: 'usd',
      period: '',
      note: 'The Temu price in my dataset. The rest of the bill comes later.',
      source: `Source: my price comparison of ${data.products.length} products (collection date: TODO)`
    },
    orders: fromMetric(metric(4, 'Orders', '2025'), {
      title: 'Orders handled by Temu in one year',
      label: 'orders on Temu'
    }),
    // Scene 6 (china_production.csv has no period column)
    labor: fromMetric(data.production.find(d => d.metric === 'Coastal factory labor cost (Guangdong/Zhejiang)' && d.unit === 'usd_per_hour'), {
      title: 'Factory labor cost in coastal China',
      label: 'an hour for a factory worker in Guangdong or Zhejiang',
      // to add later: the U.S. manufacturing wage for comparison (U.S. Bureau of Labor Statistics)
      note: ''
    }),
    chinaShare: fromMetric(metric(7, 'Share of de minimis parcels from China'), {
      title: 'Where de minimis parcels came from',
      label: 'of de minimis parcels came from China'
    }),
    temuDaily: fromMetric(metric(7, 'Temu parcels per day'), {
      title: 'Temu parcels sent to the U.S. per day',
      label: 'Temu parcels a day, before 2025'
    }),
    // Scene 9 (doorstep.csv has no period column)
    packaging: fromMetric(data.doorstep.find(d => d.metric === 'Packaging waste vs store retail'), {
      title: 'Packaging waste: one parcel at a time vs a store',
      label: 'more packaging waste than buying in a store'
    }),
    returns: fromMetric(data.doorstep.find(d => d.metric === 'U.S. return or refund rate (estimate)'), {
      title: 'How many orders are returned or refunded (U.S.)',
      label: 'of orders are returned or refunded (estimate)'
    }),
    materials: fromMetric(data.production.find(d => d.metric === 'Raw materials share of factory (FOB) cost'), {
      title: "Raw materials' share of the factory cost",
      label: "of the factory's cost is raw materials, at least"
    })
  };
}

function createStatView(element, stats) {
  const valueElement = element.querySelector('.stat-value');
  const labelElement = element.querySelector('.stat-label');
  const noteElement = element.querySelector('.stat-note');
  const meterFill = element.querySelector('.stat-meter-fill');

  // 86 -> "86%", 6100 -> "6,100", 1.89 -> "$1.89", 2300 (millions) -> "2.3 billion"
  function formatValue(stat, value) {
    if (stat.unit === 'percent') return `${Math.round(value)}%`;
    if (stat.unit.startsWith('usd')) return `$${value.toFixed(2)}`; // 'usd', 'usd_per_hour'
    if (stat.unit === 'times') return `${d3.format('.1f')(value)}×`; // 4.8 -> "4.8×"
    if (stat.unit === 'millions') {
      return value >= 1000
        ? `${d3.format('~f')(Math.round(value / 100) / 10)} billion`
        : `${Math.round(value)} million`;
    }
    return d3.format(',')(Math.round(value));
  }

  // "Period: 2025 · estimates range from 86% to 88% · Most use a Shop Now button"
  function noteFor(stat) {
    // A share reported as "up to": say it is the highest share found
    if (stat.note && stat.note.includes('up to')) {
      return `The highest share reported, during ${stat.period}`;
    }
    const parts = [];
    if (stat.period) parts.push(`Period: ${stat.period}`);
    if (stat.low !== stat.high) {
      parts.push(`estimates range from ${formatValue(stat, stat.low)} to ${formatValue(stat, stat.high)}`);
    }
    if (stat.note) parts.push(stat.note.replaceAll('"', ''));
    return parts.join(' · ');
  }

  let counter = null;

  function show(key) {
    const stat = stats[key];
    element.classList.add('is-visible');
    element.classList.toggle('no-meter', stat.unit !== 'percent');
    labelElement.textContent = stat.label;
    noteElement.textContent = noteFor(stat);

    // Count up from 0 to the number
    if (counter) counter.kill();
    const shown = { value: 0 };
    counter = gsap.to(shown, {
      value: stat.value,
      duration: reduceMotion ? 0 : 1.2,
      ease: 'power2.out',
      onUpdate: () => { valueElement.textContent = formatValue(stat, shown.value); }
    });
    valueElement.textContent = formatValue(stat, reduceMotion ? stat.value : 0);

    // Meter for percentages (set the width in the next frame, so the CSS transition runs)
    meterFill.style.width = '0%';
    requestAnimationFrame(() => {
      meterFill.style.width = stat.unit === 'percent' ? `${stat.value}%` : '0%';
    });
  }

  function hide() {
    element.classList.remove('is-visible');
  }

  function describe(key) {
    return { title: stats[key].title, source: stats[key].source };
  }

  return { show, hide, describe };
}

// ---------- 4a-2. Chart: Super Bowl ad airings (Scene 1, step 4) ----------
function createSuperBowlChart(container, rows) {
  const svg = d3.select(container).append('svg').attr('role', 'img').style('opacity', 0);
  const barsGroup = svg.append('g');
  const labelsGroup = svg.append('g');

  // "$14M" or "$21M–$42M" when the estimates disagree
  const costText = d => (d.est_airtime_cost_usd_m_low === d.est_airtime_cost_usd_m_high
    ? `about $${d.value_used_usd_m}M of airtime`
    : `$${d.est_airtime_cost_usd_m_low}M–$${d.est_airtime_cost_usd_m_high}M of airtime`);

  function show() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    const margin = { top: 40, right: 10, bottom: 86, left: 10 };
    const duration = reduceMotion ? 0 : 900;

    svg.attr('viewBox', `0 0 ${width} ${height}`)
      .attr('aria-label', describe().description)
      .transition().duration(duration / 3).style('opacity', 1);

    const x = d3.scaleBand().domain(rows.map(d => d.year)).range([margin.left, width - margin.right]).padding(0.35);
    const y = d3.scaleLinear().domain([0, d3.max(rows, d => d.airings)]).range([height - margin.bottom, margin.top]);

    barsGroup.selectAll('rect')
      .data(rows, d => d.year)
      .join(enter => enter.append('rect')
        .attr('class', 'bar-temu')
        .attr('rx', 4)
        .attr('y', height - margin.bottom)
        .attr('height', 0))
      .attr('x', d => x(d.year))
      .attr('width', x.bandwidth())
      .transition().duration(duration).delay((d, i) => i * 250).ease(d3.easeCubicOut)
      .attr('y', d => y(d.airings))
      .attr('height', d => height - margin.bottom - y(d.airings));

    const labels = labelsGroup.selectAll('g')
      .data(rows, d => d.year)
      .join(enter => {
        const g = enter.append('g');
        g.append('text').attr('class', 'value label-strong').attr('text-anchor', 'middle');
        g.append('text').attr('class', 'year').attr('text-anchor', 'middle');
        g.append('text').attr('class', 'game label-muted').attr('text-anchor', 'middle');
        g.append('text').attr('class', 'cost label-muted').attr('text-anchor', 'middle');
        return g;
      })
      .style('opacity', 0);

    const middle = d => x(d.year) + x.bandwidth() / 2;
    labels.select('.value').attr('x', middle).attr('y', d => y(d.airings) - 8)
      .text(d => `${d.airings} airing${d.airings === 1 ? '' : 's'}`);
    labels.select('.year').attr('x', middle).attr('y', height - margin.bottom + 20).text(d => d.year);
    labels.select('.game').attr('x', middle).attr('y', height - margin.bottom + 38).text(d => d.game);
    labels.select('.cost').attr('x', middle).attr('y', height - margin.bottom + 56).text(costText);

    labels.transition().duration(duration / 2).delay((d, i) => duration * 0.6 + i * 250).style('opacity', 1);
  }

  function hide() {
    const height = container.clientHeight;
    svg.transition().duration(reduceMotion ? 0 : 300).style('opacity', 0);
    // Reset the bars, so they grow again next time
    barsGroup.selectAll('rect').transition().delay(300).duration(0)
      .attr('y', height).attr('height', 0);
  }

  function describe() {
    return {
      title: 'Temu Super Bowl ad airings',
      source: sourceLine(rows),
      description: `Bar chart: ${rows.map(d => `${d.year}: ${d.airings} airings, ${costText(d)}`).join('; ')}.`
    };
  }

  return { show, hide, describe };
}

// ---------- 4a-3. Chart: marketing spend vs revenue from sales (Scene 1, step 5) ----------
// Two lines on ONE scale (both in RMB billions), never two axes.
function createSpendChart(container, rows) {
  const svg = d3.select(container).append('svg').attr('role', 'img').style('opacity', 0);
  const gridGroup = svg.append('g');
  const xAxisGroup = svg.append('g').attr('class', 'axis');
  const legendGroup = svg.append('g');
  const linesGroup = svg.append('g');
  const labelsGroup = svg.append('g');

  // The two lines: column in pdd_financials.csv, name, and CSS class (color)
  const series = [
    { key: 'transaction_services_revenue_rmb_b', name: 'Revenue from sales', css: 'revenue' },
    { key: 'sales_marketing_expenses_rmb_b', name: 'Marketing spend', css: 'marketing' }
  ].map(s => ({
    ...s,
    values: rows.map(d => ({ year: d.year, value: d[s.key] })),
    growth: rows[rows.length - 1][s.key] / rows[0][s.key] // e.g. 7.75 = "7.75 times as much"
  }));

  const firstYear = rows[0].year;

  function show() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    const margin = { top: 56, right: 92, bottom: 30, left: 34 };
    const duration = reduceMotion ? 0 : 1400;

    svg.attr('viewBox', `0 0 ${width} ${height}`)
      .attr('aria-label', describe().description)
      .transition().duration(300).style('opacity', 1);

    const x = d3.scalePoint().domain(rows.map(d => d.year)).range([margin.left, width - margin.right]);
    const y = d3.scaleLinear()
      .domain([0, d3.max(series, s => d3.max(s.values, d => d.value))]).nice()
      .range([height - margin.bottom, margin.top]);

    // Light horizontal grid lines with their values on the left
    gridGroup.selectAll('g')
      .data(y.ticks(4))
      .join(enter => {
        const g = enter.append('g');
        g.append('line').attr('class', 'gridline');
        g.append('text').attr('class', 'label-muted').attr('text-anchor', 'end').attr('dy', '0.35em');
        return g;
      })
      .call(g => g.select('line').attr('x1', margin.left).attr('x2', width - margin.right).attr('y1', y).attr('y2', y))
      .call(g => g.select('text').attr('x', margin.left - 6).attr('y', y).text(d => d));

    xAxisGroup.attr('transform', `translate(0, ${height - margin.bottom})`)
      .call(d3.axisBottom(x).tickSizeOuter(0));

    // Legend at the top (color + name), so color is never the only clue
    legendGroup.selectAll('g')
      .data(series)
      .join(enter => {
        const g = enter.append('g');
        g.append('rect').attr('width', 14).attr('height', 4).attr('rx', 2).attr('y', -6);
        g.append('text').attr('x', 20);
        return g;
      })
      .attr('transform', (d, i) => `translate(${margin.left}, ${16 + i * 18})`)
      .call(g => g.select('rect').attr('class', d => `point-${d.css}`))
      .call(g => g.select('text').text(d => d.name));

    // The lines draw themselves from left to right
    const line = d3.line().x(d => x(d.year)).y(d => y(d.value));
    linesGroup.selectAll('path')
      .data(series, d => d.key)
      .join('path')
      .attr('class', d => `line line-${d.css}`)
      .attr('d', d => line(d.values))
      .each(function () {
        const length = this.getTotalLength();
        d3.select(this)
          .attr('stroke-dasharray', `${length} ${length}`)
          .attr('stroke-dashoffset', length)
          .transition().duration(duration).ease(d3.easeCubicInOut)
          .attr('stroke-dashoffset', 0);
      });

    // Labels at the end of each line: name, last value and growth since the first year
    const lastYear = rows[rows.length - 1].year;
    labelsGroup.selectAll('text')
      .data(series, d => d.key)
      .join(enter => enter.append('text').attr('class', 'label-strong'))
      .attr('x', x(lastYear) + 8)
      .attr('y', d => y(d.values[d.values.length - 1].value))
      .style('opacity', 0)
      .each(function (d) {
        const lines = [d.name.split(' ').slice(0, 1).join(' '), `×${formatOneDecimal(d.growth)} since ${firstYear}`];
        d3.select(this).selectAll('tspan')
          .data(lines)
          .join('tspan')
          .attr('x', x(lastYear) + 8)
          .attr('dy', (t, i) => (i === 0 ? '-0.2em' : '1.2em'))
          .text(t => t);
      })
      .transition().delay(duration).duration(400)
      .style('opacity', 1);
  }

  function hide() {
    svg.transition().duration(reduceMotion ? 0 : 300).style('opacity', 0);
  }

  function describe() {
    return {
      title: "Temu's owner PDD: marketing spend vs. revenue from sales (RMB billions)",
      source: sourceLine(rows),
      description: `Line chart, ${firstYear} to ${rows[rows.length - 1].year}. ` +
        series.map(s => `${s.name} grew ${formatOneDecimal(s.growth)} times`).join('; ') + '.'
    };
  }

  return { show, hide, describe };
}

// ---------- 4a-7. Tariff timeline (Scene 8b) ----------
// An HTML list, filled by D3 from tariff_timeline.csv.
// Step 1: February to May 2, 2025. Step 2: May 2, 2025 to the 2027 law.
function createTimelineView(element, rows) {
  // The events that matter most for the story get a filled dot and their detail
  const KEY_EVENTS = [
    'Tariff on Chinese goods peaks',
    'Temu raises prices',
    'De minimis ends for China and Hong Kong',
    'De minimis suspended worldwide',
    'De minimis ends by law'
  ];
  const MAY_2 = '2025-05-02'; // the day de minimis ended for China: the end of step 1, the start of step 2
  const parseDay = d3.timeParse('%Y-%m-%d');
  const formatDay = d3.timeFormat('%b %-d, %Y');
  const events = rows.filter(d => d.date >= '2025');
  const today = new Date();

  function show(step) {
    const shown = step === 1 ? events.filter(d => d.date <= MAY_2) : events.filter(d => d.date >= MAY_2);
    element.classList.add('is-visible');
    const items = d3.select(element).selectAll('li')
      .data(shown, d => d.date + d.event)
      .join(enter => {
        const li = enter.append('li').attr('class', 'timeline-event');
        li.append('span').attr('class', 'timeline-date');
        li.append('span').attr('class', 'timeline-name');
        li.append('span').attr('class', 'timeline-detail');
        return li;
      })
      .classed('is-key', d => KEY_EVENTS.includes(d.event))
      .classed('is-in', false);
    items.order();
    // A date in the future is marked "planned"
    items.select('.timeline-date').text(d => `${formatDay(parseDay(d.date))}${parseDay(d.date) > today ? ' (planned)' : ''}`);
    items.select('.timeline-name').text(d => d.event);
    items.select('.timeline-detail').text(d => (KEY_EVENTS.includes(d.event) ? d.detail : ''));
    // Events appear one after another, from top to bottom
    items.each(function (d, i) {
      const li = this;
      setTimeout(() => li.classList.add('is-in'), reduceMotion ? 0 : 150 + i * 160);
    });
  }

  function hide() {
    element.classList.remove('is-visible');
  }

  function describe() {
    return {
      title: 'How the de minimis rule ended',
      source: `Sources: ${events.length} news and government pages (see tariff_timeline.csv)`
    };
  }

  return { show, hide, describe };
}

// ---------- 4a-8. Chart: price gap by how the item ships (Scene 8b) ----------
// Two horizontal bars from my price data: items flown from China vs items in a U.S. warehouse.
function createFulfillmentChart(container, groups) {
  const svg = d3.select(container).append('svg').attr('role', 'img').style('opacity', 0);
  const rowsGroup = svg.append('g');

  // "Cross-Border Air" -> "Flown from China", "US Local Warehouse" -> "From a U.S. warehouse"
  const nameOf = d => (d.type.includes('Air') ? 'Flown from China, one parcel at a time' : 'Shipped in bulk to a U.S. warehouse');
  const cheaper = d => -d.averageGap; // as a positive "% cheaper than Amazon"
  const one = d3.format('.1f');

  function show() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    const margin = { top: 30, right: 16, bottom: 30, left: 8 };
    const duration = reduceMotion ? 0 : 900;

    svg.attr('viewBox', `0 0 ${width} ${height}`)
      .attr('aria-label', describe().description)
      .transition().duration(300).style('opacity', 1);

    const x = d3.scaleLinear().domain([0, 100]).range([margin.left, width - margin.right]);
    const y = d3.scaleBand().domain(groups.map(d => d.type)).range([margin.top, height - margin.bottom]).padding(0.4);
    const barHeight = Math.min(44, y.bandwidth() * 0.45);
    const barY = d => y(d.type) + y.bandwidth() / 2 - barHeight / 2;

    const rows = rowsGroup.selectAll('g.ship-row')
      .data(groups, d => d.type)
      .join(enter => {
        const g = enter.append('g').attr('class', 'ship-row');
        g.append('text').attr('class', 'name label-strong');
        g.append('rect').attr('rx', 4);
        g.append('text').attr('class', 'value label-strong').attr('dy', '0.35em');
        g.append('text').attr('class', 'days label-muted');
        g.append('title');
        return g;
      });

    rows.select('.name').attr('x', margin.left).attr('y', d => barY(d) - 10).text(nameOf);
    // The newer way (warehouse) is the bright bar: it is what changed
    rows.select('rect')
      .attr('class', d => (d.type.includes('Air') ? 'bar-older' : 'bar-temu'))
      .attr('y', barY).attr('height', barHeight)
      .attr('x', x(0)).attr('width', 0)
      .transition().duration(duration).delay((d, i) => i * 250).ease(d3.easeCubicOut)
      .attr('width', d => x(cheaper(d)) - x(0));
    rows.select('.value')
      .attr('x', d => x(cheaper(d)) + 8)
      .attr('y', d => barY(d) + barHeight / 2)
      .text(d => `${one(cheaper(d))}% cheaper`)
      .style('opacity', 0)
      .transition().delay((d, i) => duration * 0.8 + i * 250).duration(300)
      .style('opacity', 1);
    rows.select('.days')
      .attr('x', margin.left)
      .attr('y', d => barY(d) + barHeight + 18)
      .text(d => `${d.count} items · arrives in ${one(d.averageDays)} days on average`);
    rows.select('title').text(d => `${nameOf(d)}: ${one(cheaper(d))}% cheaper than Amazon on average (${d.count} items)`);
  }

  function hide() {
    svg.transition().duration(reduceMotion ? 0 : 300).style('opacity', 0);
  }

  function describe() {
    return {
      title: 'How much cheaper than Amazon, by how the item ships',
      source: 'Source: my price comparison of Temu, Amazon and Walmart (prices.csv)',
      description: `Bar chart: ${groups.map(d => `${nameOf(d)}: ${one(cheaper(d))}% cheaper, ${one(d.averageDays)} days`).join('; ')}.`
    };
  }

  return { show, hide, describe };
}

// ---------- 4a-9. Chart: CO2 per tonne-km, air vs sea (Scene 9) ----------
// From doorstep.csv: the air value, and how many times more air emits than sea.
// The sea value is worked out from those two (air ÷ 20 to air ÷ 30).
function createCo2Chart(container, rows) {
  const svg = d3.select(container).append('svg').attr('role', 'img').style('opacity', 0);
  const barsGroup = svg.append('g');
  const footnote = svg.append('text').attr('class', 'label-muted');

  const row = name => rows.find(d => d.metric === name);
  const air = row('Air freight CO2 per tonne-km');
  const times = row('Air vs sea freight CO2 per tonne-km');
  const parcel = row('CO2 for a 1 kg parcel flown from China');
  const bars = [
    { key: 'air', name: 'By air', value: air.value_used, low: air.value_used, high: air.value_used },
    // More "times" means a cleaner sea: the 30× end gives the low sea value
    { key: 'sea', name: 'By sea', value: air.value_used / times.value_used, low: air.value_used / times.value_high, high: air.value_used / times.value_low }
  ];
  const grams = v => `${Math.round(v)} g`;
  const valueText = d => (d.low === d.high ? `about ${grams(d.value)}` : `about ${Math.round(d.low)}–${grams(d.high)}`);

  function show() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    const margin = { top: 30, right: 16, bottom: 60, left: 8 };
    const duration = reduceMotion ? 0 : 900;

    svg.attr('viewBox', `0 0 ${width} ${height}`)
      .attr('aria-label', describe().description)
      .transition().duration(300).style('opacity', 1);

    const x = d3.scaleLinear().domain([0, air.value_used]).range([margin.left, width - margin.right]);
    const y = d3.scaleBand().domain(bars.map(d => d.key)).range([margin.top, height - margin.bottom]).padding(0.4);
    const barHeight = Math.min(44, y.bandwidth() * 0.45);
    const barY = d => y(d.key) + y.bandwidth() / 2 - barHeight / 2;

    const groups = barsGroup.selectAll('g.co2-row')
      .data(bars, d => d.key)
      .join(enter => {
        const g = enter.append('g').attr('class', 'co2-row');
        g.append('text').attr('class', 'name label-strong');
        g.append('rect').attr('rx', 4);
        g.append('text').attr('class', 'value label-strong');
        g.append('title');
        return g;
      });

    groups.select('.name').attr('x', margin.left).attr('y', d => barY(d) - 10).text(d => d.name);
    groups.select('rect')
      .attr('class', d => (d.key === 'air' ? 'bar-temu' : 'bar-older'))
      .attr('y', barY).attr('height', barHeight)
      .attr('x', x(0)).attr('width', 0)
      .transition().duration(duration).delay((d, i) => i * 250).ease(d3.easeCubicOut)
      .attr('width', d => Math.max(3, x(d.value) - x(0)));
    // The value goes under the bar: the sea bar is too short to hold text
    groups.select('.value')
      .attr('x', margin.left)
      .attr('y', d => barY(d) + barHeight + 18)
      .text(d => `${valueText(d)} of CO2 per tonne-km`)
      .style('opacity', 0)
      .transition().delay((d, i) => duration * 0.8 + i * 250).duration(300)
      .style('opacity', 1);
    groups.select('title').text(d => `${d.name}: ${valueText(d)} of CO2 per tonne-km`);

    footnote.attr('x', margin.left).attr('y', height - 16)
      .text(`A 1 kg parcel flown from China: about ${d3.format('~f')(parcel.value_used)} kg of CO2`);
  }

  function hide() {
    svg.transition().duration(reduceMotion ? 0 : 300).style('opacity', 0);
  }

  function describe() {
    return {
      title: 'CO2 for moving one tonne one kilometre',
      source: sourceLine([air, times, parcel]),
      description: `Bar chart: ${bars.map(d => `${d.name}: ${valueText(d)}`).join('; ')} of CO2 per tonne-km.`
    };
  }

  return { show, hide, describe };
}

// ---------- 4a-10. Lists from receipt.csv (Scene 10) ----------
// An HTML list filled by D3. items: [{ key, name, detail, status }]
// show(step) shows the first count(step) items, appearing one after another.
function createListView(element, items, options) {
  function show(step) {
    const shown = items.slice(0, options.count(step));
    element.classList.add('is-visible');
    const rows = d3.select(element).selectAll('li')
      .data(shown, d => d.key)
      .join(enter => {
        const li = enter.append('li');
        li.append('span').attr('class', 'list-name');
        li.append('span').attr('class', 'list-detail');
        li.append('span').attr('class', 'list-status');
        return li;
      });
    rows.select('.list-name').text(d => d.name);
    rows.select('.list-detail').text(d => d.detail);
    rows.select('.list-status').text(d => d.status).style('display', d => (d.status ? null : 'none'));
    rows.each(function (d, i) {
      const li = this;
      if (!li.classList.contains('is-in')) {
        setTimeout(() => li.classList.add('is-in'), reduceMotion ? 0 : 150 + i * 200);
      }
    });
  }

  function hide() {
    element.classList.remove('is-visible');
    d3.select(element).selectAll('li').classed('is-in', false);
  }

  function describe() {
    return { title: options.title, source: options.source };
  }

  return { show, hide, describe };
}

// The receipt lines, with how each one is calculated (receipt.csv)
function receiptNoteItems(rows) {
  return rows.map((d, i) => ({
    key: d.line_item,
    name: `${d.line_item}: ${receiptValue(d, i)}`,
    detail: d.how_to_calculate,
    // Show the status when the line is not simply "from my dataset" or "data ready"
    // (research notes that start with "TODO" stay in receipt.csv, off the page)
    status: /^(From my dataset|Data ready|TODO)/.test(d.status) ? '' : d.status
  }));
}

// Who carries each line of the receipt. The grouping is my reading of the story;
// the values come from receipt.csv.
const PAYERS = [
  { payer: 'You', lines: ['Your payment', 'Import duty'] },
  { payer: 'The factory', lines: ['Supplier profit squeezed'] },
  { payer: 'The planet', lines: ['Air freight CO2'] },
  { payer: 'Temu', lines: ['Temu loss per order'] }
];
function payerItems(rows) {
  return PAYERS.map(group => {
    const lines = rows
      .map((d, i) => ({ d, i }))
      .filter(({ d }) => group.lines.some(start => d.line_item.startsWith(start)));
    return {
      key: group.payer,
      name: group.payer,
      detail: lines.map(({ d, i }) => `${d.line_item}: ${receiptValue(d, i)}`).join(' · '),
      status: ''
    };
  });
}

// ---------- 4a-11. Chart: Temu's losses by year (Scene 10) ----------
// Vertical bars, RMB billions. Only rows in RMB get a bar; a row in another or
// unknown currency gets an empty slot that says so. A projection is drawn as an
// outline. Under each bar: what kind of number it is (they are not all the same).
function createLossesChart(container, rows) {
  const svg = d3.select(container).append('svg').attr('role', 'img').style('opacity', 0);
  const barsGroup = svg.append('g');
  const labelsGroup = svg.append('g');
  const endNote = svg.append('text').attr('class', 'label-strong');

  const inRmb = d => d.currency === 'RMB';
  const isProjection = d => d.estimate_type.toLowerCase().startsWith('projected');
  const rmb = v => `RMB ${d3.format('~f')(v)}B`;
  // "profit expected 2027" in the last row's note: the year the losses should end
  const profitYear = (rows.map(d => /profit expected (\d{4})/.exec(d.note)).find(Boolean) || [])[1];

  // Break a long text into lines of about maxChars characters
  function wrap(text, maxChars) {
    const lines = [''];
    text.split(' ').forEach(word => {
      const last = lines.length - 1;
      if ((lines[last] + ' ' + word).trim().length > maxChars && lines[last]) lines.push(word);
      else lines[last] = (lines[last] + ' ' + word).trim();
    });
    return lines;
  }

  function show() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    const lineCount = 5; // room for up to 5 lines of text under the bars
    const margin = { top: 40, right: 8, bottom: 26 + lineCount * 13, left: 8 };
    const duration = reduceMotion ? 0 : 900;

    svg.attr('viewBox', `0 0 ${width} ${height}`)
      .attr('aria-label', describe().description)
      .transition().duration(300).style('opacity', 1);

    const years = rows.map(d => d.year).concat(profitYear ? [Number(profitYear)] : []);
    const x = d3.scaleBand().domain(years).range([margin.left, width - margin.right]).padding(0.25);
    const y = d3.scaleLinear().domain([0, d3.max(rows.filter(inRmb), d => d.value_used)]).range([height - margin.bottom, margin.top]);
    const base = height - margin.bottom;
    const charsPerLine = Math.max(8, Math.floor(x.bandwidth() / 5.5));

    // Bars (RMB rows only)
    barsGroup.selectAll('rect')
      .data(rows.filter(inRmb), d => d.year)
      .join(enter => enter.append('rect').attr('rx', 4).call(r => r.append('title')))
      .attr('class', d => (isProjection(d) ? 'bar-projected' : 'bar-temu'))
      .attr('x', d => x(d.year))
      .attr('width', x.bandwidth())
      .attr('y', base)
      .attr('height', 0)
      .each(function (d) {
        d3.select(this).select('title').text(`${d.year}: ${rmb(d.value_used)} (${d.estimate_type}; ${d.note})`);
      })
      .transition().duration(duration).delay((d, i) => i * 200).ease(d3.easeCubicOut)
      .attr('y', d => y(d.value_used))
      .attr('height', d => base - y(d.value_used));

    // Labels: value above the bar, then year and kind of number below
    const labels = labelsGroup.selectAll('g.loss-label')
      .data(rows, d => d.year)
      .join(enter => {
        const g = enter.append('g').attr('class', 'loss-label');
        g.append('text').attr('class', 'value label-strong').attr('text-anchor', 'middle');
        g.append('text').attr('class', 'year label-strong').attr('text-anchor', 'middle');
        g.append('text').attr('class', 'kind label-muted').attr('text-anchor', 'middle');
        return g;
      });
    const center = d => x(d.year) + x.bandwidth() / 2;
    labels.select('.value')
      .attr('x', center)
      .attr('y', d => (inRmb(d) ? y(d.value_used) - 8 : base - 8))
      // A row without a known currency gets no bar, only this note
      .text(d => (inRmb(d) ? rmb(d.value_used) : d.currency.includes('TODO') ? 'not comparable' : `in ${d.currency}`));
    labels.select('.year').attr('x', center).attr('y', base + 18).text(d => d.year);
    labels.select('.kind')
      .attr('y', base + 18)
      .each(function (d) {
        d3.select(this).selectAll('tspan')
          .data(wrap(d.estimate_type, charsPerLine).slice(0, lineCount))
          .join('tspan')
          .attr('x', center(d))
          .attr('dy', '1.25em')
          .text(line => line);
      });
    labels.style('opacity', 0)
      .transition().delay((d, i) => duration * 0.7 + i * 200).duration(300)
      .style('opacity', 1);

    // The year the losses are expected to end
    endNote
      .attr('x', profitYear ? x(Number(profitYear)) + x.bandwidth() / 2 : width - margin.right)
      .attr('y', base - 8)
      .attr('text-anchor', 'middle')
      .selectAll('tspan')
      .data(profitYear ? ['profit', 'expected', profitYear] : [])
      .join('tspan')
      .attr('x', profitYear ? x(Number(profitYear)) + x.bandwidth() / 2 : 0)
      .attr('dy', (t, i) => (i === 0 ? '-2.4em' : '1.2em'))
      .text(t => t);
    endNote.style('opacity', 0).transition().delay(duration + rows.length * 200).duration(300).style('opacity', 1);
  }

  function hide() {
    svg.transition().duration(reduceMotion ? 0 : 300).style('opacity', 0);
  }

  function describe() {
    return {
      title: "Temu's estimated losses by year (RMB billions)",
      source: sourceLine(rows),
      description: `Bar chart: ${rows.map(d => (inRmb(d) ? `${d.year}: ${rmb(d.value_used)} (${d.estimate_type})` : `${d.year}: currency unknown`)).join('; ')}.`
    };
  }

  return { show, hide, describe };
}

// ---------- 4a-6. Chart: U.S. de minimis shipments per year (Scene 7) ----------
// One line. Step 1 draws it up to the peak year; step 2 adds the drop after it.
// Years missing from the data (FY2017–19) are bridged by a dashed line, labelled.
function createDeMinimisChart(container, rows) {
  const svg = d3.select(container).append('svg').attr('role', 'img').style('opacity', 0);
  const clipId = 'de-minimis-clip';
  const clipRect = svg.append('defs').append('clipPath').attr('id', clipId).append('rect');
  const gridGroup = svg.append('g');
  const xAxisGroup = svg.append('g').attr('class', 'axis');
  const linesGroup = svg.append('g').attr('clip-path', `url(#${clipId})`);
  const pointsGroup = svg.append('g');
  const labelsGroup = svg.append('g');

  // 1360 -> "1.36B", 685.4 -> "685M"
  const formatShipments = v => (v >= 1000 ? `${d3.format('~f')(v / 1000)}B` : `${Math.round(v)}M`);
  const peak = rows.reduce((a, b) => (b.shipments_millions > a.shipments_millions ? b : a));
  const peakIndex = rows.indexOf(peak);

  // Split the rows into runs of back-to-back years; the jumps between runs are the gaps
  const runs = [];
  rows.forEach((d, i) => {
    if (i === 0 || d.fiscal_year - rows[i - 1].fiscal_year > 1) runs.push([]);
    runs[runs.length - 1].push(d);
  });
  const gaps = runs.slice(1).map((run, i) => [runs[i][runs[i].length - 1], run[0]]);

  let shownCount = 0;

  function show(step) {
    const count = step === 1 ? peakIndex + 1 : rows.length; // step 1: up to the peak
    const width = container.clientWidth;
    const height = container.clientHeight;
    const margin = { top: 46, right: 24, bottom: 34, left: 40 };
    const duration = reduceMotion ? 0 : 1400;

    svg.attr('viewBox', `0 0 ${width} ${height}`)
      .attr('aria-label', describe(step).description)
      .transition().duration(300).style('opacity', 1);

    const x = d3.scaleLinear()
      .domain(d3.extent(rows, d => d.fiscal_year))
      .range([margin.left, width - margin.right]);
    const y = d3.scaleLinear()
      .domain([0, d3.max(rows, d => d.shipments_millions)]).nice()
      .range([height - margin.bottom, margin.top]);

    // Gridlines with their values, and the years below
    const ticks = y.ticks(4);
    gridGroup.selectAll('g').data(ticks).join(enter => {
      const g = enter.append('g');
      g.append('line').attr('class', 'gridline');
      g.append('text').attr('class', 'label-muted').attr('dy', '-0.35em');
      return g;
    }).each(function (v) {
      const g = d3.select(this);
      g.select('line').attr('x1', margin.left).attr('x2', width - margin.right).attr('y1', y(v)).attr('y2', y(v));
      g.select('text').attr('x', margin.left - 36).attr('y', y(v) + 4).text(formatShipments(v));
    });
    xAxisGroup.attr('transform', `translate(0, ${height - margin.bottom})`)
      .call(d3.axisBottom(x).tickValues(rows.map(d => d.fiscal_year)).tickFormat(v => (width < 420 ? `'${String(v).slice(2)}` : `FY${String(v).slice(2)}`)).tickSize(0).tickPadding(10))
      .call(g => g.select('.domain').remove());

    // The line (solid runs + dashed gaps). A clipping rectangle reveals it from left to right.
    const line = d3.line().x(d => x(d.fiscal_year)).y(d => y(d.shipments_millions));
    linesGroup.selectAll('path.line-parcels').data(runs).join('path').attr('class', 'line line-parcels').attr('d', line);
    linesGroup.selectAll('path.line-gap').data(gaps).join('path').attr('class', 'line line-gap').attr('d', line);
    const revealTo = x(rows[count - 1].fiscal_year) + 8;
    clipRect.attr('y', 0).attr('height', height)
      .attr('x', 0)
      .attr('width', shownCount === 0 ? 0 : clipRect.attr('width'))
      .transition().duration(duration).ease(d3.easeCubicInOut)
      .attr('width', revealTo);

    // Points appear when the line reaches them; hover shows the exact value
    const reachTime = d => (duration * Math.max(0, x(d.fiscal_year) - (shownCount === 0 ? 0 : x(rows[shownCount - 1].fiscal_year)))) / Math.max(1, revealTo);
    pointsGroup.selectAll('circle')
      .data(rows, d => d.fiscal_year)
      .join(enter => enter.append('circle').attr('class', 'point-parcels').attr('r', 0).call(c => c.append('title')))
      .attr('cx', d => x(d.fiscal_year))
      .attr('cy', d => y(d.shipments_millions))
      .each(function (d) {
        d3.select(this).select('title').text(`FY${d.fiscal_year}: ${formatShipments(d.shipments_millions)} shipments${d.note ? ` (${d.note})` : ''}`);
      })
      .transition().delay((d, i) => (i < count && i >= shownCount ? reachTime(d) : 0)).duration(300)
      .attr('r', (d, i) => (i >= count ? 0 : i === peakIndex || i === rows.length - 1 ? 6 : 4));

    // Labels: the missing years, the peak, and (step 2) the drop
    const last = rows[rows.length - 1];
    const labels = [
      ...gaps.map(([a, b]) => ({
        key: 'gap',
        x: (x(a.fiscal_year) + x(b.fiscal_year)) / 2,
        // below the dashed line, where the chart is empty
        y: (y(a.shipments_millions) + y(b.shipments_millions)) / 2 + 26,
        anchor: 'start',
        lines: ['no data', `FY${String(a.fiscal_year + 1).slice(2)}–${String(b.fiscal_year - 1).slice(2)}`],
        strong: false,
        shown: true
      })),
      {
        key: 'peak',
        x: x(peak.fiscal_year),
        y: y(peak.shipments_millions) - 26,
        anchor: 'end',
        lines: [`FY${peak.fiscal_year}: ${formatShipments(peak.shipments_millions)}`, peak.note || ''],
        strong: true,
        shown: true
      },
      {
        key: 'drop',
        x: x(last.fiscal_year),
        y: y(last.shipments_millions) + 22,
        anchor: 'end',
        lines: [`FY${last.fiscal_year}: ${formatShipments(last.shipments_millions)}`, `${d3.format('+~f')(last.yoy_change_pct)}% in a year`],
        strong: true,
        shown: count === rows.length
      }
    ];
    labelsGroup.selectAll('text')
      .data(labels, d => d.key)
      .join(enter => enter.append('text').style('opacity', 0))
      .attr('class', d => (d.strong ? 'label-strong' : 'label-muted'))
      .attr('text-anchor', d => d.anchor)
      .attr('x', d => d.x)
      .attr('y', d => d.y)
      .each(function (d) {
        d3.select(this).selectAll('tspan').data(d.lines).join('tspan')
          .attr('x', d.x).attr('dy', (line, i) => (i === 0 ? 0 : '1.2em')).text(line => line);
      })
      .transition().delay(d => (d.shown ? duration * 0.8 : 0)).duration(300)
      .style('opacity', d => (d.shown ? 1 : 0));

    shownCount = count;
  }

  function hide() {
    svg.transition().duration(reduceMotion ? 0 : 300).style('opacity', 0);
    // Reset, so the line draws again next time
    clipRect.interrupt().attr('width', 0);
    pointsGroup.selectAll('circle').interrupt().attr('r', 0);
    labelsGroup.selectAll('text').interrupt().style('opacity', 0);
    shownCount = 0;
  }

  function describe(step) {
    const shown = step === 1 ? rows.slice(0, peakIndex + 1) : rows;
    return {
      title: 'Parcels entering the U.S. under the de minimis rule, per fiscal year',
      source: sourceLine(rows),
      description: `Line chart: ${shown.map(d => `FY${d.fiscal_year}: ${formatShipments(d.shipments_millions)}`).join(', ')}. No data for FY2017 to FY2019.`
    };
  }

  return { show, hide, describe };
}

// ---------- 4a-5. Chart: factory profit margin, normal vs on Temu (Scene 6) ----------
// Two horizontal bars (value_used). Behind each bar, a light band shows the
// range the sources report (value_low to value_high).
function createMarginChart(container, rows) {
  const svg = d3.select(container).append('svg').attr('role', 'img').style('opacity', 0);
  const rowsGroup = svg.append('g');
  const keyText = svg.append('text').attr('class', 'label-muted');

  const pct = v => `${d3.format('~f')(v)}%`;

  function show() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    const margin = { top: 40, right: 16, bottom: 60, left: 8 };
    const duration = reduceMotion ? 0 : 900;

    svg.attr('viewBox', `0 0 ${width} ${height}`)
      .attr('aria-label', describe().description)
      .transition().duration(duration / 3).style('opacity', 1);

    const x = d3.scaleLinear()
      .domain([0, d3.max(rows, d => d.value_high)])
      .range([margin.left, width - margin.right]);
    const y = d3.scaleBand().domain(rows.map(d => d.name)).range([margin.top, height - margin.bottom]).padding(0.35);
    const barHeight = Math.min(44, y.bandwidth() * 0.5);
    const barY = d => y(d.name) + y.bandwidth() - barHeight;

    const groups = rowsGroup.selectAll('g.margin-row')
      .data(rows, d => d.name)
      .join(enter => {
        const g = enter.append('g').attr('class', 'margin-row');
        g.append('text').attr('class', 'name label-strong');
        g.append('rect').attr('class', 'range-band').attr('rx', 4);
        g.append('rect').attr('class', 'bar').attr('rx', 4);
        g.append('text').attr('class', 'value label-strong').attr('dy', '0.35em');
        g.append('text').attr('class', 'range label-muted');
        g.append('title');
        return g;
      });

    groups.select('.name').attr('x', margin.left).attr('y', d => barY(d) - 10).text(d => d.name);

    // The reported range, as a light band
    groups.select('.range-band')
      .attr('y', barY).attr('height', barHeight)
      .attr('x', d => x(d.value_low)).attr('width', d => x(d.value_high) - x(d.value_low))
      .style('opacity', 0)
      .transition().delay(duration).duration(400)
      .style('opacity', 1);

    // The bar grows from zero to value_used
    groups.select('.bar')
      .attr('class', d => (d.isTemu ? 'bar bar-temu' : 'bar bar-older'))
      .attr('y', barY).attr('height', barHeight)
      .attr('x', x(0)).attr('width', 0)
      .transition().duration(duration).delay((d, i) => i * 250).ease(d3.easeCubicOut)
      .attr('width', d => x(d.value_used) - x(0));

    groups.select('.value')
      .attr('x', d => x(d.value_used) + 8)
      .attr('y', d => barY(d) + barHeight / 2)
      .text(d => pct(d.value_used))
      .style('opacity', 0)
      .transition().delay((d, i) => duration * 0.8 + i * 250).duration(300)
      .style('opacity', 1);

    groups.select('.range')
      .attr('x', margin.left)
      .attr('y', d => barY(d) + barHeight + 18)
      .text(d => `sources report ${pct(d.value_low)}–${pct(d.value_high)}`);

    groups.select('title').text(d => `${d.name}: ${pct(d.value_used)} (sources report ${pct(d.value_low)}–${pct(d.value_high)})`);

    keyText.attr('x', margin.left).attr('y', height - 16)
      .text('Light band: the range sources report');
  }

  function hide() {
    svg.transition().duration(reduceMotion ? 0 : 300).style('opacity', 0);
  }

  function describe() {
    return {
      title: 'Profit margin: a normal factory vs a supplier on Temu',
      source: sourceLine(rows),
      description: `Bar chart: ${rows.map(d => `${d.name}: ${pct(d.value_used)}`).join(', ')}.`
    };
  }

  return { show, hide, describe };
}

// ---------- 4a-4. Chart: outside study, price gap by category (Scene 5) ----------
// Horizontal bars. Positive = Temu cheaper than Amazon, negative = Amazon cheaper.
// Each bar has its label above it, so long category names fit in the narrow panel.
function createStudyChart(container, rows) {
  const svg = d3.select(container).append('svg').attr('role', 'img').style('opacity', 0);
  const rowsGroup = svg.append('g');

  const isOverall = d => d.category.includes('(overall)');
  // "Close-match / unbranded items (overall)" -> "Close-match / unbranded items, overall"
  const nameOf = d => d.category.replace(' (overall)', ', overall');
  // 39.24 -> "39.2% cheaper on Temu", -12 -> "12% cheaper on Amazon"
  const valueText = d => (d.pct_cheaper_on_temu >= 0
    ? `${d3.format('~f')(Math.round(d.pct_cheaper_on_temu * 10) / 10)}% cheaper on Temu`
    : `${d3.format('~f')(-d.pct_cheaper_on_temu)}% cheaper on Amazon`);
  // Bar colors: overall results bright, categories lighter, "Amazon cheaper" in Amazon blue
  const barClass = d => (d.pct_cheaper_on_temu < 0 ? 'bar-amazon' : isOverall(d) ? 'bar-temu' : 'bar-older');

  function show() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    const margin = { top: 6, right: 8, bottom: 6, left: 8 };
    const duration = reduceMotion ? 0 : 900;

    svg.attr('viewBox', `0 0 ${width} ${height}`)
      .attr('aria-label', describe().description)
      .transition().duration(duration / 3).style('opacity', 1);

    const x = d3.scaleLinear()
      .domain([Math.min(0, d3.min(rows, d => d.pct_cheaper_on_temu)), d3.max(rows, d => d.pct_cheaper_on_temu)])
      .range([margin.left, width - margin.right]);
    const y = d3.scaleBand().domain(rows.map(d => d.category)).range([margin.top, height - margin.bottom]).padding(0.15);
    const barHeight = Math.min(16, y.bandwidth() * 0.35);
    const barY = d => y(d.category) + y.bandwidth() - barHeight - 4;


    const groups = rowsGroup.selectAll('g.study-row')
      .data(rows, d => d.category)
      .join(enter => {
        const g = enter.append('g').attr('class', 'study-row');
        g.append('text').attr('class', 'name');
        // A short zero line beside each bar (a tall one would cross the names)
        g.append('line').attr('class', 'zero-line');
        g.append('rect').attr('rx', 3);
        g.append('text').attr('class', 'value label-strong').attr('dy', '0.35em');
        return g;
      });

    // Category name (and the study's note, e.g. "77% of catalog") above the bar
    groups.select('.name')
      .attr('x', margin.left)
      .attr('y', d => barY(d) - 6)
      .attr('class', d => (isOverall(d) ? 'name label-strong' : 'name'))
      .text(d => (d.note && !d.note.startsWith('Amazon') ? `${nameOf(d)} (${d.note})` : nameOf(d)));

    groups.select('.zero-line')
      .attr('x1', x(0)).attr('x2', x(0))
      .attr('y1', d => barY(d) - 3)
      .attr('y2', d => barY(d) + barHeight + 3);

    // Bars grow out from the zero line, one after another
    groups.select('rect')
      .attr('class', barClass)
      .attr('y', barY)
      .attr('height', barHeight)
      .attr('x', x(0))
      .attr('width', 0)
      .transition().duration(duration).delay((d, i) => i * 90).ease(d3.easeCubicOut)
      .attr('x', d => Math.min(x(0), x(d.pct_cheaper_on_temu)))
      .attr('width', d => Math.abs(x(d.pct_cheaper_on_temu) - x(0)));

    // Value next to the end of the bar (inside the chart, never cut off)
    groups.select('.value')
      .attr('y', d => barY(d) + barHeight / 2)
      .attr('x', d => (d.pct_cheaper_on_temu >= 0 ? x(d.pct_cheaper_on_temu) + 6 : x(0) + 6))
      .attr('text-anchor', 'start')
      .text(valueText)
      .style('opacity', 0)
      .transition().delay((d, i) => duration * 0.7 + i * 90).duration(300)
      .style('opacity', 1)
      // Long values that would run past the right edge move inside the bar's left end
      .attr('x', function (d) {
        const end = (d.pct_cheaper_on_temu >= 0 ? x(d.pct_cheaper_on_temu) : x(0)) + 6;
        return end + this.getComputedTextLength() > width ? x(0) + 6 : end;
      });
  }

  function hide() {
    svg.transition().duration(reduceMotion ? 0 : 300).style('opacity', 0);
  }

  function describe() {
    return {
      title: 'Outside study: how much cheaper Temu is than Amazon',
      source: sourceLine(rows),
      description: `Bar chart: ${rows.map(d => `${nameOf(d)}: ${valueText(d)}`).join('; ')}.`
    };
  }

  return { show, hide, describe };
}

// ---------- 4a. Chart: bars that are added one step at a time ----------
// Used for U.S. monthly users (Scene 2) and Temu's GMV (Scene 4).
// rows: CSV rows with period, value_used, value_low, value_high, source
// options: { title, formatValue }
// show(step) shows the first "step" bars; the newest one is bright orange.
function createGrowingBarsChart(container, rows, options) {
  const svg = d3.select(container).append('svg')
    .attr('role', 'img')
    .style('opacity', 0);
  const barsGroup = svg.append('g');
  const labelsGroup = svg.append('g');
  const formatValue = options.formatValue;
  let previousCount = 0; // how many bars were showing before this step
  const MARGIN_BOTTOM = 80; // room under the bars for the labels

  // "2023-01" -> "Jan 2023"; other periods stay as they are ("2024-2025 peak")
  const parseMonth = d3.timeParse('%Y-%m');
  const formatMonth = d3.timeFormat('%b %Y');
  const periodLabel = d => (parseMonth(d.period) ? formatMonth(parseMonth(d.period)) : d.period.replace('2024-2025', '2024–25'));

  function show(step) {
    const count = step; // step 1 shows 1 bar, step 2 shows 2 bars, ...
    const width = container.clientWidth;
    const height = container.clientHeight;
    const margin = { top: 36, right: 8, bottom: MARGIN_BOTTOM, left: 8 };
    const duration = reduceMotion ? 0 : 800;

    svg.attr('viewBox', `0 0 ${width} ${height}`)
      .attr('aria-label', describe(step).description)
      .transition().duration(duration / 2)
      .style('opacity', 1);

    const x = d3.scaleBand()
      .domain(rows.map(d => d.period))
      .range([margin.left, width - margin.right])
      .padding(0.3);

    // The scale is fixed to the biggest value, so bars don't jump when new ones arrive
    const y = d3.scaleLinear()
      .domain([0, d3.max(rows, d => d.value_used)])
      .range([height - margin.bottom, margin.top]);

    const isShown = (d, i) => i < count;
    const isNewest = (d, i) => i === count - 1;
    // New bars grow one after another
    const delayFor = (d, i) => (i >= previousCount ? (i - previousCount) * 250 : 0);

    // Bars grow up from the bottom. The newest bar is bright orange, older ones lighter.
    barsGroup.selectAll('rect')
      .data(rows, d => d.period)
      .join(enter => enter.append('rect')
        .attr('y', height - margin.bottom)
        .attr('height', 0)
        .attr('rx', 4))
      .attr('x', d => x(d.period))
      .attr('width', x.bandwidth())
      .attr('class', (d, i) => (isNewest(d, i) ? 'bar-temu' : 'bar-older'))
      .transition().duration(duration).delay(delayFor).ease(d3.easeCubicOut)
      .attr('y', (d, i) => (isShown(d, i) ? y(d.value_used) : height - margin.bottom))
      .attr('height', (d, i) => (isShown(d, i) ? height - margin.bottom - y(d.value_used) : 0));

    // Labels: value above each bar, period (and range of estimates) below
    const labels = labelsGroup.selectAll('g.bar-label')
      .data(rows, d => d.period)
      .join(enter => {
        const g = enter.append('g').attr('class', 'bar-label').style('opacity', 0);
        g.append('text').attr('class', 'value label-strong').attr('text-anchor', 'middle');
        g.append('text').attr('class', 'period').attr('text-anchor', 'middle');
        g.append('text').attr('class', 'range label-muted').attr('text-anchor', 'middle');
        return g;
      });

    labels.select('.value')
      .attr('x', d => x(d.period) + x.bandwidth() / 2)
      .attr('y', d => y(d.value_used) - 8)
      .text(d => formatValue(d.value_used));

    labels.select('.period')
      .attr('x', d => x(d.period) + x.bandwidth() / 2)
      .attr('y', height - margin.bottom + 20)
      .text(periodLabel);

    // When the sources disagree, say so, on two lines: "estimates:" / "84M–133.6M"
    labels.select('.range')
      .attr('y', height - margin.bottom + 38)
      .each(function (d) {
        const lines = d.value_low !== d.value_high
          ? ['estimates:', `${formatValue(d.value_low)}–${formatValue(d.value_high)}`]
          : [];
        d3.select(this).selectAll('tspan')
          .data(lines)
          .join('tspan')
          .attr('x', x(d.period) + x.bandwidth() / 2)
          .attr('dy', (line, i) => (i === 0 ? 0 : '1.2em'))
          .text(line => line);
      });

    labels.transition().duration(duration / 2)
      .delay((d, i) => (i >= previousCount ? duration * 0.6 + delayFor(d, i) : 0))
      .style('opacity', (d, i) => (isShown(d, i) ? 1 : 0));

    previousCount = count;
  }

  function hide() {
    const duration = reduceMotion ? 0 : 300;
    svg.transition().duration(duration).style('opacity', 0);
    // Reset, so the bars grow again next time
    const baseline = container.clientHeight - MARGIN_BOTTOM;
    barsGroup.selectAll('rect').transition().delay(duration).duration(0)
      .attr('y', baseline).attr('height', 0);
    labelsGroup.selectAll('g').transition().delay(duration).duration(0).style('opacity', 0);
    previousCount = 0;
  }

  function describe(step) {
    const shown = rows.slice(0, step);
    return {
      title: options.title,
      source: sourceLine(rows),
      description: `Bar chart: ${shown.map(d => `${periodLabel(d)}: ${formatValue(d.value_used)}`).join(', ')}.`
    };
  }

  return { show, hide, describe };
}

// ---------- 4b. Chart: price comparison (Scene 3) ----------
function createPriceChart(container, products, tooltip) {
  const phoneCase = products.find(d => d.item_id === PHONE_CASE_ID);

  // Step 1: the phone case price in each store
  const priceBars = STORES.map(store => ({ store, value: phoneCase[`${store.key}_price_usd`] }));

  // Step 5: average delivery days in each store, over all products
  const deliveryBars = STORES.map(store => ({ store, value: d3.mean(products, d => d[`${store.key}_eta_days`]) }));

  // Steps 3 to 6: average price difference vs Amazon (negative = Temu is cheaper)
  const averagePct = d3.mean(products, d => d.pct_diff_vs_amazon);

  // Dots are drawn one per row, from most cheaper (top) to least cheaper (bottom)
  const sortedProducts = products.slice().sort((a, b) => d3.ascending(a.pct_diff_vs_amazon, b.pct_diff_vs_amazon));

  // Which products to highlight
  const isPhoneCase = d => d.item_id === PHONE_CASE_ID;
  const isException = d => d.pct_diff_vs_amazon >= 0; // Temu is not cheaper
  const isSameBrand = d => d.match_tier === 'Identical Brand';

  const SOURCE = `Source: my price comparison of ${products.length} products on Temu, Amazon and Walmart (collection date: TODO)`;
  const DOTS_TITLE = `Temu price compared with Amazon, ${products.length} products`;

  // What the chart shows at each step
  // view: 'bars' or 'dots'
  // highlight: which dots are orange and labeled
  // label: the two lines of text next to each highlighted dot
  // dimOthers: fade the dots that are not highlighted
  // showAverage: draw the dashed average line
  const steps = {
    1: {
      view: 'bars',
      bars: priceBars,
      formatValue: v => `$${v.toFixed(2)}`,
      title: 'Same phone case, three stores (price in USD)',
      description: `Bar chart: the phone case costs $${priceBars[0].value} on Temu, $${priceBars[1].value} on Amazon and $${priceBars[2].value} at Walmart.`
    },
    2: {
      view: 'dots',
      highlight: isPhoneCase,
      label: () => ['Your phone case', describePct(phoneCase.pct_diff_vs_amazon)],
      title: DOTS_TITLE,
      description: `Dot plot of ${products.length} products, each placed by how much cheaper it is on Temu than on Amazon.`
    },
    3: {
      view: 'dots',
      highlight: isPhoneCase,
      label: () => ['Your phone case', describePct(phoneCase.pct_diff_vs_amazon)],
      showAverage: true,
      title: DOTS_TITLE,
      description: `Dot plot. On average, Temu is ${describePct(averagePct)} than Amazon.`
    },
    4: {
      view: 'dots',
      highlight: isException,
      label: d => [shortName(d), describePct(d.pct_diff_vs_amazon)],
      dimOthers: true,
      showAverage: true,
      title: DOTS_TITLE,
      description: 'Dot plot. The only product that is more expensive on Temu is an OBD2 scanner.'
    },
    5: {
      view: 'bars',
      bars: deliveryBars,
      formatValue: v => `${formatOneDecimal(v)} days`,
      title: `Average delivery time, ${products.length} products (days)`,
      description: `Bar chart of average delivery days: Temu ${formatOneDecimal(deliveryBars[0].value)}, Amazon ${formatOneDecimal(deliveryBars[1].value)}, Walmart ${formatOneDecimal(deliveryBars[2].value)}.`
    },
    6: {
      view: 'dots',
      highlight: isSameBrand,
      label: d => [shortName(d), describePct(d.pct_diff_vs_amazon)],
      dimOthers: true,
      showAverage: true,
      title: DOTS_TITLE,
      description: 'Dot plot. The two identical branded products are only about 2% cheaper on Temu.'
    }
  };

  // ---------- Build the empty chart once ----------
  const svg = d3.select(container).append('svg')
    .attr('role', 'img')
    .style('opacity', 0)
    .style('pointer-events', 'none');

  // Layers, from back to front. Everything except the bars and dots starts invisible.
  const xAxisGroup = svg.append('g').attr('class', 'axis').style('opacity', 0);
  const axisTitle = svg.append('text').attr('class', 'label-muted').attr('text-anchor', 'middle').style('opacity', 0);
  const zeroLine = svg.append('line').attr('class', 'zero-line').style('opacity', 0);
  const zeroLabel = svg.append('text').attr('class', 'label-muted').attr('text-anchor', 'end').style('opacity', 0);
  const averageLine = svg.append('line').attr('class', 'average-line').style('opacity', 0);
  const averageLabel = svg.append('text').attr('class', 'label-strong').attr('text-anchor', 'start').style('opacity', 0);
  const barsGroup = svg.append('g');
  const dotsGroup = svg.append('g');
  const labelsGroup = svg.append('g');
  let averageShown = false; // so the line is drawn top-to-bottom only when it first appears
  let zeroX = 0;            // remembered, so hideDots() can send the dots back to 0%
  let currentView = null;   // 'bars' or 'dots': what is on screen now

  // Tooltip helpers: show details on hover
  function showTooltip(event, html) {
    const [x, y] = d3.pointer(event, container);
    tooltip.html(html)
      .style('left', `${Math.min(x + 12, container.clientWidth - 180)}px`)
      .style('top', `${y + 12}px`)
      .classed('is-visible', true);
  }
  function hideTooltip() {
    tooltip.classed('is-visible', false);
  }

  // ---------- Bars view (steps 1 and 5) ----------
  function showBars(step, width, height, duration, delay) {
    const margin = { top: 20, right: 70, bottom: 20, left: 62 };

    const x = d3.scaleLinear()
      .domain([0, d3.max(step.bars, d => d.value)])
      .range([margin.left, width - margin.right]);

    const y = d3.scaleBand()
      .domain(STORES.map(s => s.name))
      .range([margin.top, height - margin.bottom])
      .padding(0.35);

    const barHeight = Math.min(y.bandwidth(), 48);
    const middleOf = d => y(d.store.name) + y.bandwidth() / 2;

    // The bars: grow from the left edge
    barsGroup.selectAll('rect')
      .data(step.bars, d => d.store.key)
      .join(enter => enter.append('rect')
        .attr('class', d => `bar-${d.store.key}`)
        .attr('x', margin.left)
        .attr('width', 0)
        .attr('rx', 4))
      .attr('y', d => middleOf(d) - barHeight / 2)
      .attr('height', barHeight)
      .transition().duration(duration).delay(delay).ease(d3.easeCubicOut)
      .attr('x', margin.left)
      .attr('width', d => x(d.value) - margin.left);

    // Store names, left of the bars
    barsGroup.selectAll('text.store-label')
      .data(step.bars, d => d.store.key)
      .join(enter => enter.append('text')
        .attr('class', 'store-label label-strong')
        .attr('text-anchor', 'end')
        .attr('dy', '0.35em')
        .style('opacity', 0))
      .text(d => d.store.name)
      .attr('x', margin.left - 8)
      .attr('y', middleOf)
      .transition().duration(duration).delay(delay)
      .style('opacity', 1);

    // Values, at the end of each bar
    barsGroup.selectAll('text.value-label')
      .data(step.bars, d => d.store.key)
      .join(enter => enter.append('text')
        .attr('class', 'value-label')
        .attr('dy', '0.35em')
        .attr('x', margin.left + 8)
        .style('opacity', 0))
      .text(d => step.formatValue(d.value))
      .attr('y', middleOf)
      .transition().duration(duration).delay(delay).ease(d3.easeCubicOut)
      .attr('x', d => x(d.value) + 6)
      .style('opacity', 1);
  }

  function hideBars(duration) {
    barsGroup.selectAll('rect').transition().duration(duration * 0.6).attr('width', 0);
    barsGroup.selectAll('text').transition().duration(duration * 0.4).style('opacity', 0);
  }

  // ---------- Dots view (steps 2, 3, 4 and 6) ----------
  function showDots(step, width, height, duration, delay) {
    const margin = { top: 44, right: 14, bottom: 48, left: 10 };

    // x: price difference vs Amazon, in %, rounded out to the nearest 10
    const [minPct, maxPct] = d3.extent(products, d => d.pct_diff_vs_amazon);
    const x = d3.scaleLinear()
      .domain([Math.floor(minPct / 10) * 10, Math.max(10, Math.ceil(maxPct / 10) * 10)])
      .range([margin.left, width - margin.right]);

    // y: one row per product
    const y = d3.scalePoint()
      .domain(sortedProducts.map(d => d.item_id))
      .range([margin.top, height - margin.bottom])
      .padding(0.5);

    // Dots are 4px big, smaller when the chart is short (phones), so rows don't overlap
    const radius = Math.max(1.8, Math.min(4, y.step() / 2 - 0.3));
    zeroX = x(0);
    const isHighlighted = d => step.highlight(d);

    // Axis at the bottom: -80 -> "80%" (cheaper), 10 -> "+10%" (more expensive)
    xAxisGroup
      .attr('transform', `translate(0, ${height - margin.bottom})`)
      .transition().duration(duration).delay(delay)
      .style('opacity', 1)
      .call(d3.axisBottom(x)
        .ticks(5)
        .tickSizeOuter(0)
        .tickFormat(v => (v === 0 ? '0%' : v < 0 ? `${-v}%` : `+${v}%`)));

    axisTitle
      .text('← cheaper on Temu than on Amazon')
      .attr('x', (x.range()[0] + x(0)) / 2)
      .attr('y', height - 10)
      .transition().duration(duration).delay(delay)
      .style('opacity', 1);

    // Vertical line at 0% = same price as Amazon
    zeroLine
      .attr('x1', x(0)).attr('x2', x(0))
      .attr('y1', margin.top - 8).attr('y2', height - margin.bottom)
      .transition().duration(duration).delay(delay)
      .style('opacity', 1);

    zeroLabel
      .text('Same price as Amazon')
      .attr('x', x(0) + 4)
      .attr('y', margin.top - 14)
      .transition().duration(duration).delay(delay)
      .style('opacity', 1);

    // The dots: they start at 0% (Amazon's price) and slide to how much cheaper they are
    dotsGroup.selectAll('circle')
      .data(sortedProducts, d => d.item_id)
      .join(enter => enter.append('circle')
        .attr('class', 'dot')
        .attr('cx', x(0))
        .attr('cy', d => y(d.item_id))
        .attr('r', 0)
        .on('mouseenter', (event, d) => showTooltip(event,
          `<strong>${d.item_name}</strong><br>` +
          `Temu $${d.temu_price_usd.toFixed(2)} · Amazon $${d.amazon_price_usd.toFixed(2)}<br>` +
          `Temu is ${describePct(d.pct_diff_vs_amazon)}`))
        .on('mouseleave', hideTooltip))
      .classed('is-highlight', isHighlighted)
      .transition().duration(duration)
      .delay((d, i) => delay + i * 8) // one after another, top to bottom
      .ease(d3.easeCubicInOut)
      .attr('cx', d => x(d.pct_diff_vs_amazon))
      .attr('cy', d => y(d.item_id))
      .attr('r', radius)
      .style('opacity', d => (step.dimOthers && !isHighlighted(d) ? 0.25 : 1));

    // Average line, drawn from top to bottom
    const averageX = x(averagePct);
    if (step.showAverage) {
      averageLine
        .attr('x1', averageX).attr('x2', averageX)
        .attr('y1', margin.top - 8)
        .attr('y2', averageShown ? height - margin.bottom : margin.top - 8)
        .transition().duration(duration).delay(delay)
        .style('opacity', step.dimOthers ? 0.4 : 1)
        .attr('y2', height - margin.bottom);
      averageLabel
        .text(`Average: ${describePct(averagePct)}`)
        .attr('x', Math.max(margin.left, averageX - 40))
        .attr('y', margin.top - 30)
        .transition().duration(duration).delay(delay)
        .style('opacity', step.dimOthers ? 0.4 : 1);
      averageShown = true;
    } else {
      averageShown = false;
      averageLine.transition().duration(duration / 2).style('opacity', 0);
      averageLabel.transition().duration(duration / 2).style('opacity', 0);
    }

    // Labels next to the highlighted dots.
    // Dots on the left half get the label on their right, and the other way around.
    const middleX = (x.range()[0] + x.range()[1]) / 2;
    const labelOnRight = d => x(d.pct_diff_vs_amazon) < middleX;

    // Highlighted dots in neighboring rows would get overlapping labels.
    // Going from the bottom up, push each label up until it is at least
    // two lines (30px) above the label below it.
    const highlighted = sortedProducts.filter(isHighlighted);
    const labelY = new Map(highlighted.map(d => [d.item_id, y(d.item_id)]));
    for (let i = highlighted.length - 2; i >= 0; i--) {
      const below = labelY.get(highlighted[i + 1].item_id);
      const current = labelY.get(highlighted[i].item_id);
      labelY.set(highlighted[i].item_id, Math.min(current, below - 30));
    }

    labelsGroup.selectAll('text')
      .data(highlighted, d => d.item_id)
      .join(
        enter => enter.append('text')
          .attr('class', 'label-strong')
          .style('opacity', 0),
        update => update,
        exit => exit.transition().duration(duration / 3).style('opacity', 0).remove()
      )
      .attr('y', d => labelY.get(d.item_id))
      .attr('text-anchor', d => (labelOnRight(d) ? 'start' : 'end'))
      .each(function (d) {
        // Two lines (tspans), centered on the dot: the name, then the number
        const labelX = x(d.pct_diff_vs_amazon) + (labelOnRight(d) ? 10 : -10);
        d3.select(this).selectAll('tspan')
          .data(step.label(d))
          .join('tspan')
          .attr('x', labelX)
          .attr('dy', (line, i) => (i === 0 ? '-0.25em' : '1.2em'))
          .text(line => line);
      })
      .transition().duration(duration / 2).delay(delay + duration)
      .style('opacity', 1);
  }

  function hideDots(duration) {
    // The dots slide back to 0% (Amazon's price) and shrink away
    dotsGroup.selectAll('circle')
      .transition().duration(duration * 0.6)
      .attr('cx', zeroX)
      .attr('r', 0)
      .style('opacity', 0);
    labelsGroup.selectAll('text').transition().duration(duration / 3).style('opacity', 0).remove();
    averageShown = false;
    [xAxisGroup, axisTitle, zeroLine, zeroLabel, averageLine, averageLabel].forEach(element =>
      element.transition().duration(duration * 0.4).style('opacity', 0));
  }

  // ---------- Switch the chart to a step ----------
  function show(stepNumber) {
    const step = steps[stepNumber];
    const duration = reduceMotion ? 0 : 900;
    const width = container.clientWidth;
    const height = container.clientHeight;

    svg.attr('viewBox', `0 0 ${width} ${height}`)
      .attr('aria-label', step.description)
      .style('pointer-events', null)
      .transition('fade').duration(duration / 3)
      .style('opacity', 1);

    // When switching between bars and dots, the old view leaves first,
    // then the new one arrives (delay).
    const switching = currentView !== null && currentView !== step.view;
    const delay = switching ? duration * 0.5 : 0;

    if (step.view === 'bars') {
      if (switching) hideDots(duration);
      showBars(step, width, height, duration, delay);
    } else {
      if (switching) hideBars(duration);
      showDots(step, width, height, duration, delay);
    }
    currentView = step.view;
  }

  function hide() {
    const duration = reduceMotion ? 0 : 300;
    svg.style('pointer-events', 'none')
      .transition('fade').duration(duration)
      .style('opacity', 0);
    hideTooltip();
    // Reset, so the next show() starts fresh
    if (currentView === 'dots') hideDots(duration);
    if (currentView === 'bars') hideBars(duration);
    currentView = null;
  }

  function describe(stepNumber) {
    const step = steps[stepNumber];
    return { title: step.title, source: SOURCE, description: step.description };
  }

  return { show, hide, describe };
}

// ---------- 4c. Views made of HTML (the strategy list, the placeholder) ----------
function createHtmlView(element, info) {
  return {
    show() { element.classList.add('is-visible'); },
    hide() { element.classList.remove('is-visible'); },
    describe: info
  };
}

// ---------- 4c-2. Chart: PDD's revenue by source, stacked (Scene 4) ----------
// The two parts of PDD's revenue (online marketing services + transaction
// services) add up to its total revenue, in the same unit (RMB billions),
// so they can be stacked: the top edge is the total, the bands are the mix.
// Marketing *spending* is not revenue, so it is not in this chart.
function createRevenueMixChart(container, rows) {
  const SERIES = [
    { key: 'online_marketing_revenue_rmb_b', name: 'Online marketing services', className: 'area-online' },
    { key: 'transaction_services_revenue_rmb_b', name: 'Transaction services', className: 'area-transactions' }
  ];
  const stacked = d3.stack().keys(SERIES.map(s => s.key))(rows);
  const first = rows[0];
  const last = rows[rows.length - 1];
  const share = d => d.transaction_services_revenue_rmb_b / (d.transaction_services_revenue_rmb_b + d.online_marketing_revenue_rmb_b);
  const rmb = v => `RMB ${d3.format(',.0f')(v)}B`;

  const svg = d3.select(container).append('svg').attr('role', 'img').style('opacity', 0).style('pointer-events', 'none');
  const clipId = 'revenue-mix-clip';
  const clipRect = svg.append('clipPath').attr('id', clipId).append('rect');
  const gridGroup = svg.append('g');
  const yAxisGroup = svg.append('g').attr('class', 'axis');
  const xAxisGroup = svg.append('g').attr('class', 'axis');
  const areaGroup = svg.append('g').attr('clip-path', `url(#${clipId})`);
  const labelsGroup = svg.append('g');

  function show() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    const margin = { top: 34, right: Math.min(170, width * 0.3), bottom: 34, left: 40 };
    const duration = reduceMotion ? 0 : 1600;

    svg.attr('viewBox', `0 0 ${width} ${height}`)
      .attr('aria-label', describe().description)
      .transition().duration(300).style('opacity', 1);

    const x = d3.scaleLinear().domain(d3.extent(rows, d => d.year)).range([margin.left, width - margin.right]);
    const y = d3.scaleLinear().domain([0, d3.max(rows, d => d.total_revenue_rmb_b)]).nice().range([height - margin.bottom, margin.top]);

    gridGroup.selectAll('line').data(y.ticks(5)).join('line')
      .attr('class', 'gridline')
      .attr('x1', margin.left).attr('x2', width - margin.right)
      .attr('y1', d => y(d)).attr('y2', d => y(d));
    yAxisGroup.attr('transform', `translate(${margin.left},0)`)
      .call(d3.axisLeft(y).ticks(5).tickSize(0).tickPadding(8))
      .call(g => g.select('.domain').remove());
    xAxisGroup.attr('transform', `translate(0,${height - margin.bottom})`)
      .call(d3.axisBottom(x).tickValues(rows.map(d => d.year)).tickFormat(d3.format('d')).tickSize(0).tickPadding(10))
      .call(g => g.select('.domain').remove());

    const area = d3.area()
      .x(d => x(d.data.year))
      .y0(d => y(d[0]))
      .y1(d => y(d[1]))
      .curve(d3.curveMonotoneX);
    areaGroup.selectAll('path').data(stacked, d => d.key).join('path')
      .attr('class', (d, i) => `area ${SERIES[i].className}`)
      .attr('d', area);

    // The areas grow from the first year to the last
    clipRect.attr('x', 0).attr('y', 0).attr('height', height).attr('width', x(first.year));
    clipRect.transition().duration(duration).ease(d3.easeCubicInOut).attr('width', width);

    // Labels: the total over each year, the two band names at the right,
    // and the share of transaction services in the first and the last year
    const top = stacked[stacked.length - 1];
    const labels = [
      ...rows.map((d, i) => ({ x: x(d.year), y: y(top[i][1]) - 9, text: rmb(d.total_revenue_rmb_b), className: 'label-strong', anchor: 'middle', at: i })),
      ...SERIES.map((s, k) => {
        const end = stacked[k][rows.length - 1];
        return { x: width - margin.right + 10, y: y((end[0] + end[1]) / 2) - 6, text: s.name, className: 'label-strong', anchor: 'start', at: rows.length };
      }),
      ...SERIES.map((s, k) => {
        const end = stacked[k][rows.length - 1];
        return { x: width - margin.right + 10, y: y((end[0] + end[1]) / 2) + 11, text: rmb(last[s.key]), className: 'label-muted', anchor: 'start', at: rows.length };
      }),
      ...[0, rows.length - 1].map(i => ({
        x: x(rows[i].year) + (i === 0 ? 8 : -8),
        y: y((top[i][0] + top[i][1]) / 2) + 4,
        text: `${Math.round(share(rows[i]) * 100)}%`,
        className: 'label-strong label-on-area',
        anchor: i === 0 ? 'start' : 'end',
        at: i
      }))
    ];
    labelsGroup.selectAll('text').data(labels).join('text')
      .attr('class', d => d.className)
      .attr('text-anchor', d => d.anchor)
      .attr('x', d => d.x).attr('y', d => d.y)
      .text(d => d.text)
      .style('opacity', 0)
      .transition().delay(d => duration * Math.min(1, d.at / (rows.length - 1)) * 0.85).duration(400)
      .style('opacity', 1);
  }

  function hide() {
    svg.transition().duration(reduceMotion ? 0 : 300).style('opacity', 0);
  }

  function describe() {
    return {
      title: 'PDD Holdings revenue by source (whole company, RMB billions)',
      source: sourceLine(rows),
      description: `Stacked area chart. Total revenue grew from ${rmb(first.total_revenue_rmb_b)} in ${first.year} to ${rmb(last.total_revenue_rmb_b)} in ${last.year}. Transaction services grew from ${Math.round(share(first) * 100)}% to ${Math.round(share(last) * 100)}% of the two revenue sources.`
    };
  }

  return { show, hide, describe };
}

// ---------- 4c-3. Chart: every product's price on Temu and on Amazon (Scene 3) ----------
// A dumbbell per product: an orange dot (Temu) and a blue dot (Amazon) joined
// by a line, so the line's length is the price gap. Sorted by the gap in
// dollars, biggest first. The rows come in one after another, top to bottom.
function createDumbbellChart(container, products, tooltip) {
  const gap = d => d.amazon_price_usd - d.temu_price_usd;
  const rows = [...products].sort((a, b) => gap(b) - gap(a));
  const phoneCase = products.find(d => d.item_id === PHONE_CASE_ID);
  const exceptions = products.filter(d => gap(d) < 0);
  const money = v => `$${v.toFixed(2)}`;

  const svg = d3.select(container).append('svg').attr('role', 'img').style('opacity', 0).style('pointer-events', 'none');
  const legendGroup = svg.append('g');
  const xAxisGroup = svg.append('g').attr('class', 'axis');
  const axisTitle = svg.append('text').attr('class', 'label-muted').attr('text-anchor', 'end');
  const rowsGroup = svg.append('g');
  const notesGroup = svg.append('g');

  function show() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    const margin = { top: 44, right: 14, bottom: 40, left: 14 };
    const duration = reduceMotion ? 0 : 500;
    const stagger = reduceMotion ? 0 : 22;

    svg.attr('viewBox', `0 0 ${width} ${height}`)
      .attr('aria-label', describe().description)
      .style('pointer-events', 'auto')
      .transition().duration(300).style('opacity', 1);

    const x = d3.scaleLinear()
      .domain([0, d3.max(rows, d => Math.max(d.temu_price_usd, d.amazon_price_usd))]).nice()
      .range([margin.left, width - margin.right]);
    const y = d3.scaleBand().domain(rows.map(d => d.item_id)).range([margin.top, height - margin.bottom]).padding(0.2);
    const radius = Math.max(2, Math.min(5, y.bandwidth() / 2));

    // Legend: what the two dots mean
    const legend = [
      { className: 'dumbbell-temu', text: 'Temu' },
      { className: 'dumbbell-amazon', text: 'Amazon' }
    ];
    const items = legendGroup.selectAll('g').data(legend).join(enter => {
      const g = enter.append('g');
      g.append('circle').attr('r', 5);
      g.append('text').attr('class', 'label-strong').attr('x', 10).attr('y', 4);
      return g;
    });
    items.attr('transform', (d, i) => `translate(${margin.left + 5 + i * 78},${margin.top - 26})`);
    items.select('circle').attr('class', d => d.className);
    items.select('text').text(d => d.text);

    xAxisGroup.attr('transform', `translate(0,${height - margin.bottom + 6})`)
      .call(d3.axisBottom(x).ticks(5).tickFormat(v => `$${v}`).tickSize(0).tickPadding(8))
      .call(g => g.select('.domain').remove());
    axisTitle.attr('x', width - margin.right).attr('y', margin.top - 22)
      .text(`${rows.length} products, biggest price gap first`);

    const groups = rowsGroup.selectAll('g.dumbbell').data(rows, d => d.item_id).join(enter => {
      const g = enter.append('g').attr('class', 'dumbbell');
      g.append('line').attr('class', 'dumbbell-line');
      g.append('circle').attr('class', 'dumbbell-amazon');
      g.append('circle').attr('class', 'dumbbell-temu');
      // an invisible strip over the whole row, for the tooltip
      g.append('rect').attr('class', 'dumbbell-hit');
      return g;
    })
      .classed('is-phone-case', d => d.item_id === PHONE_CASE_ID)
      .classed('is-exception', d => gap(d) < 0)
      .attr('transform', d => `translate(0,${y(d.item_id) + y.bandwidth() / 2})`);

    groups.select('.dumbbell-line')
      .attr('x1', d => x(d.temu_price_usd)).attr('x2', d => x(d.temu_price_usd))
      .transition().delay((d, i) => i * stagger).duration(duration).ease(d3.easeCubicOut)
      .attr('x2', d => x(d.amazon_price_usd));
    groups.select('.dumbbell-temu')
      .attr('cx', d => x(d.temu_price_usd)).attr('r', 0)
      .transition().delay((d, i) => i * stagger).duration(duration / 2)
      .attr('r', radius);
    groups.select('.dumbbell-amazon')
      .attr('cx', d => x(d.temu_price_usd)).attr('r', radius)
      .style('opacity', 0)
      .transition().delay((d, i) => i * stagger).duration(duration).ease(d3.easeCubicOut)
      .attr('cx', d => x(d.amazon_price_usd))
      .style('opacity', 1);
    groups.select('.dumbbell-hit')
      .attr('x', margin.left).attr('y', -y.step() / 2)
      .attr('width', width - margin.left - margin.right).attr('height', y.step())
      .on('mousemove', (event, d) => {
        const [px, py] = d3.pointer(event, container);
        tooltip.html(`<strong>${d.item_name}</strong><br>${d.category}<br>Temu ${money(d.temu_price_usd)} · Amazon ${money(d.amazon_price_usd)}`)
          .style('left', `${Math.min(px + 12, container.clientWidth - 180)}px`)
          .style('top', `${py + 12}px`)
          .classed('is-visible', true);
      })
      .on('mouseleave', () => tooltip.classed('is-visible', false));

    // Two notes, written next to their rows once all rows are in
    const notes = [
      { d: phoneCase, text: `Your phone case: ${money(phoneCase.temu_price_usd)} vs ${money(phoneCase.amazon_price_usd)}` },
      ...exceptions.map(d => ({ d, text: `${shortName(d)}: the only item cheaper on Amazon` }))
    ];
    notesGroup.selectAll('text').data(notes).join('text')
      .attr('class', 'label-strong dumbbell-note')
      .attr('x', n => x(Math.max(n.d.temu_price_usd, n.d.amazon_price_usd)) + 10)
      .attr('y', n => y(n.d.item_id) + y.bandwidth() / 2 + 4)
      .attr('text-anchor', 'start')
      .text(n => n.text)
      .style('opacity', 0)
      .transition().delay(rows.length * stagger + duration).duration(400)
      .style('opacity', 1);
  }

  function hide() {
    tooltip.classed('is-visible', false);
    svg.style('pointer-events', 'none').transition().duration(reduceMotion ? 0 : 300).style('opacity', 0);
  }

  function describe() {
    return {
      title: 'Each product on Temu and on Amazon (price in USD)',
      source: `my price comparison of ${products.length} products`,
      description: `Dumbbell plot of ${rows.length} products. ${rows.length - exceptions.length} are cheaper on Temu; the exception is ${exceptions.map(d => d.item_name).join(', ')}.`
    };
  }

  return { show, hide, describe };
}

// ---------- 4c-4. Heatmap: prices by category and store (Scene 3) ----------
// One row per product category, one column per store. For each item, its
// price at a store is divided by the highest of its three prices (so the
// priciest store is 100%); a cell is the average of that over the category's
// items. Darker = closer to the highest price. Every value comes from prices.csv.
function createHeatmapChart(container, products) {
  const index = (d, store) => d[`${store}_price_usd`] / Math.max(...STORES.map(s => d[`${s.key}_price_usd`]));
  const categories = d3.rollups(products, items => ({
    count: items.length,
    values: Object.fromEntries(STORES.map(s => [s.key, d3.mean(items, d => index(d, s.key))]))
  }), d => d.category)
    .map(([category, summary]) => ({ category, ...summary }))
    .sort((a, b) => a.values.temu - b.values.temu);
  const cells = categories.flatMap(c => STORES.map((s, column) => ({ category: c.category, store: s, column, value: c.values[s.key] })));
  // light (cheap) to dark (the highest price): paper, pale cobalt, cobalt, ink
  const color = d3.scaleSequential(d3.interpolateRgbBasis(['#f6efe4', '#c9d2f2', '#5a73d6', '#1f2a6b'])).domain([0, 1]);
  const percent = v => `${Math.round(v * 100)}%`;

  const svg = d3.select(container).append('svg').attr('role', 'img').style('opacity', 0).style('pointer-events', 'none');
  const gradient = svg.append('defs').append('linearGradient').attr('id', 'heatmap-legend-gradient');
  gradient.selectAll('stop').data(d3.range(0, 1.01, 0.25)).join('stop')
    .attr('offset', d => `${d * 100}%`).attr('stop-color', d => color(d));
  const legendGroup = svg.append('g');
  const columnsGroup = svg.append('g');
  const rowsGroup = svg.append('g');
  const cellsGroup = svg.append('g');

  function show() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    const labelWidth = Math.min(170, width * 0.36);
    const margin = { top: 92, right: 6, bottom: 8, left: labelWidth };
    const duration = reduceMotion ? 0 : 500;

    svg.attr('viewBox', `0 0 ${width} ${height}`)
      .attr('aria-label', describe().description)
      .transition().duration(300).style('opacity', 1);

    const x = d3.scaleBand().domain(STORES.map(s => s.key)).range([margin.left, width - margin.right]).padding(0.04);
    const rowHeight = Math.min(56, (height - margin.top - margin.bottom) / categories.length);
    const y = d3.scaleBand().domain(categories.map(c => c.category))
      .range([margin.top, margin.top + rowHeight * categories.length]).padding(0.06);

    // Legend: the color scale from 0% to 100% of the highest price
    const legendWidth = Math.min(220, width - 20);
    legendGroup.attr('transform', 'translate(0,4)');
    legendGroup.selectAll('rect').data([0]).join('rect')
      .attr('x', 0).attr('y', 18).attr('width', legendWidth).attr('height', 10)
      .attr('fill', 'url(#heatmap-legend-gradient)');
    legendGroup.selectAll('text.tick').data([0, 0.5, 1]).join('text')
      .attr('class', 'tick label-muted')
      .attr('x', d => d * legendWidth).attr('y', 44)
      .attr('text-anchor', (d, i) => ['start', 'middle', 'end'][i])
      .text(percent);
    legendGroup.selectAll('text.caption').data([0]).join('text')
      .attr('class', 'caption label-muted').attr('x', 0).attr('y', 10)
      .text('Price as a share of the highest of the three prices for the same item');

    columnsGroup.selectAll('text').data(STORES).join('text')
      .attr('class', 'label-strong').attr('text-anchor', 'middle')
      .attr('x', s => x(s.key) + x.bandwidth() / 2).attr('y', margin.top - 10)
      .text(s => s.name);
    rowsGroup.selectAll('text').data(categories).join('text')
      .attr('class', 'label-strong heatmap-row')
      .attr('x', margin.left - 10).attr('y', c => y(c.category) + y.bandwidth() / 2 + 4)
      .attr('text-anchor', 'end')
      .text(c => `${c.category} (${c.count})`);

    const groups = cellsGroup.selectAll('g').data(cells, d => `${d.category}-${d.store.key}`).join(enter => {
      const g = enter.append('g');
      g.append('rect').attr('class', 'heatmap-cell');
      g.append('text').attr('class', 'heatmap-value').attr('text-anchor', 'middle');
      return g;
    });
    groups.select('rect')
      .attr('x', d => x(d.store.key)).attr('y', d => y(d.category))
      .attr('width', x.bandwidth()).attr('height', y.bandwidth())
      .attr('fill', color(0))
      .transition().delay(d => d.column * 350).duration(duration)
      .attr('fill', d => color(d.value));
    groups.select('text')
      .attr('x', d => x(d.store.key) + x.bandwidth() / 2).attr('y', d => y(d.category) + y.bandwidth() / 2 + 5)
      .classed('is-dark', d => d.value > 0.5)
      .text(d => percent(d.value))
      .style('opacity', 0)
      .transition().delay(d => d.column * 350 + duration / 2).duration(300)
      .style('opacity', 1);
  }

  function hide() {
    svg.transition().duration(reduceMotion ? 0 : 300).style('opacity', 0);
  }

  function describe() {
    const temu = d3.extent(categories, c => c.values.temu);
    return {
      title: 'Prices by product category and store',
      source: `my price comparison of ${products.length} products`,
      description: `Heatmap of ${categories.length} categories and three stores. In every category Temu's average price is ${percent(temu[0])} to ${percent(temu[1])} of the highest price for the same item.`
    };
  }

  return { show, hide, describe };
}

// ---------- 4c-5. Waffle chart: a share out of 100 (Scenes 1 and 7) ----------
// A 10 x 10 grid: each square is 1%. The squares for the share fill in one by
// one, from the bottom left. Uses the same numbers as the big-number view.
function createWaffleChart(container, stats) {
  const svg = d3.select(container).append('svg').attr('role', 'img').style('opacity', 0).style('pointer-events', 'none');
  const valueText = svg.append('text').attr('class', 'waffle-value');
  const labelText = svg.append('text').attr('class', 'label-strong');
  const cellsGroup = svg.append('g');
  const noteText = svg.append('text').attr('class', 'label-muted');
  let counter = null;

  function show(key) {
    const stat = stats[key];
    const width = container.clientWidth;
    const height = container.clientHeight;
    const filled = Math.round(stat.value);
    const stagger = reduceMotion ? 0 : 14;

    svg.attr('viewBox', `0 0 ${width} ${height}`)
      .attr('aria-label', describe(key).description)
      .transition().duration(300).style('opacity', 1);

    const top = 104;
    const size = Math.max(80, Math.min(width, height - top - 34));
    const cell = size / 10;
    const gapSize = cell * 0.16;

    valueText.attr('x', 0).attr('y', 62);
    labelText.attr('x', 0).attr('y', 88).text(stat.label);
    noteText.attr('x', 0).attr('y', top + size + 22)
      .text(stat.low !== stat.high
        ? `Each square = 1% · estimates range from ${stat.low}% to ${stat.high}%`
        : 'Each square = 1%');

    // Count up with the squares
    if (counter) counter.kill();
    const shown = { value: 0 };
    counter = gsap.to(shown, {
      value: stat.value,
      duration: reduceMotion ? 0 : (filled * stagger) / 1000 + 0.3,
      ease: 'none',
      onUpdate: () => valueText.text(`${Math.round(shown.value)}%`)
    });

    cellsGroup.selectAll('rect').data(d3.range(100)).join('rect')
      .attr('class', 'waffle-cell')
      .attr('x', i => (i % 10) * cell)
      .attr('y', i => top + (9 - Math.floor(i / 10)) * cell)
      .attr('width', cell - gapSize).attr('height', cell - gapSize)
      .attr('rx', gapSize / 2)
      .classed('is-on', false)
      .transition().delay(i => i * stagger).duration(0)
      .on('end', function (i) { d3.select(this).classed('is-on', i < filled); });
  }

  function hide() {
    if (counter) counter.kill();
    svg.transition().duration(reduceMotion ? 0 : 300).style('opacity', 0);
  }

  function describe(key) {
    const stat = stats[key];
    return {
      title: stat.title,
      source: stat.source,
      description: `Waffle chart: ${Math.round(stat.value)} of 100 squares are filled: ${Math.round(stat.value)}% ${stat.label}.`
    };
  }

  return { show, hide, describe };
}

// ---------- 4d. The panel: switches between views ----------
function createPanel(data) {
  const chartElement = document.querySelector('#panel-chart');
  const titleElement = document.querySelector('#panel-title');
  const sourceElement = document.querySelector('#panel-source');
  const placeholderElement = document.querySelector('#panel-placeholder');
  const tooltip = d3.select(chartElement).append('div').attr('class', 'chart-tooltip');

  const stats = buildStats(data);
  const views = {
    stat: createStatView(document.querySelector('#panel-stat'), stats),
    waffle: createWaffleChart(chartElement, stats),
    revenueMix: createRevenueMixChart(chartElement, data.pdd),
    dumbbell: createDumbbellChart(chartElement, data.products, tooltip),
    heatmap: createHeatmapChart(chartElement, data.products),
    superBowl: createSuperBowlChart(chartElement, data.superBowl),
    spend: createSpendChart(chartElement, data.pdd),
    users: createGrowingBarsChart(chartElement, data.usersRows, {
      title: 'Temu monthly users in the U.S. (millions)',
      formatValue: formatMillions
    }),
    gmv: createGrowingBarsChart(chartElement, data.gmvRows, {
      title: 'Value of everything sold on Temu per year (GMV, USD billions)',
      formatValue: v => `$${d3.format('~f')(v)}B`
    }),
    prices: createPriceChart(chartElement, data.products, tooltip),
    strategy: createHtmlView(document.querySelector('#panel-strategy'), () => ({
      title: "Temu's strategy in four words",
      source: 'Source: TODO'
    })),
    study: createStudyChart(chartElement, data.study),
    margins: createMarginChart(chartElement, data.marginRows),
    deMinimis: createDeMinimisChart(chartElement, data.deMinimis),
    timeline: createTimelineView(document.querySelector('#panel-timeline'), data.tariffs),
    fulfillment: createFulfillmentChart(chartElement, data.fulfillment),
    co2: createCo2Chart(chartElement, data.doorstep),
    receiptNotes: createListView(document.querySelector('#panel-receipt-notes'), receiptNoteItems(data.receipt), {
      count: step => (step === 1 ? 1 : data.receipt.length),
      title: 'How each line of the receipt is calculated',
      source: 'Source: my calculations (receipt.csv)'
    }),
    payers: createListView(document.querySelector('#panel-payers'), payerItems(data.receipt), {
      count: () => PAYERS.length,
      title: `Who paid for your $${data.phoneCase.temu_price_usd.toFixed(2)} phone case`,
      source: 'Source: my calculations (receipt.csv)'
    }),
    losses: createLossesChart(chartElement, data.losses),
    explainer: createHtmlView(document.querySelector('#panel-deminimis'), () => ({
      title: 'What is de minimis?',
      source: sourceLine(data.tariffs.slice(0, 1))
    })),
    placeholder: createHtmlView(placeholderElement, scene => ({
      title: `Scene ${scene}`,
      source: ''
    })),
    // Data that is still missing: say so clearly instead of inventing numbers
    todo: createHtmlView(placeholderElement, key => todoNotes[key])
  };

  // The case's price in the de minimis explainer, from prices.csv
  document.querySelector('#deminimis-price').textContent = `$${data.phoneCase.temu_price_usd.toFixed(2)}`;

  // Notes for data that is still missing (shown with the "todo" view)
  const todoNotes = {
    markups: {
      title: 'Markups along the usual chain',
      source: 'Source: TODO',
      text: 'TODO: find a source for the typical markup at each step (exporter, importer, wholesaler, store). Until then, the diagram shows no numbers.'
    }
  };

  let currentViewName = null;

  // view: which view to show; step: the step inside that view (or the scene number for the placeholder)
  // The compositions (style.css) give the chart a different size from step to
  // step. The D3 charts measure their box when they draw, so draw the current
  // chart again once its box has a new size (after the move has finished).
  const chartBox = document.querySelector('#panel-chart');
  let currentStep = null;
  let drawnSize = '';
  let redrawTimer = null;
  const sizeOf = () => `${chartBox.clientWidth}x${chartBox.clientHeight}`;
  new ResizeObserver(() => {
    clearTimeout(redrawTimer);
    redrawTimer = setTimeout(() => {
      if (!currentViewName || sizeOf() === drawnSize) return;
      drawnSize = sizeOf();
      views[currentViewName].show(currentStep);
    }, 250);
  }).observe(chartBox);

  function show(viewName, step) {
    currentStep = step;
    drawnSize = sizeOf();
    if (currentViewName && currentViewName !== viewName) views[currentViewName].hide();
    // (placeholder and todo share one element; show() below makes it visible again)
    currentViewName = viewName;

    if (viewName === 'placeholder') {
      placeholderElement.textContent = `The chart for Scene ${step} is coming next.`;
    }
    if (viewName === 'todo') {
      placeholderElement.textContent = todoNotes[step].text;
    }
    views[viewName].show(step);

    const info = views[viewName].describe(step);
    titleElement.textContent = info.title;
    sourceElement.textContent = info.source;
  }

  return { show };
}

// =========================================================
// 5. The story map: what the stage and the panel show at each step
// =========================================================
// Key: "scene-step". layout: the composition (style.css, "Compositions"),
// stage: the stage moment, panel: the data panel view (null = no chart).
// STORY-MAP: written by tools/build_story.py from content.md
const story = {
  '1-1': { layout: 'hero-l', stage: '1-1', panel: null },
  '1-2': { layout: 'hero-l', stage: '1-1b', panel: null },
  '1-3': { layout: 'inset-l', stage: '1-2', panel: ['waffle', 'aware'] },
  '1-4': { layout: 'inset-l', stage: '1-3', panel: ['stat', 'metaAds'] },
  '1-5': { layout: 'inset-l', stage: '1-3', panel: ['stat', 'google'] },
  '1-6': { layout: 'data-l', stage: '1-4', panel: ['superBowl'] },
  '1-7': { layout: 'data-l', stage: '1-5', panel: ['spend'] },
  '1-8': { layout: 'hero-l', stage: '1-5', panel: null },
  '2-1': { layout: 'hero-l', stage: '2-1', panel: null },
  '2-2': { layout: 'data-l', stage: '2-2', panel: ['users', 3] },
  '2-3': { layout: 'data-l', stage: '2-3', panel: ['users', 3] },
  '2-4': { layout: 'flywheel', stage: '2-4', panel: ['strategy'] },
  '2-5': { layout: 'hero-l', stage: '2-3', panel: null },
  '3-1': { layout: 'inset-r', stage: '3-1', panel: ['prices', 1] },
  '3-2': { layout: 'inset-r', stage: '3-1', panel: ['prices', 1] },
  '3-3': { layout: 'inset-r', stage: '3-2', panel: ['dumbbell'] },
  '3-4': { layout: 'inset-r', stage: '3-3', panel: ['prices', 3] },
  '3-5': { layout: 'inset-r', stage: '3-4', panel: ['prices', 4] },
  '3-6': { layout: 'data-r', stage: '3-6', panel: ['study'] },
  '3-7': { layout: 'data-r', stage: '3-6', panel: ['heatmap'] },
  '3-8': { layout: 'hero-r', stage: '3-5', panel: null },
  '3-9': { layout: 'inset-r', stage: '3-5', panel: ['prices', 5] },
  '3-10': { layout: 'inset-r', stage: '3-5', panel: ['prices', 5] },
  '3-11': { layout: 'hero-r', stage: '3-6', panel: null },
  '4-1': { layout: 'hero-l', stage: '4-1', panel: null },
  '4-2': { layout: 'hero-l', stage: '4-2', panel: null },
  '4-3': { layout: 'data-l', stage: '4-2', panel: ['gmv', 1] },
  '4-4': { layout: 'data-l', stage: '4-2', panel: ['gmv', 4] },
  '4-5': { layout: 'inset-l', stage: '4-2', panel: ['stat', 'orders'] },
  '4-6': { layout: 'inset-l', stage: '4-2', panel: ['stat', 'orders'] },
  '4-7': { layout: 'data-l', stage: '4-2', panel: ['revenueMix'] },
  '4-8': { layout: 'data-l', stage: '4-2', panel: ['gmv', 4] },
  '4-9': { layout: 'data-l', stage: '4-2', panel: ['gmv', 4] },
  '4-10': { layout: 'hero-l', stage: '4-2', panel: null },
  '4-11': { layout: 'hero-l', stage: '4-3', panel: null },
  '5-1': { layout: 'wide-l', stage: '5-1', panel: null },
  '5-2': { layout: 'wide-l', stage: '5-1', panel: null },
  '5-3': { layout: 'wide-l', stage: '5-1', panel: null },
  '5-4': { layout: 'wide-l', stage: '5-2', panel: null },
  '5-5': { layout: 'wide-l', stage: '5-2', panel: null },
  '5-6': { layout: 'wide-l', stage: '5-2', panel: null },
  '5-7': { layout: 'wide-l', stage: '5-2', panel: null },
  '5-8': { layout: 'wide-l', stage: '5-2', panel: null },
  '5-9': { layout: 'wide-l', stage: '5-2', panel: null },
  '5-10': { layout: 'wide-l', stage: '5-2', panel: null },
  '6-1': { layout: 'plate-l', stage: '6-1', panel: null },
  '6-2': { layout: 'plate-l', stage: '6-1', panel: null },
  '6-3': { layout: 'plate-l', stage: '6-1', panel: ['stat', 'labor'] },
  '6-4': { layout: 'plate-l', stage: '6-2', panel: ['stat', 'materials'] },
  '6-5': { layout: 'plate-l', stage: '6-2', panel: ['stat', 'materials'] },
  '6-6': { layout: 'plate-l', stage: '6-2', panel: null },
  '6-7': { layout: 'plate-l', stage: '6-2', panel: null },
  '6-8': { layout: 'plate-l', stage: '6-2', panel: ['margins'] },
  '6-9': { layout: 'plate-l', stage: '6-2', panel: ['margins'] },
  '6-10': { layout: 'plate-l', stage: '6-2', panel: ['margins'] },
  '6-11': { layout: 'plate-l', stage: '6-2', panel: ['margins'] },
  '6-12': { layout: 'plate-l', stage: '6-3', panel: null },
  '7-1': { layout: 'wide-r', stage: '7-1', panel: null },
  '7-2': { layout: 'wide-r', stage: '7-1', panel: null },
  '7-3': { layout: 'wide-r', stage: '7-1', panel: null },
  '7-4': { layout: 'plate-r', stage: '7-1', panel: ['deMinimis', 1] },
  '7-5': { layout: 'plate-r', stage: '7-2', panel: ['waffle', 'chinaShare'] },
  '7-6': { layout: 'plate-r', stage: '7-3', panel: ['stat', 'temuDaily'] },
  '7-7': { layout: 'plate-r', stage: '7-3', panel: ['stat', 'temuDaily'] },
  '7-8': { layout: 'wide-r', stage: '7-4', panel: null },
  '7-9': { layout: 'wide-r', stage: '7-4', panel: null },
  '7-10': { layout: 'wide-r', stage: '7-4', panel: null },
  '8-1': { layout: 'plate-l', stage: '8-1', panel: ['explainer'] },
  '8-2': { layout: 'plate-l', stage: '8-1', panel: ['explainer'] },
  '8-3': { layout: 'plate-l', stage: '8-1', panel: ['deMinimis', 1] },
  '8-4': { layout: 'plate-l', stage: '8-1', panel: ['deMinimis', 1] },
  '8-5': { layout: 'plate-l', stage: '8-1', panel: ['explainer'] },
  '8-6': { layout: 'plate-l', stage: '8-2', panel: ['timeline', 1] },
  '8-7': { layout: 'plate-l', stage: '8-2', panel: ['timeline', 1] },
  '8-8': { layout: 'plate-l', stage: '8-2', panel: ['timeline', 1] },
  '8-9': { layout: 'plate-l', stage: '8-3', panel: ['timeline', 2] },
  '8-10': { layout: 'plate-l', stage: '8-3', panel: ['deMinimis', 2] },
  '8-11': { layout: 'plate-l', stage: '8-3', panel: ['deMinimis', 2] },
  '8-12': { layout: 'plate-l', stage: '8-4', panel: null },
  '8-13': { layout: 'plate-l', stage: '8-4', panel: null },
  '8-14': { layout: 'plate-l', stage: '8-4', panel: null },
  '8-15': { layout: 'plate-l', stage: '8-4', panel: null },
  '8-16': { layout: 'plate-l', stage: '8-4', panel: ['fulfillment'] },
  '8-17': { layout: 'plate-l', stage: '8-4', panel: ['fulfillment'] },
  '8-18': { layout: 'plate-l', stage: '8-4', panel: ['fulfillment'] },
  '8-19': { layout: 'plate-l', stage: '8-4', panel: null },
  '9-1': { layout: 'portrait-l', stage: '9-1', panel: null },
  '9-2': { layout: 'portrait-l', stage: '9-1', panel: null },
  '9-3': { layout: 'portrait-l', stage: '9-1', panel: null },
  '9-4': { layout: 'portrait-l', stage: '9-1', panel: ['co2'] },
  '9-5': { layout: 'portrait-l', stage: '9-1', panel: ['co2'] },
  '9-6': { layout: 'portrait-l', stage: '9-1', panel: ['co2'] },
  '9-7': { layout: 'portrait-l', stage: '9-1', panel: ['co2'] },
  '9-8': { layout: 'portrait-l', stage: '9-2', panel: ['stat', 'packaging'] },
  '9-9': { layout: 'portrait-l', stage: '9-2', panel: ['stat', 'packaging'] },
  '9-10': { layout: 'portrait-l', stage: '9-2', panel: ['stat', 'packaging'] },
  '9-11': { layout: 'portrait-l', stage: '9-2', panel: null },
  '9-12': { layout: 'portrait-l', stage: '9-3', panel: null },
  '9-13': { layout: 'portrait-l', stage: '9-3', panel: null },
  '9-14': { layout: 'portrait-l', stage: '9-3', panel: null },
  '9-15': { layout: 'portrait-l', stage: '9-3', panel: ['stat', 'returns'] },
  '9-16': { layout: 'portrait-l', stage: '9-3', panel: ['stat', 'returns'] },
  '10-1': { layout: 'receipt-r', stage: '10-1', panel: ['receiptNotes', 1] },
  '10-2': { layout: 'receipt-r', stage: '10-1', panel: ['receiptNotes', 1] },
  '10-3': { layout: 'receipt-r', stage: '10-2', panel: ['receiptNotes', 2] },
  '10-4': { layout: 'receipt-r', stage: '10-2', panel: ['receiptNotes', 2] },
  '10-5': { layout: 'receipt-r', stage: '10-2', panel: ['payers'] },
  '10-6': { layout: 'receipt-r', stage: '10-2', panel: ['payers'] },
  '10-7': { layout: 'receipt-r', stage: '10-3', panel: ['losses'] },
  '10-8': { layout: 'receipt-r', stage: '10-3', panel: ['losses'] },
  '10-9': { layout: 'receipt-r', stage: '10-3', panel: ['losses'] },
  '10-10': { layout: 'receipt-r', stage: '10-3', panel: ['payers'] },
  '10-11': { layout: 'receipt-r', stage: '10-3', panel: ['payers'] },
  '10-12': { layout: 'receipt-r', stage: '10-3', panel: ['payers'] },
  '10-13': { layout: 'receipt-r', stage: '10-4', panel: null },
  '10-14': { layout: 'receipt-r', stage: '10-4', panel: null }
};
// /STORY-MAP

// =========================================================
// 6. The controller: watches the steps and updates stage + panel
// =========================================================
async function main() {
  let data;
  try {
    data = await loadData();
  } catch (error) {
    document.querySelector('#panel-placeholder').textContent =
      'Could not load the data files. Open the page with Live Server.';
    document.querySelector('#panel-placeholder').classList.add('is-visible');
    console.error(error);
    return;
  }

  const stage = createStage(data);
  const panel = createPanel(data);
  const stepElements = document.querySelectorAll('.step');
  const storyElement = document.querySelector('.story');
  let currentKey = null;
  let currentStage = null;
  let currentPanel = null;

  // The canvas only shows the step text and the scene title while the story
  // is on screen (not over the title page or the footer)
  ScrollTrigger.create({
    trigger: storyElement,
    start: 'top 10%',   // once the title page has scrolled away
    end: 'bottom 60%',
    toggleClass: { targets: storyElement, className: 'is-in-view' }
  });

  function activate(element) {
    const scene = element.dataset.scene;
    const key = `${scene}-${element.dataset.step}`;
    if (key === currentKey) return;
    currentKey = key;

    // Show the active step's text, hide the others
    stepElements.forEach(el => el.classList.toggle('is-active', el === element));
    // ...and the title of the scene it belongs to
    document.querySelectorAll('.scene').forEach(section =>
      section.classList.toggle('is-current', section.contains(element)));

    const entry = story[key];
    // The composition: where the stage, the chart and the text are (style.css)
    storyElement.dataset.layout = entry ? entry.layout : 'hero-l';
    storyElement.classList.toggle('has-panel', Boolean(entry && entry.panel));
    storyElement.classList.toggle('is-flywheel', Boolean(entry && entry.layout === 'flywheel'));
    storyElement.dataset.scene = scene;

    if (entry) {
      // Several steps in a row can share a stage moment or a chart: only
      // change what is different, so nothing replays without a reason
      if (entry.stage !== currentStage) stage.goTo(entry.stage);
      currentStage = entry.stage;
      const panelKey = JSON.stringify(entry.panel);
      if (entry.panel && panelKey !== currentPanel) {
        panel.show(...entry.panel);
        currentPanel = panelKey;
      }
    } else {
      // A scene that is not built yet
      stage.goTo('empty', `Scene ${scene}: the stage for this scene is coming next.`);
      panel.show('placeholder', scene);
      currentStage = currentPanel = null;
    }
    console.log(`step: ${key}`);
  }

  // One scroll trigger per text step. On a wide screen a step is "active" while it
  // crosses the middle of the screen. On a phone the text lives in the band
  // below the stage, so the trigger line is lower (85% down).
  stepElements.forEach(element => {
    ScrollTrigger.create({
      trigger: element,
      start: () => (isNarrow() ? 'top 85%' : 'top center'),
      end: () => (isNarrow() ? 'bottom 85%' : 'bottom center'),
      markers: SHOW_MARKERS,
      onEnter: () => activate(element),
      onEnterBack: () => activate(element)
    });
  });

  buildFlywheelOnScroll();
  buildCoverFade();

  // "Replay the journey" (after the last scene): back to the title page
  document.querySelector('#replay-button').addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  });

  // Start with the first step, so the stage and the panel are ready
  activate(stepElements[0]);
}

// The cover fades out as you scroll away from it, and the story's canvas
// (the phone, Scene 1) fades in at the same time. "scrub" ties both to the
// scroll bar, so scrolling back up brings the cover back.
function buildCoverFade() {
  const cover = document.querySelector('.intro');
  const canvas = document.querySelector('.story-visuals');

  // The cover: lighter, a little smaller and higher as it leaves
  gsap.fromTo(cover,
    { opacity: 1, y: 0, scale: 1 },
    {
      opacity: 0,
      y: reduceMotion ? 0 : -60,
      scale: reduceMotion ? 1 : 0.97,
      ease: 'none',
      scrollTrigger: { trigger: cover, start: 'top top', end: 'bottom 15%', scrub: 0.3 }
    });

  // The canvas below: from nothing to fully visible while the cover leaves
  gsap.fromTo(canvas,
    { opacity: 0 },
    {
      opacity: 1,
      ease: 'none',
      scrollTrigger: { trigger: cover, start: '35% top', end: 'bottom top', scrub: 0.3 }
    });
}

// The 4Ps flywheel (Scene 2, step 4) builds as you scroll through its tall step.
// "scrub" ties the timeline to the scroll bar: scroll down and it plays,
// scroll up and it plays backwards. Nothing moves on a timer.
// The timeline sets the CSS variables --reveal (circles) and --draw (arrows),
// which style.css turns into size, opacity and the drawn length of a line.
function buildFlywheelOnScroll() {
  const step = document.querySelector('.step--flywheel');
  const wheel = document.querySelector('.flywheel');
  const panelView = document.querySelector('#panel-strategy');
  const circle = name => wheel.querySelector(`.flywheel-step--${name}`);
  // a link: the stretch of ring from one P to the next (two colors and an arrowhead)
  const link = name => wheel.querySelector(`.flywheel-link--${name}`);

  const reveal = { '--reveal': 1, duration: 0.1, ease: 'back.out(1.6)' };
  const draw = { '--draw': 1, duration: 0.14, ease: 'none' };

  const timeline = gsap.timeline({
    defaults: { immediateRender: false },
    scrollTrigger: {
      trigger: step,
      // the same lines as the step trigger, so the build starts when the step does
      start: () => (isNarrow() ? 'top 85%' : 'top center'),
      end: () => (isNarrow() ? 'bottom 85%' : 'bottom center'),
      scrub: 0.4,            // follows the scroll bar, smoothed over 0.4 s
      invalidateOnRefresh: true,
      // once the ring is closed, the explanation appears under the flywheel
      onUpdate: self => panelView.classList.toggle('is-complete', self.progress > 0.93),
      markers: SHOW_MARKERS
    }
  });

  // At the start only Temu (the middle) and the phone are on screen. Then, in order,
  // the ring grows out of each P and carries on into the next one:
  timeline
    .set(wheel.querySelectorAll('.flywheel-step'), { '--reveal': 0 }, 0)
    .set(wheel.querySelectorAll('.flywheel-link'), { '--draw': 0 }, 0)
    .to(circle('promotion'), reveal, 0.06)   // 1. Promotion
    .to(link('promotion'), draw, 0.18)       // 2. the ring runs on to Price
    .to(circle('price'), reveal, 0.31)
    .to(link('price'), draw, 0.42)           // 3. on to Product
    .to(circle('product'), reveal, 0.55)
    .to(link('product'), draw, 0.66)         // 4. on to Place
    .to(circle('place'), reveal, 0.79)
    .to(link('place'), draw, 0.86);          // 5. back to Promotion: the circle is closed
}

main();
