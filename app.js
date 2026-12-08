(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const YEAR_NOW = new Date().getFullYear();
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = n => Math.round(n).toLocaleString('en-US');
  const pct = x => Math.round(x * 100);
  const fDate = ms => new Date(ms).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const fShort = ms => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const fTime = ms => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(':00', '');
  const fMins = m => { const h = Math.floor(m / 60) % 24, mm = m % 60, ap = h < 12 ? 'AM' : 'PM', hh = h % 12 || 12; return [`${hh}${mm ? ':' + String(mm).padStart(2, '0') : ''}`, ap]; };
  const fHour = h => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
  const kin = (text, d = 0) => text.split(' ').map((w, i) => `<span class="w"><span style="--i:${i};--d:${d}ms">${w}</span></span>`).join(' ');
  const cnt = (to, d = 0, dec = 0) => `<span class="cnt" data-to="${to}" data-d="${d}" data-dec="${dec}">0</span>`;
  const initials = n => n.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();

  // ---------- landing ----------
  const BLOCK_TITLES = ['Standup', 'Coffee chat', '1:1 with Sam', 'Gym', 'Design review', 'Lunch', 'Focus time', 'Team sync', 'Interview', 'Dentist', 'Office hours', 'Flight to SFO', 'Retro', 'Dinner', 'Yoga', 'All hands', 'Roadmap', 'Call mom', 'Run club', 'Board prep', 'Catch up', 'Lecture', 'Study group', 'Haircut', 'Launch party'];
  const BLOCK_COLORS = ['#ffd23f', '#ff5a36', '#8b8bff', '#3dff9a', '#ff9de2', '#c9f24d', '#f6f1e7', '#ffb37a'];
  function buildWeek() {
    const wk = $('.week'); let seed = 3; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let c = 0; c < 7; c++) {
      let html = '';
      for (let i = 0; i < 9; i++) {
        const h = 60 + Math.floor(r() * 150), hr = 7 + Math.floor(r() * 12);
        html += `<div class="blk" style="height:${h}px;background:${BLOCK_COLORS[Math.floor(r() * BLOCK_COLORS.length)]}">${BLOCK_TITLES[Math.floor(r() * BLOCK_TITLES.length)]}<small>${fHour(hr)}</small></div>`;
      }
      wk.insertAdjacentHTML('beforeend', `<div class="col"><div class="track" style="--sp:${38 + c * 7 % 23}s">${html}${html}</div></div>`);
    }
    document.querySelectorAll('.yr').forEach(e => e.textContent = YEAR_NOW);
  }

  // ---------- loading ----------
  let cals = [], chosenYear = null, fromDemo = false;
  const showErr = m => { const e = $('#err'); e.textContent = m; e.hidden = !m; };
  async function readFiles(list) {
    showErr('');
    const texts = [];
    try {
      for (const f of list) {
        const buf = await f.arrayBuffer(), head = new Uint8Array(buf, 0, 2);
        if (head[0] === 0x50 && head[1] === 0x4b) texts.push(...await GW.unzip(buf));
        else texts.push({ name: f.name, text: new TextDecoder().decode(buf) });
      }
    } catch (e) { return showErr('Could not read that file. Try the .zip from Google Calendar export.'); }
    const parsed = texts.filter(t => /BEGIN:VCALENDAR/i.test(t.text)).map(t => GW.parseICS(t.text, t.name)).filter(c => c.events.length);
    if (!parsed.length) return showErr('No calendar events found in that file.');
    cals = parsed.map(c => ({ ...c, on: !/holiday|birthday|contacts|week numbers|phases of the moon/i.test(c.name || '') }));
    fromDemo = false; showSetup();
  }
  function showSetup() {
    $('#landing').hidden = true; $('#story').hidden = true; $('#setup').hidden = false;
    $('#calCount').textContent = cals.length === 1 ? '1 calendar' : cals.length + ' calendars';
    $('#cals').innerHTML = cals.map((c, i) => `<label class="cal"><input type="checkbox" data-i="${i}" ${c.on ? 'checked' : ''}><span class="nm">${esc(c.name || 'Calendar ' + (i + 1))}</span><span class="ct">${num(c.events.length)}</span></label>`).join('');
    $('#cals').querySelectorAll('input').forEach(inp => inp.onchange = () => { cals[+inp.dataset.i].on = inp.checked; renderYears(); });
    renderYears();
  }
  let occCache = null;
  function renderYears() {
    const on = cals.filter(c => c.on);
    occCache = GW.expandCalendars(on, YEAR_NOW);
    const ys = GW.yearsAvailable(occCache).filter(y => y.year <= YEAR_NOW);
    if (!ys.some(y => y.year === chosenYear)) chosenYear = ys.length ? ys[0].year : null;
    $('#years').innerHTML = ys.length ? ys.slice(0, 8).map(y => `<button data-y="${y.year}" class="${y.year === chosenYear ? 'on' : ''}">${y.year}</button>`).join('') : '<span class="hint">No events yet. Turn a calendar on.</span>';
    $('#years').querySelectorAll('button').forEach(b => b.onclick = () => { chosenYear = +b.dataset.y; renderYears(); });
    $('#go').disabled = !ys.length; $('#go').style.opacity = ys.length ? 1 : .4;
  }
  function startWrapped(occ, calsUsed, year) {
    const S = GW.computeStats(occ, { year, self: GW.detectSelf(calsUsed), now: Date.now() });
    if (S.empty) { alert(`Only ${S.timedCount} timed events in ${year}. Pick another year or calendar.`); return; }
    S.calNames = calsUsed.map(c => c.name);
    Story.open(S);
  }

  // ---------- themes ----------
  const TH = {
    ink: { bg: '#0d0c0b', fg: '#f6f1e7', acc: '#ffd23f', acc2: '#ff5a36', shape: 'tiles' },
    blue: { bg: '#2a2aff', fg: '#e9ff5b', acc: '#e9ff5b', acc2: '#5c5cff', shape: 'rings' },
    lime: { bg: '#c9f24d', fg: '#10160a', acc: '#2a2aff', acc2: '#b3dd2c', shape: 'stripes' },
    cream: { bg: '#f2e9dc', fg: '#1b1b1b', acc: '#e63946', acc2: '#e6d6bf', shape: 'grid' },
    red: { bg: '#e3262f', fg: '#fff3e8', acc: '#ffd23f', acc2: '#f0474f', shape: 'blocks' },
    green: { bg: '#0f3d2e', fg: '#b9ffd9', acc: '#3dff9a', acc2: '#1d5a45', shape: 'dots' },
    violet: { bg: '#5b21d6', fg: '#ffffff', acc: '#ff9de2', acc2: '#7c4dff', shape: 'orbs' },
    orange: { bg: '#ff6b1a', fg: '#fff5e6', acc: '#2b0f00', acc2: '#ff8a45', shape: 'burst' },
    pink: { bg: '#ff4fa3', fg: '#1a0b14', acc: '#ffffff', acc2: '#ff7dbd', shape: 'orbs' },
  };
  const PERSONAS = {
    marathon: ['The Marathoner', '∞', 'You stack meetings like bricks. Back-to-back is your resting state.'],
    early: ['The Early Bird', '☼', 'Your day starts before most people find their keys.'],
    owl: ['The Night Owl', '☾', 'Your calendar does not clock out at five.'],
    connector: ['The Connector', '✺', 'Everyone has a meeting with you. Probably right now.'],
    ritual: ['The Ritualist', '↻', 'Same time, same place, every week. Your repeats run the show.'],
    deep: ['The Deep Worker', '◯', 'You guard your hours. Long blocks, few meetings, real work.'],
    weekend: ['The Weekend Warrior', '✦', 'Saturdays are just weekdays with better outfits.'],
    juggler: ['The Juggler', '⁂', 'Double-booked is a lifestyle, and somehow you make it work.'],
    steady: ['The Steady Hand', '◆', 'Balanced, predictable, unbothered. A calendar people envy.'],
  };

  // ---------- slides ----------
  function buildSlides(S) {
    const out = [], Y = S.year, so = S.partial ? ' so far' : '';
    const add = (theme, html, dur = 7000, cls = '') => out.push({ theme: TH[theme], html, dur, cls });

    add('ink', `<div class="k fade">Calendar Wrapped · ${Y}</div>
      <div class="big">${kin(`${Y}${so}.`, 150)}<br>${kin('Your calendar', 350)}<br>${kin('remembers', 500)} <span class="serif acc">${kin('everything.', 650)}</span></div>
      <p class="small mt2 fade" style="--d:1300ms">Let's see where the hours went.</p>`, 5000);

    const days = S.totalH / 24, tokyo = S.totalH / 14;
    add('blue', `<div class="k fade">Scheduled time</div><div class="mid">${kin('You booked')}</div>
      <div class="huge mt">${cnt(S.totalH, 200)}</div><div class="mid">${kin('hours', 900)}</div>
      <p class="small mt2 fade" style="--d:1500ms">That's ${days >= 2 ? num(days) + ' full days' : num(S.totalH / 8) + ' workdays'}. Or ${num(tokyo)} flights from New York to Tokyo.</p>`);

    const mShare = S.meetN / S.timedCount;
    add('lime', `<div class="k fade">Events</div><div class="huge">${cnt(S.timedCount, 100)}</div><div class="mid">${kin('things on your calendar', 600)}</div>
      <div class="split"><div style="--w:${Math.max(18, pct(mShare))}%;--d:900ms;background:var(--fg);color:var(--bg)">With people</div><div style="--w:${Math.max(18, 100 - pct(mShare))}%;--d:1100ms;background:var(--acc);color:#fff">Just you</div></div>
      <p class="small mt fade" style="--d:1500ms">${num(S.meetN)} with other people, ${num(S.soloN)} just you.${S.meetN ? ` ${pct(S.videoShare)}% of meetings had a video link.` : ''}</p>`);

    const maxM = Math.max(...S.month), quiet = (() => { const lim = S.partial ? new Date(S.endDate).getMonth() - 1 : 11; const m0 = S.startMonth || 0; let q = m0; for (let i = m0; i <= Math.max(m0, lim); i++) if (S.month[i] < S.month[q]) q = i; return q; })();
    add('cream', `<div class="k fade">Busiest month</div><div class="big">${kin(MONTHS[S.busiestMonth], 150)}</div>
      <div class="months">${S.month.map((h, i) => `<div class="${i === S.busiestMonth ? 'hot' : ''}"><i style="--h:${Math.max(2, h / maxM * 100)}%;--i:${i}"></i><span>${MONTHS[i][0]}</span></div>`).join('')}</div>
      <p class="small mt fade" style="--d:1400ms">${num(S.month[S.busiestMonth])} hours in ${MONTHS[S.busiestMonth]}. ${MONTHS[quiet]} was the calm one.</p>`, 7000, 'top');

    const bd = S.busiestDay, evs = bd.events.slice().sort((a, b) => a.start - b.start);
    const d0 = new Date(bd.date);
    const minH = Math.min(8, ...evs.map(e => new Date(e.start).getHours())), maxH = Math.max(19, ...evs.map(e => { const t = (e.end - d0) / 3600000; return Math.ceil(Math.min(24, t)); }));
    const span = maxH - minH, cols = [];
    const blocks = evs.map((e, i) => {
      const top = ((e.start - d0) / 3600000 - minH) / span * 100, h = Math.max(2.6, (e.end - e.start) / 3600000 / span * 100);
      let c = 0; while (cols[c] && cols[c] > e.start) c++; cols[c] = e.end;
      return { e, top, h, c, i };
    });
    const nc = Math.min(3, Math.max(1, ...blocks.map(b => b.c + 1)));
    const hrs = []; for (let h = minH; h <= maxH; h += 2) hrs.push(`<div class="hr" style="top:${(h - minH) / span * 100}%"><span>${fHour(h)}</span></div>`);
    add('red', `<div class="k fade">Your most packed day</div><div class="big">${kin(fDate(bd.date), 100)}</div>
      <p class="small fade" style="--d:500ms;margin-top:2cqw">${bd.n} events · ${num(bd.h)} hours</p>
      <div class="dayline">${hrs.join('')}${blocks.map(b => { const w = 82 / nc; return `<div class="ev ${b.i % 3 === 1 ? 'a' : ''}" style="top:${b.top}%;height:${b.h}%;left:${14 + Math.min(b.c, nc - 1) * w}%;width:${w}%;--d:${700 + b.i * 140}ms">${esc(b.e.title)}</div>`; }).join('')}</div>`, 8500, 'top');

    const hs = 7, he = 22, hmax = Math.max(...S.heat.flatMap(r => r.slice(hs, he + 1)));
    let cells = '<b></b>' + ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map(x => `<b>${x}</b>`).join('');
    for (let h = hs; h <= he; h++) {
      cells += `<b class="hl">${h % 3 === 0 ? fHour(h).replace(' ', '') : ''}</b>`;
      for (let d = 0; d < 7; d++) { const v = S.heat[d][h] / hmax; cells += `<i class="${d === S.peak.day && h === S.peak.hour ? 'pk' : ''}" style="--o:${(0.06 + v * 0.94).toFixed(2)};--d:${400 + (h - hs) * 40 + d * 25}ms"></i>`; }
    }
    const wkd = S.dowH.slice(1, 6), light = wkd.indexOf(Math.min(...wkd)) + 1;
    add('green', `<div class="k fade">Peak hour</div><div class="big">${kin(DAYS[S.peak.day], 100)}<br><span class="serif acc">${kin('at ' + fHour(S.peak.hour), 300)}</span></div>
      <div class="heat">${cells}</div>
      <p class="small mt fade" style="--d:1500ms">${DAYS[light]} were your lightest weekday.${S.weekendShare > 0.05 ? ` ${pct(S.weekendShare)}% of your time landed on weekends.` : ''}</p>`, 8000, 'top');

    if (S.people.length >= 3) add('violet', `<div class="k fade">Your top people</div><div class="big">${kin('The ones you saw most', 100)}</div>
      <ol class="rank">${S.people.map((p, i) => `<li style="--d:${600 + i * 180}ms"><span class="n">${i + 1}</span><span class="av">${esc(initials(p.name))}</span><span class="tx"><div>${esc(p.name)}</div><small>${num(p.h)} hours together · ${num(p.n)} events</small></span></li>`).join('')}</ol>
      <p class="small mt fade" style="--d:1800ms">You shared a calendar with ${num(S.uniquePeople)} people.${S.topOneOnOne ? ` Most 1:1s: ${esc(S.topOneOnOne.name.split(' ')[0])}, ${S.topOneOnOne.n} times.` : ''}</p>`, 9000, 'top');

    if (S.genres.length >= 3) add('orange', `<div class="k fade">Your top genres</div><div class="big">${kin('What filled the hours', 100)}</div>
      <ol class="rank">${S.genres.map((g, i) => `<li style="--d:${600 + i * 180}ms"><span class="n">${i + 1}</span><span class="tx"><div>${esc(g.name)}</div><small>${num(g.h)} hours · ${pct(g.share)}% of your time</small></span></li>`).join('')}</ol>`, 8000, 'top');

    if (S.onRepeat.length) {
      const r = S.onRepeat[0];
      add('pink', `<div class="k fade">On repeat</div><div class="big serif">${kin('“' + esc(r.title) + '”', 100)}</div>
        <div class="huge mt">${cnt(r.n, 600)}</div><div class="mid">${kin('times', 1100)}</div>
        <p class="small mt2 fade" style="--d:1500ms">${num(r.h)} hours of it.${S.onRepeat[1] ? ` Runner-up: “${esc(S.onRepeat[1].title)}”, ${S.onRepeat[1].n} times.` : ''}</p>`);
    }

    if (S.b2b > 0) {
      const ch = S.chain, n = ch ? Math.min(ch.n, 14) : 0;
      add('ink', `<div class="k fade">Back to back</div><div class="huge">${cnt(S.b2b, 100)}</div><div class="mid">${kin('times you went straight from one thing to the next', 600)}</div>
        ${ch ? `<div class="chain">${Array.from({ length: n }, (_, i) => `<i style="width:${8 + (i * 37 % 5) * 3}cqw;--d:${1300 + i * 90}ms"></i>`).join('')}</div>
        <p class="small mt fade" style="--d:1700ms">Record: <b>${ch.n} in a row</b> on ${fShort(ch.date)}, ${fTime(ch.from)} to ${fTime(ch.to)}.${S.overlaps ? ` You were double-booked ${num(S.overlaps)} times.` : ''}</p>` : ''}`, 8000);
    }

    const [eT, eA] = fMins(S.earliest.m), [lT, lA] = fMins(S.latest ? S.latest.m : 0), [mT, mA] = fMins(S.medianStart);
    add('blue', `<div class="k fade">Early bird or night owl</div><div class="big">${kin('Both, apparently.', 100)}</div>
      <div class="clock"><div class="fade" style="--d:600ms"><div class="k">Earliest start</div><div class="t">${eT}<small>${eA}</small></div><div class="e">${esc(S.earliest.title)}<br>${fShort(S.earliest.start)}</div></div>
      ${S.latest ? `<div class="fade" style="--d:900ms"><div class="k">Latest finish</div><div class="t">${lT}<small>${lA}</small></div><div class="e">${esc(S.latest.title)}<br>${fShort(S.latest.start)}</div></div>` : ''}</div>
      <p class="small mt2 fade" style="--d:1400ms">Your typical event started at ${mT} ${mA}.</p>`);

    const td = S.topDur[0];
    add('lime', `<div class="k fade">Calendar habits</div><div class="huge">${cnt(pct(S.roundShare), 100)}%</div>
      <div class="mid">${kin('of your events were exactly 30 or 60 minutes', 600)}</div>
      <p class="small mt2 fade" style="--d:1500ms">${pct(S.onHourShare)}% started right on the hour. Your most common length was ${td.m} minutes.${S.speedyShare < 0.1 ? ' Speedy 25 and 50 minute meetings? Almost never.' : ` ${pct(S.speedyShare)}% were speedy meetings.`}</p>`);

    if (S.declinedN >= 3) add('red', `<div class="k fade">You said no</div><div class="huge">${cnt(S.declinedN, 100)}</div><div class="mid">${kin('times', 600)}</div>
      <p class="small mt2 fade" style="--d:1200ms">That's ${num(S.declinedH)} hours you took back. Good for you.</p>`, 6000);

    if (S.freeStreak && S.freeStreak.n >= 3) add('green', `<div class="k fade">Room to breathe</div><div class="huge">${cnt(S.freeStreak.n, 100)}</div>
      <div class="mid">${kin('weekdays in a row without a single meeting', 600)}</div>
      <p class="small mt2 fade" style="--d:1500ms">${fShort(S.freeStreak.from)} to ${fShort(S.freeStreak.to)}.${S.offDays ? ` Plus ${S.offDays} days marked off.` : ''}</p>`);
    else add('green', `<div class="k fade">Room to breathe</div><div class="huge">${cnt(S.freeDays, 100)}</div>
      <div class="mid">${kin(`meeting-free weekday${S.freeDays === 1 ? '' : 's'} out of ${S.weekdays}`, 600)}</div>
      <p class="small mt2 fade" style="--d:1500ms">${S.freeDays < S.weekdays * 0.1 ? 'Almost never a day off from other people.' : 'Not bad.'}${S.offDays ? ` You marked ${S.offDays} days off.` : ''}</p>`);

    if (S.words.length >= 6) {
      const mx = S.words[0].n;
      add('cream', `<div class="k fade">Your year in words</div><div class="big">${kin('What you kept writing down', 100)}</div>
        <div class="cloud">${S.words.slice(0, 16).map((w, i) => `<span class="pop" style="font-size:${(4 + Math.sqrt(w.n / mx) * 9).toFixed(1)}cqw;--d:${600 + i * 80}ms;--r:${(i * 47 % 30) - 15}deg;--r2:${(i * 31 % 9) - 4}deg">${esc(w.w)}</span>`).join('')}</div>`, 7000, 'top');
    }

    const P = PERSONAS[S.persona];
    add('violet', `<div class="k fade" style="text-align:center">Your calendar type</div>
      <div class="glyph stamp acc" style="--d:300ms;font-size:44cqw;line-height:1;text-align:center;font-family:var(--serif)"><span class="float">${P[1]}\uFE0E</span></div>
      <div class="big" style="text-align:center">${kin(P[0], 800)}</div>
      <p class="small mt fade" style="--d:1500ms;text-align:center">${P[2]}</p>`, 7000, 'persona');

    add('ink', summaryHTML(S), 0, 'sum');
    return out;
  }

  function summaryHTML(S) {
    const P = PERSONAS[S.persona];
    return `<div class="card">
      <div class="hd"><b>${S.year}<br>Wrapped</b><span>${P[0]}</span></div>
      <div><h4>Top people</h4><ol>${(S.people.length ? S.people : [{ name: 'Just you' }]).map((p, i) => `<li>${i + 1} ${esc(p.name)}</li>`).join('')}</ol></div>
      <div><h4>Top genres</h4><ol>${(S.genres.length ? S.genres : [{ name: 'Other' }]).map((g, i) => `<li>${i + 1} ${esc(g.name)}</li>`).join('')}</ol></div>
      <div><h4>Hours booked</h4><div class="v">${num(S.totalH)}</div></div>
      <div><h4>Events</h4><div class="v">${num(S.timedCount)}</div></div>
      <div><h4>Busiest month</h4><div class="v">${MONTHS[S.busiestMonth]}</div></div>
      <div><h4>Peak hour</h4><div class="v">${DAYS[S.peak.day].slice(0, 3)} ${fHour(S.peak.hour)}</div></div>
      ${S.onRepeat[0] ? `<div class="wide"><h4>On repeat</h4><div class="v" style="font-size:5.4cqw">${esc(S.onRepeat[0].title)} · ${S.onRepeat[0].n}×</div></div>` : ''}
    </div>
    <div class="acts"><button class="p" data-act="save">Save image</button><button data-act="replay">Replay</button></div>`;
  }

  // ---------- background canvas ----------
  const BG = (() => {
    const cv = $('#bg'), ctx = cv.getContext('2d');
    let th = TH.ink, w = 0, h = 0, s = 1, born = 0, running = false;
    const rnd = (i) => { const x = Math.sin(i * 127.1) * 43758.5453; return x - Math.floor(x); };
    function size() { const r = cv.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); w = r.width; h = r.height; s = w / 400; cv.width = w * d; cv.height = h * d; ctx.setTransform(d, 0, 0, d, 0, 0); }
    const rr = (x, y, ww, hh, r) => { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, ww, hh, r) : ctx.rect(x, y, ww, hh); };
    const D = {
      tiles(t) {
        const cols = 6, cw = w / cols, rows = Math.ceil(h / cw) + 1;
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
          const i = r * cols + c, v = Math.sin(t * (0.5 + rnd(i) * 0.7) + rnd(i + 9) * 6.28);
          rr(c * cw + 4, r * cw + 4, cw - 8, cw - 8, 10 * s);
          if (v > 0.55) { ctx.globalAlpha = (v - 0.55) * 1.4; ctx.fillStyle = rnd(i + 3) > .5 ? th.acc : th.acc2; ctx.fill(); }
          ctx.globalAlpha = .07; ctx.strokeStyle = th.fg; ctx.lineWidth = 1; ctx.stroke();
        }
      },
      rings(t) {
        const cx = w * .85, cy = h * .1, max = Math.hypot(w, h) * 1.1;
        ctx.lineWidth = 26 * s; ctx.strokeStyle = th.acc2;
        for (let i = 0; i < 10; i++) { const r = ((t * 45 * s + i * max / 10) % max); ctx.globalAlpha = .9 * (1 - r / max); ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.stroke(); }
      },
      orbs(t) {
        for (let i = 0; i < 5; i++) {
          const x = w * (.5 + .45 * Math.sin(t * .23 * (1 + i * .3) + i * 2)), y = h * (.5 + .45 * Math.cos(t * .19 * (1 + i * .2) + i)), r = w * (.35 + .15 * Math.sin(t * .4 + i));
          const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, i % 2 ? th.acc2 : th.acc); g.addColorStop(1, 'transparent');
          ctx.globalAlpha = i % 2 ? .8 : .28; ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
        }
      },
      stripes(t) {
        ctx.save(); ctx.translate(w / 2, h / 2); ctx.rotate(-.5); const bw = 34 * s, off = (t * 22 * s) % (bw * 2);
        ctx.fillStyle = th.acc2; ctx.globalAlpha = .9;
        for (let x = -h * 1.2 - off; x < h * 1.2; x += bw * 2) ctx.fillRect(x, -h, bw, h * 2);
        ctx.restore();
      },
      burst(t) {
        const cx = w / 2, cy = h * 1.02, n = 16, R = h * 1.4;
        ctx.fillStyle = th.acc2; ctx.globalAlpha = .85;
        for (let i = 0; i < n; i++) { const a = t * .08 + i / n * Math.PI * 2; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, a, a + Math.PI / n); ctx.fill(); }
      },
      dots(t) {
        const g = 24 * s; ctx.fillStyle = th.acc2;
        for (let y = g / 2; y < h; y += g) for (let x = g / 2; x < w; x += g) {
          const d = Math.hypot(x - w * .2, y - h * .85), r = g * .42 * (.5 + .5 * Math.sin(d * .02 / s - t * 1.6));
          ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(x, y, Math.max(0, r), 0, 7); ctx.fill();
        }
      },
      grid(t) {
        const cw = w / 7; ctx.strokeStyle = th.fg; ctx.globalAlpha = .08; ctx.lineWidth = 1;
        for (let i = 1; i < 7; i++) { ctx.beginPath(); ctx.moveTo(i * cw, 0); ctx.lineTo(i * cw, h); ctx.stroke(); }
        for (let y = 0; y < h; y += cw * .6) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
        for (let i = 0; i < 9; i++) {
          const c = Math.floor(rnd(i) * 7), y = ((rnd(i + 5) * h + t * (12 + rnd(i + 2) * 22) * s) % (h + 200)) - 100, hh = 40 * s + rnd(i + 7) * 90 * s;
          rr(c * cw + 3, y, cw - 6, hh, 8 * s); ctx.globalAlpha = 1; ctx.fillStyle = i % 3 ? th.acc2 : th.acc; ctx.globalAlpha = i % 3 ? 1 : .22; ctx.fill();
        }
      },
      blocks(t) {
        for (let i = 0; i < 16; i++) {
          const bw = (50 + rnd(i) * 110) * s, bh = (30 + rnd(i + 1) * 60) * s, x = rnd(i + 2) * (w + bw) - bw;
          const sp = (14 + rnd(i + 3) * 30) * s, y = h + 100 - ((t * sp + rnd(i + 4) * (h + 200)) % (h + 200));
          rr(x, y, bw, bh, 10 * s); ctx.fillStyle = i % 4 ? th.acc2 : th.acc; ctx.globalAlpha = i % 4 ? 1 : .35; ctx.fill();
        }
      },
    };
    function frame(now) {
      if (!running) return;
      const t = now / 1000;
      ctx.globalAlpha = 1; ctx.fillStyle = th.bg; ctx.fillRect(0, 0, w, h);
      (D[th.shape] || D.tiles)(t, (now - born) / 1000);
      ctx.globalAlpha = 1;
      requestAnimationFrame(frame);
    }
    addEventListener('resize', () => running && size());
    return { set(t) { th = t; born = performance.now(); }, start() { if (running) return; running = true; size(); requestAnimationFrame(frame); }, stop() { running = false; } };
  })();

  // ---------- music ----------
  const Music = (() => {
    let ac, master, timer, step = 0, nextT = 0, on = false, noiseBuf;
    const BPM = 112, sixteenth = 60 / BPM / 4;
    const CH = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
    const hz = m => 440 * Math.pow(2, (m - 69) / 12);
    function init() {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      const comp = ac.createDynamicsCompressor(); master = ac.createGain(); master.gain.value = 0;
      master.connect(comp); comp.connect(ac.destination);
      noiseBuf = ac.createBuffer(1, ac.sampleRate * .5, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    function env(node, t, a, peak, dec) { node.gain.setValueAtTime(0.0001, t); node.gain.exponentialRampToValueAtTime(peak, t + a); node.gain.exponentialRampToValueAtTime(0.0001, t + dec); }
    function kick(t) { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + .12); env(g, t, .003, .9, .32); o.connect(g).connect(master); o.start(t); o.stop(t + .35); }
    function hat(t, v) { const n = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); n.buffer = noiseBuf; f.type = 'highpass'; f.frequency.value = 7500; env(g, t, .002, v, .05); n.connect(f).connect(g).connect(master); n.start(t); n.stop(t + .06); }
    function note(t, m, type, v, dec, cut) { const o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain(); o.type = type; o.frequency.value = hz(m); f.type = 'lowpass'; f.frequency.value = cut; env(g, t, .006, v, dec); o.connect(f).connect(g).connect(master); o.start(t); o.stop(t + dec + .05); }
    function tick() {
      while (nextT < ac.currentTime + .12) {
        const s = step % 16, bar = Math.floor(step / 16) % 4, ch = CH[bar];
        if (s % 4 === 0) kick(nextT);
        if (s % 4 === 2) hat(nextT, .12); else if (s % 2 === 1) hat(nextT, .04);
        if (s === 0 || s === 7 || s === 10) note(nextT, ch[0] - 24, 'sawtooth', .22, .28, 420);
        const arp = [0, 1, 2, 1, 2, 0, 2, 1][s % 8]; note(nextT, ch[arp] + 12 + (s >= 8 && s % 4 === 0 ? 12 : 0), 'triangle', .07, .2, 3000);
        if (s === 0) ch.forEach(m => note(nextT, m, 'sine', .05, 1.6, 1200));
        nextT += sixteenth; step++;
      }
    }
    return {
      get on() { return on; },
      start() { if (!ac) init(); ac.resume(); if (on) return; on = true; nextT = ac.currentTime + .05; master.gain.cancelScheduledValues(ac.currentTime); master.gain.setTargetAtTime(.5, ac.currentTime, .3); timer = setInterval(tick, 25); },
      stop() { if (!on) return; on = false; clearInterval(timer); master.gain.setTargetAtTime(0, ac.currentTime, .08); },
      whoosh() { if (!on) return; const t = ac.currentTime, n = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); n.buffer = noiseBuf; f.type = 'bandpass'; f.Q.value = 1.2; f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(5000, t + .35); env(g, t, .15, .25, .45); n.connect(f).connect(g).connect(master); n.start(t); n.stop(t + .5); },
    };
  })();

  // ---------- story engine ----------
  const Story = (() => {
    let slides = [], idx = 0, elapsed = 0, paused = false, busy = false, last = 0, S = null, holdT = null, held = false, raf = 0;
    const frame = $('#frame'), stage = $('#stage'), wipe = $('#wipe'), bars = $('#bars');
    function applyTheme(t) {
      frame.style.setProperty('--bg', t.bg); frame.style.setProperty('--fg', t.fg); frame.style.setProperty('--acc', t.acc);
      $('#story').style.setProperty('--sbg', `color-mix(in srgb, ${t.bg} 45%, #000)`); BG.set(t);
    }
    function render(i) {
      const sl = slides[i]; applyTheme(sl.theme);
      stage.innerHTML = `<div class="slide ${sl.cls}">${sl.html}</div>`;
      stage.querySelectorAll('.cnt').forEach(el => {
        const to = +el.dataset.to, d = +el.dataset.d, dec = +el.dataset.dec, t0 = performance.now() + d, dur = 1500;
        const step = now => { const p = Math.min(1, Math.max(0, (now - t0) / dur)), e = 1 - Math.pow(2, -10 * p); el.textContent = dec ? (to * e).toFixed(dec) : num(to * (p >= 1 ? 1 : e)); if (p < 1 && el.isConnected) requestAnimationFrame(step); };
        requestAnimationFrame(step);
      });
      stage.querySelectorAll('[data-act]').forEach(b => b.onclick = e => { e.stopPropagation(); b.dataset.act === 'save' ? saveImage(S) : go(0, -1); });
      [...bars.children].forEach((b, j) => b.firstChild.style.width = j < i ? '100%' : '0%');
      $('#hintTap').classList.toggle('on', i === 0);
      elapsed = 0;
    }
    async function go(i, dir) {
      if (busy || i < 0 || i >= slides.length || i === idx && dir) return;
      busy = true; Music.whoosh();
      const nt = slides[i].theme, ox = dir >= 0 ? '88%' : '12%';
      wipe.style.background = nt.bg;
      await wipe.animate([{ clipPath: `circle(0% at ${ox} 75%)` }, { clipPath: `circle(150% at ${ox} 75%)` }], { duration: 480, easing: 'cubic-bezier(.7,0,.3,1)', fill: 'forwards' }).finished;
      idx = i; render(i);
      await wipe.animate([{ opacity: 1, clipPath: 'circle(150% at 50% 50%)' }, { opacity: 0, clipPath: 'circle(150% at 50% 50%)' }], { duration: 260, fill: 'forwards' }).finished;
      wipe.getAnimations().forEach(a => a.cancel()); wipe.style.clipPath = 'circle(0% at 50% 50%)';
      busy = false;
    }
    const next = () => go(idx + 1, 1), prev = () => go(idx - 1, -1);
    function loop(now) {
      const dt = Math.min(100, now - last); last = now;
      const sl = slides[idx];
      if (sl && !paused && !busy && sl.dur) {
        elapsed += dt; const b = bars.children[idx]; if (b) b.firstChild.style.width = Math.min(100, elapsed / sl.dur * 100) + '%';
        if (elapsed >= sl.dur && idx < slides.length - 1) next();
      } else if (sl && !sl.dur) { const b = bars.children[idx]; if (b) b.firstChild.style.width = '100%'; }
      raf = requestAnimationFrame(loop);
    }
    frame.addEventListener('pointerdown', e => {
      if (e.target.closest('button')) return;
      held = false; holdT = setTimeout(() => { held = true; paused = true; }, 220);
    });
    frame.addEventListener('pointerup', e => {
      if (e.target.closest('button')) return;
      clearTimeout(holdT); paused = false;
      if (held) return;
      const r = frame.getBoundingClientRect(); (e.clientX - r.left < r.width * .3) ? prev() : next();
    });
    frame.addEventListener('pointerleave', () => { clearTimeout(holdT); paused = false; });
    addEventListener('keydown', e => {
      if ($('#story').hidden) return;
      if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); next(); }
      else if (e.key === 'ArrowLeft') prev(); else if (e.key === 'Escape') close();
    });
    $('#close').onclick = () => close();
    $('#sound').onclick = () => { Music.on ? Music.stop() : Music.start(); $('#sound').classList.toggle('off', !Music.on); };
    document.addEventListener('visibilitychange', () => { paused = document.hidden; });
    function close() { cancelAnimationFrame(raf); BG.stop(); Music.stop(); fromDemo ? showLanding() : showSetup(); }
    return {
      open(stats) {
        S = stats; slides = buildSlides(S); idx = 0;
        bars.innerHTML = slides.map(() => '<i><b></b></i>').join('');
        $('#landing').hidden = true; $('#setup').hidden = true; $('#story').hidden = false;
        BG.start(); render(0); last = performance.now(); cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
        if (!/[?&]mute/.test(location.search)) { Music.start(); }
        $('#sound').classList.toggle('off', !Music.on);
      },
      jump(i) { idx = i; render(i); },
    };
  })();
  function showLanding() { $('#story').hidden = true; $('#setup').hidden = true; $('#landing').hidden = false; }

  // ---------- share image ----------
  async function saveImage(S) {
    await document.fonts.ready;
    const W = 1080, H = 1920, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
    const t = TH.ink, P = PERSONAS[S.persona];
    x.fillStyle = t.bg; x.fillRect(0, 0, W, H);
    for (let i = 0; i < 24; i++) { const col = i % 6, row = Math.floor(i / 6), cw = W / 6; if ((i * 7) % 5 < 2) { x.fillStyle = (i % 3 ? t.acc2 : t.acc); x.globalAlpha = .9; x.beginPath(); x.roundRect(col * cw + 8, H - 420 + row * cw * .55, cw - 16, cw * .55 - 16, 18); x.fill(); } }
    x.globalAlpha = 1;
    const sans = w => `${w} {s}px 'Bricolage Grotesque', sans-serif`, serif = s => `italic ${s}px 'Instrument Serif', serif`;
    const font = (w, s) => sans(w).replace('{s}', s);
    x.fillStyle = t.fg; x.font = font(600, 34); x.letterSpacing = '6px'; x.fillText('CALENDAR WRAPPED', 80, 140); x.letterSpacing = '0px';
    x.font = font(800, 190); x.fillText(String(S.year), 72, 330);
    x.fillStyle = t.acc; x.font = serif(110); x.fillText(P[0], 80, 460);
    const col = (title, items, X, Y) => { x.fillStyle = t.fg; x.globalAlpha = .6; x.font = font(600, 30); x.fillText(title.toUpperCase(), X, Y); x.globalAlpha = 1; x.font = font(600, 46); items.slice(0, 5).forEach((s, i) => { let str = `${i + 1}  ${s}`; while (x.measureText(str).width > 440 && str.length > 4) str = str.slice(0, -2) + '…'; x.fillText(str, X, Y + 74 + i * 66); }); };
    col('Top people', S.people.map(p => p.name), 80, 600); col('Top genres', S.genres.map(g => g.name), 560, 600);
    const stat = (k, v, X, Y) => { x.fillStyle = t.fg; x.globalAlpha = .6; x.font = font(600, 30); x.fillText(k.toUpperCase(), X, Y); x.globalAlpha = 1; x.font = font(800, 84); x.fillText(v, X, Y + 92); };
    stat('Hours booked', num(S.totalH), 80, 1020); stat('Events', num(S.timedCount), 560, 1020);
    stat('Busiest month', MONTHS[S.busiestMonth].slice(0, 3), 80, 1210); stat('Peak hour', `${DAYS[S.peak.day].slice(0, 3)} ${fHour(S.peak.hour)}`, 560, 1210);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    const file = new File([blob], `calendar-wrapped-${S.year}.png`, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] }) && matchMedia('(pointer:coarse)').matches) { try { await navigator.share({ files: [file], title: 'My Calendar Wrapped' }); return; } catch (e) { } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  // ---------- wiring ----------
  buildWeek();
  $('#pick').onclick = () => $('#file').click();
  $('#file').onchange = e => e.target.files.length && readFiles([...e.target.files]);
  $('#demo').onclick = () => {
    const cal = GW.parseICS(GW.demoICS(YEAR_NOW), 'you@demo.dev.ics');
    fromDemo = true; startWrapped(GW.expandCalendars([cal], YEAR_NOW), [cal], YEAR_NOW);
  };
  $('#go').onclick = () => { const on = cals.filter(c => c.on); startWrapped(occCache, on, chosenYear); };
  $('#back').onclick = showLanding;
  let dragN = 0;
  addEventListener('dragenter', e => { e.preventDefault(); if (++dragN === 1) document.body.classList.add('dragging'); });
  addEventListener('dragleave', () => { if (--dragN <= 0) { dragN = 0; document.body.classList.remove('dragging'); } });
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => { e.preventDefault(); dragN = 0; document.body.classList.remove('dragging'); if (e.dataTransfer.files.length) readFiles([...e.dataTransfer.files]); });
  if (/[?&]demo/.test(location.search)) $('#demo').click();
  if (window.__EMBED) { const bin = Uint8Array.from(atob(window.__EMBED), c => c.charCodeAt(0)); readFiles([new File([bin], 'calendar.zip')]).then(() => { if (!$('#setup').hidden && !$('#go').disabled) $('#go').click(); }); }
  const src = new URLSearchParams(location.search).get('src');
  if (src) fetch(src).then(r => r.blob()).then(b => readFiles([new File([b], src.split('/').pop())])).catch(() => showErr('Could not load ' + src));
  window.__wrapped = { Story };
})();
