// Winding audit: lists FrontSide meshes whose triangle winding disagrees with their normals (they render inside-out).
// usage: node scripts/shot.mjs "http://localhost:<port>/?q=medium" shots/audit.png 300 960 540 --eval "$(cat scripts/winding-audit.js)"
(async () => {
  const w = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 240 && !window.__world?.scene; i++) await w(250);
  for (let i = 0; i < 240 && !document.querySelector('#boot .gate.show'); i++) await w(250);
  const scene = window.__world.scene;
  const out = [];
  const pathName = (o) => { const n = []; let p = o; while (p && n.length < 4) { if (p.name) n.unshift(p.name); p = p.parent; } return n.join('/') || o.type; };
  scene.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    if (mats.every((m) => m.side !== 0)) return; // only FrontSide (0) is affected by culling
    const g = o.geometry; const pos = g.attributes.position; const nor = g.attributes.normal;
    if (!pos || !nor) return;
    const idx = g.index; const tri = idx ? idx.count / 3 : pos.count / 3;
    const step = Math.max(1, Math.floor(tri / 4000));
    let bad = 0, n = 0;
    const v = (i, a) => [a.getX(i), a.getY(i), a.getZ(i)];
    for (let t = 0; t < tri; t += step) {
      const a = idx ? idx.getX(t * 3) : t * 3, b = idx ? idx.getX(t * 3 + 1) : t * 3 + 1, c = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
      const A = v(a, pos), B = v(b, pos), C = v(c, pos);
      const e1 = [B[0]-A[0], B[1]-A[1], B[2]-A[2]], e2 = [C[0]-A[0], C[1]-A[1], C[2]-A[2]];
      const fn = [e1[1]*e2[2]-e1[2]*e2[1], e1[2]*e2[0]-e1[0]*e2[2], e1[0]*e2[1]-e1[1]*e2[0]];
      const len = Math.hypot(...fn); if (len < 1e-9) continue;
      const na = v(a, nor), nb = v(b, nor), nc = v(c, nor);
      const vn = [na[0]+nb[0]+nc[0], na[1]+nb[1]+nc[1], na[2]+nb[2]+nc[2]];
      if (fn[0]*vn[0] + fn[1]*vn[1] + fn[2]*vn[2] < 0) bad++;
      n++;
    }
    if (n > 0 && bad / n > 0.15) out.push({ name: pathName(o), mat: mats.map((m) => m.name || m.type).join(','), tris: Math.round(tri), flipped: Math.round((100 * bad) / n) + '%' });
  });
  out.sort((a, b) => b.tris - a.tris);
  return out.slice(0, 40);
})()
