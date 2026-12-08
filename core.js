/* Calendar Wrapped core: ICS parsing, recurrence expansion, stats. No DOM. */
(function (G) {
  'use strict';
  const DOW = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
  const DAY = 86400000;

  // ---------- ICS parsing ----------
  const unfold = t => t.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, '');
  function splitParams(s) {
    const out = []; let cur = '', q = false;
    for (const c of s) { if (c === '"') { q = !q; cur += c; } else if (c === ';' && !q) { out.push(cur); cur = ''; } else cur += c; }
    out.push(cur); return out;
  }
  function parseLine(line) {
    let q = false, colon = -1;
    for (let i = 0; i < line.length; i++) { const c = line[i]; if (c === '"') q = !q; else if (!q && c === ':') { colon = i; break; } }
    if (colon < 0) return null;
    const parts = splitParams(line.slice(0, colon));
    const params = {};
    for (const p of parts.slice(1)) { const e = p.indexOf('='); if (e > 0) params[p.slice(0, e).toUpperCase()] = p.slice(e + 1).replace(/^"|"$/g, ''); }
    return { name: parts[0].toUpperCase(), params, value: line.slice(colon + 1) };
  }
  const unescapeText = v => v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
  const mailto = v => v.replace(/^mailto:/i, '').trim().toLowerCase();

  function parseDate(value, params) {
    const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec((value || '').trim());
    if (!m) return null;
    const [, y, mo, d, h, mi, s, z] = m;
    if (h === undefined) return { naive: Date.UTC(+y, +mo - 1, +d), kind: 'float', allDay: true };
    const naive = Date.UTC(+y, +mo - 1, +d, +h, +mi, +(s || 0));
    if (z) return { naive, kind: 'utc', allDay: false };
    let tz = params && params.TZID;
    if (tz) tz = tz.replace(/^\/[^/]+\/[^/]+\//, '');
    return tz ? { naive, kind: 'tz', tz, allDay: false } : { naive, kind: 'float', allDay: false };
  }
  function parseDuration(v) {
    const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec((v || '').trim());
    if (!m) return null;
    const ms = (((+(m[2] || 0) * 7 + +(m[3] || 0)) * 24 + +(m[4] || 0)) * 60 + +(m[5] || 0)) * 60000 + +(m[6] || 0) * 1000;
    return m[1] === '-' ? -ms : ms;
  }
  function parseRRule(v) {
    const r = {};
    for (const part of v.split(';')) {
      const i = part.indexOf('='); if (i < 0) continue;
      const K = part.slice(0, i).toUpperCase(), val = part.slice(i + 1).trim();
      if (K === 'FREQ') r.freq = val.toUpperCase();
      else if (K === 'INTERVAL') r.interval = Math.max(1, parseInt(val, 10) || 1);
      else if (K === 'COUNT') r.count = parseInt(val, 10);
      else if (K === 'UNTIL') r.until = parseDate(val, {});
      else if (K === 'BYDAY') r.byday = val.split(',').map(s => {
        const m = /^([+-]?\d+)?(MO|TU|WE|TH|FR|SA|SU)$/i.exec(s.trim());
        return m ? { n: m[1] ? parseInt(m[1], 10) : 0, day: DOW[m[2].toUpperCase()] } : null;
      }).filter(Boolean);
      else if (K === 'BYMONTHDAY') r.bymonthday = val.split(',').map(Number).filter(n => n);
      else if (K === 'BYMONTH') r.bymonth = val.split(',').map(Number).filter(n => n >= 1 && n <= 12);
      else if (K === 'BYSETPOS') r.bysetpos = val.split(',').map(Number).filter(n => n);
      else if (K === 'WKST') r.wkst = DOW[val.toUpperCase()];
    }
    if (r.byday && !r.byday.length) delete r.byday;
    return r.freq ? r : null;
  }

  function parseICS(text, fileName) {
    const lines = unfold(text).split('\n');
    const cal = { name: null, file: fileName || null, events: [] };
    let ev = null, depth = 0;
    for (const raw of lines) {
      if (!raw) continue;
      const L = parseLine(raw); if (!L) continue;
      if (L.name === 'BEGIN') {
        const v = L.value.trim().toUpperCase();
        if (v === 'VEVENT') { ev = { attendees: [], exdates: [] }; depth = 0; } else if (ev) depth++;
        continue;
      }
      if (L.name === 'END') {
        const v = L.value.trim().toUpperCase();
        if (v === 'VEVENT' && ev) { cal.events.push(ev); ev = null; } else if (ev) depth--;
        continue;
      }
      if (!ev) { if (L.name === 'X-WR-CALNAME') cal.name = unescapeText(L.value).trim(); continue; }
      if (depth > 0) continue;
      switch (L.name) {
        case 'DTSTART': ev.start = parseDate(L.value, L.params); break;
        case 'DTEND': ev.end = parseDate(L.value, L.params); break;
        case 'DURATION': ev.duration = parseDuration(L.value); break;
        case 'SUMMARY': ev.title = unescapeText(L.value).trim(); break;
        case 'RRULE': ev.rrule = parseRRule(L.value); break;
        case 'EXDATE': for (const v of L.value.split(',')) { const d = parseDate(v, L.params); if (d) ev.exdates.push(d); } break;
        case 'RECURRENCE-ID': ev.recurrenceId = parseDate(L.value, L.params); break;
        case 'UID': ev.uid = L.value.trim(); break;
        case 'STATUS': ev.status = L.value.trim().toUpperCase(); break;
        case 'TRANSP': ev.transp = L.value.trim().toUpperCase(); break;
        case 'LOCATION': ev.location = unescapeText(L.value).trim(); if (/meet\.google|zoom\.us|teams\.microsoft|webex/i.test(ev.location)) ev.video = true; break;
        case 'DESCRIPTION': if (/meet\.google\.com|zoom\.us\/j|teams\.microsoft|webex\.com/i.test(L.value)) ev.video = true; break;
        case 'X-GOOGLE-CONFERENCE': ev.video = true; break;
        case 'ATTENDEE': ev.attendees.push({
          email: mailto(L.value), name: L.params.CN ? unescapeText(L.params.CN) : null,
          partstat: (L.params.PARTSTAT || '').toUpperCase(), cutype: (L.params.CUTYPE || '').toUpperCase()
        }); break;
        case 'ORGANIZER': ev.organizer = { email: mailto(L.value), name: L.params.CN ? unescapeText(L.params.CN) : null }; break;
      }
    }
    if (!cal.name && fileName) cal.name = fileName.replace(/^.*\//, '').replace(/\.ics$/i, '');
    return cal;
  }

  // ---------- time zones ----------
  const dtf = {};
  function tzOffsetMs(utcMs, tz) {
    if (!(tz in dtf)) {
      try { dtf[tz] = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }); }
      catch (e) { dtf[tz] = null; }
    }
    const f = dtf[tz]; if (!f) return null;
    const p = {}; for (const x of f.formatToParts(new Date(utcMs))) p[x.type] = x.value;
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - utcMs;
  }
  function naiveToInstant(naive, kind, tz) {
    if (kind === 'utc') return naive;
    if (kind === 'tz') {
      const o1 = tzOffsetMs(naive, tz);
      if (o1 !== null) { let t = naive - o1; const o2 = tzOffsetMs(t, tz); if (o2 !== o1) t = naive - o2; return t; }
    }
    const d = new Date(naive);
    return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()).getTime();
  }
  function instantToNaive(ms, frame) {
    if (frame.kind === 'utc') return ms;
    if (frame.kind === 'tz') { const o = tzOffsetMs(ms, frame.tz); if (o !== null) return ms + o; }
    const d = new Date(ms);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds());
  }
  const toInstant = dt => naiveToInstant(dt.naive, dt.kind, dt.tz);

  // ---------- recurrence ----------
  const daysIn = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  function monthDays(y, m, rule, D) {
    const dim = daysIn(y, m);
    let days = [];
    if (rule.bymonthday) days = rule.bymonthday.map(d => d < 0 ? dim + d + 1 : d).filter(d => d >= 1 && d <= dim);
    if (rule.byday) {
      const bd = [];
      for (const w of rule.byday) {
        const all = [];
        for (let d = 1; d <= dim; d++) if (new Date(Date.UTC(y, m, d)).getUTCDay() === w.day) all.push(d);
        if (w.n) { const v = all[w.n > 0 ? w.n - 1 : all.length + w.n]; if (v) bd.push(v); } else bd.push(...all);
      }
      days = rule.bymonthday ? days.filter(d => bd.includes(d)) : bd;
    }
    if (!rule.bymonthday && !rule.byday) days = D <= dim ? [D] : [];
    days = [...new Set(days)].sort((a, b) => a - b);
    if (rule.bysetpos) days = rule.bysetpos.map(p => days[p > 0 ? p - 1 : days.length + p]).filter(Boolean).sort((a, b) => a - b);
    return days;
  }
  function expandNaive(rule, startNaive, untilNaive, limitNaive, maxCount) {
    const out = [], s = new Date(startNaive);
    const Y = s.getUTCFullYear(), M = s.getUTCMonth(), D = s.getUTCDate(), H = s.getUTCHours(), Mi = s.getUTCMinutes(), S = s.getUTCSeconds();
    const iv = rule.interval || 1, end = untilNaive == null ? limitNaive : Math.min(untilNaive, limitNaive);
    let n = 0, done = false;
    const at = (y, m, d) => Date.UTC(y, m, d, H, Mi, S);
    const okMonth = t => !rule.bymonth || rule.bymonth.includes(new Date(t).getUTCMonth() + 1);
    const push = t => {
      if (t < startNaive) return;
      if (t > end) { done = true; return; }
      n++; if (rule.count && n > rule.count) { done = true; return; }
      out.push(t); if (out.length >= maxCount) done = true;
    };
    if (rule.freq === 'DAILY') {
      for (let k = 0; k < 200000 && !done; k++) {
        const t = at(Y, M, D + k * iv); if (t > end) break;
        const dt = new Date(t);
        if (!okMonth(t)) continue;
        if (rule.byday && !rule.byday.some(b => b.day === dt.getUTCDay())) continue;
        if (rule.bymonthday) { const dim = daysIn(dt.getUTCFullYear(), dt.getUTCMonth()); if (!rule.bymonthday.some(x => (x < 0 ? dim + x + 1 : x) === dt.getUTCDate())) continue; }
        push(t);
      }
    } else if (rule.freq === 'WEEKLY') {
      const wk = rule.wkst == null ? 1 : rule.wkst, sd = s.getUTCDay(), back = (sd - wk + 7) % 7;
      const offs = [...new Set((rule.byday ? rule.byday.map(b => b.day) : [sd]).map(d => (d - wk + 7) % 7))].sort((a, b) => a - b);
      for (let k = 0; k < 100000 && !done; k++) {
        const base = D - back + k * 7 * iv; if (at(Y, M, base) > end) break;
        for (const o of offs) { const t = at(Y, M, base + o); if (okMonth(t)) push(t); if (done) break; }
      }
    } else if (rule.freq === 'MONTHLY') {
      for (let k = 0; k < 20000 && !done; k++) {
        const fd = new Date(Date.UTC(Y, M + k * iv, 1)); if (fd.getTime() > end) break;
        const y = fd.getUTCFullYear(), m = fd.getUTCMonth();
        if (rule.bymonth && !rule.bymonth.includes(m + 1)) continue;
        for (const d of monthDays(y, m, rule, D)) { push(at(y, m, d)); if (done) break; }
      }
    } else if (rule.freq === 'YEARLY') {
      for (let k = 0; k < 1000 && !done; k++) {
        const y = Y + k * iv; if (Date.UTC(y, 0, 1) > end) break;
        for (const mm of (rule.bymonth || [M + 1]).slice().sort((a, b) => a - b)) {
          for (const d of monthDays(y, mm - 1, rule, D)) { push(at(y, mm - 1, d)); if (done) break; }
          if (done) break;
        }
      }
    } else out.push(startNaive);
    return out;
  }

  // ---------- occurrences ----------
  function expandCalendars(cals, limitYear) {
    const limitNaive = Date.UTC(limitYear + 1, 0, 8);
    const overrides = new Set(), seen = new Set(), occ = [];
    for (const cal of cals) for (const ev of cal.events)
      if (ev.recurrenceId && ev.uid) overrides.add(ev.uid + '|' + toInstant(ev.recurrenceId));
    for (const cal of cals) for (const ev of cal.events) {
      if (!ev.start || ev.status === 'CANCELLED') continue;
      const startInst = toInstant(ev.start);
      let dur = ev.end ? toInstant(ev.end) - startInst : ev.duration != null ? ev.duration : (ev.start.allDay ? DAY : 0);
      if (!(dur >= 0)) dur = 0;
      const add = (inst, recurring) => {
        const key = (ev.uid || ev.title) + '|' + inst;
        if (seen.has(key)) return; seen.add(key);
        occ.push({
          title: ev.title || '(No title)', start: inst, end: inst + dur, allDay: !!ev.start.allDay,
          attendees: ev.attendees, organizer: ev.organizer, uid: ev.uid, recurring, cal: cal.name,
          video: !!ev.video, location: ev.location || '', transp: ev.transp
        });
      };
      if (ev.rrule && !ev.recurrenceId) {
        const u = ev.rrule.until;
        const untilNaive = !u ? null : u.allDay ? u.naive + DAY - 1 : (u.kind === ev.start.kind && u.tz === ev.start.tz) ? u.naive : instantToNaive(toInstant(u), ev.start);
        const ex = new Set(ev.exdates.map(toInstant));
        for (const t of expandNaive(ev.rrule, ev.start.naive, untilNaive, limitNaive, 20000)) {
          const inst = naiveToInstant(t, ev.start.kind, ev.start.tz);
          if (ex.has(inst) || (ev.uid && overrides.has(ev.uid + '|' + inst))) continue;
          add(inst, true);
        }
      } else add(startInst, !!ev.recurrenceId);
    }
    occ.sort((a, b) => a.start - b.start);
    return occ;
  }

  // ---------- people ----------
  const isEmail = s => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s || '');
  const isResource = a => a.cutype === 'RESOURCE' || a.cutype === 'ROOM' || /resource\.calendar\.google\.com|group\.calendar\.google\.com|calendar\.google\.com$/.test(a.email || '');
  function prettyName(a) {
    if (a.name && !a.name.includes('@')) return a.name;
    const local = (a.email || a.name || '').split('@')[0];
    if (/^[a-z]{2,4}\d{1,5}$/i.test(local)) return local.toLowerCase();
    return local.split(/[._\-+]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ') || a.email;
  }
  function detectSelf(cals) {
    const self = new Set();
    for (const c of cals) { if (isEmail(c.name)) self.add(c.name.toLowerCase()); if (c.file && isEmail(c.file.replace(/^.*\//, '').replace(/\.ics$/i, ''))) self.add(c.file.replace(/^.*\//, '').replace(/\.ics$/i, '').toLowerCase()); }
    const counts = {}; let withAtt = 0;
    for (const c of cals) for (const ev of c.events) {
      if (!ev.attendees.length) continue; withAtt++;
      for (const a of ev.attendees) if (a.email) counts[a.email] = (counts[a.email] || 0) + 1;
    }
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    if (top && top[1] >= withAtt * 0.5) self.add(top[0]);
    return self;
  }

  // ---------- stats ----------
  const GENRES = [
    ['1:1s', /\b1\s*[:\-x]\s*1\b|1on1|one[- ]on[- ]one|<>|\s\/\s|\s\/\/\s|\bx\b/i],
    ['Standups', /stand[- ]?up|daily|scrum/i],
    ['Interviews', /interview|phone screen|onsite|\bscreen\b/i],
    ['Classes', /lecture|\bclass\b|seminar|recitation|\blab\b|discussion|section|office hours|\bexam|prelim|midterm|final\b|\b[A-Z]{2,5}\s?\d{3,4}\b/],
    ['Workouts', /gym|workout|\brun\b|running|yoga|pilates|\blift|climb|swim|tennis|soccer|practice|spin|crossfit|hike/i],
    ['Food', /lunch|dinner|breakfast|coffee|brunch|drinks|happy hour/i],
    ['Focus', /focus|deep work|heads[- ]?down|\bblock\b|work time|study|writing|no meetings/i],
    ['Travel', /flight|train|travel|drive|\bto (sfo|jfk|lax|nyc|ewr|bos|ord)|airport|✈/i],
    ['Health', /doctor|dentist|therapy|appt|appointment|physio|haircut/i],
    ['Social', /party|birthday|bday|hang|movie|concert|game night|wedding|dinner party|date night/i],
    ['Planning', /planning|roadmap|strategy|offsite|retro|review|kickoff|kick-off|brainstorm/i],
    ['Syncs', /sync|check[- ]?in|catch[- ]?up|weekly|meeting|call|chat/i],
  ];
  const genreOf = t => { for (const [g, re] of GENRES) if (re.test(t)) return g; return 'Other'; };
  const STOP = new Set('a an the and or of for to in on at with w w/ x my our your is are be by from re fwd via call meeting meet zoom invitation updated invite event new no title vs into about up out it its you me'.split(' '));
  const dayKey = d => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
  const keyToDate = k => new Date(Math.floor(k / 10000), Math.floor(k / 100) % 100 - 1, k % 100);
  const minsOfDay = d => d.getHours() * 60 + d.getMinutes();
  const topN = (obj, n, by) => Object.entries(obj).sort((a, b) => by(b[1]) - by(a[1])).slice(0, n);

  function yearsAvailable(occ) {
    const c = {};
    for (const o of occ) if (!o.allDay) { const y = new Date(o.start).getFullYear(); c[y] = (c[y] || 0) + 1; }
    return Object.entries(c).filter(([, n]) => n >= 10).map(([y, n]) => ({ year: +y, count: n })).sort((a, b) => b.year - a.year);
  }

  function computeStats(occ, opts) {
    const year = opts.year, self = opts.self || new Set(), now = opts.now || Date.now();
    const yStart = new Date(year, 0, 1).getTime(), yEnd = Math.min(new Date(year + 1, 0, 1).getTime(), now);
    const partial = yEnd < new Date(year + 1, 0, 1).getTime();
    const S = { year, partial, endDate: yEnd };
    const inYear = occ.filter(o => o.start >= yStart && o.start < yEnd);

    const myStatus = o => { for (const a of o.attendees) if (self.has(a.email)) return a.partstat; return ''; };
    const others = o => {
      const out = [], seen = new Set();
      if (!o.attendees.length) return out;
      const list = o.organizer ? [...o.attendees, o.organizer] : o.attendees;
      for (const a of list) {
        if (!a.email && !a.name) continue;
        if (self.has(a.email) || isResource(a) || /no-?reply|calendar-invite|notifications?@|invites?@|bounce|mailer/i.test(a.email || '')) continue;
        const key = a.email || a.name; if (seen.has(key)) continue;
        seen.add(key); out.push({ key, name: prettyName(a), email: a.email });
      }
      return out;
    };

    const declined = [], timed = [], allDay = [], dupe = new Set();
    for (const o of inYear) {
      const dk = o.title.toLowerCase().trim() + '|' + o.start + '|' + o.end;
      if (dupe.has(dk)) continue; dupe.add(dk);
      if (myStatus(o) === 'DECLINED') { declined.push(o); continue; }
      if (o.allDay) { allDay.push(o); continue; }
      const dur = o.end - o.start;
      if (dur <= 0 || dur > 12 * 3600000) continue;
      o.dur = dur; o.people = others(o); o.genre = genreOf(o.title);
      timed.push(o);
    }
    S.timedCount = timed.length;
    if (timed.length < 10) { S.empty = true; return S; }

    const H = ms => ms / 3600000;
    let total = 0, meetMs = 0, meetN = 0, soloMs = 0, weekendMs = 0, videoN = 0, recurN = 0;
    const month = Array(12).fill(0), monthN = Array(12).fill(0), heat = Array.from({ length: 7 }, () => Array(24).fill(0));
    const days = {}, weeks = {}, people = {}, titles = {}, genres = {}, words = {}, locs = {};
    const durCount = {}; let onHour = 0, onHalf = 0, roundDur = 0, speedy = 0;
    const starts = []; let earliest = null, latest = null, biggest = null;

    for (const o of timed) {
      const d = new Date(o.start), e = new Date(o.end);
      total += o.dur;
      const isMeet = o.people.length > 0;
      if (isMeet) { meetMs += o.dur; meetN++; if (o.video) videoN++; } else soloMs += o.dur;
      if (o.recurring) recurN++;
      if (d.getDay() === 0 || d.getDay() === 6) weekendMs += o.dur;
      month[d.getMonth()] += o.dur; monthN[d.getMonth()]++;
      // heatmap: spread duration across the hours it covers
      for (let t = o.start; t < o.end;) {
        const td = new Date(t), next = new Date(td.getFullYear(), td.getMonth(), td.getDate(), td.getHours() + 1).getTime();
        const seg = Math.min(next, o.end) - t; heat[td.getDay()][td.getHours()] += seg; t = next;
      }
      const k = dayKey(d);
      (days[k] = days[k] || { ms: 0, n: 0, meet: 0, events: [] });
      days[k].ms += o.dur; days[k].n++; days[k].events.push(o); if (isMeet) days[k].meet++;
      const mon = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
      const wk = dayKey(mon); weeks[wk] = (weeks[wk] || 0) + o.dur;
      const pplCount = o.people.length;
      if (pplCount && pplCount <= 12) for (const p of o.people) {
        const r = people[p.key] = people[p.key] || { name: p.name, email: p.email, ms: 0, n: 0, oneOnOne: 0, first: o.start };
        r.ms += o.dur; r.n++; if (pplCount === 1) r.oneOnOne++;
      }
      if (!biggest || pplCount > biggest.n) biggest = { n: pplCount, title: o.title, start: o.start };
      const tk = o.title.toLowerCase().replace(/\s+/g, ' ').trim();
      const tr = titles[tk] = titles[tk] || { title: o.title, n: 0, ms: 0, recurring: 0, first: o.start, last: o.start };
      tr.n++; tr.ms += o.dur; tr.last = o.start; if (o.recurring) tr.recurring++;
      const gr = genres[o.genre] = genres[o.genre] || { ms: 0, n: 0 }; gr.ms += o.dur; gr.n++;
      for (const w of o.title.toLowerCase().replace(/[^\p{L}\p{N}'&+\s-]/gu, ' ').split(/\s+/)) {
        const ww = w.replace(/^[-']+|[-']+$/g, '');
        if (ww.length < 3 || STOP.has(ww) || /^\d+$/.test(ww)) continue;
        words[ww] = (words[ww] || 0) + 1;
      }
      if (o.location && !/^https?:|meet\.google|zoom\.us/i.test(o.location)) { const l = o.location.split(/[,\n]/)[0].trim(); if (l && l.length < 60) locs[l] = (locs[l] || 0) + 1; }
      const mins = Math.round(o.dur / 60000); durCount[mins] = (durCount[mins] || 0) + 1;
      if (mins === 30 || mins === 60) roundDur++;
      if (mins === 25 || mins === 50 || mins === 45 || mins === 20) speedy++;
      if (d.getMinutes() === 0) onHour++; else if (d.getMinutes() === 30) onHalf++;
      const sm = minsOfDay(d); starts.push(sm);
      if (sm >= 240 && (!earliest || sm < earliest.m)) earliest = { m: sm, title: o.title, start: o.start };
      let em = minsOfDay(e); if (dayKey(e) !== k) em += 24 * 60;
      if (em <= 30 * 60 && (!latest || em > latest.m)) latest = { m: em, title: o.title, start: o.start };
    }

    // booked time = union of intervals, so overlapping events aren't double-counted
    const union = evs => { const ev = evs.slice().sort((a, b) => a.start - b.start); let ms = 0, s0 = -1, e0 = -1; for (const o of ev) { if (o.start > e0) { if (e0 > s0) ms += e0 - s0; s0 = o.start; e0 = o.end; } else e0 = Math.max(e0, o.end); } if (e0 > s0) ms += e0 - s0; return ms; };
    const raw = total; total = 0; month.fill(0); for (const w in weeks) weeks[w] = 0;
    for (const k in days) {
      const dd = days[k], u = union(dd.events), d = keyToDate(+k); dd.ms = u; total += u; month[d.getMonth()] += u;
      const mon = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)); weeks[dayKey(mon)] += u;
    }
    const sc = total / raw; meetMs *= sc; soloMs *= sc; weekendMs *= sc;
    for (const g in genres) genres[g].ms *= sc;
    S.totalH = H(total); S.meetH = H(meetMs); S.soloH = H(soloMs); S.meetN = meetN; S.soloN = timed.length - meetN;
    S.weekendShare = weekendMs / total; S.videoShare = meetN ? videoN / meetN : 0; S.recurShare = recurN / timed.length;
    S.month = month.map(H); S.monthN = monthN;
    S.busiestMonth = month.indexOf(Math.max(...month));
    S.heat = heat.map(r => r.map(H));
    let pk = { v: -1 };
    heat.forEach((r, di) => r.forEach((v, hi) => { if (v > pk.v) pk = { v, d: di, h: hi }; }));
    S.peak = { day: pk.d, hour: pk.h };
    const dowTot = heat.map(r => r.reduce((a, b) => a + b, 0)); S.dowH = dowTot.map(H);
    S.busiestDow = dowTot.indexOf(Math.max(...dowTot));

    const dayArr = Object.entries(days).map(([k, v]) => ({ key: +k, ...v }));
    const bd = dayArr.reduce((a, b) => (b.ms > a.ms || (b.ms === a.ms && b.n > a.n)) ? b : a);
    S.busiestDay = { date: keyToDate(bd.key).getTime(), h: H(bd.ms), n: bd.n, events: bd.events.map(o => ({ title: o.title, start: o.start, end: o.end })) };
    S.activeDays = dayArr.length;
    const wkArr = Object.entries(weeks).sort((a, b) => b[1] - a[1]);
    S.busiestWeek = { date: keyToDate(+wkArr[0][0]).getTime(), h: H(wkArr[0][1]) };

    S.people = Object.values(people).sort((a, b) => b.ms - a.ms).slice(0, 5).map(p => ({ ...p, h: H(p.ms) }));
    S.uniquePeople = Object.keys(people).length;
    const oo = Object.values(people).sort((a, b) => b.oneOnOne - a.oneOnOne)[0];
    S.topOneOnOne = oo && oo.oneOnOne >= 3 ? { name: oo.name, n: oo.oneOnOne } : null;
    S.biggest = biggest && biggest.n >= 8 ? biggest : null;

    const tArr = Object.values(titles).filter(t => t.n >= 3).sort((a, b) => b.n - a.n);
    S.onRepeat = tArr.slice(0, 3).map(t => ({ title: t.title, n: t.n, h: H(t.ms) }));
    S.uniqueTitles = Object.keys(titles).length;
    S.genres = Object.entries(genres).filter(([g]) => g !== 'Other').sort((a, b) => b[1].ms - a[1].ms).slice(0, 5).map(([g, v]) => ({ name: g, h: H(v.ms), n: v.n, share: v.ms / total }));
    S.words = topN(words, 18, x => x).map(([w, n]) => ({ w, n }));
    S.topLocation = topN(locs, 3, x => x).map(([l, n]) => ({ l, n }));

    // back-to-back chains and double-booking
    let b2b = 0, overlaps = 0, chainBest = { n: 0 };
    for (const dd of dayArr) {
      const ev = dd.events.slice().sort((a, b) => a.start - b.start);
      let chain = 1, chainStart = ev[0], end = ev[0].end;
      for (let i = 1; i < ev.length; i++) {
        const gap = ev[i].start - end;
        if (gap < 0 && ev[i].start - ev[i - 1].start >= 0) overlaps++;
        if (gap >= 0 && gap <= 5 * 60000) { b2b++; chain++; } else if (gap > 5 * 60000) { chain = 1; chainStart = ev[i]; } else chain = chain;
        if (chain > chainBest.n) chainBest = { n: chain, date: keyToDate(dd.key).getTime(), from: chainStart.start, to: ev[i].end };
        end = Math.max(end, ev[i].end);
      }
    }
    S.b2b = b2b; S.overlaps = overlaps; S.chain = chainBest.n >= 2 ? chainBest : null;

    starts.sort((a, b) => a - b);
    S.medianStart = starts[Math.floor(starts.length / 2)];
    S.lateShare = starts.filter(m => m >= 19 * 60).length / starts.length;
    S.earlyShare = starts.filter(m => m < 8 * 60).length / starts.length;
    S.earliest = earliest; S.latest = latest;
    S.roundShare = roundDur / timed.length; S.speedyShare = speedy / timed.length;
    S.onHourShare = onHour / timed.length; S.onHalfShare = onHalf / timed.length;
    S.avgMin = total / timed.length / 60000;
    S.topDur = topN(durCount, 3, x => x).map(([m, n]) => ({ m: +m, share: n / timed.length }));

    S.declinedN = declined.length; S.declinedH = H(declined.filter(o => !o.allDay).reduce((a, o) => a + Math.max(0, Math.min(o.end - o.start, 8 * 3600000)), 0));

    // meeting-free weekday streak
    let streak = { n: 0 }, cur = 0, curStart = null, freeDays = 0, weekdays = 0;
    const firstT = Math.min(...timed.map(o => o.start)), fd = new Date(firstT);
    const dataStart = firstT - yStart > 30 * 86400000 ? new Date(fd.getFullYear(), fd.getMonth(), fd.getDate()) : new Date(year, 0, 1);
    S.dataStart = dataStart.getTime(); S.startMonth = dataStart.getMonth();
    for (let t = dataStart; t.getTime() < yEnd; t = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1)) {
      if (t.getDay() === 0 || t.getDay() === 6) continue;
      weekdays++;
      const dd = days[dayKey(t)];
      if (!dd || dd.meet === 0) { freeDays++; if (!cur) curStart = t.getTime(); cur++; if (cur > streak.n) streak = { n: cur, from: curStart, to: t.getTime() }; }
      else cur = 0;
    }
    S.freeStreak = streak.n ? streak : null; S.freeDays = freeDays; S.weekdays = weekdays;
    S.meetHPerWeek = S.meetH / Math.max(1, weekdays / 5);

    // time off from all-day events
    const offDays = new Set();
    for (const o of allDay) if (/\booo\b|out of (the )?office|vacation|\bpto\b|holiday|\boff\b|trip|leave|break|away/i.test(o.title))
      for (let t = o.start; t < o.end && t < yEnd; t += DAY) offDays.add(dayKey(new Date(t + 3600000)));
    S.offDays = offDays.size;
    S.allDayN = allDay.length;
    S.first = { title: timed[0].title, start: timed[0].start };

    S.persona = persona(S);
    return S;
  }

  function persona(S) {
    const c = [];
    const chainN = S.chain ? S.chain.n : 0;
    c.push({ id: 'marathon', score: chainN / 6 + S.b2b / Math.max(1, S.timedCount) });
    c.push({ id: 'early', score: S.medianStart < 9 * 60 ? (9.5 * 60 - S.medianStart) / 60 + S.earlyShare * 2 : 0 });
    c.push({ id: 'owl', score: S.lateShare > 0.1 ? S.lateShare * 6 : 0 });
    c.push({ id: 'connector', score: S.uniquePeople / 90 });
    c.push({ id: 'ritual', score: S.recurShare > 0.5 ? S.recurShare * 1.6 : 0 });
    c.push({ id: 'deep', score: S.meetHPerWeek < 6 ? 1.3 - S.meetHPerWeek / 6 : 0 });
    c.push({ id: 'weekend', score: S.weekendShare > 0.15 ? S.weekendShare * 5 : 0 });
    c.push({ id: 'juggler', score: S.overlaps / Math.max(1, S.timedCount) * 9 });
    c.sort((a, b) => b.score - a.score);
    return c[0].score > 0.6 ? c[0].id : 'steady';
  }

  // ---------- demo data ----------
  function demoICS(year) {
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const pick = a => a[Math.floor(rnd() * a.length)];
    const P = ['Maya Chen', 'Jordan Patel', 'Sam Rivera', 'Priya Natarajan', 'Leo Fischer', 'Ava Okafor', 'Noah Kim', 'Zoe Martin', 'Eli Brooks', 'Ines Duarte', 'Theo Walsh', 'Kai Nakamura', 'Rosa Lindqvist', 'Omar Haddad', 'Lena Novak', 'Felix Moreau', 'Grace Liu', 'Hugo Silva'];
    const em = n => n.toLowerCase().replace(' ', '.') + '@demo.dev';
    const SELF = 'you@demo.dev';
    const p2 = n => String(n).padStart(2, '0');
    const loc = (y, m, d, h, mi) => `${y}${p2(m + 1)}${p2(d)}T${p2(h)}${p2(mi)}00`;
    const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Calendar Wrapped//Demo//EN', 'X-WR-CALNAME:' + SELF];
    let uid = 0;
    const att = (names, me = 'ACCEPTED') => [`ATTENDEE;CN=You;PARTSTAT=${me}:mailto:${SELF}`, ...names.map(n => `ATTENDEE;CN=${n};PARTSTAT=ACCEPTED:mailto:${em(n)}`)];
    const ev = (o) => {
      L.push('BEGIN:VEVENT', 'UID:demo-' + (++uid) + '@demo.dev', 'SUMMARY:' + o.title);
      L.push(o.utc ? `DTSTART:${o.start}Z` : `DTSTART:${o.start}`);
      L.push(o.utc ? `DTEND:${o.end}Z` : `DTEND:${o.end}`);
      if (o.rrule) L.push('RRULE:' + o.rrule);
      if (o.exdate) L.push('EXDATE:' + o.exdate.join(','));
      if (o.people) L.push(...att(o.people, o.me), 'ORGANIZER;CN=You:mailto:' + SELF);
      if (o.video) L.push('X-GOOGLE-CONFERENCE:https://meet.google.com/abc-defg-hij');
      if (o.location) L.push('LOCATION:' + o.location);
      L.push('END:VEVENT');
    };
    const team = ['Maya Chen', 'Jordan Patel', 'Sam Rivera', 'Priya Natarajan', 'Leo Fischer'];
    const y = year;
    const end = (h, mi, dur) => { const t = h * 60 + mi + dur; return [Math.floor(t / 60), t % 60]; };
    const rec = (title, m, d, h, mi, dur, rrule, people, extra = {}) => { const [eh, em2] = end(h, mi, dur); ev({ title, start: loc(y, m, d, h, mi), end: loc(y, m, d, eh, em2), rrule, people, video: !!people, ...extra }); };
    rec('Daily standup', 0, 5, 9, 30, 15, 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', team, { exdate: [loc(y, 6, 3, 9, 30), loc(y, 10, 26, 9, 30), loc(y, 11, 25, 9, 30)] });
    rec('Maya / You', 0, 6, 14, 0, 30, 'FREQ=WEEKLY;BYDAY=TU', ['Maya Chen']);
    rec('Jordan <> You', 0, 8, 11, 0, 30, 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TH', ['Jordan Patel']);
    rec('Team sync', 0, 7, 15, 0, 60, 'FREQ=WEEKLY;BYDAY=WE', team.concat(['Ava Okafor']));
    rec('All hands', 0, 1, 16, 0, 60, 'FREQ=MONTHLY;BYDAY=1TH', P.concat(['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'a10', 'a11', 'a12', 'a13', 'a14'].map(x => 'Teammate ' + x)));
    rec('Gym', 0, 5, 7, 0, 60, 'FREQ=WEEKLY;BYDAY=MO,WE,FR', null);
    rec('Focus block', 0, 6, 9, 50, 70, 'FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=' + y + '0630T235959Z', null);
    rec('Design crit', 1, 3, 13, 0, 45, 'FREQ=WEEKLY;BYDAY=TU;COUNT=30', ['Zoe Martin', 'Eli Brooks', 'Maya Chen']);
    rec('Office hours', 8, 2, 16, 30, 60, 'FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=' + y + '1205T000000Z', null);
    const T = [
      [p => `Coffee with ${p.split(' ')[0]}`, 30, 1], [p => `Lunch w/ ${p.split(' ')[0]}`, 60, 1], [() => 'Interview: Senior Engineer', 45, 3],
      [() => 'Design review', 60, 4], [() => 'Roadmap planning', 90, 5], [() => 'Customer call: Northwind', 30, 2], [p => `Pairing: ${p.split(' ')[0]}`, 60, 1],
      [() => 'Dentist', 60, 0], [() => 'Haircut', 30, 0], [() => 'Product demo', 30, 6], [() => 'Hiring debrief', 25, 4], [() => 'Budget review', 50, 3],
      [() => 'Retro', 45, 5], [() => 'Investor update prep', 60, 2], [p => `Catch up: ${p.split(' ')[0]}`, 25, 1], [() => 'Launch go/no-go', 30, 7],
      [() => 'Yoga', 60, 0], [() => 'Dinner with friends', 120, 0], [() => 'Run club', 60, 0], [() => 'Read: papers', 60, 0],
    ];
    for (let i = 0; i < 640; i++) {
      const m = Math.floor(rnd() * 12), d = 1 + Math.floor(rnd() * 28);
      const wd = new Date(y, m, d).getDay(); if ((wd === 0 || wd === 6) && rnd() < 0.8) continue;
      if (m === 7 && d >= 10 && d <= 21) continue;
      const [fn, dur, np] = pick(T);
      const h = dur >= 120 ? 19 : 9 + Math.floor(rnd() * 9), mi = rnd() < 0.8 ? 0 : 30;
      const ppl = []; while (ppl.length < np) { const p = pick(P); if (!ppl.includes(p)) ppl.push(p); }
      const [eh, em2] = end(h, mi, dur);
      ev({ title: fn(pick(P)), start: loc(y, m, d, h, mi), end: loc(y, m, d, eh, em2), people: np ? ppl : null, video: np > 0 && rnd() < 0.6, me: rnd() < 0.06 ? 'DECLINED' : 'ACCEPTED', location: np && rnd() < 0.3 ? pick(['Room 4B', 'Blue Bottle, Hayes', 'Room 2A']) : '' });
    }
    // the marathon day
    const md = [[8, 30, 30, 'Board prep', ['Grace Liu']], [9, 0, 30, 'Daily standup (moved)', team], [9, 30, 60, 'Launch war room', team.concat(['Ava Okafor'])], [10, 30, 30, 'Press brief', ['Grace Liu', 'Hugo Silva']],
      [11, 0, 60, 'Customer call: Northwind', ['Omar Haddad']], [12, 0, 30, 'Lunch w/ Maya', ['Maya Chen']], [12, 30, 90, 'Launch go/no-go', P.slice(0, 7)], [14, 0, 60, 'Board meeting', ['Grace Liu', 'Hugo Silva', 'Felix Moreau']],
      [15, 0, 30, 'Jordan <> You', ['Jordan Patel']], [15, 30, 60, 'Bug bash', team], [17, 0, 60, 'Launch party', P.slice(0, 12)]];
    for (const [h, mi, dur, title, ppl] of md) { const [eh, em2] = end(h, mi, dur); ev({ title, start: loc(y, 9, 14, h, mi), end: loc(y, 9, 14, eh, em2), people: ppl, video: true }); }
    ev({ title: 'Late deploy watch', start: loc(y, 9, 14, 22, 0), end: loc(y, 9, 14, 23, 30), people: ['Leo Fischer'], video: true });
    L.push('BEGIN:VEVENT', 'UID:demo-ooo@demo.dev', 'SUMMARY:OOO - Lisbon', `DTSTART;VALUE=DATE:${y}0810`, `DTEND;VALUE=DATE:${y}0822`, 'END:VEVENT');
    L.push('BEGIN:VEVENT', 'UID:demo-ooo2@demo.dev', 'SUMMARY:Holiday break', `DTSTART;VALUE=DATE:${y}1224`, `DTEND;VALUE=DATE:${y}1227`, 'END:VEVENT');
    L.push('END:VCALENDAR');
    return L.join('\r\n');
  }

  // ---------- zip ----------
  async function unzip(buf) {
    const dv = new DataView(buf), out = [];
    let eocd = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('Not a zip file');
    const n = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
    for (let k = 0; k < n; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lho = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nl)); p += 46 + nl + xl + cl;
      if (!/\.(ics|zip)$/i.test(name) || /(^|\/)__MACOSX\//.test(name)) continue;
      const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
      const data = new Uint8Array(buf, start, csize);
      let bytes;
      if (method === 0) bytes = data;
      else if (method === 8) bytes = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      else continue;
      if (/\.zip$/i.test(name)) out.push(...await unzip(bytes.slice().buffer));
      else out.push({ name, text: new TextDecoder().decode(bytes) });
    }
    return out;
  }

  G.GW = { parseICS, expandCalendars, computeStats, detectSelf, yearsAvailable, demoICS, unzip, expandNaive, parseRRule, genreOf };
})(typeof window !== 'undefined' ? window : globalThis);
