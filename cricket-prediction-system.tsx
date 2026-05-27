import { useState, useEffect, useRef } from "react";

// ─────────────────────────────────────────────────────────────
//  CONSTANTS & CONFIG
// ─────────────────────────────────────────────────────────────
const WEIGHTS = {
  recentForm:      0.28,
  venuePerf:       0.20,
  vsOpposition:    0.17,
  headToHead:      0.12,
  pitchWeather:    0.13,
  toss:            0.05,
  teamBalance:     0.05,
};

const PITCH_PROFILES = {
  spin:   { batAdj: -0.05, bowlAdj: +0.10, label: "Dusty / Spin-Friendly", icon: "🌀" },
  pace:   { batAdj: -0.05, bowlAdj: +0.08, label: "Green / Seam-Friendly", icon: "💨" },
  flat:   { batAdj: +0.12, bowlAdj: -0.08, label: "Dead / Flat Track", icon: "📏" },
  bal:    { batAdj: 0,     bowlAdj: 0,      label: "Balanced", icon: "⚖️" },
};

const WEATHER_PROFILES = {
  clear:    { dewAdj: 0,     label: "Clear", icon: "☀️" },
  overcast: { batAdj: -0.05, bowlAdj: +0.06, label: "Overcast", icon: "☁️" },
  dew_mod:  { chaseAdj: +0.06, label: "Dew (Moderate)", icon: "💧" },
  dew_hvy:  { chaseAdj: +0.12, label: "Dew (Heavy)", icon: "🌊" },
  humid:    { batAdj: -0.03, bowlAdj: +0.04, label: "Humid", icon: "🌫️" },
};

const TOSS_CHOICES = ["bat", "bowl", "N/A"];

const STEPS = [
  { id: "match",   label: "Match Info",   icon: "🏟️" },
  { id: "teamA",   label: "Team A",       icon: "🔴" },
  { id: "teamB",   label: "Team B",       icon: "🔵" },
  { id: "conditions", label: "Conditions", icon: "🌦️" },
  { id: "result",  label: "Prediction",   icon: "📊" },
];

const clamp = (v, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
const avg = (arr) => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
const safe = (v, fallback = null) => (v === "" || v === undefined || v === null || isNaN(Number(v))) ? fallback : Number(v);

// ─────────────────────────────────────────────────────────────
//  DEFAULT STATE FACTORIES
// ─────────────────────────────────────────────────────────────
const mkPlayer = (id) => ({
  id, name: "", role: "bat",
  // last 5 match scores/wickets
  last5bat: ["", "", "", "", ""],
  last5bowl: ["", "", "", "", ""],
  // venue
  venueAvg: "", venueSR: "",
  venueWickets: "", venueEcon: "",
  // vs opposition
  vsAvg: "", vsSR: "",
  vsWickets: "", vsEcon: "",
  // form
  formRating: "",
  // optional: innings, phase
  bat1stAvg: "", bat2ndAvg: "",
  powerplayImpact: "", deathImpact: "",
});

const mkTeam = (name) => ({
  name,
  players: [mkPlayer(1), mkPlayer(2), mkPlayer(3)],
  tossWon: false,
  tossChoice: "N/A",
});

const INIT = {
  matchTitle: "",
  venue: "",
  pitchType: "bal",
  weather: "clear",
  h2hA: "", h2hB: "", h2hTotal: "",
  teamA: mkTeam("Team A"),
  teamB: mkTeam("Team B"),
};

// ─────────────────────────────────────────────────────────────
//  SCORING ENGINE
// ─────────────────────────────────────────────────────────────
function scorePlayer(p, isBatter) {
  const scores = {};
  let dataPoints = 0;

  // ── recent form (last 5) ──────────────────────────────────
  const last5 = isBatter
    ? p.last5bat.map(v => safe(v)).filter(v => v !== null)
    : p.last5bowl.map(v => safe(v)).filter(v => v !== null);

  if (last5.length > 0) {
    let formScore;
    if (isBatter) {
      const mean = avg(last5);
      // weight recent more
      const weighted = last5.reduce((s, v, i) => s + v * (i + 1), 0) /
                       last5.reduce((s, _, i) => s + (i + 1), 0);
      formScore = clamp((weighted / 60) * 100);
    } else {
      // wickets: higher = better; normalize to 5 wickets = 100
      const mean = avg(last5);
      formScore = clamp((mean / 4) * 100);
    }
    scores.form = formScore;
    dataPoints++;
  }

  // form rating override
  if (safe(p.formRating) !== null) {
    scores.formRating = clamp(safe(p.formRating));
    dataPoints++;
  }

  // ── venue ───────────────────────────────────────────────
  const venueArr = isBatter
    ? [safe(p.venueAvg), safe(p.venueSR)].filter(v => v !== null)
    : [safe(p.venueWickets), safe(p.venueEcon)].filter(v => v !== null);

  if (venueArr.length > 0) {
    let vs;
    if (isBatter) {
      const a = safe(p.venueAvg), sr = safe(p.venueSR);
      vs = clamp(((a ?? 30) / 60) * 50 + ((sr ?? 120) / 180) * 50);
    } else {
      const wk = safe(p.venueWickets), ec = safe(p.venueEcon);
      vs = clamp(((wk ?? 1) / 4) * 50 + clamp(100 - ((ec ?? 8) / 12) * 100) * 0.5);
    }
    scores.venue = vs;
    dataPoints++;
  }

  // ── vs opposition ─────────────────────────────────────
  const vsArr = isBatter
    ? [safe(p.vsAvg), safe(p.vsSR)].filter(v => v !== null)
    : [safe(p.vsWickets), safe(p.vsEcon)].filter(v => v !== null);

  if (vsArr.length > 0) {
    let vs;
    if (isBatter) {
      const a = safe(p.vsAvg), sr = safe(p.vsSR);
      vs = clamp(((a ?? 30) / 60) * 50 + ((sr ?? 120) / 180) * 50);
    } else {
      const wk = safe(p.vsWickets), ec = safe(p.vsEcon);
      vs = clamp(((wk ?? 1) / 4) * 50 + clamp(100 - ((ec ?? 8) / 12) * 100) * 0.5);
    }
    scores.vsOpp = vs;
    dataPoints++;
  }

  // ── phase impact ──────────────────────────────────────
  if (safe(p.powerplayImpact) !== null) { scores.powerplay = clamp(safe(p.powerplayImpact)); dataPoints++; }
  if (safe(p.deathImpact) !== null)     { scores.death = clamp(safe(p.deathImpact)); dataPoints++; }

  return { scores, dataPoints };
}

function computeTeamScore(team, pitchType, weather, isChasing) {
  const pitch = PITCH_PROFILES[pitchType] || PITCH_PROFILES.bal;
  const wx = WEATHER_PROFILES[weather] || WEATHER_PROFILES.clear;

  let batScores = [], bowlScores = [], allRoundScores = [];
  const playerInsights = [];

  team.players.forEach(p => {
    const isBat = p.role === "bat" || p.role === "all";
    const isBowl = p.role === "bowl" || p.role === "all";

    let composite = 50; // neutral fallback
    let usedData = false;
    const pInsight = { name: p.name || "Player", role: p.role, scores: {}, dataPoints: 0 };

    if (isBat) {
      const { scores, dataPoints } = scorePlayer(p, true);
      pInsight.batScores = scores;
      pInsight.dataPoints += dataPoints;
      if (dataPoints > 0) {
        usedData = true;
        const w = { form: 0.35, formRating: 0.15, venue: 0.25, vsOpp: 0.25 };
        let ws = 0, wt = 0;
        Object.entries(scores).forEach(([k, v]) => {
          if (w[k]) { ws += v * w[k]; wt += w[k]; }
        });
        const batScore = wt > 0 ? ws / wt : 50;
        batScores.push(batScore);
        pInsight.batComposite = batScore;
      }
    }

    if (isBowl) {
      const { scores, dataPoints } = scorePlayer(p, false);
      pInsight.bowlScores = scores;
      pInsight.dataPoints += dataPoints;
      if (dataPoints > 0) {
        usedData = true;
        const w = { form: 0.35, formRating: 0.15, venue: 0.25, vsOpp: 0.25 };
        let ws = 0, wt = 0;
        Object.entries(scores).forEach(([k, v]) => {
          if (w[k]) { ws += v * w[k]; wt += w[k]; }
        });
        const bowlScore = wt > 0 ? ws / wt : 50;
        bowlScores.push(bowlScore);
        pInsight.bowlComposite = bowlScore;
      }
    }

    playerInsights.push(pInsight);
  });

  // team-level batting score
  const rawBat = batScores.length > 0 ? avg(batScores) : 50;
  const rawBowl = bowlScores.length > 0 ? avg(bowlScores) : 50;

  // pitch/weather adjustments
  let adjBat = rawBat * (1 + (pitch.batAdj || 0) + (wx.batAdj || 0));
  let adjBowl = rawBowl * (1 + (pitch.bowlAdj || 0) + (wx.bowlAdj || 0));
  if (isChasing) {
    adjBat *= (1 + (wx.chaseAdj || 0));
  }
  adjBat = clamp(adjBat);
  adjBowl = clamp(adjBowl);

  // balance score
  const balance = (adjBat * 0.5 + adjBowl * 0.5);

  const dataRich = team.players.reduce((s, p) => {
    const b = scorePlayer(p, true).dataPoints + scorePlayer(p, false).dataPoints;
    return s + b;
  }, 0);

  return { bat: adjBat, bowl: adjBowl, balance, playerInsights, dataRich };
}

function runPrediction(state) {
  const { pitchType, weather, h2hA, h2hB, h2hTotal, teamA, teamB } = state;

  const aChasingWin = teamA.tossWon && teamA.tossChoice === "bowl";
  const bChasingWin = teamB.tossWon && teamB.tossChoice === "bowl";

  const sA = computeTeamScore(teamA, pitchType, weather, aChasingWin);
  const sB = computeTeamScore(teamB, pitchType, weather, bChasingWin);

  // head-to-head
  const tA = safe(h2hTotal), wA = safe(h2hA), wB = safe(h2hB);
  let h2hScoreA = 50, h2hScoreB = 50, h2hAvail = false;
  if (tA && tA > 0) {
    h2hScoreA = ((wA ?? 0) / tA) * 100;
    h2hScoreB = ((wB ?? 0) / tA) * 100;
    h2hAvail = true;
  }

  // toss bonus
  let tossA = 50, tossB = 50;
  if (teamA.tossWon) { tossA = 65; tossB = 35; }
  else if (teamB.tossWon) { tossB = 65; tossA = 35; }

  // weighted composite
  const w = WEIGHTS;
  const compA =
    w.recentForm * sA.bat * 0.55 + w.recentForm * sA.bowl * 0.45 +
    w.venuePerf * sA.bat * 0.5 + w.venuePerf * sA.bowl * 0.5 +
    w.vsOpposition * sA.balance +
    w.headToHead * h2hScoreA +
    w.pitchWeather * sA.balance +
    w.toss * tossA +
    w.teamBalance * sA.balance;

  const compB =
    w.recentForm * sB.bat * 0.55 + w.recentForm * sB.bowl * 0.45 +
    w.venuePerf * sB.bat * 0.5 + w.venuePerf * sB.bowl * 0.5 +
    w.vsOpposition * sB.balance +
    w.headToHead * h2hScoreB +
    w.pitchWeather * sB.balance +
    w.toss * tossB +
    w.teamBalance * sB.balance;

  const total = compA + compB || 100;
  const pA = (compA / total) * 100;
  const pB = (compB / total) * 100;

  // confidence: based on data richness
  const totalDataPoints = sA.dataRich + sB.dataRich;
  const confidence = totalDataPoints >= 20 ? "High" : totalDataPoints >= 8 ? "Medium" : "Low";
  const confColor = { High: "#22c55e", Medium: "#f59e0b", Low: "#ef4444" };

  // key factors
  const factors = [];
  if (sA.bat > sB.bat + 8) factors.push({ icon: "🏏", text: `${teamA.name || "Team A"} has significantly stronger batting depth` });
  if (sB.bat > sA.bat + 8) factors.push({ icon: "🏏", text: `${teamB.name || "Team B"} holds batting advantage` });
  if (sA.bowl > sB.bowl + 8) factors.push({ icon: "🎳", text: `${teamA.name || "Team A"} bowling ranks superior` });
  if (sB.bowl > sA.bowl + 8) factors.push({ icon: "🎳", text: `${teamB.name || "Team B"} bowling looks dominant` });
  if (h2hAvail && Math.abs(h2hScoreA - h2hScoreB) > 15) {
    const leader = h2hScoreA > h2hScoreB ? (teamA.name || "Team A") : (teamB.name || "Team B");
    factors.push({ icon: "📜", text: `${leader} leads the head-to-head record` });
  }
  if (teamA.tossWon || teamB.tossWon) {
    const t = teamA.tossWon ? teamA : teamB;
    factors.push({ icon: "🪙", text: `${t.name || "Toss winner"} elected to ${t.tossChoice} — tactical edge` });
  }
  const px = PITCH_PROFILES[pitchType];
  if (pitchType !== "bal") factors.push({ icon: px.icon, text: `Pitch (${px.label}) favors ${pitchType === "spin" || pitchType === "pace" ? "bowlers" : "batters"}` });
  const wx = WEATHER_PROFILES[weather];
  if (weather !== "clear") factors.push({ icon: wx.icon, text: `${wx.label} conditions will influence the match` });
  if (factors.length === 0) factors.push({ icon: "⚖️", text: "Teams appear closely matched based on provided data" });

  // risk / uncertainty
  const risks = [];
  if (totalDataPoints < 6) risks.push("Very limited player data provided — predictions carry high uncertainty");
  if (!h2hAvail) risks.push("No head-to-head data provided — historical record excluded from model");
  if (!teamA.tossWon && !teamB.tossWon) risks.push("Toss result not provided — toss factor set to neutral");
  const incomplete = [...teamA.players, ...teamB.players].filter(p =>
    p.last5bat.every(v => v === "") && p.last5bowl.every(v => v === "")
  );
  if (incomplete.length > 0) risks.push(`${incomplete.length} player(s) have no performance data — neutral weights applied`);

  // top player matchups
  const matchups = [];
  const aBats = sA.playerInsights.filter(p => p.batComposite > 55).sort((a, b) => b.batComposite - a.batComposite);
  const bBowls = sB.playerInsights.filter(p => p.bowlComposite > 55).sort((a, b) => b.bowlComposite - a.bowlComposite);
  if (aBats[0] && bBowls[0]) {
    matchups.push({ bat: aBats[0].name, bowl: bBowls[0].name, note: "Key batting vs bowling duel" });
  }
  const bBats = sB.playerInsights.filter(p => p.batComposite > 55).sort((a, b) => b.batComposite - a.batComposite);
  const aBowls = sA.playerInsights.filter(p => p.bowlComposite > 55).sort((a, b) => b.bowlComposite - a.bowlComposite);
  if (bBats[0] && aBowls[0]) {
    matchups.push({ bat: bBats[0].name, bowl: aBowls[0].name, note: "Counter-attack matchup" });
  }

  return {
    pA, pB,
    sA, sB,
    h2hScoreA, h2hScoreB, h2hAvail,
    confidence, confColor: confColor[confidence],
    winner: pA >= pB ? (teamA.name || "Team A") : (teamB.name || "Team B"),
    winnerProb: Math.max(pA, pB),
    factors, risks, matchups,
    breakdown: {
      A: { bat: sA.bat, bowl: sA.bowl, balance: sA.balance, h2h: h2hScoreA, toss: tossA },
      B: { bat: sB.bat, bowl: sB.bowl, balance: sB.balance, h2h: h2hScoreB, toss: tossB },
    }
  };
}

// ─────────────────────────────────────────────────────────────
//  UI COMPONENTS
// ─────────────────────────────────────────────────────────────
function Field({ label, children, hint }) {
  return (
    <div className="field">
      <label className="field-label">{label}</label>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </div>
  );
}

function Input({ value, onChange, placeholder, type = "text", min, max }) {
  return (
    <input
      className="inp"
      type={type} value={value} placeholder={placeholder}
      min={min} max={max}
      onChange={e => onChange(e.target.value)}
    />
  );
}

function Select({ value, onChange, options }) {
  return (
    <select className="inp" value={value} onChange={e => onChange(e.target.value)}>
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

function Tag({ label, active, onClick, color }) {
  return (
    <button
      className={`tag${active ? " tag-active" : ""}`}
      style={active ? { "--tc": color || "#f59e0b" } : {}}
      onClick={onClick}
    >{label}</button>
  );
}

function StatBar({ label, value, max = 100, color = "#f59e0b", note }) {
  const pct = clamp((value / max) * 100);
  return (
    <div className="stat-bar-row">
      <div className="sb-top">
        <span className="sb-label">{label}</span>
        <span className="sb-val" style={{ color }}>{value.toFixed(1)}</span>
      </div>
      <div className="sb-track">
        <div className="sb-fill" style={{ width: `${pct}%`, background: color }} />
      </div>
      {note && <span className="sb-note">{note}</span>}
    </div>
  );
}

function PlayerEditor({ player, onChange, onRemove, teamColor }) {
  const update = (k, v) => onChange({ ...player, [k]: v });
  const updateLast5 = (arr, i, v) => {
    const copy = [...arr]; copy[i] = v; return copy;
  };

  const [open, setOpen] = useState(false);

  return (
    <div className="pe" style={{ "--tc": teamColor }}>
      <div className="pe-header" onClick={() => setOpen(o => !o)}>
        <div className="pe-title">
          <span className="pe-arrow">{open ? "▼" : "▶"}</span>
          <input
            className="pe-name-inp"
            placeholder="Player name"
            value={player.name}
            onClick={e => e.stopPropagation()}
            onChange={e => update("name", e.target.value)}
          />
          <div className="pe-role-tabs" onClick={e => e.stopPropagation()}>
            {[["bat","🏏 Bat"],["bowl","🎳 Bowl"],["all","⚡ All"]].map(([v,l]) => (
              <button key={v} className={`pe-role${player.role===v?" active":""}`}
                onClick={() => update("role", v)}>{l}</button>
            ))}
          </div>
        </div>
        <button className="pe-remove" onClick={e => { e.stopPropagation(); onRemove(); }}>✕</button>
      </div>

      {open && (
        <div className="pe-body">
          {(player.role === "bat" || player.role === "all") && (
            <div className="pe-section">
              <div className="pe-sec-title">🏏 Batting — Last 5 Innings (runs)</div>
              <div className="last5-row">
                {player.last5bat.map((v, i) => (
                  <input key={i} className="l5-inp" type="number" min="0" placeholder={`M${i+1}`}
                    value={v} onChange={e => update("last5bat", updateLast5(player.last5bat, i, e.target.value))} />
                ))}
              </div>
              <div className="pe-grid2">
                <Field label="Venue Avg" hint="optional">
                  <Input value={player.venueAvg} onChange={v => update("venueAvg", v)} placeholder="e.g. 42" type="number" />
                </Field>
                <Field label="Venue SR" hint="optional">
                  <Input value={player.venueSR} onChange={v => update("venueSR", v)} placeholder="e.g. 138" type="number" />
                </Field>
                <Field label="vs Opp Avg" hint="optional">
                  <Input value={player.vsAvg} onChange={v => update("vsAvg", v)} placeholder="e.g. 35" type="number" />
                </Field>
                <Field label="vs Opp SR" hint="optional">
                  <Input value={player.vsSR} onChange={v => update("vsSR", v)} placeholder="e.g. 125" type="number" />
                </Field>
                <Field label="1st Inn Avg" hint="optional">
                  <Input value={player.bat1stAvg} onChange={v => update("bat1stAvg", v)} placeholder="e.g. 38" type="number" />
                </Field>
                <Field label="2nd Inn Avg" hint="optional">
                  <Input value={player.bat2ndAvg} onChange={v => update("bat2ndAvg", v)} placeholder="e.g. 44" type="number" />
                </Field>
              </div>
            </div>
          )}

          {(player.role === "bowl" || player.role === "all") && (
            <div className="pe-section">
              <div className="pe-sec-title">🎳 Bowling — Last 5 Matches (wickets)</div>
              <div className="last5-row">
                {player.last5bowl.map((v, i) => (
                  <input key={i} className="l5-inp" type="number" min="0" max="10" placeholder={`M${i+1}`}
                    value={v} onChange={e => update("last5bowl", updateLast5(player.last5bowl, i, e.target.value))} />
                ))}
              </div>
              <div className="pe-grid2">
                <Field label="Venue Wkts/match" hint="optional">
                  <Input value={player.venueWickets} onChange={v => update("venueWickets", v)} placeholder="e.g. 2.1" type="number" />
                </Field>
                <Field label="Venue Econ" hint="optional">
                  <Input value={player.venueEcon} onChange={v => update("venueEcon", v)} placeholder="e.g. 7.4" type="number" />
                </Field>
                <Field label="vs Opp Wkts/match" hint="optional">
                  <Input value={player.vsWickets} onChange={v => update("vsWickets", v)} placeholder="e.g. 1.8" type="number" />
                </Field>
                <Field label="vs Opp Econ" hint="optional">
                  <Input value={player.vsEcon} onChange={v => update("vsEcon", v)} placeholder="e.g. 8.1" type="number" />
                </Field>
              </div>
            </div>
          )}

          <div className="pe-section">
            <div className="pe-sec-title">📊 Impact Scores (0–100, optional)</div>
            <div className="pe-grid2">
              <Field label="Overall Form Rating" hint="your assessment 0-100">
                <Input value={player.formRating} onChange={v => update("formRating", v)} placeholder="e.g. 75" type="number" min="0" max="100" />
              </Field>
              <Field label="Powerplay Impact" hint="0-100">
                <Input value={player.powerplayImpact} onChange={v => update("powerplayImpact", v)} placeholder="e.g. 70" type="number" min="0" max="100" />
              </Field>
              <Field label="Death Overs Impact" hint="0-100">
                <Input value={player.deathImpact} onChange={v => update("deathImpact", v)} placeholder="e.g. 65" type="number" min="0" max="100" />
              </Field>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function TeamEditor({ team, setTeam, color }) {
  const addPlayer = () => {
    if (team.players.length >= 11) return;
    setTeam({ ...team, players: [...team.players, mkPlayer(Date.now())] });
  };
  const removePlayer = (i) => {
    setTeam({ ...team, players: team.players.filter((_, idx) => idx !== i) });
  };
  const updatePlayer = (i, p) => {
    const players = [...team.players]; players[i] = p;
    setTeam({ ...team, players });
  };

  return (
    <div>
      <div className="section-row">
        <Field label="Team Name">
          <Input value={team.name} onChange={v => setTeam({ ...team, name: v })} placeholder="e.g. Mumbai Indians" />
        </Field>
      </div>

      <div className="section-row">
        <div className="toss-panel">
          <label className="field-label">Toss</label>
          <div className="toss-inner">
            <label className="toggle-label">
              <input type="checkbox" checked={team.tossWon} onChange={e => setTeam({ ...team, tossWon: e.target.checked })} />
              <span className="toggle-track" style={{ "--tc": color }}>
                <span className="toggle-thumb" />
              </span>
              {team.tossWon ? "Won toss" : "Did not win toss"}
            </label>
            {team.tossWon && (
              <div className="toss-choice">
                {["bat", "bowl"].map(c => (
                  <Tag key={c} label={c === "bat" ? "🏏 Elected to Bat" : "🎳 Elected to Bowl"}
                    active={team.tossChoice === c} color={color}
                    onClick={() => setTeam({ ...team, tossChoice: c })} />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="players-header">
        <span className="field-label">Players ({team.players.length}/11)</span>
        {team.players.length < 11 && (
          <button className="add-btn" style={{ "--tc": color }} onClick={addPlayer}>+ Add Player</button>
        )}
      </div>

      <div className="players-list">
        {team.players.map((p, i) => (
          <PlayerEditor key={p.id} player={p} teamColor={color}
            onChange={np => updatePlayer(i, np)}
            onRemove={() => removePlayer(i)} />
        ))}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
//  RESULT SCREEN
// ─────────────────────────────────────────────────────────────
function ResultScreen({ result, state }) {
  const { pA, pB, sA, sB, confidence, confColor, winner, winnerProb,
    factors, risks, matchups, breakdown } = result;
  const { teamA, teamB } = state;
  const CA = "#f97316", CB = "#38bdf8";

  const [animDone, setAnimDone] = useState(false);
  useEffect(() => { const t = setTimeout(() => setAnimDone(true), 100); return () => clearTimeout(t); }, []);

  return (
    <div className="result-screen">
      {/* WIN PROBABILITY */}
      <div className="result-hero">
        <div className="rh-label">PREDICTED WINNER</div>
        <div className="rh-winner" style={{ color: pA >= pB ? CA : CB }}>
          {winner}
        </div>
        <div className="rh-prob">{winnerProb.toFixed(1)}% win probability</div>
        <div className="confidence-badge" style={{ background: confColor + "22", border: `1px solid ${confColor}`, color: confColor }}>
          {confidence} Confidence
        </div>

        <div className="prob-track-wrap">
          <div className="pt-names">
            <span style={{ color: CA }}>{teamA.name || "Team A"}</span>
            <span style={{ color: CB }}>{teamB.name || "Team B"}</span>
          </div>
          <div className="prob-track">
            <div className="pt-a" style={{ width: animDone ? `${pA}%` : "50%", background: `linear-gradient(90deg, ${CA}, #fbbf24)` }} />
            <div className="pt-b" style={{ width: animDone ? `${pB}%` : "50%", background: `linear-gradient(90deg, #0ea5e9, ${CB})` }} />
          </div>
          <div className="pt-pcts">
            <span style={{ color: CA }}>{pA.toFixed(1)}%</span>
            <span style={{ color: CB }}>{pB.toFixed(1)}%</span>
          </div>
        </div>
      </div>

      {/* SCORE BREAKDOWN */}
      <div className="result-grid2">
        {[
          { label: teamA.name || "Team A", bd: breakdown.A, color: CA },
          { label: teamB.name || "Team B", bd: breakdown.B, color: CB },
        ].map(({ label, bd, color }) => (
          <div key={label} className="bd-card" style={{ "--tc": color }}>
            <div className="bd-card-title" style={{ color }}>{label}</div>
            <StatBar label="Batting Strength" value={bd.bat} color={color} />
            <StatBar label="Bowling Strength" value={bd.bowl} color={color} />
            <StatBar label="Team Balance" value={bd.balance} color={color} />
            <StatBar label="H2H Score" value={bd.h2h} color={color} note={result.h2hAvail ? undefined : "no data"} />
            <StatBar label="Toss Factor" value={bd.toss} color={color} />
          </div>
        ))}
      </div>

      {/* MODEL WEIGHTS */}
      <div className="result-card">
        <div className="rc-title">⚙️ Model Weights Applied</div>
        <div className="weights-grid">
          {Object.entries(WEIGHTS).map(([k, v]) => (
            <div key={k} className="wg-item">
              <div className="wg-bar-track">
                <div className="wg-bar-fill" style={{ width: `${v * 100}%` }} />
              </div>
              <span className="wg-key">{k.replace(/([A-Z])/g, " $1")}</span>
              <span className="wg-val">{(v * 100).toFixed(0)}%</span>
            </div>
          ))}
        </div>
      </div>

      {/* KEY FACTORS */}
      <div className="result-card">
        <div className="rc-title">🔑 Key Factors Influencing Prediction</div>
        <div className="factors-list">
          {factors.map((f, i) => (
            <div key={i} className="factor-item">
              <span className="factor-icon">{f.icon}</span>
              <span>{f.text}</span>
            </div>
          ))}
        </div>
      </div>

      {/* PLAYER MATCHUPS */}
      {matchups.length > 0 && (
        <div className="result-card">
          <div className="rc-title">⚔️ Key Player Matchups</div>
          {matchups.map((m, i) => (
            <div key={i} className="matchup-row">
              <span className="mu-bat" style={{ color: CA }}>{m.bat || "—"}</span>
              <span className="mu-vs">vs</span>
              <span className="mu-bowl" style={{ color: CB }}>{m.bowl || "—"}</span>
              <span className="mu-note">{m.note}</span>
            </div>
          ))}
        </div>
      )}

      {/* PLAYER INSIGHTS */}
      <div className="result-card">
        <div className="rc-title">👥 Player Score Contributions</div>
        <div className="pi-cols">
          {[
            { team: state.teamA, insights: sA.playerInsights, color: CA },
            { team: state.teamB, insights: sB.playerInsights, color: CB },
          ].map(({ team, insights, color }) => (
            <div key={team.name}>
              <div className="pi-team-name" style={{ color }}>{team.name || "Team"}</div>
              {insights.map((p, i) => (
                <div key={i} className="pi-player">
                  <div className="pi-name">{p.name || `Player ${i+1}`}
                    <span className="pi-role">{p.role}</span>
                    {p.dataPoints === 0 && <span className="pi-no-data">no data</span>}
                  </div>
                  {p.batComposite != null && (
                    <div className="pi-mini-bar">
                      <span className="pi-mini-label">Bat</span>
                      <div className="pi-mini-track">
                        <div style={{ width: `${clamp(p.batComposite)}%`, background: color }} className="pi-mini-fill" />
                      </div>
                      <span className="pi-mini-val">{p.batComposite.toFixed(0)}</span>
                    </div>
                  )}
                  {p.bowlComposite != null && (
                    <div className="pi-mini-bar">
                      <span className="pi-mini-label">Bowl</span>
                      <div className="pi-mini-track">
                        <div style={{ width: `${clamp(p.bowlComposite)}%`, background: color }} className="pi-mini-fill" />
                      </div>
                      <span className="pi-mini-val">{p.bowlComposite.toFixed(0)}</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* RISKS */}
      {risks.length > 0 && (
        <div className="result-card risk-card">
          <div className="rc-title">⚠️ Risk & Uncertainty Factors</div>
          {risks.map((r, i) => (
            <div key={i} className="risk-item">
              <span className="risk-dot" />
              {r}
            </div>
          ))}
          <div className="risk-footer">
            Prediction accuracy improves with more complete player data across all categories.
          </div>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
//  MAIN APP
// ─────────────────────────────────────────────────────────────
export default function App() {
  const [step, setStep] = useState(0);
  const [data, setData] = useState(INIT);
  const [result, setResult] = useState(null);
  const topRef = useRef(null);

  const setTeamA = (t) => setData(d => ({ ...d, teamA: t }));
  const setTeamB = (t) => setData(d => ({ ...d, teamB: t }));

  const goTo = (s) => { setStep(s); topRef.current?.scrollIntoView({ behavior: "smooth" }); };

  const predict = () => {
    const r = runPrediction(data);
    setResult(r);
    goTo(4);
  };

  const CA = "#f97316", CB = "#38bdf8";

  return (
    <div className="app" ref={topRef}>
      <div className="bg-noise" />

      {/* ── HEADER ── */}
      <header className="app-header">
        <div className="logo">
          <span className="logo-icon">🏏</span>
          <div>
            <div className="logo-title">CRICLYTICS</div>
            <div className="logo-sub">Manual-Input Match Prediction Engine</div>
          </div>
        </div>
        {result && step === 4 && (
          <button className="reset-btn" onClick={() => { setResult(null); goTo(0); }}>
            ↺ New Match
          </button>
        )}
      </header>

      {/* ── STEP NAV ── */}
      <nav className="step-nav">
        {STEPS.map((s, i) => (
          <button key={s.id}
            className={`step-pill ${i === step ? "active" : ""} ${i < step ? "done" : ""}`}
            onClick={() => i < step || (i === 4 && result) ? goTo(i) : null}
          >
            <span className="sp-icon">{i < step ? "✓" : s.icon}</span>
            <span className="sp-label">{s.label}</span>
          </button>
        ))}
      </nav>

      {/* ── STEP CONTENT ── */}
      <main className="main-content">

        {/* STEP 0 – match info */}
        {step === 0 && (
          <div className="step-panel">
            <h2 className="step-title">Match Information</h2>
            <div className="form-grid">
              <Field label="Match Title / Description" hint="optional">
                <Input value={data.matchTitle} onChange={v => setData(d => ({ ...d, matchTitle: v }))} placeholder="e.g. IPL 2025 Final" />
              </Field>
              <Field label="Venue / Stadium" hint="optional">
                <Input value={data.venue} onChange={v => setData(d => ({ ...d, venue: v }))} placeholder="e.g. Wankhede Stadium, Mumbai" />
              </Field>
            </div>
            <div className="form-grid">
              <Field label="H2H — Team A Wins" hint="optional">
                <Input value={data.h2hA} onChange={v => setData(d => ({ ...d, h2hA: v }))} placeholder="e.g. 7" type="number" min="0" />
              </Field>
              <Field label="H2H — Team B Wins" hint="optional">
                <Input value={data.h2hB} onChange={v => setData(d => ({ ...d, h2hB: v }))} placeholder="e.g. 5" type="number" min="0" />
              </Field>
              <Field label="H2H — Total Matches" hint="optional">
                <Input value={data.h2hTotal} onChange={v => setData(d => ({ ...d, h2hTotal: v }))} placeholder="e.g. 12" type="number" min="1" />
              </Field>
            </div>
            <div className="step-nav-btns">
              <button className="btn-primary" onClick={() => goTo(1)}>Next: Team A →</button>
            </div>
          </div>
        )}

        {/* STEP 1 – team A */}
        {step === 1 && (
          <div className="step-panel">
            <h2 className="step-title" style={{ color: CA }}>🔴 Team A Data</h2>
            <TeamEditor team={data.teamA} setTeam={setTeamA} color={CA} />
            <div className="step-nav-btns">
              <button className="btn-ghost" onClick={() => goTo(0)}>← Back</button>
              <button className="btn-primary" onClick={() => goTo(2)}>Next: Team B →</button>
            </div>
          </div>
        )}

        {/* STEP 2 – team B */}
        {step === 2 && (
          <div className="step-panel">
            <h2 className="step-title" style={{ color: CB }}>🔵 Team B Data</h2>
            <TeamEditor team={data.teamB} setTeam={setTeamB} color={CB} />
            <div className="step-nav-btns">
              <button className="btn-ghost" onClick={() => goTo(1)}>← Back</button>
              <button className="btn-primary" onClick={() => goTo(3)}>Next: Conditions →</button>
            </div>
          </div>
        )}

        {/* STEP 3 – conditions */}
        {step === 3 && (
          <div className="step-panel">
            <h2 className="step-title">🌦️ Match Conditions</h2>
            <Field label="Pitch Report">
              <div className="tag-group">
                {Object.entries(PITCH_PROFILES).map(([k, v]) => (
                  <Tag key={k} label={`${v.icon} ${v.label}`}
                    active={data.pitchType === k} color="#f59e0b"
                    onClick={() => setData(d => ({ ...d, pitchType: k }))} />
                ))}
              </div>
            </Field>
            <Field label="Weather / Dew Conditions">
              <div className="tag-group">
                {Object.entries(WEATHER_PROFILES).map(([k, v]) => (
                  <Tag key={k} label={`${v.icon} ${v.label}`}
                    active={data.weather === k} color="#38bdf8"
                    onClick={() => setData(d => ({ ...d, weather: k }))} />
                ))}
              </div>
            </Field>
            <div className="conditions-summary">
              <div className="cs-item">
                <span>Pitch:</span>
                <strong>{PITCH_PROFILES[data.pitchType]?.icon} {PITCH_PROFILES[data.pitchType]?.label}</strong>
              </div>
              <div className="cs-item">
                <span>Weather:</span>
                <strong>{WEATHER_PROFILES[data.weather]?.icon} {WEATHER_PROFILES[data.weather]?.label}</strong>
              </div>
              <div className="cs-item">
                <span>Bat adjustment:</span>
                <strong style={{ color: (PITCH_PROFILES[data.pitchType]?.batAdj || 0) > 0 ? "#22c55e" : "#ef4444" }}>
                  {((PITCH_PROFILES[data.pitchType]?.batAdj || 0) * 100).toFixed(0)}%
                </strong>
              </div>
              <div className="cs-item">
                <span>Bowl adjustment:</span>
                <strong style={{ color: (PITCH_PROFILES[data.pitchType]?.bowlAdj || 0) > 0 ? "#22c55e" : "#ef4444" }}>
                  {((PITCH_PROFILES[data.pitchType]?.bowlAdj || 0) * 100).toFixed(0)}%
                </strong>
              </div>
            </div>
            <div className="step-nav-btns">
              <button className="btn-ghost" onClick={() => goTo(2)}>← Back</button>
              <button className="btn-predict" onClick={predict}>⚡ Generate Prediction</button>
            </div>
          </div>
        )}

        {/* STEP 4 – result */}
        {step === 4 && result && (
          <ResultScreen result={result} state={data} />
        )}
      </main>

      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Rajdhani:wght@400;500;600;700&family=Outfit:wght@300;400;500;600&display=swap');

        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
        :root {
          --bg: #060a0f;
          --s1: #0d1117;
          --s2: #111820;
          --border: #1e2a38;
          --text: #e2e8f0;
          --muted: #64748b;
          --accent: #f59e0b;
        }
        body { background: var(--bg); }
        .app {
          min-height: 100vh; background: var(--bg); color: var(--text);
          font-family: 'Outfit', sans-serif;
          max-width: 900px; margin: 0 auto; padding: 0 16px 80px;
          position: relative;
        }
        .bg-noise {
          position: fixed; inset: 0; pointer-events: none; z-index: 0; opacity: .03;
          background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
        }
        .app > * { position: relative; z-index: 1; }

        /* header */
        .app-header {
          display: flex; align-items: center; justify-content: space-between;
          padding: 24px 0 20px; border-bottom: 1px solid var(--border);
          margin-bottom: 24px;
        }
        .logo { display: flex; align-items: center; gap: 14px; }
        .logo-icon { font-size: 42px; }
        .logo-title {
          font-family: 'Rajdhani', sans-serif; font-size: 2.2rem; font-weight: 700;
          letter-spacing: 4px;
          background: linear-gradient(135deg, #f59e0b, #f97316);
          -webkit-background-clip: text; -webkit-text-fill-color: transparent;
          line-height: 1;
        }
        .logo-sub { color: var(--muted); font-size: .78rem; letter-spacing: 1px; margin-top: 2px; }
        .reset-btn {
          background: var(--s2); border: 1px solid var(--border); color: var(--muted);
          padding: 8px 16px; border-radius: 8px; cursor: pointer; font-family: 'Outfit', sans-serif;
          font-size: .85rem; transition: all .2s;
        }
        .reset-btn:hover { color: var(--text); border-color: #374151; }

        /* step nav */
        .step-nav {
          display: flex; gap: 6px; margin-bottom: 28px; overflow-x: auto; padding-bottom: 4px;
        }
        .step-pill {
          display: flex; align-items: center; gap: 6px;
          padding: 8px 14px; border-radius: 10px;
          border: 1px solid var(--border); background: var(--s1);
          color: var(--muted); font-family: 'Outfit', sans-serif; font-size: .82rem;
          cursor: default; white-space: nowrap; transition: all .2s; flex-shrink: 0;
        }
        .step-pill.active {
          border-color: #f59e0b; color: #f59e0b; background: rgba(245,158,11,.08);
        }
        .step-pill.done { color: #22c55e; border-color: #22c55e33; cursor: pointer; }
        .step-pill.done:hover { background: rgba(34,197,94,.06); }
        .sp-icon { font-size: 1rem; }
        .sp-label { font-weight: 500; }

        /* panels */
        .step-panel { animation: fadeIn .3s ease; }
        @keyframes fadeIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }

        .step-title {
          font-family: 'Rajdhani', sans-serif; font-size: 1.6rem; font-weight: 600;
          letter-spacing: 2px; margin-bottom: 24px;
        }

        /* forms */
        .form-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 16px; margin-bottom: 16px; }
        .field { display: flex; flex-direction: column; gap: 4px; }
        .field-label { font-size: .75rem; text-transform: uppercase; letter-spacing: 1px; color: var(--muted); font-weight: 500; }
        .field-hint { font-size: .7rem; color: #374151; }
        .inp {
          background: var(--s2); border: 1px solid var(--border);
          color: var(--text); border-radius: 8px; padding: 9px 12px;
          font-family: 'Outfit', sans-serif; font-size: .9rem; outline: none;
          transition: border-color .2s; width: 100%;
        }
        .inp:focus { border-color: #f59e0b; }
        .inp::placeholder { color: #374151; }

        /* tags */
        .tag-group { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 4px; }
        .tag {
          padding: 7px 14px; border-radius: 8px; border: 1px solid var(--border);
          background: var(--s2); color: var(--muted); font-family: 'Outfit', sans-serif;
          font-size: .82rem; cursor: pointer; transition: all .2s;
        }
        .tag:hover { border-color: #374151; color: var(--text); }
        .tag.tag-active {
          background: color-mix(in srgb, var(--tc, #f59e0b) 12%, transparent);
          border-color: var(--tc, #f59e0b); color: var(--tc, #f59e0b); font-weight: 600;
        }

        /* toss */
        .toss-panel { margin-bottom: 8px; }
        .toss-inner { margin-top: 8px; display: flex; flex-direction: column; gap: 10px; }
        .toggle-label { display: flex; align-items: center; gap: 10px; cursor: pointer; font-size: .9rem; }
        .toggle-label input { display: none; }
        .toggle-track {
          width: 40px; height: 22px; border-radius: 11px; background: #1e2a38;
          position: relative; transition: background .2s;
        }
        input:checked + .toggle-track { background: var(--tc, #f59e0b); }
        .toggle-thumb {
          position: absolute; width: 16px; height: 16px; border-radius: 50%;
          background: white; top: 3px; left: 3px; transition: transform .2s;
        }
        input:checked + .toggle-track .toggle-thumb { transform: translateX(18px); }
        .toss-choice { display: flex; gap: 8px; flex-wrap: wrap; }
        .section-row { margin-bottom: 16px; }

        /* player editor */
        .players-header { display: flex; justify-content: space-between; align-items: center; margin: 20px 0 12px; }
        .add-btn {
          padding: 6px 14px; border-radius: 8px; background: transparent;
          border: 1px dashed var(--tc, #f59e0b); color: var(--tc, #f59e0b);
          font-family: 'Outfit', sans-serif; font-size: .82rem; cursor: pointer; transition: all .2s;
        }
        .add-btn:hover { background: color-mix(in srgb, var(--tc, #f59e0b) 8%, transparent); }
        .players-list { display: flex; flex-direction: column; gap: 8px; }
        .pe {
          border: 1px solid var(--tc, var(--border));
          border-radius: 12px; overflow: hidden;
          border-left-width: 3px;
        }
        .pe-header {
          display: flex; align-items: center; justify-content: space-between;
          padding: 12px 14px; background: var(--s1); cursor: pointer;
        }
        .pe-title { display: flex; align-items: center; gap: 10px; flex: 1; min-width: 0; flex-wrap: wrap; gap: 8px; }
        .pe-arrow { color: var(--muted); font-size: .75rem; width: 12px; }
        .pe-name-inp {
          background: transparent; border: none; border-bottom: 1px solid var(--border);
          color: var(--text); font-family: 'Outfit', sans-serif; font-size: .95rem;
          padding: 2px 0; outline: none; width: 160px;
        }
        .pe-name-inp::placeholder { color: var(--muted); }
        .pe-role-tabs { display: flex; gap: 4px; }
        .pe-role {
          padding: 3px 10px; border-radius: 6px; border: 1px solid var(--border);
          background: transparent; color: var(--muted); font-size: .75rem;
          font-family: 'Outfit', sans-serif; cursor: pointer; transition: all .15s;
        }
        .pe-role.active { background: var(--tc, #f59e0b); border-color: var(--tc, #f59e0b); color: #000; font-weight: 600; }
        .pe-remove {
          background: rgba(239,68,68,.12); border: 1px solid rgba(239,68,68,.2);
          color: #ef4444; border-radius: 6px; padding: 3px 8px; font-size: .75rem; cursor: pointer;
        }
        .pe-body { padding: 16px; background: var(--s2); }
        .pe-section { margin-bottom: 16px; }
        .pe-sec-title { font-size: .75rem; text-transform: uppercase; letter-spacing: 1px; color: var(--muted); margin-bottom: 10px; }
        .last5-row { display: flex; gap: 6px; margin-bottom: 10px; }
        .l5-inp {
          flex: 1; min-width: 0; padding: 8px 4px; background: var(--s1);
          border: 1px solid var(--border); border-radius: 6px; color: var(--text);
          text-align: center; font-family: 'Outfit', sans-serif; font-size: .85rem; outline: none;
        }
        .l5-inp:focus { border-color: var(--tc, #f59e0b); }
        .pe-grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }

        /* conditions summary */
        .conditions-summary {
          background: var(--s2); border: 1px solid var(--border); border-radius: 10px;
          padding: 16px; display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 20px;
        }
        .cs-item { display: flex; flex-direction: column; gap: 3px; font-size: .85rem; }
        .cs-item span { color: var(--muted); }
        .cs-item strong { font-size: 1rem; }

        /* buttons */
        .step-nav-btns { display: flex; gap: 12px; margin-top: 28px; }
        .btn-primary, .btn-ghost, .btn-predict {
          padding: 12px 28px; border-radius: 10px; font-family: 'Outfit', sans-serif;
          font-size: .95rem; font-weight: 600; cursor: pointer; transition: all .2s;
        }
        .btn-primary {
          background: linear-gradient(135deg, #f59e0b, #f97316);
          border: none; color: #000; letter-spacing: .5px;
        }
        .btn-primary:hover { opacity: .9; transform: translateY(-1px); }
        .btn-ghost {
          background: transparent; border: 1px solid var(--border); color: var(--muted);
        }
        .btn-ghost:hover { color: var(--text); border-color: #374151; }
        .btn-predict {
          background: linear-gradient(135deg, #f59e0b, #f97316);
          border: none; color: #000; letter-spacing: 1px; font-size: 1rem;
          padding: 14px 36px; box-shadow: 0 0 30px rgba(245,158,11,.3);
        }
        .btn-predict:hover { box-shadow: 0 0 40px rgba(245,158,11,.5); transform: translateY(-1px); }

        /* ── RESULT SCREEN ── */
        .result-screen { animation: fadeIn .4s ease; }
        .result-hero {
          background: linear-gradient(135deg, #0d1117, #111820);
          border: 1px solid #1e2a38; border-radius: 16px;
          padding: 32px; text-align: center; margin-bottom: 20px;
        }
        .rh-label { font-size: .7rem; text-transform: uppercase; letter-spacing: 3px; color: var(--muted); margin-bottom: 10px; }
        .rh-winner {
          font-family: 'Rajdhani', sans-serif; font-size: 3rem; font-weight: 700;
          letter-spacing: 3px; line-height: 1; margin-bottom: 8px;
        }
        .rh-prob { font-size: 1.1rem; color: var(--muted); margin-bottom: 14px; }
        .confidence-badge {
          display: inline-block; padding: 5px 16px; border-radius: 20px;
          font-size: .82rem; font-weight: 600; letter-spacing: 1px; margin-bottom: 24px;
        }
        .prob-track-wrap { max-width: 500px; margin: 0 auto; }
        .pt-names { display: flex; justify-content: space-between; font-size: .9rem; font-weight: 600; margin-bottom: 8px; }
        .prob-track {
          display: flex; height: 24px; border-radius: 12px; overflow: hidden; background: #1e2a38;
        }
        .pt-a, .pt-b { transition: width 1s cubic-bezier(.4,0,.2,1); }
        .pt-pcts { display: flex; justify-content: space-between; font-size: .85rem; margin-top: 6px; font-weight: 600; }

        /* score breakdown cards */
        .result-grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 16px; }
        @media (max-width: 560px) { .result-grid2 { grid-template-columns: 1fr; } }
        .bd-card {
          background: var(--s1); border: 1px solid var(--tc, var(--border));
          border-top-width: 2px; border-radius: 12px; padding: 18px;
        }
        .bd-card-title { font-family: 'Rajdhani', sans-serif; font-size: 1.1rem; font-weight: 600; letter-spacing: 2px; margin-bottom: 14px; }

        /* stat bars */
        .stat-bar-row { margin-bottom: 10px; }
        .sb-top { display: flex; justify-content: space-between; font-size: .8rem; margin-bottom: 4px; }
        .sb-label { color: var(--muted); }
        .sb-val { font-weight: 700; }
        .sb-track { height: 6px; background: #1e2a38; border-radius: 3px; overflow: hidden; }
        .sb-fill { height: 100%; border-radius: 3px; transition: width .8s ease; }
        .sb-note { font-size: .68rem; color: #374151; }

        /* weight grid */
        .result-card {
          background: var(--s1); border: 1px solid var(--border);
          border-radius: 12px; padding: 20px; margin-bottom: 16px;
        }
        .rc-title { font-family: 'Rajdhani', sans-serif; font-size: 1rem; font-weight: 600;
          letter-spacing: 2px; color: #f59e0b; margin-bottom: 16px; text-transform: uppercase; }
        .weights-grid { display: flex; flex-direction: column; gap: 8px; }
        .wg-item { display: flex; align-items: center; gap: 10px; }
        .wg-bar-track { width: 80px; height: 6px; background: #1e2a38; border-radius: 3px; overflow: hidden; flex-shrink: 0; }
        .wg-bar-fill { height: 100%; background: linear-gradient(90deg, #f59e0b, #f97316); border-radius: 3px; }
        .wg-key { flex: 1; font-size: .8rem; color: var(--muted); text-transform: capitalize; }
        .wg-val { font-size: .8rem; color: #f59e0b; font-weight: 700; width: 32px; text-align: right; }

        /* factors */
        .factors-list { display: flex; flex-direction: column; gap: 10px; }
        .factor-item {
          display: flex; align-items: flex-start; gap: 10px; font-size: .9rem;
          background: #111820; border-radius: 8px; padding: 10px 14px;
          border-left: 3px solid #f59e0b33;
        }
        .factor-icon { font-size: 1.1rem; flex-shrink: 0; }

        /* matchups */
        .matchup-row {
          display: flex; align-items: center; gap: 10px; font-size: .9rem;
          background: #111820; border-radius: 8px; padding: 10px 14px; margin-bottom: 8px;
          flex-wrap: wrap;
        }
        .mu-bat, .mu-bowl { font-weight: 600; }
        .mu-vs { color: var(--muted); font-size: .75rem; }
        .mu-note { color: var(--muted); font-size: .78rem; margin-left: auto; }

        /* player insights */
        .pi-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; }
        @media (max-width: 560px) { .pi-cols { grid-template-columns: 1fr; } }
        .pi-team-name { font-family: 'Rajdhani', sans-serif; font-size: .95rem; font-weight: 600; letter-spacing: 2px; margin-bottom: 12px; }
        .pi-player { margin-bottom: 12px; }
        .pi-name { font-size: .88rem; font-weight: 600; margin-bottom: 5px; display: flex; align-items: center; gap: 8px; }
        .pi-role { font-size: .68rem; background: #1e2a38; border-radius: 4px; padding: 1px 6px; color: var(--muted); text-transform: uppercase; letter-spacing: 1px; }
        .pi-no-data { font-size: .68rem; background: rgba(239,68,68,.1); border-radius: 4px; padding: 1px 6px; color: #ef4444; }
        .pi-mini-bar { display: flex; align-items: center; gap: 6px; margin-bottom: 3px; }
        .pi-mini-label { font-size: .68rem; color: var(--muted); width: 24px; }
        .pi-mini-track { flex: 1; height: 5px; background: #1e2a38; border-radius: 3px; overflow: hidden; }
        .pi-mini-fill { height: 100%; border-radius: 3px; transition: width .6s ease; }
        .pi-mini-val { font-size: .72rem; color: var(--muted); width: 24px; text-align: right; }

        /* risks */
        .risk-card { border-color: rgba(239,68,68,.25); }
        .risk-item { display: flex; align-items: flex-start; gap: 10px; font-size: .85rem; color: #fca5a5; margin-bottom: 8px; }
        .risk-dot { width: 6px; height: 6px; border-radius: 50%; background: #ef4444; flex-shrink: 0; margin-top: 6px; }
        .risk-footer { font-size: .75rem; color: var(--muted); border-top: 1px solid var(--border); margin-top: 12px; padding-top: 10px; }
      `}</style>
    </div>
  );
}
