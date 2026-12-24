/* Vue 3D du moteur : couleurs pilotées par les données de /api/state. */
const M3D = (() => {
  let spin = .03, R, sc, cam, oc, raf, el, tip, rot, all = [], hous = [], bm = [], lim = {}, lab = {}, st = null, cut = true, tipOn = null;
  const BCOL = [0x3ecf8e, 0xf0a030, 0xef5350], BST = ['Sain', 'Surveillance', 'Défaut'], LVN = ['normal', 'attention', 'critique'];
  const TMIN = 25, clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const col = (k, T) => { const c = lim[k][1], f = clamp((T - TMIN) / (c - TMIN), 0, 1.15);
    return new THREE.Color().setHSL(clamp(0.58 * (1 - f), 0, 0.58), 0.8, 0.5); };
  const lvl = (k, T) => T >= lim[k][1] ? 2 : T >= lim[k][0] ? 1 : 0;
  const dcol = (d, base) => base.clone().lerp(new THREE.Color(d >= 0 ? 0xef4b3f : 0x2a8cff), clamp(Math.abs(d) / 2, 0, 1) * 0.85);
  const X = g => { g.rotateZ(Math.PI / 2); return g; };
  function mk(label, geo, tk, key) {
    const o = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({roughness: .55, metalness: .3}));
    o.userData = {label, tk, key}; all.push(o); return o;
  }
  function mount(box, limits, labels) {
    destroy(); el = box; lim = limits; lab = labels; all = []; hous = []; bm = [];
    R = new THREE.WebGLRenderer({antialias: true, alpha: true}); R.setPixelRatio(Math.min(devicePixelRatio, 2));
    el.appendChild(R.domElement); tip = document.createElement('div'); tip.className = 'm3tip'; el.appendChild(tip);
    sc = new THREE.Scene(); cam = new THREE.PerspectiveCamera(42, 1, .1, 100); cam.position.set(5, 2.8, 5.6);
    oc = new THREE.OrbitControls(cam, R.domElement); oc.enableDamping = true;
    sc.add(new THREE.HemisphereLight(0xcfe0ff, 0x1a2230, .95));
    const dl = new THREE.DirectionalLight(0xffffff, .9); dl.position.set(4, 6, 5); sc.add(dl);
    const root = new THREE.Group(); sc.add(root);
    const add = (o, x) => { if (x !== undefined) o.position.x = x; root.add(o); return o; };
    const h = add(mk('Carter et culasse', X(new THREE.CylinderGeometry(1.25, 1.25, 3, 48, 1, true)), 'stator_yoke', 'housing')); hous.push(h);
    for (let i = 0; i < 9; i++) hous.push(add(mk('Carter et culasse', X(new THREE.CylinderGeometry(1.36, 1.36, .06, 48, 1, true)), 'stator_yoke', 'housing'), -1.2 + i * .3));
    [-1.5, 1.5].forEach(x => { const e = add(mk('Flasque', X(new THREE.CylinderGeometry(1.25, 1.25, .12, 48)), null, 'cap'), x); e.material.color.set(0x59687a); });
    const sh = new THREE.Shape(); sh.absarc(0, 0, 1.08, 0, 6.2832); const hole = new THREE.Path(); hole.absarc(0, 0, .86, 0, 6.2832, true); sh.holes.push(hole);
    const yg = new THREE.ExtrudeGeometry(sh, {depth: 2.3, bevelEnabled: false, curveSegments: 48}); yg.translate(0, 0, -1.15); yg.rotateY(Math.PI / 2);
    add(mk('Culasse du stator', yg, 'stator_yoke', 'yoke'));
    for (let i = 0; i < 12; i++) { const a = i / 12 * 6.2832, t = add(mk('Dents du stator', new THREE.BoxGeometry(2.3, .2, .14), 'stator_tooth', 'tooth'));
      t.position.set(0, Math.cos(a) * .8, Math.sin(a) * .8); t.rotation.x = -a; }
    [-1.3, 1.3].forEach(x => { const w = add(mk('Bobinage du stator', new THREE.TorusGeometry(.86, .13, 16, 48), 'stator_winding', 'winding'), x); w.rotation.y = Math.PI / 2; });
    rot = new THREE.Group(); root.add(rot);
    const core = mk('Rotor', X(new THREE.CylinderGeometry(.5, .5, 2.2, 32)), null, 'rotor'); core.material.color.set(0x7d8a99); rot.add(core);
    const shaft = mk('Arbre', X(new THREE.CylinderGeometry(.17, .17, 5.3, 20)), null, 'shaft'); shaft.material.color.set(0xaab6c4); rot.add(shaft);
    for (let i = 0; i < 8; i++) { const a = i / 8 * 6.2832, m = mk('Aimants (pm)', new THREE.BoxGeometry(2.1, .12, .36), 'pm', 'pm');
      m.position.set(0, Math.cos(a) * .56, Math.sin(a) * .56); m.rotation.x = -a; rot.add(m); }
    [-2.2, -1.85, 1.85, 2.2].forEach((x, i) => bm.push(add(mk('Roulement ' + (i + 1), X(new THREE.CylinderGeometry(.34, .34, .26, 32)), null, 'b' + i), x)));
    R.domElement.addEventListener('pointermove', hover); R.domElement.addEventListener('pointerleave', () => tip.style.display = 'none');
    addEventListener('resize', size); size(); setCut(cut); loop();
  }
  const size = () => { if (!el) return; const w = el.clientWidth, h = el.clientHeight; R.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); };
  function setCut(c) { cut = c; hous.forEach(o => { const m = o.material; m.transparent = true; m.opacity = c ? .16 : 1; m.depthWrite = !c; m.side = THREE.DoubleSide; }); }
  function update(s, mode) {
    st = s;
    for (const o of all) { const k = o.userData.tk; if (!k) continue; const t = s.temps[k], T = t[mode], c = (mode === 'sim' && t.base !== undefined) ? dcol(t.sim - t.base, col(k, T)) : col(k, T);
      o.material.color.copy(c); o.material.emissive.copy(c).multiplyScalar(.28); o.userData.T = T; }
    s.bearings.forEach((b, i) => { if (bm[i]) bm[i].userData.code = b.code; });
  }
  function hover(e) {
    if (!st) return; const r = R.domElement.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), cam);
    const h = ray.intersectObjects(all, false).find(x => !(x.object.userData.key === 'housing' && cut));
    if (!h) { tip.style.display = 'none'; return; }
    const u = h.object.userData; let t = u.label;
    if (u.tk) t += ' : ' + u.T.toFixed(1) + ' °C (' + LVN[lvl(u.tk, u.T)] + ')'; else if (u.code !== undefined) t += ' : ' + BST[u.code];
    tip.textContent = t; tip.style.display = 'block'; tip.style.left = (e.clientX - r.left + 14) + 'px'; tip.style.top = (e.clientY - r.top + 14) + 'px';
  }
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches; let t0 = performance.now();
  function loop() {
    raf = requestAnimationFrame(loop); const t = (performance.now() - t0) / 1000;
    if (!calm) rot.rotation.x += spin;
    bm.forEach(b => { const c = b.userData.code || 0; b.material.color.setHex(BCOL[c]); b.material.emissive.setHex(BCOL[c]);
      b.material.emissiveIntensity = c ? .35 + .3 * Math.sin(t * (c === 2 ? 9 : 4)) : .12; });
    oc.update(); R.render(sc, cam);
  }
  function destroy() {
    if (!R) return; cancelAnimationFrame(raf); removeEventListener('resize', size); oc.dispose(); R.dispose();
    all.forEach(o => { o.geometry.dispose(); o.material.dispose(); }); el.innerHTML = ''; R = el = st = null;
  }
  const setSpin = rpm => { spin = rpm < 1 ? 0 : 0.015 + 0.17 * Math.sqrt(clamp(rpm / 3500, 0, 1)); };
  return {mount, update, destroy, setCut, setSpin, active: () => !!R && document.body.contains(el)};
})();