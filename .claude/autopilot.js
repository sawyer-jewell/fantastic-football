// Dev-only soak test: plays whole games by itself in virtual time (timers and frames are stepped by
// hand, nothing is rendered), choosing plays, snapping, throwing, kicking and returning like a
// player would, and records every exception and every state the game gets stuck in.
// Load in the page: await import('/.claude/autopilot.js?' + Date.now()); then await AP.run(30).
const real = { st: setTimeout.bind(window), ct: clearTimeout.bind(window), si: setInterval.bind(window), ci: clearInterval.bind(window), raf: requestAnimationFrame.bind(window), render: renderer.render.bind(renderer), delta: clock.getDelta.bind(clock) };
const AP = window.AP = { errors: [], stuck: [], games: [], log: [], vnow: 0, frames: 0, on: false };
const q = []; let vid = 1;
function install() {
    window.setTimeout = (fn, ms = 0, ...a) => { const id = vid++; q.push({ id, t: AP.vnow + (+ms || 0), fn, a }); return id; };
    window.clearTimeout = id => { const i = q.findIndex(x => x.id === id); if (i >= 0) q.splice(i, 1); };
    window.setInterval = (fn, ms, ...a) => { const id = vid++; q.push({ id, t: AP.vnow + (+ms || 16), fn, a, every: +ms || 16 }); return id; };
    window.clearInterval = window.clearTimeout;
    window.requestAnimationFrame = () => 0;
    renderer.render = () => {};
    clock.getDelta = () => { clock.elapsedTime += 0.016; return 0.016; };
    if (window.speechSynthesis) speechSynthesis.speak = () => {};
    AP.on = true;
}
function uninstall() {
    window.setTimeout = real.st; window.clearTimeout = real.ct; window.setInterval = real.si; window.clearInterval = real.ci;
    window.requestAnimationFrame = real.raf; renderer.render = real.render; clock.getDelta = real.delta;
    AP.on = false;
}
const err = (where, e) => { const m = `${where}: ${e && e.message} @ ${GAME_STATE} | ${(e && e.stack || '').split('\n').slice(1, 3).join(' / ')}`; if (!AP.errors.some(x => x.m === m)) AP.errors.push({ m, n: 1 }); else AP.errors.find(x => x.m === m).n++; };
function step() {
    AP.vnow += 16; AP.frames++;
    q.sort((a, b) => a.t - b.t);
    for (let guard = 0; guard < 50 && q.length && q[0].t <= AP.vnow; guard++) {
        const t = q.shift();
        if (t.every) { t.t += t.every; q.push(t); }
        try { t.fn(...t.a); } catch (e) { err('timer', e); }
    }
    try { animate(); } catch (e) { err('animate', e); }
}
// ── The player ──
const S = { state: '', since: 0, acted: false, game: null };
const pickOf = a => a[Math.floor(Math.random() * a.length)];
function act() {
    const st = GAME_STATE, t = (AP.vnow - S.since) / 1000;
    if (st !== S.state) { S.state = st; S.since = AP.vnow; S.acted = false; return; }
    const once = (after, fn) => { if (!S.acted && t > after) { S.acted = true; try { fn(); } catch (e) { err('act ' + st, e); } } };
    const click = sel => { const b = [...document.querySelectorAll(sel)].find(x => x.offsetParent !== null || getComputedStyle(x).display !== 'none'); if (b) b.click(); return !!b; };
    if (walkout) { once(1, () => endWalkout()); return; }
    if (emoteWheel) { once(0.5, () => pickEmote(Math.floor(Math.random() * 3))); return; }
    if (teamCeleb && teamCeleb.phase === 'pick') { once(0.5, () => chooseCelebration(Math.floor(Math.random() * 10))); return; }
    switch (st) {
        case 'COIN_TOSS': once(0.5, () => { if (document.querySelector('#coin-buttons button') && /HEADS/.test(document.getElementById('coin-buttons').innerText)) callCoin(pickOf(['heads', 'tails'])); else click('#coin-buttons button'); S.acted = false; S.since = AP.vnow; }); break;
        case 'PLAYBOOK': once(0.6, () => {
            const fourth = currentDown === 4, fgRange = lineOfScrimmageZ < -40;
            const call = fourth && fgRange ? 'fieldgoal' : fourth && yardsToGo > 3 ? 'punt'
                : !document.getElementById('victory-card').classList.contains('hidden') && Math.random() < 0.5 ? 'victory'
                : pickOf(['dive', 'sweepl', 'sweepr', 'draw', 'sneak', 'curls', 'slant', 'posts', 'digs', 'outs', 'crossing', 'hitches', 'comeback', 'screen', 'corners', 'verts', 'playaction', 'flea', 'hookladder', 'philly', 'fakepunt', 'fakefg']);
            selectPlay(call); S.game.calls[call] = (S.game.calls[call] || 0) + 1;
        }); break;
        case 'PRE_SNAP': once(0.4, () => { if (Math.random() < 0.15) checkInputs({ code: 'KeyM', type: 'keydown' }); if (Math.random() < 0.15) checkInputs({ code: 'Digit' + (1 + Math.floor(Math.random() * 4)), type: 'keydown' }); snapBall(); S.game.snaps++; }); break;
        case 'PLAY': {
            if (!isRunPlay && !ball.velocity && !handoffPending && players.offense[0] && activeReceiver !== players.offense[0]) {
                once(1.2 + Math.random() * 1.4, () => {
                    const wrs = players.offense.filter(p => p.role === 'WR'); const r = pickOf(wrs);
                    passTarget.copy(r.group.position).add(new THREE.Vector3((Math.random() - 0.5) * 6, 0, -4 - Math.random() * 8)); passTarget.y = 0;
                    onMouseDown({}); S.game.throws++;
                });
            }
            break;
        }
        case 'POST_CATCH': { keys['KeyW'] = true; keys['ShiftLeft'] = Math.random() < 0.5; if (t > 0.6 && Math.random() < 0.01) checkInputs({ code: pickOf(['KeyQ', 'KeyF', 'KeyX']), type: 'keydown' }); break; }
        case 'EXTRA_POINT': case 'FIELD_GOAL': case 'KICKOFF': case 'PUNT': once(0.8, () => { patMeterPos = Math.random(); if (st === 'EXTRA_POINT' && Math.random() < 0.08) goForTwo(); else attemptExtraPointKick(); }); break;
        case 'KICK_CHOICE': once(0.4, () => chooseKick(Math.random() < 0.08)); break;
        case 'KICKOFF_RETURN': keys['KeyW'] = true; break;
        case 'DEFENSE': if (dp && dp.phase === 'presnap') once(0.5, () => checkInputs({ code: 'Digit' + (1 + Math.floor(Math.random() * 5)), type: 'keydown' })); break;
        case 'HALFTIME': once(1.5, () => resumeFromHalftime()); break;
        case 'REPLAY': once(1.0, () => endReplay()); break;
        case 'TIMEOUT': once(1.0, () => endTimeout()); break;
        case 'GAME_OVER': once(1.0, () => finishGame()); break;
    }
    if (st !== 'POST_CATCH' && st !== 'KICKOFF_RETURN') { keys['KeyW'] = false; keys['ShiftLeft'] = false; }
    // Stuck? (some states legitimately last a while)
    const limit = { DRONE_SIM: 240, DEFENSE: 60, KICKOFF_RETURN: 45, SIMULATING: 600, MENU: 20, MATCHUP: 5 }[st] || 40;
    if (t > limit && !S.reported) {
        if (ko) AP.koDump = { kicker: ko.kicker.group.position.toArray().map(Math.round), kickZ: ko.kickZ, s: ko.s, punt: ko.punt, userKicks: ko.userKicks, el: ko.elapsed, inScene: !!ko.kicker.group.parent, fall: isFalling(ko.kicker), pro: !!(pro && pro.on), proUser: pro && pro.player === ko.kicker };
        if (AP.stopOnStuck) { S.reported = true; AP.stuck.push(st + " (stopped)"); AP.halt = true; return; }
        S.reported = true;
        AP.stuck.push(`${st} for ${t.toFixed(0)}s (Q${currentQuarter} ${gameTime}s, down ${currentDown}, los ${Math.round(lineOfScrimmageZ)}, dp ${dp ? dp.phase : '-'}, ko ${ko ? ko.phase : '-'}, instr "${(document.getElementById('instructions').innerText || '').slice(0, 50)}")`);
        try { goToMainMenu(); } catch (e) { err('recover', e); }
    }
    if (st !== S.lastSt) { S.reported = false; S.lastSt = st; }
}
function newGame(opts = {}) {
    S.game = { started: AP.vnow, calls: {}, snaps: 0, throws: 0, opts };
    try {
        if (!roster || !bench) { activeSlot = null; setMyTeam(pickOf(ALL_TEAMS).id); startFreshSave(); ensureFranchise(); }
        hideOffseason(); ['main-menu', 'save-select', 'team-select'].forEach(id => document.getElementById(id).classList.add('hidden'));
        p2.on = !!opts.p2;
        if (opts.defense != null) defenseMode = opts.defense;
        if (opts.pro) {   // a Be a Pro game (career kept in a scratch key, put back after)
            AP.savedPro = AP.savedPro === undefined ? localStorage.getItem('ff-pro') : AP.savedPro;
            if (!proCareer() || proCareer().pos !== opts.pro) localStorage.setItem('ff-pro', JSON.stringify({ name: 'AUTO', pos: opts.pro, num: 18, r: Object.fromEntries(SLOT_RATINGS[PRO_SLOT[opts.pro]].map(k => [k, 70])), level: 1, xp: 0, games: 0, status: 'BACKUP', team: MY_TEAM.id, history: [] }));
            startProGame(); return;
        }
        for (let tries = 0; tries < 4; tries++) {   // (a bye week just advances; the offseason opens its own screens)
            openMatchupScreen();
            if (GAME_STATE === 'MATCHUP' || !document.getElementById('matchup-screen').classList.contains('hidden')) { startGame(); return; }
            if (!document.getElementById('offseason-screen').classList.contains('hidden') || !document.getElementById('draft-screen').classList.contains('hidden')) { S.offseason = true; return; }
        }
    } catch (e) { err('newGame', e); }
}
// The offseason (awards → re-sign → draft → free agency → new season): click through like a player
function offseasonStep() {
    try {
        const draft = document.getElementById('draft-screen'), off = document.getElementById('offseason-screen');
        if (!draft.classList.contains('hidden')) { const b = [...draft.querySelectorAll('.draft-pick, button')].find(x => !x.disabled); if (b) b.click(); return; }
        if (!off.classList.contains('hidden')) {
            const sign = [...off.querySelectorAll('.draft-pick')].find(x => !x.disabled && Math.random() < 0.3); if (sign) sign.click();
            const bs = [...document.getElementById('off-buttons').querySelectorAll('button')]; const b = bs[bs.length - 1] && /START|CONTINUE|NEXT|DRAFT|FREE|RE-SIGN|SEASON|DONE|▶/i.test(bs[bs.length - 1].innerText) ? bs[bs.length - 1] : bs[0];
            if (b) b.click(); return;
        }
        S.offseason = false; S.needGame = true; AP.log.push('offseason done → season ' + (career ? career.seasons : '?'));
    } catch (e) { err('offseason', e); S.offseason = false; S.needGame = true; }
}
function finishGame() {
    const g = S.game; g.score = `${MY_TEAM.id} ${scoreOff}-${scoreDef} ${currentOpponent ? currentOpponent.id : ''}`; g.mins = ((AP.vnow - g.started) / 60000).toFixed(1);
    g.week = currentWeek; g.phase = seasonPhase;
    AP.games.push(g);
    if (S.game.opts.pro) { g.score += ' ' + document.getElementById('off-body').innerText.replace(/\n/g, ' ').slice(0, 80); try { goToMainMenu(); hideOffseason(); } catch (e) { err('pro exit', e); } S.needGame = true; return; }
    try { advanceWeek(); } catch (e) { err('advanceWeek', e); try { goToMainMenu(); } catch (e2) {} }
    S.needGame = true;
}
AP.run = async (realSeconds = 30, opts = {}) => {
    install();
    const end = performance.now() + realSeconds * 1000;
    if (!S.game || S.needGame || GAME_STATE === 'MENU') { S.needGame = false; newGame(opts); }
    try {
        while (performance.now() < end) {
            if (AP.halt) break;
            for (let i = 0; i < 60 && !AP.halt; i++) {
                step();
                if (S.offseason) { if (i % 10 === 0) offseasonStep(); continue; }
                act(); if (S.needGame) { S.needGame = false; newGame(opts); }
            }
            await new Promise(r => real.st(r, 0));
        }
    } finally { uninstall(); if (AP.savedPro !== undefined) { if (AP.savedPro) localStorage.setItem('ff-pro', AP.savedPro); else localStorage.removeItem('ff-pro'); } }
    return { vmin: (AP.vnow / 60000).toFixed(1), frames: AP.frames, state: GAME_STATE, q: `Q${currentQuarter} ${gameTime}`, score: `${scoreOff}-${scoreDef}`, games: AP.games.length, errors: AP.errors.length, stuck: AP.stuck.length };
};
AP.report = () => ({ errors: AP.errors.map(e => `${e.n}× ${e.m}`), stuck: AP.stuck, log: AP.log.slice(-10), games: AP.games.slice(-6).map(g => `wk${g.week} ${g.phase} ${g.score} (${g.mins} min, ${g.snaps} snaps)`), record: `${myRecord.w}-${myRecord.l}-${myRecord.t} week ${currentWeek} ${seasonPhase}` });
AP.install = install; AP.uninstall = uninstall; AP.step = step;
