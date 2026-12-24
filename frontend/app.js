const S = {meta: null, profile: null, scenario: 'Sain', pos: 900, target: 'stator_winding', span: 600, timer: null};
const $ = s => document.querySelector(s);
const api = async (p, o = {}) => {
  const q = Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== null && v !== undefined));
  const r = await fetch('/api/' + p + '?' + new URLSearchParams(q));
  if (!r.ok) throw new Error('API ' + r.status);
  return r.json();
};
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const LV = ['l0', 'l1', 'l2'], LVT = ['Normal', 'Attention', 'Critique'];
const plotCfg = () => ({responsive: true, displaylogo: false});
const baseLayout = (extra = {}) => ({
  height: 300, margin: {l: 52, r: 10, t: 10, b: 44}, paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)',
  font: {color: css('--ink')}, legend: {orientation: 'h', y: 1.15},
  xaxis: {gridcolor: css('--line')}, yaxis: {gridcolor: css('--line')}, ...extra});

/* ---------- évaluation globale (calculée une fois côté serveur) ---------- */
async function showEval() {
  const box = $('#evalbox'); if (!box) return;
  if (!S.evalData || S.evalData.status !== 'done') {
    try { S.evalData = await api('evaluation'); } catch (e) { return; }
    if (S.evalData.status === 'computing') { box.innerHTML = '<p class="muted">Calcul en cours (une seule fois, quelques dizaines de secondes)…</p>';
      setTimeout(() => { if ($('#evalbox')) showEval(); }, 3000); return; }
  }
  const d = S.evalData;
  if (d.status !== 'done') { box.innerHTML = `<p class="muted">Évaluation indisponible : ${d.error || ''}</p>`; return; }
  box.innerHTML = `<p class="muted">${d.n.toLocaleString('fr-FR')} prédictions à +${S.meta.horizon_s} s sur ${d.n_profiles} profils · ${d.mode}</p>
    <table class="tbl"><thead><tr><th>Température</th><th>MAE modèle</th><th>MAE persistance</th><th>RMSE modèle</th><th>RMSE persistance</th><th>Gain MAE</th></tr></thead><tbody>` +
    d.rows.map(r => `<tr><td>${r.label}</td><td><b>${r.model.mae.toFixed(4)}</b></td><td>${r.persistence.mae.toFixed(4)}</td>
      <td><b>${r.model.rmse.toFixed(4)}</b></td><td>${r.persistence.rmse.toFixed(4)}</td><td>${(100 * (1 - r.model.mae / r.persistence.mae)).toFixed(0)} %</td></tr>`).join('') + '</tbody></table>';
}

/* ---------- pages ---------- */
const pages = {
  async home() {
    const s = await api('state', {profile: S.profile ?? '', pos: S.pos, scenario: S.scenario});
    const m = S.meta, msg = ['Fonctionnement normal', 'Attention : surveillance renforcée', 'État critique : intervention requise'][s.level];
    $('#view').innerHTML = `
      <h1>État général du moteur</h1>
      <div class="banner l${s.level}">${msg}</div>
      <p class="muted">Instant ${s.time_s.toFixed(0)} s du profil · prévision à +${m.horizon_s} s · modèle : ${s.mode}</p>
      <h2>Températures : mesure actuelle et prévision à +${m.horizon_s} s</h2>
      <div class="grid g4">${m.targets.map(n => { const t = s.temps[n];
        return `<div class="card"><div class="k">${m.labels[n]}</div><div class="v">${t.now.toFixed(1)} °C</div>
        <div class="d">${(t.pred - t.now >= 0 ? '+' : '') + (t.pred - t.now).toFixed(2)} °C → ${t.pred.toFixed(1)} °C</div>
        <div class="tag ${LV[t.level]}">● ${LVT[t.level]}</div></div>`; }).join('')}</div>
      <h2>Bobinage du stator</h2><div id="chart"></div>
      <div class="grid g2"><div><h2>Roulements</h2><div class="grid g4">${s.bearings.map(b =>
        `<div class="bear l${b.code}"><b>${b.name}</b>${b.state}</div>`).join('')}</div></div>
      <div><h2>Alertes en cours</h2>${s.alerts.length ? '<ul class="alerts">' + s.alerts.map(a =>
        `<li><span class="tag ${LV[a.level]}">●</span> ${a.text}</li>`).join('') + '</ul>' : '<p class="muted">Aucune alerte.</p>'}</div></div>
      <div class="note">Les deux modules (thermique et roulements) viennent de deux jeux de données différents : ils sont affichés
      ensemble dans le jumeau numérique mais ne sont pas physiquement liés. L'état des roulements est ici un scénario de démonstration.</div>`;
    const w = s.window, last = w.t[w.t.length - 1];
    Plotly.react('chart', [
      {x: w.t, y: w.stator_winding, name: 'Mesure', line: {color: css('--accent'), width: 2}},
      {x: [last, last + m.horizon_s], y: [w.stator_winding.at(-1), s.temps.stator_winding.pred], name: `Prévision +${m.horizon_s} s`,
       mode: 'lines+markers', line: {color: css('--warn'), dash: 'dot', width: 2}}],
      baseLayout({height: 280, xaxis: {title: 'Temps de la fenêtre (s)', gridcolor: css('--line')},
                  yaxis: {title: '°C', gridcolor: css('--line')}}), plotCfg());
  },

  async thermal() {
    const m = S.meta;
    const d = await api('thermal', {profile: S.profile ?? '', pos: S.pos, target: S.target, span: S.span});
    const g = d.metrics.persistence.mae ? 100 * (1 - d.metrics.model.mae / d.metrics.persistence.mae) : 0;
    const g2 = d.metrics.persistence.rmse ? 100 * (1 - d.metrics.model.rmse / d.metrics.persistence.rmse) : 0;
    $('#view').innerHTML = `
      <h1>Prédiction thermique</h1>
      <p class="muted">Pour chaque instant, le modèle prédit la température à +${m.horizon_s} s ; on la compare ici à la température réellement mesurée
      et à la persistence (« la température ne change pas »). Modèle : ${d.mode}.</p>
      <div class="tabs" id="tabs">${m.targets.map(n => `<button data-t="${n}" class="${n === S.target ? 'on' : ''}">${m.labels[n]}</button>`).join('')}</div>
      <div class="toolbar">Fenêtre affichée :
        <select id="span">${[300, 600, 1200, 2400].map(v => `<option value="${v}" ${v === S.span ? 'selected' : ''}>${v} pas (${v / m.fs} s)</option>`).join('')}</select>
        <span>${d.n} prédictions évaluées, jusqu'à l'instant ${((S.pos) / m.fs).toFixed(0)} s</span></div>
      <div class="grid g4">
        <div class="card"><div class="k">MAE du modèle</div><div class="v">${d.metrics.model.mae.toFixed(3)} °C</div><div class="d">persistence : ${d.metrics.persistence.mae.toFixed(3)} °C</div></div>
        <div class="card"><div class="k">RMSE du modèle</div><div class="v">${d.metrics.model.rmse.toFixed(3)} °C</div><div class="d">persistence : ${d.metrics.persistence.rmse.toFixed(3)} °C</div></div>
        <div class="card"><div class="k">Gain vs persistence</div><div class="v">${g.toFixed(0)} %</div><div class="d">MAE · RMSE : ${g2.toFixed(0)} %</div></div>
        <div class="card"><div class="k">Erreur maximale</div><div class="v">${d.metrics.max_error.toFixed(2)} °C</div><div class="d">sur la fenêtre</div></div></div>
      <h2>Température réelle, prédite et persistence</h2><div id="c1"></div>
      <h2>Erreur de prédiction (prédit − réel)</h2><div id="c2"></div>
      <h2>Évaluation sur l'ensemble des profils rejoués</h2><div id="evalbox"></div>
      <div class="note">Les cartes du haut portent sur la fenêtre affichée seulement. Le tableau ci-dessus porte sur tous les instants de tous les profils chargés.</div>`;
    showEval();
    Plotly.react('c1', [
      {x: d.t, y: d.actual, name: 'Réel', line: {color: css('--ink'), width: 2}},
      {x: d.t, y: d.pred, name: 'Prédit (modèle)', line: {color: css('--accent'), width: 1.6}},
      {x: d.t, y: d.persistence, name: 'Persistence', line: {color: css('--warn'), width: 1.2, dash: 'dot'}}],
      baseLayout({height: 340, xaxis: {title: 'Temps du profil (s)', gridcolor: css('--line')}, yaxis: {title: '°C', gridcolor: css('--line')}}), plotCfg());
    Plotly.react('c2', [{x: d.t, y: d.error, name: 'Erreur', line: {color: css('--crit'), width: 1.2}, fill: 'tozeroy'}],
      baseLayout({height: 220, showlegend: false, xaxis: {title: 'Temps du profil (s)', gridcolor: css('--line')}, yaxis: {title: '°C', gridcolor: css('--line')}}), plotCfg());
    $('#tabs').onclick = e => { if (e.target.dataset.t) { S.target = e.target.dataset.t; render(); } };
    $('#span').onchange = e => { S.span = +e.target.value; render(); };
  },

  async anomalies() {
    if (!S.essai) S.essai = 2;
    const mk = S.meta.scenarios.find(s => s.includes('essai ' + S.essai));
    if (mk && S.scenario !== mk) { S.scenario = mk; const sel = $('#scenario'); if (sel) sel.value = mk; }
    const d = await api('anomalies', {essai: S.essai, pos: S.pos, profile: S.profile ?? ''});
    const tabs = [1, 2, 3].map(k => `<button data-e="${k}" class="${k === S.essai ? 'on' : ''}">Essai ${k}</button>`).join('');
    if (!d.available) { $('#view').innerHTML = `<h1>Détection des anomalies</h1><div class="tabs" id="etabs">${tabs}</div>
      <div class="banner l1">Fichiers de scores introuvables dans digital_twin_models/ (bearing_scores_test${S.essai}.csv).</div>`;
      $('#etabs').onclick = e => { if (e.target.dataset.e) { S.essai = +e.target.dataset.e; render(); } }; return; }
    const worst = Math.max(...d.current.map(c => c.code)), lvl = worst === 2 ? 2 : worst ? 1 : 0;
    const msg = ['Aucune anomalie détectée', 'Surveillance : un détecteur est en alarme', 'Défaut confirmé par les deux détecteurs'][lvl];
    const per = {train: 'apprentissage', validation: 'validation (seuils)', test_sain: 'test sain', defaut: 'défaut avéré', non_evalue: 'zone non évaluée'}[d.periode] || d.periode;
    const f = d.faults.map(x => `roulement ${x.roulement} (${x.type_fr}, apparu le ${x.apparition})`).join(' ; ');
    const fmt = v => v === null ? '–' : v.toFixed(2);
    const mrows = d.metrics.map(r => `<tr><td>${r.essai === 'tous' ? 'Tous les essais' : 'Essai ' + r.essai}</td><td>${{ae: 'LSTM-AE', if: 'Isolation Forest', combinee: 'Combinée (les deux)'}[r.detecteur]}</td>
      <td>${r.precision}</td><td>${r.rappel}</td><td>${r.f1}</td><td>${(100 * r.taux_fausses_alarmes_test_sain).toFixed(1)} %</td></tr>`).join('');
    const erows = d.early.map(r => `<tr><td>${{ae: 'LSTM-AE', if: 'Isolation Forest', combinee: 'Combinée'}[r.detecteur]}</td><td>Roulement ${r.roulement}</td><td>${r.premiere_alarme}</td>
      <td>${r.avance_sur_defaut_physique_h} h</td></tr>`).join('');
    $('#view').innerHTML = `<h1>Détection des anomalies</h1>
      <p class="muted">Roulements du banc NASA IMS, rejeu des scores calculés par le LSTM Autoencoder et l'Isolation Forest. Le curseur de rejeu de la barre latérale parcourt l'essai.</p>
      <div class="tabs" id="etabs">${tabs}</div>
      <div class="banner l${lvl}">${msg}</div>
      <p class="muted">Instant : ${d.instant} · période : ${per} · essai du ${d.start.slice(0, 10)} au ${d.end.slice(0, 10)}${f ? ' · défaut documenté : ' + f : ''}</p>
      <div class="grid g4">${d.current.map(c => `<div class="bear l${Math.min(c.code, 2)}"><b>Roulement ${c.roulement}</b>${c.state}
        <div class="muted">AE ${fmt(c.score_ae)} · IF ${fmt(c.score_if)}</div></div>`).join('')}</div>
      <h2>Scores par roulement (1 = seuil d'alarme)</h2><div class="grid g2">${[1, 2, 3, 4].map(b => `<div id="bc${b}"></div>`).join('')}</div>
      <h2>Qualité de détection (essai ${S.essai})</h2>
      <table class="tbl"><thead><tr><th>Essai</th><th>Détecteur</th><th>Précision</th><th>Rappel</th><th>F1</th><th>Fausses alarmes (test sain)</th></tr></thead><tbody>${mrows}</tbody></table>
      <h2>Détection précoce</h2>
      <table class="tbl"><thead><tr><th>Détecteur</th><th>Roulement</th><th>Première alarme</th><th>Avance sur le défaut physique</th></tr></thead><tbody>${erows}</tbody></table>
      <div class="note"><b>Lecture prudente.</b> Une alarme très en avance (plusieurs centaines d'heures pour le LSTM-AE sur les essais 1 et 3) peut être une dégradation précoce réelle ou une fausse alarme :
      la période précédant le défaut physique n'est pas étiquetée. Après l'apparition du défaut, les roulements voisins réagissent aussi parce que la vibration se propage par l'arbre.
      Règle d'état : 1 détecteur en alarme = surveillance ; les deux = défaut confirmé (alarme si score &gt; 1 pendant ${d.persistance} séquences consécutives).</div>`;
    $('#etabs').onclick = e => { if (e.target.dataset.e) { S.essai = +e.target.dataset.e; render(); } };
    const s = d.series, cur = d.instant;
    d.current.forEach((c, k) => {
      const b = s.bearings[k], fault = d.faults.find(x => x.roulement === c.roulement);
      const shapes = [{type: 'line', x0: cur, x1: cur, yref: 'paper', y0: 0, y1: 1, line: {color: css('--ink'), width: 1.5}},
        {type: 'line', xref: 'paper', x0: 0, x1: 1, y0: 1, y1: 1, line: {color: css('--crit'), width: 1, dash: 'dash'}}];
      if (fault) shapes.push({type: 'line', x0: fault.apparition, x1: fault.apparition, yref: 'paper', y0: 0, y1: 1, line: {color: css('--warn'), width: 1, dash: 'dot'}});
      Plotly.react('bc' + c.roulement, [
        {x: s.t, y: b.ae, name: 'LSTM-AE', line: {color: css('--accent'), width: 1.3}, connectgaps: false},
        {x: s.t, y: b.iff, name: 'Isolation Forest', line: {color: '#b48ead', width: 1.3}, connectgaps: false}],
        baseLayout({height: 270, legend: {orientation: 'h', y: -0.18}, title: {text: 'Roulement ' + c.roulement + (fault ? ' (défaut documenté)' : ''), font: {size: 13}}, shapes,
          margin: {l: 40, r: 8, t: 34, b: 30}, xaxis: {gridcolor: css('--line')}, yaxis: {gridcolor: css('--line'), title: 'score'}}), plotCfg());
    });
  },
  async viz3d() {
    const m = S.meta, P = S.sim3 = S.sim3 || {coolant: 0, ambient: 0, speed: 100, torque: 100, steps: 20, coupled: true};
    S.m3 = S.m3 || 'now';
    const dirty = () => P.coolant || P.ambient || P.speed !== 100 || P.torque !== 100;
    const load = async () => {
      const [s, d] = await Promise.all([api('state', {profile: S.profile ?? '', pos: S.pos, scenario: S.scenario}),
        api('simulate', {profile: S.profile ?? '', pos: S.pos, ...P, coupled: P.coupled})]);
      d.rows.forEach(r => { s.temps[r.name].sim = r.sim; s.temps[r.name].base = r.base; });
      s.inputs = d.inputs; S.m3last = s; return s;
    };
    const lab = {now: 'mesure actuelle', pred: 'prévision à +' + m.horizon_s + ' s', sim: 'scénario simulé à +' + m.horizon_s + ' s'};
    const info = () => { const s = S.m3last;
      $('#m3info').innerHTML = `<h2>Températures (${lab[S.m3]})</h2>` +
        m.targets.map(n => { const t = s.temps[n], T = t[S.m3], lv = T >= m.limits[n][1] ? 2 : T >= m.limits[n][0] ? 1 : 0,
            dl = S.m3 === 'sim' ? ` <span class="muted">(${(t.sim - t.base >= 0 ? '+' : '') + (t.sim - t.base).toFixed(2)} °C vs référence)</span>` : '';
          return `<div class="card"><div class="k">${m.labels[n]}</div><div class="v">${T.toFixed(1)} °C</div><div class="tag ${LV[lv]}">● ${LVT[lv]}</div>${dl}</div>`; }).join('') +
        `<h2>Roulements</h2><div class="grid g2b">${s.bearings.map(b => `<div class="bear l${b.code}"><b>${b.name}</b>${b.state}</div>`).join('')}</div>`;
      const I = s.inputs; $('#a_speed').textContent = '= ' + (I.motor_speed * P.speed / 100).toFixed(0) + ' tr/min'; $('#a_torque').textContent = '= ' + (I.torque * P.torque / 100).toFixed(1) + ' N·m';
      $('#a_coolant').textContent = '→ ' + (I.coolant + P.coolant).toFixed(1) + ' °C'; $('#a_ambient').textContent = '→ ' + (I.ambient + P.ambient).toFixed(1) + ' °C';
      $('#m3in').innerHTML = `Entrées actuelles du rejeu : vitesse ${s.inputs.motor_speed.toFixed(0)} tr/min · couple ${s.inputs.torque.toFixed(1)} N·m · liquide ${s.inputs.coolant.toFixed(1)} °C · ambiante ${s.inputs.ambient.toFixed(1)} °C`; };
    const apply = s => { M3D.update(s, S.m3); M3D.setSpin(s.inputs.motor_speed * (P.speed / 100)); info(); };
    if (M3D.active()) { apply(await load()); return; }
    const sl = [['coolant', 'Refroidissement', -20, 20, 1, '°C'], ['ambient', 'Ambiante', -20, 20, 1, '°C'], ['speed', 'Vitesse', 50, 150, 5, '%'], ['torque', 'Couple', 0, 200, 5, '%']];
    const s0 = await load();
    $('#view').innerHTML = `<h1>Visualisation 3D du moteur</h1>
      <div class="banner l${s0.level}">${['Fonctionnement normal', 'Attention : surveillance renforcée', 'État critique : intervention requise'][s0.level]}</div>
      <div class="toolbar">Couleurs :
        <select id="m3mode"><option value="now">mesure actuelle</option><option value="pred">prévision à +${m.horizon_s} s</option><option value="sim">scénario simulé à +${m.horizon_s} s</option></select>
        <label><input type="checkbox" id="m3cut" checked> carter transparent</label>
        <span>Glisser pour tourner, molette pour zoomer, survol d'une pièce pour son état.</span></div>
      <h2 style="margin-top:4px">Simuler : modifier les entrées du moteur</h2>
      <div class="card" id="m3sim"><div class="grid g4">${sl.map(([k, n, lo, hi, st, u]) => `<div><div class="k">${n} : <b id="p_${k}">${P[k]}</b> ${k === 'speed' || k === 'torque' ? '%' : '°C (décalage)'} <span class="muted" id="a_${k}"></span></div>
        <input type="range" data-k="${k}" min="${lo}" max="${hi}" step="${st}" value="${P[k]}" style="width:100%"></div>`).join('')}</div>
        <div class="muted" id="m3in" style="margin-top:8px"></div>
        <label class="muted"><input type="checkbox" id="m3c" ${P.coupled ? 'checked' : ''}> coupler couple → courants et vitesse → tension</label>
        <button id="m3reset" class="btn" style="margin-left:12px">Réinitialiser</button></div>
      <div class="m3wrap"><div id="m3d" class="m3d"></div><div id="m3info" class="m3info"></div></div>
      <div class="m3leg"><span>froid</span><i></i><span>seuil critique</span></div>
      <div class="note">Moteur générique : les couleurs suivent les températures du rejeu (seuils critiques de la configuration) et l'état des roulements du scénario choisi à gauche.
      La simulation change les entrées du moteur à l'instant courant et affiche ce que le modèle prédit à +${m.horizon_s} s ; elle est indicative et valable seulement à cet horizon.
      Les deux modules (moteur, roulements) viennent de jeux de données différents et ne sont pas physiquement liés.</div>`;
    M3D.mount($('#m3d'), m.limits, m.labels); $('#m3mode').value = S.m3; apply(s0);
    $('#m3mode').onchange = e => { S.m3 = e.target.value; M3D.update(S.m3last, S.m3); info(); };
    $('#m3cut').onchange = e => M3D.setCut(e.target.checked);
    let tm = null; const later = () => { clearTimeout(tm); tm = setTimeout(async () => apply(await load()), 150); };
    $('#m3sim').oninput = e => { const k = e.target.dataset.k; if (!k) return; P[k] = +e.target.value; $('#p_' + k).textContent = P[k];
      if (dirty() && S.m3 !== 'sim') { S.m3 = 'sim'; $('#m3mode').value = 'sim'; } later(); };
    $('#m3c').onchange = e => { P.coupled = e.target.checked; later(); };
    $('#m3reset').onclick = () => { Object.assign(P, {coolant: 0, ambient: 0, speed: 100, torque: 100}); document.querySelectorAll('#m3sim input[data-k]').forEach(i => { i.value = P[i.dataset.k]; $('#p_' + i.dataset.k).textContent = P[i.dataset.k]; }); S.m3 = 'now'; $('#m3mode').value = 'now'; later(); };
  },
  async history() {
    S.h5 = S.h5 || 'hist';
    const tabs = `<div class="tabs" id="h5tabs"><button data-v="hist" class="${S.h5 === 'hist' ? 'on' : ''}">Historique</button><button data-v="sim" class="${S.h5 === 'sim' ? 'on' : ''}">Simulation</button></div>`;
    const bind = () => { $('#h5tabs').onclick = e => { if (e.target.dataset.v) { S.h5 = e.target.dataset.v; render(); } }; };
    const m = S.meta;
    if (S.h5 === 'sim') {
      const P = S.sim = S.sim || {coolant: 0, ambient: 0, speed: 100, torque: 100, steps: 20, coupled: true};
      const sliders = [['coolant', 'Liquide de refroidissement', -20, 20, 1, '°C (décalage)'], ['ambient', 'Température ambiante', -20, 20, 1, '°C (décalage)'],
        ['speed', 'Vitesse', 50, 150, 5, '% de la valeur actuelle'], ['torque', 'Couple', 0, 200, 5, '% de la valeur actuelle'], ['steps', 'Durée de la modification', 2, 60, 2, 'derniers pas (0,5 s chacun)']];
      $('#view').innerHTML = `<h1>Historique et simulation</h1>${tabs}
        <p class="muted">Analyse de sensibilité : on modifie les entrées du moteur à l'instant courant du rejeu (curseur de la barre latérale), puis le modèle prédit les températures à +${m.horizon_s} s.</p>
        <div class="grid g2"><div class="card" id="simctl">${sliders.map(([k, n, lo, hi, st, u]) => `<div class="k">${n} : <b id="o_${k}">${P[k]}</b> <span class="muted">${u}</span></div>
          <input type="range" data-k="${k}" min="${lo}" max="${hi}" step="${st}" value="${P[k]}" style="width:100%">`).join('')}
          <label class="muted"><input type="checkbox" id="coupled" ${P.coupled ? 'checked' : ''}> Coupler couple → courants (i_d, i_q) et vitesse → tension u_q</label>
          <div style="margin-top:8px"><button id="simreset" class="btn">Réinitialiser</button></div></div>
          <div id="simout"></div></div>
        <div class="note"><b>À lire avec prudence.</b> Le modèle a été entraîné pour prédire +${m.horizon_s} s à partir d'un historique réel : les effets restent donc petits et indicatifs.
        Les entrées d'un moteur sont physiquement liées ; les modifier indépendamment peut produire une combinaison qui n'existe pas en réalité. Ce n'est pas une prévision à long terme : ce n'est ni validé ni fiable au-delà de ${m.horizon_s} s.</div>`;
      bind();
      const run = async () => {
        const d = await api('simulate', {profile: S.profile ?? '', pos: S.pos, ...P, coupled: P.coupled});
        $('#simout').innerHTML = `<h2>Prévision à +${m.horizon_s} s : référence et scénario</h2>
          <table class="tbl"><thead><tr><th>Température</th><th>Mesure</th><th>Référence</th><th>Scénario</th><th>Écart</th><th>État scénario</th></tr></thead><tbody>` +
          d.rows.map(r => `<tr><td>${m.labels[r.name]}</td><td>${r.now.toFixed(1)}</td><td>${r.base.toFixed(2)}</td><td><b>${r.sim.toFixed(2)}</b></td>
            <td>${(r.delta >= 0 ? '+' : '') + r.delta.toFixed(2)} °C</td><td><span class="tag ${LV[r.level_sim]}">● ${LVT[r.level_sim]}</span></td></tr>`).join('') + '</tbody></table>' +
          `<p class="muted">Entrées à l'instant ${d.time_s.toFixed(0)} s : liquide ${d.inputs.coolant.toFixed(1)} °C · ambiante ${d.inputs.ambient.toFixed(1)} °C ·
          vitesse ${d.inputs.motor_speed.toFixed(0)} tr/min · couple ${d.inputs.torque.toFixed(1)} N·m · modèle : ${d.mode}</p>`;
      };
      let tm = null; const later = () => { clearTimeout(tm); tm = setTimeout(run, 150); };
      $('#simctl').oninput = e => { const k = e.target.dataset.k; if (k) { P[k] = +e.target.value; $('#o_' + k).textContent = P[k]; later(); } };
      $('#coupled').onchange = e => { P.coupled = e.target.checked; later(); };
      $('#simreset').onclick = () => { S.sim = null; render(); };
      await run(); return;
    }
    if (!S.essai) S.essai = 2;
    const h = await api('history', {profile: S.profile ?? '', essai: S.essai});
    const lim = h.limits, tg = S.target || 'stator_winding';
    const fmtT = t => { t = Math.round(t); return `${Math.floor(t / 60)} min ${String(t % 60).padStart(2, '0')} s`; };
    const rows = [...h.events.map(e => ({k: e.time_s, when: 'Profil moteur, ' + fmtT(e.time_s), src: 'Thermique', lv: e.level, text: e.text})),
      ...h.bearing_events.map(e => ({k: 1e9, when: e.time, src: 'Roulements (essai ' + h.essai + ')', lv: e.level, text: 'Roulement ' + e.roulement + ' : ' + e.text}))];
    $('#view').innerHTML = `<h1>Historique et simulation</h1>${tabs}
      <p class="muted">Rejeu du profil ${S.profile ?? ''} : températures mesurées et prévues (un point toutes les 10 s), seuils d'attention et critique, journal des alertes.</p>
      <div class="tabs" id="htabs">${m.targets.map(n => `<button data-t="${n}" class="${n === tg ? 'on' : ''}">${m.labels[n]}</button>`).join('')}</div>
      <div id="hc"></div>
      <h2>Journal des alertes</h2>
      ${rows.length ? `<table class="tbl"><thead><tr><th>Quand</th><th>Source</th><th>Niveau</th><th>Événement</th></tr></thead><tbody>` +
        rows.map(r => `<tr><td style="text-align:left">${r.when}</td><td style="text-align:left">${r.src}</td><td><span class="tag ${LV[r.lv]}">● ${LVT[r.lv]}</span></td><td style="text-align:left">${r.text}</td></tr>`).join('') + '</tbody></table>'
        : '<p class="muted">Aucune alerte sur ce profil.</p>'}
      <div class="note">Les alertes thermiques sont calculées sur les prévisions à +${m.horizon_s} s avec des seuils provisoires (${lim[tg][0]} °C attention, ${lim[tg][1]} °C critique pour cette température) à valider avec la classe d'isolation réelle.
      Les alertes roulements viennent d'un autre jeu de données (essai NASA IMS choisi dans l'onglet Détection des anomalies) : leurs dates ne sont pas comparables à celles du moteur.
      Les alarmes pendant les périodes d'apprentissage et de validation des détecteurs sont ignorées.</div>`;
    bind();
    $('#htabs').onclick = e => { if (e.target.dataset.t) { S.target = e.target.dataset.t; render(); } };
    const cur = S.pos / m.fs;
    Plotly.react('hc', [
      {x: h.t, y: h.measured[tg], name: 'Mesure', line: {color: css('--ink'), width: 1.6}},
      {x: h.t, y: h.predicted[tg], name: 'Prévision +' + m.horizon_s + ' s', line: {color: css('--accent'), width: 1.2}}],
      baseLayout({height: 340, xaxis: {title: 'Temps du profil (s)', gridcolor: css('--line')}, yaxis: {title: '°C', gridcolor: css('--line')},
        shapes: [{type: 'line', xref: 'paper', x0: 0, x1: 1, y0: lim[tg][0], y1: lim[tg][0], line: {color: css('--warn'), dash: 'dash', width: 1}},
          {type: 'line', xref: 'paper', x0: 0, x1: 1, y0: lim[tg][1], y1: lim[tg][1], line: {color: css('--crit'), dash: 'dash', width: 1}},
          {type: 'line', x0: cur, x1: cur, yref: 'paper', y0: 0, y1: 1, line: {color: css('--ink'), width: 1, dash: 'dot'}}]}), plotCfg());
  },
};
function soon(t, n, d) { $('#view').innerHTML = `<h1>${t}</h1><div class="note">Page prévue à l'étape ${n} : ${d}</div>`; }

/* ---------- routeur et contrôles ---------- */
let busy = false;
async function render() {
  if (busy) return; busy = true;
  const p = (location.hash.slice(2) || 'home');
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.dataset.p === p));
  if (p !== 'viz3d') M3D.destroy();
  try { await (pages[p] || pages.home)(); }
  catch (e) { $('#view').innerHTML = `<h1>Erreur</h1><div class="banner l2">Impossible de joindre le backend : ${e.message}</div>`; }
  busy = false;
}
const debounce = (f, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); }; };

async function init() {
  S.meta = await api('meta');
  const m = S.meta;
  $('#source').textContent = 'Source : ' + m.source;
  $('#scenario').innerHTML = m.scenarios.map(s => `<option>${s}</option>`).join('');
  if (m.profiles.length) { S.profile = m.profiles[0]; $('#profile').innerHTML = m.profiles.map(p => `<option>${p}</option>`).join(''); }
  else $('#lblProfile').style.display = 'none';
  const pos = $('#pos'); pos.min = m.lookback - 1; pos.max = m.n - 1; S.pos = Math.min(m.n - 1, m.lookback + 900); pos.value = S.pos;
  const out = () => $('#posOut').textContent = `(${(S.pos / m.fs).toFixed(0)} s)`; out();
  pos.oninput = debounce(() => { S.pos = +pos.value; out(); render(); }, 120);
  $('#scenario').onchange = e => { S.scenario = e.target.value; render(); };
  $('#profile').onchange = async e => {
    S.profile = +e.target.value; S.meta = await api('meta', {profile: S.profile}); $('#source').textContent = 'Source : ' + S.meta.source;
    pos.max = S.meta.n - 1; S.pos = Math.min(S.pos, S.meta.n - 1); pos.value = S.pos; out(); render();
  };
  $('#play').onclick = e => {
    if (S.timer) { clearInterval(S.timer); S.timer = null; e.target.classList.remove('on'); e.target.textContent = '▶ Rejeu automatique'; return; }
    e.target.classList.add('on'); e.target.textContent = '⏸ Pause';
    S.timer = setInterval(() => { const stp = Math.max(4, Math.round((+pos.max - +pos.min) / 300)); S.pos = S.pos + stp > +pos.max ? +pos.min : S.pos + stp; pos.value = S.pos; out(); render(); }, 700);
  };
  window.addEventListener('hashchange', render);
  render();
}
init().catch(e => $('#view').innerHTML = `<h1>Erreur</h1><div class="banner l2">Backend injoignable : ${e.message}</div>`);