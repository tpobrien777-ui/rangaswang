/* RangaSwang Next: the course scene.
   One hole in side view with the pin in the middle. Both sides mirror each other: green, fairway, rough,
   then water. A guess that's too low lands short (left of the pin), too high lands long (right).
   Rusty walks to wherever the ball lies and hits the next shot from there. */
(() => {
'use strict';
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeInOut = t => t < .5 ? 2*t*t : 1 - Math.pow(-2*t + 2, 2) / 2;
const easeOut = t => 1 - Math.pow(1 - t, 3);
const easeIn = t => t*t*t;
function mulberry32(a){ return function(){ a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

let cv = null, ctx = null, stage = null;
let W = 800, H = 500, DPR = 1, groundY = 300, groundTarget = 300, charPx = 100, bottomInset = 0;
let muted = false;

/* ---------- the hole, in yards from the pin ---------- */
const ZONE_SPAN = {cup:[0, 0], green:[2.5, 16], fairway:[16, 60], rough:[60, 100], water:[104, 128]};
const EDGE = {green:16, fairway:60, rough:100, water:132};
const TEE_X = -152, VIEW_L = -184, VIEW_R = 150;
const SURF = [[-1e4,-132,'bank'],[-132,-100,'water'],[-100,-60,'rough'],[-60,-16,'fw'],[-16,16,'green'],
              [16,60,'fw'],[60,100,'rough'],[100,132,'water'],[132,1e4,'bank']];
const ZLABEL = [[-116,'WATER'],[-80,'ROUGH'],[-38,'FAIRWAY'],[-8.5,'GREEN'],[8.5,'GREEN'],[38,'FAIRWAY'],[80,'ROUGH'],[116,'WATER'],[TEE_X + 1,'TEE']];
function landX(sh){
  if (sh.zone === 'cup') return 0;
  const [a, b] = ZONE_SPAN[sh.zone];
  const f = sh.zone === 'water' ? .45 : clamp(sh.f == null ? .5 : sh.f, 0, 1);
  return sh.dir * (a + (b - a) * f);
}
function lieX(sh){ return sh.zone === 'water' ? sh.dir * (EDGE.rough - 4) : landX(sh); }

/* ---------- colors ---------- */
const T = {};
const TOK = ['sky-top','sky-bot','sun','sun-y','cloud','hill','treeline','tree','tree-2','trunk','fairway','fairway-2','rough','green','fringe','tee','soil','soil-2','sand','cup','flag','tracer','ink','paper','water','water-2','bank','z-cup','z-green','z-fairway','z-rough','z-water'];
function readTokens(){ const cs = getComputedStyle(document.documentElement); TOK.forEach(k => T[k] = cs.getPropertyValue('--' + k).trim()); }

/* ---------- Rusty's outfits ---------- */
const FUR = '#C45A22', FUR_D = '#9A4314', FUR_L = '#E8904E', SKIN = '#2F221C', FLANGE = '#6B5243', MUZ = '#7C604F', SAC = '#4E3A30';
const SHOE = '#F8F7F2', SOLE = '#C69F66', GLOVE = '#F5F4EE';
let VEST = '#EFE8D5', VEST_D = '#D6CDB3', CHECK = '#1E4A34', SHIRT = '#16181B', PANT = '#6A7350', PANT_D = '#545B3D', HAT = '#D5C39B', HAT_D = '#AE9A70';
function setOutfit(p){
  if (!p) return;
  ({vest:VEST, vestD:VEST_D, check:CHECK, shirt:SHIRT, pant:PANT, pantD:PANT_D, hat:HAT, hatD:HAT_D} = Object.assign(
    {vest:VEST, vestD:VEST_D, check:CHECK, shirt:SHIRT, pant:PANT, pantD:PANT_D, hat:HAT, hatD:HAT_D}, p));
}

/* ---------- camera: the whole hole, always ---------- */
let ppy = 2;
const sx = x => (x - VIEW_L) * ppy;
const hs = () => clamp((groundY - 40) / 46, 1.2, 9);        // pixels per yard of ball height
function frame(){ ppy = W / (VIEW_R - VIEW_L); }
function gyAt(x){
  const ax = Math.abs(x);
  if (ax > EDGE.rough && ax < EDGE.water) return groundY + waterDepth();
  if (x > TEE_X - 10 && x < TEE_X + 10) return groundY - 3;
  return groundY;
}
const waterDepth = () => clamp(charPx * .07, 5, 11);

/* ---------- swing timing (quicker than the classic game) ---------- */
const TAU = Math.PI * 2;
function swingPose(ts, putt){
  const B = putt ? 300 : 430, P = 40, D = putt ? 220 : 150, F = putt ? 300 : 320;
  const top = putt ? .42 : 2.25, fin = putt ? -.5 : -2.4, h0 = putt ? -.15 : -.18, hTop = putt ? h0 : 1.7, hFin = putt ? h0 : -1.25;
  if (ts < B){ const u = ts / B; return {phi: top * easeInOut(u), hinge: lerp(h0, hTop, easeIn(clamp(u * 1.15, 0, 1)) ** .6)}; }
  ts -= B; if (ts < P) return {phi:top, hinge:hTop};
  ts -= P; if (ts < D){ const u = ts / D; return {phi: top * (1 - easeIn(u)), hinge: lerp(hTop, h0, u * u * u)}; }
  ts -= D; const e = easeOut(clamp(ts / F, 0, 1)); return {phi: fin * e, hinge: lerp(h0, hFin, e)};
}
const impactAt = putt => putt ? 560 : 620;

function rr(x, y, w, h, r){ ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); }
function hangHair(points, t, len, w = 2.4){
  // long orangutan hair: soft tapered locks that hang straight down whatever the limb is doing
  points.forEach(([x, y], i) => {
    const sway = Math.sin(t / 420 + i * 1.7 + x * .1) * 1.4, l = len * (.8 + (i % 3) * .14);
    ctx.fillStyle = i % 2 ? FUR_D : FUR;
    ctx.beginPath(); ctx.moveTo(x - w, y);
    ctx.quadraticCurveTo(x - w * .6 + sway * .3, y + l * .55, x + sway, y + l);
    ctx.quadraticCurveTo(x + w * .6 + sway * .3, y + l * .55, x + w, y);
    ctx.closePath(); ctx.fill();
  });
}

function drawRusty(px, gy, size, o){
  const s = size / 120, t = o.t || 0;
  ctx.save(); ctx.translate(px, gy - (o.jump || 0) * s); ctx.scale(s * o.dir * (o.spin ?? 1), s);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.beginPath(); ctx.ellipse(0, 1 + (o.jump || 0), 33, 5, 0, 0, TAU); ctx.fill();
  const bob = o.bob || 0, tx = o.tx || 0, wp = o.walk, sw = wp != null ? Math.sin(wp) : 0;

  // wide-leg pleated trousers, cropped over chunky white shoes
  const leg = (side, off, lift) => {
    const top = -46 + bob * .3, hip = tx * .3;
    ctx.fillStyle = PANT; ctx.beginPath();
    ctx.moveTo(side * 1 + hip, top); ctx.lineTo(side * 25 + hip, top); ctx.lineTo(side * 28 + off, -11 - lift); ctx.lineTo(side * 3 + off, -11 - lift); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = PANT_D; ctx.lineWidth = 1.3; ctx.beginPath(); ctx.moveTo(side * 13 + hip, top + 1); ctx.lineTo(side * 15.5 + off, -12 - lift); ctx.stroke();
    ctx.fillStyle = PANT_D; ctx.fillRect(Math.min(side * 3, side * 28) + off, -13.5 - lift, 25, 2.6);
    const x0 = side * 15.5 + off - 12.5, y0 = -10 - lift;
    ctx.fillStyle = SHOE; rr(x0, y0, 25, 9.5, 4.6); ctx.fill();
    ctx.fillStyle = SOLE; rr(x0, y0 + 7, 25, 2.8, 1.4); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.28)'; ctx.lineWidth = 1; ctx.beginPath();
    ctx.moveTo(x0 + 8.5, y0 + 2.6); ctx.lineTo(x0 + 16.5, y0 + 2.6); ctx.moveTo(x0 + 9, y0 + 4.6); ctx.lineTo(x0 + 16, y0 + 4.6); ctx.stroke();
  };
  leg(-1, wp != null ? -sw * 7 : 0, wp != null ? Math.max(0, -sw) * 3 : 0);
  leg(1, wp != null ? sw * 7 : 0, wp != null ? Math.max(0, sw) * 3 : 0);
  ctx.fillStyle = '#2B2B26'; ctx.fillRect(-25 + tx * .3, -49 + bob * .3, 50, 4);          // belt

  // boxy knit vest with a checker band, black shirt underneath
  const bx = tx * .7, by = bob;
  const vest = () => { ctx.beginPath(); ctx.moveTo(bx - 24, by - 84); ctx.lineTo(bx + 24, by - 84);
    ctx.quadraticCurveTo(bx + 32, by - 63, bx + 28, by - 47); ctx.quadraticCurveTo(bx + 27, by - 42, bx + 21, by - 42);
    ctx.lineTo(bx - 21, by - 42); ctx.quadraticCurveTo(bx - 27, by - 42, bx - 28, by - 47); ctx.quadraticCurveTo(bx - 32, by - 63, bx - 24, by - 84); ctx.closePath(); };
  ctx.fillStyle = SHIRT; ctx.beginPath(); ctx.ellipse(bx, by - 79, 31, 9.5, 0, 0, TAU); ctx.fill();
  vest(); ctx.fillStyle = VEST; ctx.fill();
  ctx.save(); vest(); ctx.clip();
  for (let i = -35, k = 0; i < 35; i += 5, k++) for (let row = 0; row < 2; row++) if ((k + row) % 2 === 0){ ctx.fillStyle = CHECK; ctx.fillRect(bx + i, by - 66 + row * 4.6, 5, 4.6); }
  ctx.fillStyle = VEST_D; ctx.fillRect(bx - 34, by - 47, 68, 5);
  ctx.strokeStyle = 'rgba(0,0,0,.13)'; ctx.lineWidth = .8; ctx.beginPath(); for (let i = -32; i < 32; i += 2.6){ ctx.moveTo(bx + i, by - 47); ctx.lineTo(bx + i, by - 42); } ctx.stroke();
  ctx.restore();
  ctx.fillStyle = SHIRT; ctx.beginPath(); ctx.moveTo(bx - 12.5, by - 84); ctx.lineTo(bx + 12.5, by - 84); ctx.lineTo(bx, by - 67); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = VEST_D; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(bx - 12.5, by - 84); ctx.lineTo(bx, by - 67); ctx.lineTo(bx + 12.5, by - 84); ctx.stroke();
  // shaggy hair spilling off the shoulders
  hangHair([[bx - 27, by - 82], [bx - 25, by - 80], [bx - 22, by - 83], [bx + 27, by - 82], [bx + 25, by - 80], [bx + 22, by - 83]], t, 13);

  // long arms + club
  const pv = {x: bx, y: by - 74}, R = o.putt ? 38 : 44;
  const phi = o.phi, psi = o.phi + o.hinge;
  const hand = {x: pv.x - Math.sin(phi) * R, y: pv.y + Math.cos(phi) * R};
  const dv = {x: -Math.sin(psi), y: Math.cos(psi)};
  const clubLen = o.putt ? 34 : 31;
  const head = {x: hand.x + dv.x * clubLen, y: hand.y + dv.y * clubLen};
  ctx.strokeStyle = '#1E2023'; ctx.lineWidth = 3.6; ctx.beginPath(); ctx.moveTo(hand.x - dv.x * 6, hand.y - dv.y * 6); ctx.lineTo(hand.x + dv.x * 4, hand.y + dv.y * 4); ctx.stroke();
  ctx.strokeStyle = '#C5CBD1'; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(hand.x + dv.x * 4, hand.y + dv.y * 4); ctx.lineTo(head.x, head.y); ctx.stroke();
  ctx.save(); ctx.translate(head.x, head.y); ctx.rotate(Math.atan2(dv.y, dv.x) - Math.PI / 2);
  ctx.fillStyle = '#23272E';
  if (o.putt) ctx.fillRect(-1.5, -1.5, 10, 4.2);
  else { ctx.beginPath(); ctx.ellipse(5, 0, 8, 5, 0, 0, TAU); ctx.fill(); ctx.fillStyle = '#C9A13A'; ctx.fillRect(1, -1, 8, 1.5); }
  ctx.restore();
  const arm = sh => {
    const mx = (sh.x + hand.x) / 2, my = (sh.y + hand.y) / 2, dx = hand.x - sh.x, dy = hand.y - sh.y, L = Math.hypot(dx, dy) || 1;
    const nx = -dy / L, ny = dx / L, sgn = Math.sign((mx + nx) - pv.x) === Math.sign(sh.x - pv.x) ? 1 : -1;
    const cx = mx + nx * 7 * sgn, cy = my + ny * 7 * sgn;
    ctx.strokeStyle = FUR_D; ctx.lineWidth = 13; ctx.beginPath(); ctx.moveTo(sh.x, sh.y); ctx.quadraticCurveTo(cx, cy, hand.x, hand.y); ctx.stroke();
    ctx.strokeStyle = FUR; ctx.lineWidth = 10; ctx.stroke();
    ctx.strokeStyle = FUR_L; ctx.lineWidth = 2; ctx.globalAlpha = .5; ctx.beginPath(); ctx.moveTo(sh.x, sh.y - 2); ctx.quadraticCurveTo(cx, cy - 2, hand.x, hand.y - 2); ctx.stroke(); ctx.globalAlpha = 1;
    const ux = cx - sh.x, uy = cy - sh.y, ul = Math.hypot(ux, uy) || 1;      // short black sleeve
    ctx.strokeStyle = SHIRT; ctx.lineWidth = 15; ctx.beginPath(); ctx.moveTo(sh.x, sh.y); ctx.lineTo(sh.x + ux / ul * 8, sh.y + uy / ul * 8); ctx.stroke();
    const pts = [];
    [.38, .56, .74].forEach(u => {
      const qx = (1 - u) * (1 - u) * sh.x + 2 * (1 - u) * u * cx + u * u * hand.x, qy = (1 - u) * (1 - u) * sh.y + 2 * (1 - u) * u * cy + u * u * hand.y;
      pts.push([qx, qy + 3.5]);
    });
    hangHair(pts, t, 9, 2.6);
  };
  arm({x: bx - 24, y: by - 79}); arm({x: bx + 24, y: by - 79});
  ctx.fillStyle = SKIN; ctx.beginPath(); ctx.arc(hand.x + dv.x * 4.5, hand.y + dv.y * 4.5, 5.4, 0, TAU); ctx.fill();
  ctx.fillStyle = GLOVE; ctx.beginPath(); ctx.arc(hand.x, hand.y, 5.8, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,.2)'; ctx.lineWidth = 1; ctx.stroke();

  // head: wide cheek flanges, throat sac, shades, bucket hat
  const hx = tx * .9 + (o.tilt || 0) * 3, hy = by - 93;
  ctx.save(); ctx.translate(hx, hy); ctx.rotate((o.tilt || 0) * .12);
  ctx.fillStyle = FUR; ctx.beginPath(); ctx.ellipse(0, 1, 32, 24, 0, 0, TAU); ctx.fill();
  // long hair draping from the sides of the head down over the shoulders
  hangHair([[-30, -2], [-32, 4], [-30, 10], [-26, 15], [-20, 19], [30, -2], [32, 4], [30, 10], [26, 15], [20, 19]], t, 17, 3.4);
  ctx.fillStyle = SAC; ctx.beginPath(); ctx.ellipse(0, 21, 14.5, 11, 0, 0, TAU); ctx.fill();              // throat sac
  hangHair([[-10, 25], [-4, 29], [4, 29], [10, 25]], t, 6, 1.8);
  ctx.fillStyle = FLANGE; ctx.beginPath(); ctx.ellipse(0, 1, 29, 19.5, 0, 0, TAU); ctx.fill();             // cheek flanges
  ctx.strokeStyle = 'rgba(0,0,0,.28)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(0, 1, 28, 18.5, 0, 0, TAU); ctx.stroke();
  ctx.fillStyle = 'rgba(196,90,34,.35)'; ctx.beginPath(); ctx.ellipse(0, -13, 20, 5, 0, 0, TAU); ctx.fill();  // sparse hair on the brow
  ctx.fillStyle = SKIN; ctx.beginPath(); ctx.ellipse(0, 3, 14.5, 15.5, 0, 0, TAU); ctx.fill();
  // brows
  const f = o.face, bl = {sad:[-9.5,-12.5], nervous:[-9.5,-12.5], happy:[-12.5,-13], wince:[-12.5,-9.5]}[f] || [-11,-11.5];
  ctx.strokeStyle = '#1C120D'; ctx.lineWidth = 2.6; ctx.beginPath();
  ctx.moveTo(-15, bl[0]); ctx.quadraticCurveTo(-9, bl[1] - 2, -3, bl[1]); ctx.moveTo(15, bl[0]); ctx.quadraticCurveTo(9, bl[1] - 2, 3, bl[1]); ctx.stroke();
  // nose + muzzle
  ctx.fillStyle = '#1B120E'; ctx.beginPath(); ctx.ellipse(-2.4, 5.5, 1.4, 1, 0, 0, TAU); ctx.ellipse(2.4, 5.5, 1.4, 1, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = MUZ; ctx.beginPath(); ctx.ellipse(0, 12.5, 12.5, 8, 0, 0, TAU); ctx.fill();
  ctx.strokeStyle = '#24160F'; ctx.fillStyle = '#24160F'; ctx.lineWidth = 1.8; ctx.beginPath();
  if (f === 'happy'){ ctx.moveTo(-9.5, 11); ctx.quadraticCurveTo(0, 22, 9.5, 11); ctx.closePath(); ctx.fill(); ctx.fillStyle = '#F2EADB'; ctx.fillRect(-6.5, 11.3, 13, 2.4); }
  else if (f === 'sad' || f === 'nervous'){ ctx.moveTo(-8, 15.5); ctx.quadraticCurveTo(0, 10.5, 8, 15.5); ctx.stroke(); }
  else if (f === 'wince'){ rr(-8, 10.5, 16, 5, 1.5); ctx.fillStyle = '#F2EADB'; ctx.fill(); ctx.stroke(); ctx.beginPath(); for (let i = -4; i <= 4; i += 4){ ctx.moveTo(i, 10.5); ctx.lineTo(i, 15.5); } ctx.stroke(); }
  else if (f === 'dizzy'){ ctx.ellipse(0, 13.5, 3, 3.6, 0, 0, TAU); ctx.fill(); }
  else { ctx.moveTo(-9, 12.5); ctx.quadraticCurveTo(0, 15.5, 9, 12.5); ctx.stroke(); }
  // sunglasses (slip down on a wince, knocked crooked on a whiff)
  const sy = -5 + (f === 'wince' ? 2.5 : 0);
  ctx.save();
  if (f === 'dizzy'){ ctx.translate(0, sy); ctx.rotate(.22); ctx.translate(0, -sy); }
  ctx.strokeStyle = '#0D0F12'; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(-17, sy - 2.6); ctx.lineTo(-26, sy - 3.6); ctx.moveTo(17, sy - 2.6); ctx.lineTo(26, sy - 3.6); ctx.stroke();
  const g = ctx.createLinearGradient(0, sy - 4, 0, sy + 4); g.addColorStop(0, '#0B0D10'); g.addColorStop(1, '#2C4257');
  ctx.fillStyle = g; rr(-17, sy - 3.8, 15, 7.6, 2.8); ctx.fill(); rr(2, sy - 3.8, 15, 7.6, 2.8); ctx.fill();
  ctx.fillStyle = '#0D0F12'; ctx.fillRect(-18, sy - 4.4, 36, 1.9); ctx.fillRect(-2.2, sy - 3.2, 4.4, 1.6);
  ctx.strokeStyle = 'rgba(255,255,255,.45)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(-13, sy + 2); ctx.lineTo(-9.5, sy - 2.2); ctx.moveTo(6, sy + 2); ctx.lineTo(9.5, sy - 2.2); ctx.stroke();
  ctx.restore();
  // bucket hat
  ctx.fillStyle = HAT; ctx.beginPath(); ctx.moveTo(-13.5, -31); ctx.quadraticCurveTo(0, -35, 13.5, -31); ctx.lineTo(16.5, -18); ctx.lineTo(-16.5, -18); ctx.closePath(); ctx.fill();
  ctx.fillStyle = HAT_D; ctx.fillRect(-16.5, -21, 33, 3);
  ctx.fillStyle = HAT; ctx.beginPath(); ctx.moveTo(-16.5, -18.5); ctx.quadraticCurveTo(-26, -16, -28.5, -10.5); ctx.quadraticCurveTo(0, -7, 28.5, -10.5); ctx.quadraticCurveTo(26, -16, 16.5, -18.5); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = HAT_D; ctx.lineWidth = .9; ctx.beginPath(); ctx.moveTo(-24, -13); ctx.quadraticCurveTo(0, -10.2, 24, -13); ctx.moveTo(-20.5, -15.5); ctx.quadraticCurveTo(0, -13.2, 20.5, -15.5); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-12, -28.5); ctx.quadraticCurveTo(0, -31.5, 12, -28.5); ctx.stroke();
  if (o.sweat){ ctx.fillStyle = '#7CC7F2'; ctx.beginPath(); ctx.moveTo(27, -6); ctx.quadraticCurveTo(32, 2, 27, 4); ctx.quadraticCurveTo(22, 2, 27, -6); ctx.fill(); }
  ctx.restore();
  ctx.restore();
}

/* ---------- golfer, ball, shot markers ---------- */
const ball = {x:TEE_X, h:0, cup:0, onTee:true, vis:true};
const golfer = {x:TEE_X, dir:1, anim:'idle', t0:0, face:'focus', putt:false, walkFrom:0, walkDur:450, onArrive:null, pose:null};
let marks = [];                  // earlier shots on this hole: {x, n, zone}
let tracer = [], tracerFade = 1, shotAnim = null, drops = [], holeNo = 1;
let callout = null;              // {x, text, zone}: what the last shot did, shown above where it landed

const TREES = (() => { const r = mulberry32(42), out = []; for (let x = -190; x < 190; x += 14 + r() * 20) out.push({x, s:.5 + r() * .5, k:r()}); return out; })();
const CLOUDS = (() => { const r = mulberry32(7), out = []; for (let i = 0; i < 6; i++) out.push({x:r(), y:.08 + r() * .3, s:.6 + r() * .9}); return out; })();

function drawSky(now){
  const g = ctx.createLinearGradient(0, 0, 0, groundY);
  g.addColorStop(0, T['sky-top']); g.addColorStop(1, T['sky-bot']);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, groundY + 4);
  const sy = groundY * parseFloat(T['sun-y'] || .24), sxp = W * .82;
  const rg = ctx.createRadialGradient(sxp, sy, 0, sxp, sy, 120);
  rg.addColorStop(0, T.sun); rg.addColorStop(.18, T.sun); rg.addColorStop(.2, 'rgba(255,240,200,.35)'); rg.addColorStop(1, 'rgba(255,240,200,0)');
  ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(sxp, sy, 120, 0, TAU); ctx.fill();
  ctx.fillStyle = T.cloud;
  const span = W + 400;
  for (const c of CLOUDS){
    const x = ((c.x * span + now * .006) % span + span) % span - 200, y = groundY * c.y, s = c.s * clamp(W / 900, .55, 1.2);
    ctx.beginPath();
    ctx.ellipse(x, y, 46 * s, 14 * s, 0, 0, TAU);
    ctx.ellipse(x - 22 * s, y + 2 * s, 26 * s, 12 * s, 0, 0, TAU);
    ctx.ellipse(x + 16 * s, y - 8 * s, 28 * s, 16 * s, 0, 0, TAU);
    ctx.fill();
  }
}
function drawHills(){
  ctx.fillStyle = T.hill; ctx.beginPath(); ctx.moveTo(0, groundY);
  for (let x = 0; x <= W + 8; x += 8) ctx.lineTo(x, groundY - 40 - 24 * Math.sin(x / 210) - 12 * Math.sin(x / 77 + 1.3));
  ctx.lineTo(W, groundY); ctx.fill();
  ctx.fillStyle = T.treeline; ctx.beginPath(); ctx.moveTo(0, groundY);
  for (let x = 0; x <= W + 6; x += 6) ctx.lineTo(x, groundY - 18 - 9 * Math.abs(Math.sin(x / 26)) - 5 * Math.abs(Math.sin(x / 11 + .7)) - 5 * Math.sin(x / 140));
  ctx.lineTo(W, groundY); ctx.fill();
}
function drawTrees(){
  for (const t of TREES){
    if (Math.abs(t.x) < 130 && t.x > TEE_X + 14) continue;           // keep the playing area clear
    const x = sx(t.x), r = charPx * .36 * t.s;
    if (x < -r * 2 || x > W + r * 2) continue;
    const base = groundY + 2, th = r * 1.15;
    ctx.fillStyle = T.trunk; ctx.fillRect(x - r * .09, base - th, r * .18, th);
    ctx.fillStyle = t.k > .5 ? T['tree-2'] : T.tree;
    ctx.beginPath();
    if (t.k > .72){ ctx.moveTo(x, base - th - r * 1.9); ctx.lineTo(x - r * .8, base - th * .55); ctx.lineTo(x + r * .8, base - th * .55); }
    else { ctx.arc(x, base - th - r * .35, r * .72, 0, TAU); ctx.arc(x - r * .45, base - th + r * .05, r * .5, 0, TAU); ctx.arc(x + r * .48, base - th + r * .02, r * .52, 0, TAU); }
    ctx.fill();
  }
}
const FONT = '"Big Shoulders Display", Impact, "Arial Narrow", sans-serif';
function drawGround(now){
  const sg = ctx.createLinearGradient(0, groundY, 0, H);
  sg.addColorStop(0, T.soil); sg.addColorStop(1, T['soil-2']);
  ctx.fillStyle = sg; ctx.fillRect(0, groundY, W, H - groundY);
  const band = clamp(charPx * .09, 7, 13);
  for (const [a, b, kind] of SURF){
    const xa = Math.max(-2, sx(a)), xb = Math.min(W + 2, sx(b));
    if (xb <= xa) continue;
    if (kind === 'water'){
      const d = waterDepth();
      ctx.fillStyle = T['soil-2']; ctx.fillRect(xa, groundY, xb - xa, d + band);
      ctx.fillStyle = T.water; ctx.fillRect(xa, groundY + d * .35, xb - xa, d * .65 + band * .6);
      ctx.strokeStyle = T['water-2']; ctx.lineWidth = 1.5; ctx.beginPath();
      for (let x = xa + 4; x < xb - 6; x += 12){ const y = groundY + d * .35 + 3 + Math.sin(now / 400 + x) * 1.2; ctx.moveTo(x, y); ctx.lineTo(x + 6, y); }
      ctx.stroke();
      continue;
    }
    if (kind === 'fw'){
      const st = 8;
      for (let s = a; s < b; s += st){
        ctx.fillStyle = (Math.floor((s + 200) / st) % 2) ? T.fairway : T['fairway-2'];
        ctx.fillRect(sx(s), groundY, sx(Math.min(b, s + st)) - sx(s) + .6, band);
      }
      continue;
    }
    ctx.fillStyle = {rough:T.rough, green:T.green, bank:T.bank || T.rough}[kind];
    ctx.fillRect(xa, groundY, xb - xa + .6, band);
    if (kind === 'rough' || kind === 'bank'){
      ctx.strokeStyle = T.rough; ctx.lineWidth = 1.6; ctx.beginPath();
      const ts = Math.max(1.4, 7 / ppy);
      for (let wx = Math.max(a, VIEW_L - 4); wx < Math.min(b, VIEW_R + 4); wx += ts){
        const p = sx(wx), hh = 3 + (Math.sin(wx * 7.3) + 1) * 2.4;
        ctx.moveTo(p, groundY + 1); ctx.lineTo(p - 1.5, groundY - hh);
      }
      ctx.stroke();
    }
  }
  // tee box and markers
  const ta = sx(TEE_X - 10), tb = sx(TEE_X + 10);
  ctx.fillStyle = T.tee; ctx.fillRect(ta, groundY - 3, tb - ta, band + 3);
  ctx.fillStyle = '#F4F1E8'; ctx.strokeStyle = 'rgba(0,0,0,.3)';
  [TEE_X - 7, TEE_X + 7].forEach(x => { ctx.beginPath(); ctx.arc(sx(x), groundY - 7, 3.5, 0, TAU); ctx.fill(); ctx.stroke(); });
  // zone names under the turf
  const fs = clamp(W / 70, 9, 15);
  ctx.font = `800 ${fs}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  ctx.fillStyle = 'rgba(255,255,255,.62)';
  for (const [x, txt] of ZLABEL){
    const px = sx(x), w = ctx.measureText(txt).width;
    if (txt === 'GREEN' && w > (EDGE.green * ppy) - 2) continue;      // too narrow to label on small screens
    if (px - w / 2 < 2 || px + w / 2 > W - 2) continue;
    ctx.fillText(txt, px, groundY + band + 5);
  }
  if (H - groundY > fs * 3.4){
    ctx.font = `900 ${fs * 1.05}px ${FONT}`; ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.textAlign = 'left'; ctx.fillText('◂ SHORT = GO HIGHER', sx(-96), groundY + band + fs * 2);
    ctx.textAlign = 'right'; ctx.fillText('LONG = GO LOWER ▸', sx(96), groundY + band + fs * 2);
  }
  // cup + flag
  const cx = sx(0), cw = clamp(charPx * .08, 6, 11), cd = cw * 1.5;
  ctx.fillStyle = T.cup; ctx.fillRect(cx - cw / 2, groundY - .5, cw, cd);
  const fh = clamp(charPx * .95, 48, 140);
  ctx.fillStyle = '#F6F5EF'; ctx.fillRect(cx - 1.3, groundY - fh, 2.6, fh + cd - 2);
  const fw = fh * .42, fhh = fh * .26, wv = Math.sin(now / 320) * 3;
  ctx.fillStyle = T.flag; ctx.beginPath(); ctx.moveTo(cx + 1.3, groundY - fh);
  ctx.quadraticCurveTo(cx + fw * .5, groundY - fh - 4 + wv, cx + fw, groundY - fh + 2 + wv);
  ctx.lineTo(cx + fw, groundY - fh + fhh + wv); ctx.quadraticCurveTo(cx + fw * .5, groundY - fh + fhh - 4 - wv, cx + 1.3, groundY - fh + fhh); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#1B1606'; ctx.font = `800 ${Math.round(fhh * .82)}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(holeNo), cx + fw * .55, groundY - fh + fhh / 2 + wv * .6);
}
function drawMarks(){
  const fs = clamp(W / 60, 10, 14);
  for (const m of marks){
    const x = sx(m.x), y = m.zone === 'water' ? groundY + waterDepth() * .4 : groundY;
    if (m.zone === 'water'){
      ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(x, y + 1, 7, 2.4, 0, 0, TAU); ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(x, y - 3, 3, 0, TAU); ctx.fill(); ctx.stroke();
    }
    const r = fs * .72;
    ctx.fillStyle = 'rgba(10,22,15,.78)'; ctx.beginPath(); ctx.arc(x, y - 14 - r, r, 0, TAU); ctx.fill();
    ctx.fillStyle = '#F3F6EE'; ctx.font = `800 ${fs}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(m.n), x, y - 13 - r);
  }
}
function drawBall(){
  if (!ball.vis) return;
  const r = clamp(charPx * .036, 2.8, 5.5);
  const x = sx(ball.x), gy = gyAt(ball.x) + (Math.abs(ball.x) > EDGE.rough && Math.abs(ball.x) < EDGE.water ? -waterDepth() * .6 : 0);
  const peg = ball.onTee ? 4 : 0;
  if (ball.onTee){ ctx.fillStyle = '#F2F0E6'; ctx.fillRect(x - 1, gy - peg, 2, peg + 3); }
  const cw = clamp(charPx * .08, 6, 11), cd = cw * 1.5;
  const y = gy - peg - ball.h * hs() - r + ball.cup * (cd - r * .3);
  if (ball.h > .2){ ctx.fillStyle = 'rgba(0,0,0,.16)'; ctx.beginPath(); ctx.ellipse(x, gy, r * 1.4, r * .45, 0, 0, TAU); ctx.fill(); }
  ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); ctx.stroke();
}
function drawTracer(){
  if (tracer.length < 2) return;
  ctx.save();
  ctx.strokeStyle = T.tracer; ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.globalAlpha = .85 * tracerFade; ctx.shadowColor = T.tracer; ctx.shadowBlur = 8;
  ctx.beginPath();
  tracer.forEach((p, i) => { const x = sx(p.x), y = groundY - p.h * hs() - 3; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
  ctx.stroke(); ctx.restore();
}
function drawDrops(now){
  drops = drops.filter(d => now - d.t0 < 900);
  for (const d of drops){
    const u = (now - d.t0) / 900, x = sx(d.x + d.vx * u * 6), y = groundY + waterDepth() * .4 - (d.vy * u - 20 * u * u) * hs();
    ctx.fillStyle = `rgba(255,255,255,${.9 * (1 - u)})`; ctx.beginPath(); ctx.arc(x, y, 2, 0, TAU); ctx.fill();
  }
}

function drawCallout(){
  if (!callout || shotAnim) return;
  const fs = clamp(W / 34, 14, 22), padX = fs * .6, h = fs * 1.7;
  ctx.font = `900 ${fs}px ${FONT}`;
  const w = ctx.measureText(callout.text).width + padX * 2;
  const x = clamp(sx(callout.x) - w / 2, 6, W - w - 6), y = Math.max(8, groundY - charPx * 1.45 - h);
  ctx.fillStyle = T['z-' + callout.zone] || T.ink;
  ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, 8) : ctx.rect(x, y, w, h); ctx.fill();
  const tx = clamp(sx(callout.x), x + 10, x + w - 10);
  ctx.beginPath(); ctx.moveTo(tx - 6, y + h - .5); ctx.lineTo(tx + 6, y + h - .5); ctx.lineTo(tx, y + h + 7); ctx.closePath(); ctx.fill();
  ctx.fillStyle = callout.zone === 'cup' ? T.paper : '#FFFFFF'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(callout.text, x + w / 2, y + h / 2 + 1);
}

function golferPose(now){
  const g = golfer;
  const o = {dir:g.dir, putt:g.putt, phi:0, hinge:g.putt ? -.15 : -.18, bob:0, face:g.face, tx:0, t:now};
  const breathe = Math.sin(now / 650) * 1.1;
  if (g.anim === 'idle'){ o.bob = breathe; }
  else if (g.anim === 'walk'){
    const p = clamp((now - g.t0) / g.walkDur, 0, 1);
    o.walk = now / 85; o.bob = Math.abs(Math.sin(now / 85)) * -2; o.phi = .9; o.hinge = 2.1; o.face = 'calm';
    o.off = g.walkFrom * (1 - easeOut(p));
    if (p >= 1) arrive();
  }
  else if (g.anim === 'swing'){
    const ts = now - g.t0, p = swingPose(ts, g.putt);
    o.phi = p.phi; o.hinge = p.hinge; o.tx = -p.phi * (g.putt ? .6 : 1.6);
    o.face = ts < impactAt(g.putt) + 120 ? 'focus' : g.face;
  }
  else if (g.anim === 'celebrate'){ o.phi = Math.PI; o.hinge = 0; o.jump = Math.abs(Math.sin(now / 170)) * 12; o.face = 'happy'; }
  else if (g.anim === 'shrug'){ o.phi = Math.PI * .92; o.hinge = .2; o.jump = Math.abs(Math.sin(now / 260)) * 4; o.face = 'calm'; }
  else if (g.anim === 'sulk'){ o.phi = .08; o.hinge = -.7; o.face = 'sad'; o.tilt = -1; o.bob = breathe * .6; }
  else if (g.anim === 'pose'){ o.phi = g.pose.phi; o.hinge = g.pose.hinge; o.tx = -o.phi * 1.6; o.face = g.face; o.bob = breathe * .4; }
  return o;
}
function arrive(){
  const g = golfer;
  if (g.anim !== 'walk') return;
  g.anim = 'idle'; g.face = 'focus';
  if (g.onArrive){ const cb = g.onArrive; g.onArrive = null; cb(); }
}

function draw(now){
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  drawSky(now); drawHills(); drawTrees(); drawGround(now); drawMarks();
  const o = golferPose(now), size = charPx;
  const gx = sx(golfer.x) - golfer.dir * 6 * (size / 120) + (o.off || 0) * ppy;
  drawRusty(gx, gyAt(golfer.x) + 1, size, o);
  drawTracer(); drawBall(); drawDrops(now); drawCallout();
}

/* ---------- ball flight ---------- */
const SHAPE_K = (() => { let m = 0; for (let u = 0; u <= 1; u += .01){ const v = .5 * 4 * u * (1 - u) + .5 * 6.75 * u * u * (1 - u); if (v > m) m = v; } return m; })();
const flightShape = u => (.5 * 4 * u * (1 - u) + .5 * 6.75 * u * u * (1 - u)) / SHAPE_K;
function buildPath(x0, x1, kind, holed, splash){
  const segs = []; let t = 0;
  const sp = reduced ? .4 : 1, dist = Math.abs(x1 - x0);
  if (kind === 'putt'){
    const d = (.5 + Math.min(1.1, dist / 16)) * sp;
    segs.push({t0:0, t1:d, f:u => ({x: lerp(x0, x1, holed ? 1 - Math.pow(1 - u, 1.7) : easeOut(u)), h:0})});
    t = d;
  } else {
    const apex = kind === 'chip' ? clamp(dist * .18, 2, 8) : clamp(6 + dist * .22, 8, 34);
    const roll = splash ? 0 : Math.min(dist * .12, kind === 'chip' ? 3 : 8);
    const xl = x1 - Math.sign(x1 - x0) * roll;
    const fd = (kind === 'chip' ? .55 + dist / 90 : .7 + Math.sqrt(dist / 300) * .8) * sp;
    segs.push({t0:0, t1:fd, f:u => ({x: lerp(x0, xl, u), h: apex * flightShape(u)}), air:true});
    t = fd;
    if (roll > .3){
      const rd = (.35 + roll / 30) * sp;
      segs.push({t0:t, t1:t + rd, f:u => ({x: lerp(xl, x1, holed ? 1 - Math.pow(1 - u, 1.7) : easeOut(u)), h: u < .3 ? Math.sin(u / .3 * Math.PI) * Math.max(.5, apex * .05) : 0})});
      t += rd;
    }
  }
  if (holed){ segs.push({t0:t, t1:t + .28, f:u => ({x:x1, h:0, cup:easeIn(u) * .6 + u * .4})}); t += .28; }
  return {dur:t, at(tt){ for (const s of segs){ if (tt <= s.t1){ const u = clamp((tt - s.t0) / (s.t1 - s.t0 || 1), 0, 1); const p = s.f(u); p.air = !!s.air; return p; } } return segs[segs.length - 1].f(1); }};
}
function stepShot(now){
  const S = shotAnim;
  if (!S.impacted && now - S.t0 >= impactAt(S.putt)){ S.impacted = true; S.tImpact = now; sfx(S.putt ? 'putt' : 'hit'); if (!S.putt) setTimeout(() => sfx('whoosh'), 40); }
  if (!S.impacted) return;
  const tt = (now - S.tImpact) / 1000, p = S.path.at(tt);
  ball.x = p.x; ball.h = p.h; ball.cup = p.cup || 0; ball.onTee = false;
  if (!S.cupSound && p.cup > 0){ S.cupSound = true; sfx('cup'); }
  if (p.h > .05 || (tracer.length && Math.abs(tracer[tracer.length - 1].x - p.x) > .4)) tracer.push({x:p.x, h:p.h});
  if (tt >= S.path.dur) finishShot(now);
}
function finishShot(now){
  const S = shotAnim; if (!S) return;
  shotAnim = null;
  const p = S.path.at(S.path.dur);
  ball.x = p.x; ball.h = 0; ball.cup = S.holed ? 1 : 0; ball.onTee = false;
  if (S.splash){
    ball.vis = false; sfx('splash');
    for (let i = 0; i < 14; i++) drops.push({x:ball.x, vx:(Math.random() - .5) * 2, vy:8 + Math.random() * 10, t0:now || performance.now()});
  }
  golfer.face = S.holed ? 'happy' : S.splash ? 'wince' : S.zone === 'green' ? 'calm' : S.zone === 'rough' ? 'sad' : 'focus';
  const cb = S.onRest; S.onRest = null;
  if (cb) cb();
}

/* ---------- sound (tiny, synthesized) ---------- */
let AC = null;
function audio(){
  if (muted) return null;
  try { if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === 'suspended') AC.resume(); } catch(e){ return null; }
  return AC;
}
function noise(ac, dur){ const b = ac.createBuffer(1, Math.ceil(ac.sampleRate * dur), ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3); const s = ac.createBufferSource(); s.buffer = b; return s; }
function sfx(kind){
  const ac = audio(); if (!ac) return;
  const t = ac.currentTime, out = ac.createGain(); out.connect(ac.destination);
  if (kind === 'hit' || kind === 'putt'){
    const n = noise(ac, kind === 'putt' ? .05 : .09), f = ac.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = kind === 'putt' ? 1600 : 2300; f.Q.value = 1.2;
    out.gain.value = kind === 'putt' ? .35 : .9; n.connect(f); f.connect(out); n.start(t);
    const o = ac.createOscillator(), g = ac.createGain(); o.frequency.setValueAtTime(kind === 'putt' ? 1300 : 1900, t); o.frequency.exponentialRampToValueAtTime(500, t + .06);
    g.gain.setValueAtTime(.25, t); g.gain.exponentialRampToValueAtTime(.001, t + .08); o.connect(g); g.connect(out); o.start(t); o.stop(t + .1);
  } else if (kind === 'whoosh'){
    const n = noise(ac, .35), f = ac.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2;
    f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(2200, t + .3); out.gain.value = .45; n.connect(f); f.connect(out); n.start(t);
  } else if (kind === 'cup'){
    [0, .09, .16].forEach((d, i) => { const o = ac.createOscillator(), g = ac.createGain(); o.type = 'triangle'; o.frequency.value = [1500, 1150, 1320][i];
      g.gain.setValueAtTime(.0001, t + d); g.gain.exponentialRampToValueAtTime(.3, t + d + .005); g.gain.exponentialRampToValueAtTime(.001, t + d + .14); o.connect(g); g.connect(out); o.start(t + d); o.stop(t + d + .16); });
  } else if (kind === 'splash'){
    const n = noise(ac, .5), f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(1800, t); f.frequency.exponentialRampToValueAtTime(300, t + .45);
    out.gain.value = .7; n.connect(f); f.connect(out); n.start(t);
  } else if (kind === 'tick'){
    const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 880; g.gain.setValueAtTime(.08, t); g.gain.exponentialRampToValueAtTime(.001, t + .05); o.connect(g); g.connect(out); o.start(t); o.stop(t + .06);
  } else if (kind === 'cheer'){
    [523, 659, 784, 1047].forEach((fq, i) => { const o = ac.createOscillator(), g = ac.createGain(); o.type = 'triangle'; o.frequency.value = fq;
      const s = t + i * .09; g.gain.setValueAtTime(.0001, s); g.gain.exponentialRampToValueAtTime(.18, s + .01); g.gain.exponentialRampToValueAtTime(.001, s + .3); o.connect(g); g.connect(out); o.start(s); o.stop(s + .32); });
  }
}

/* ---------- loop and layout ---------- */
let last = performance.now(), running = false;
function update(now, dt){
  groundY += (groundTarget - groundY) * (1 - Math.exp(-dt * 6));
  charPx = clamp(Math.min(groundY * .34, W * .2), 40, 150);
  if (shotAnim) stepShot(now);
  if (!shotAnim && tracerFade > .25) tracerFade = Math.max(.25, tracerFade - dt * .35);
}
function loop(now){ const dt = Math.min(.05, (now - last) / 1000); last = now; update(now, dt); draw(now); requestAnimationFrame(loop); }
function resize(){
  const r = stage.getBoundingClientRect();
  W = Math.max(280, r.width); H = Math.max(240, r.height); DPR = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  frame(); place();
}
function place(){
  // ground sits just above the card docked at the bottom, with room for the zone labels underneath
  const labels = clamp(W / 70, 9, 15) * 3.6 + 14;
  groundTarget = clamp(H - bottomInset - labels, Math.min(130, H * .45), H * .8);
}

/* ---------- public API ---------- */
window.Scene = {
  init(canvas, stageEl){
    cv = canvas; stage = stageEl; ctx = cv.getContext('2d');
    readTokens();
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', readTokens);
    new ResizeObserver(resize).observe(stage);
    resize(); groundY = groundTarget;
    if (!running){ running = true; requestAnimationFrame(loop); }
  },
  setInset(px){ bottomInset = px; place(); },
  snap(){ groundY = groundTarget; },
  setMuted(m){ muted = !!m; },
  unlock(){ audio(); },
  sfx,
  setOutfit,
  landX,
  busy: () => !!shotAnim || golfer.anim === 'walk',
  /* Put Rusty on the tee of hole n, or where the ball lies after the given shots. */
  setHole(n, shots, done){
    holeNo = n; shotAnim = null; tracer = []; drops = []; tracerFade = 1; callout = null;
    shots = shots || [];
    marks = shots.map((s, i) => ({x: landX(s), n: i + 1, zone: s.zone})).filter(m => m.zone !== 'cup');
    const lastShot = shots[shots.length - 1];
    if (lastShot && lastShot.zone === 'cup'){
      ball.x = 0; ball.cup = 1; ball.vis = true; ball.onTee = false; ball.h = 0;
      golfer.x = -6; golfer.dir = 1;
    } else if (lastShot){
      const lx = lieX(lastShot);
      ball.x = lx; ball.cup = 0; ball.vis = true; ball.onTee = false; ball.h = 0;
      golfer.x = lx; golfer.dir = lx > 0 ? -1 : 1;
      if (!done) callout = {x: landX(lastShot), zone: lastShot.zone, text: lastShot.zone === 'water' ? (lastShot.dir > 0 ? 'SPLASH · WAY LONG' : 'SPLASH · WAY SHORT') : `${lastShot.dir > 0 ? 'LONG' : 'SHORT'} · ${lastShot.zone.toUpperCase()}`};
    } else {
      ball.x = TEE_X; ball.cup = 0; ball.vis = true; ball.onTee = true; ball.h = 0;
      golfer.x = TEE_X; golfer.dir = 1;
    }
    golfer.anim = 'idle'; golfer.face = 'focus';
    golfer.putt = Math.abs(golfer.x) <= EDGE.green && !ball.cup;
  },
  /* Animate one shot. sh = {zone, dir, f, n}. Calls back once the ball has stopped. */
  play(sh, onRest){
    const from = ball.x, to = landX(sh), holed = sh.zone === 'cup', splash = sh.zone === 'water';
    const onGreen = Math.abs(from) <= EDGE.green && !ball.onTee;
    const kind = onGreen && (holed || sh.zone === 'green') ? 'putt' : (Math.abs(to - from) < 30 ? 'chip' : 'full');
    tracer = []; tracerFade = 1; callout = null;
    golfer.putt = kind === 'putt'; golfer.anim = 'swing'; golfer.t0 = performance.now(); golfer.face = 'focus';
    golfer.dir = to >= from ? 1 : -1;
    shotAnim = {t0: performance.now(), putt: kind === 'putt', path: buildPath(from, to, kind, holed, splash), holed, splash, zone: sh.zone, impacted:false, onRest: () => {
      if (sh.n && !holed) marks.push({x: to, n: sh.n, zone: sh.zone});
      callout = holed ? null : {x: to, zone: sh.zone, text: splash ? (sh.dir > 0 ? 'SPLASH · WAY LONG' : 'SPLASH · WAY SHORT')
        : `${sh.dir > 0 ? 'LONG' : 'SHORT'} · ${sh.zone.toUpperCase()}`};
      onRest && onRest();
    }};
    if (reduced){ shotAnim.impacted = true; shotAnim.tImpact = performance.now() - shotAnim.path.dur * 1000; }
  },
  /* Rusty walks to wherever the ball now lies (dropping it beside the water if needed). */
  walkToBall(sh, cb){
    const lx = sh.zone === 'cup' ? -6 : lieX(sh);
    if (sh.zone === 'water'){ ball.x = lx; ball.vis = true; ball.h = 0; ball.cup = 0; }
    const from = golfer.x;
    golfer.dir = sh.zone === 'cup' ? 1 : (lx > 0 ? -1 : 1);
    golfer.x = lx; golfer.walkFrom = from - lx; golfer.walkDur = reduced ? 1 : clamp(Math.abs(from - lx) * 6, 250, 750);
    golfer.anim = 'walk'; golfer.t0 = performance.now(); golfer.onArrive = cb || null;
    golfer.putt = Math.abs(lx) <= EDGE.green && sh.zone !== 'cup';
  },
  /* Jump to the end of whatever is moving. */
  skip(){
    if (shotAnim){ if (!shotAnim.impacted){ shotAnim.impacted = true; shotAnim.tImpact = performance.now(); sfx(shotAnim.putt ? 'putt' : 'hit'); } finishShot(performance.now()); }
    if (golfer.anim === 'walk') arrive();
  },
  react(kind){ golfer.anim = kind; if (kind === 'celebrate') golfer.face = 'happy'; },
  pose(p, face){ golfer.anim = 'pose'; golfer.pose = p; golfer.face = face || 'focus'; }
};
})();
