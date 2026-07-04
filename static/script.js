/* ============================================================
   FACTLENS — script.js
   Vanilla JS. Talks to POST /api/analyze and renders the result.
   The backend's exact field names aren't fixed, so the response
   mapper (normalizeResponse) probes many likely key spellings and
   degrades gracefully when something is missing.
   ============================================================ */
(function () {
  "use strict";

  /* ---------------- Config ---------------- */
  var MAX_CHARS = 5000;
  var MIN_CHARS = 12;
  var STORAGE_KEY = "factlens.recent.v1";
  var MAX_RECENT = 10;
  var LOADING_MESSAGES = [
    "Reading input\u2026",
    "Extracting claims\u2026",
    "Identifying entities\u2026",
    "Evaluating credibility signals\u2026",
    "Preparing evidence summary\u2026",
    "Generating final report\u2026"
  ];

  /* The six factors the dashboard expects, with key aliases so we can
     match whatever the backend names them. */
  var FACTORS = [
    { key: "fear_language",        label: "Fear Language",        aliases: ["fear", "fearlanguage", "fearmongering", "fearappeal", "fearbased"] },
    { key: "sensational_language", label: "Sensational Language", aliases: ["sensational", "sensationallanguage", "sensationalism", "clickbait", "hype", "hyperbole"] },
    { key: "missing_evidence",     label: "Missing Evidence",     aliases: ["missingevidence", "evidence", "lackofevidence", "noevidence", "unsupported", "missingsources", "lackevidence"] },
    { key: "anonymous_sources",    label: "Anonymous Sources",    aliases: ["anonymous", "anonymoussources", "unnamedsources", "nosources", "sourceanonymity", "unnamed"] },
    { key: "conspiracy_framing",   label: "Conspiracy Framing",   aliases: ["conspiracy", "conspiracyframing", "conspiratorial", "conspiracytheory"] },
    { key: "extraordinary_claims", label: "Extraordinary Claims", aliases: ["extraordinary", "extraordinaryclaims", "extremeclaims", "implausible", "exaggeration", "exaggerated", "unbelievable"] }
  ];

  /* ---------------- Tiny DOM helpers ---------------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* Strip common Markdown so Gemini's **bold**, *italic*, `code`, #headings,
     [links](url) and bullet markers render as clean, readable plain text. */
  function clean(s) {
    if (s == null) return "";
    var t = String(s);
    t = t.replace(/```[\s\S]*?```/g, function (m) { return m.replace(/```/g, ""); }); // code fences
    t = t.replace(/`([^`]+)`/g, "$1");                  // inline code
    t = t.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1");      // images -> alt
    t = t.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");        // links -> text
    t = t.replace(/(\*\*|__)(.*?)\1/g, "$2");             // bold
    t = t.replace(/(\*|_)(.*?)\1/g, "$2");                // italic
    t = t.replace(/~~(.*?)~~/g, "$1");                    // strikethrough
    t = t.replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, "");        // headings
    t = t.replace(/^[ \t]{0,3}>[ \t]?/gm, "");            // blockquotes
    t = t.replace(/^[ \t]{0,3}([-*+]|\d+\.)[ \t]+/gm, ""); // list bullets
    t = t.replace(/\*\*/g, "");                           // stray bold markers
    t = t.replace(/[ \t]{2,}/g, " ");                     // collapse spaces
    return t.trim();
  }
  function svg(inner) { return '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">' + inner + "</svg>"; }

  /* Inline icon set (no external dependencies) */
  var IC = {
    gauge:  svg('<path d="M5.6 18a9 9 0 1 1 12.8 0"/><path d="M12 14l4-4"/><circle cx="12" cy="14" r="1.5" fill="currentColor" stroke="none"/>'),
    target: svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/>'),
    doc:    svg('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>'),
    list:   svg('<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="4" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="4" cy="18" r="1.2" fill="currentColor" stroke="none"/>'),
    alert:  svg('<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>'),
    check:  svg('<path d="M20 6 9 17l-5-5"/>'),
    shield: svg('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/>'),
    info:   svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="7.6" r="1" fill="currentColor" stroke="none"/>'),
    help:   svg('<circle cx="12" cy="12" r="9"/><path d="M9.3 9.2a2.8 2.8 0 0 1 5.4 1c0 1.9-2.7 2.2-2.7 4.2"/><circle cx="12" cy="17.6" r="1" fill="currentColor" stroke="none"/>'),
    share:  svg('<circle cx="6" cy="12" r="2.4"/><circle cx="17.5" cy="6" r="2.4"/><circle cx="17.5" cy="18" r="2.4"/><path d="M8.1 10.9 15.4 7.1M8.1 13.1l7.3 3.8"/>'),
    layers: svg('<path d="M12 2 2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5M2 12l10 5 10-5"/>'),
    cpu:    svg('<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M1 9h3M1 15h3M20 9h3M20 15h3"/>'),
    text:   svg('<path d="M4 7V5h16v2M9 5v14M7 19h4"/>'),
    clock:  svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
    globe:  svg('<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18z"/>'),
    evidence: svg('<path d="M4 5a2 2 0 0 1 2-2h7v16H6a2 2 0 0 0-2 2z"/><path d="M13 3h5a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2h-5"/>'),
    search: svg('<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>'),
    link:   svg('<path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1.5 1.5"/><path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1.5-1.5"/>'),
    ext:    svg('<path d="M14 4h6v6M20 4l-9 9M9 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3"/>'),
    chevron: svg('<path d="M9 6l6 6-6 6"/>')
  };

  /* ---------------- Value coercion helpers ---------------- */
  function asObject(v) { return (v && typeof v === "object" && !Array.isArray(v)) ? v : null; }

  function num(v) {
    if (v == null) return null;
    if (typeof v === "number") return isFinite(v) ? v : null;
    if (typeof v === "string") {
      var n = parseFloat(v.replace(/[^0-9.\-]/g, ""));
      return isNaN(n) ? null : n;
    }
    return null;
  }

  /* pick: return first present value among candidate keys (exact, then case-insensitive) */
  function pick(obj, keys) {
    if (!obj) return undefined;
    var i, k;
    for (i = 0; i < keys.length; i++) {
      k = keys[i];
      if (obj[k] !== undefined && obj[k] !== null && obj[k] !== "") return obj[k];
    }
    var lower = {};
    for (k in obj) { if (Object.prototype.hasOwnProperty.call(obj, k)) lower[k.toLowerCase()] = obj[k]; }
    for (i = 0; i < keys.length; i++) {
      var v = lower[keys[i].toLowerCase()];
      if (v !== undefined && v !== null && v !== "") return v;
    }
    return undefined;
  }
  function pickAcross(scopes, keys) {
    for (var i = 0; i < scopes.length; i++) {
      var v = pick(scopes[i], keys);
      if (v !== undefined) return v;
    }
    return undefined;
  }
  function pickStr(scopes, keys) {
    var v = pickAcross(scopes, keys);
    if (v == null) return "";
    if (typeof v === "string") return clean(v.trim());
    if (typeof v === "number") return String(v);
    return "";
  }

  function to100(v) { /* normalize a 0-1 or 0-100 value to an integer 0..100 */
    if (v == null) return null;
    var n = Number(v);
    if (!isFinite(n)) return null;
    if (n > 0 && n <= 1) n = n * 100;
    n = Math.round(n);
    return Math.max(0, Math.min(100, n));
  }
  function to01(v) { /* normalize to a 0..1 fraction for bar widths */
    if (v == null) return null;
    var n = Number(v);
    if (!isFinite(n)) return null;
    if (n > 1) n = n / 100;
    return Math.max(0, Math.min(1, n));
  }

  function titleCase(s) { return String(s).replace(/[_-]+/g, " ").replace(/\b\w/g, function (c) { return c.toUpperCase(); }); }
  function capitalize(s) { s = String(s || ""); return s.charAt(0).toUpperCase() + s.slice(1); }

  /* Convert any list-ish value into an array of clean strings */
  function toList(v) {
    if (v == null) return [];
    var arr;
    if (Array.isArray(v)) {
      arr = v;
    } else if (typeof v === "string") {
      var parts = v.split(/\r?\n|\u2022|;|(?:^|\s)[-*]\s+/).map(function (s) { return s.trim(); }).filter(Boolean);
      arr = parts.length > 1 ? parts : [v.trim()];
    } else if (typeof v === "object") {
      arr = Object.keys(v).map(function (k) { return v[k]; });
    } else {
      arr = [v];
    }
    return arr.map(itemToText).filter(Boolean);
  }
  function itemToText(it) {
    if (it == null) return "";
    if (typeof it === "string") return clean(it.trim());
    if (typeof it === "number" || typeof it === "boolean") return String(it);
    if (typeof it === "object") {
      var t = pick(it, ["text", "claim", "label", "title", "name", "message", "description", "signal", "value", "point", "suggestion", "step", "reason", "detail"]);
      if (t != null) return clean(String(t).trim());
      var vals = [];
      for (var k in it) { if (typeof it[k] === "string") vals.push(it[k]); }
      return clean(vals.join(" \u2014 ").trim());
    }
    return String(it);
  }
  function listFrom(scopes, keys) { return toList(pickAcross(scopes, keys)); }

  function deriveLevel(score) {
    if (score == null) return "Unrated";
    if (score < 34) return "Low";
    if (score < 67) return "Medium";
    return "High";
  }
  /* Reduce a level string and/or score to one of: low | med | high | none */
  function levelClass(level, score) {
    var s = (level || "").toLowerCase();
    if (/(^|\b)(low|safe|credible|reliable|minimal|trustworthy|clear)\b/.test(s)) return "low";
    if (/(^|\b)(high|severe|danger|critical|fake|false|misinfo|misleading)\b/.test(s) || /very high/.test(s)) return "high";
    if (/(^|\b)(med|moderate|mixed|caution|uncertain|some|elevated)\b/.test(s)) return "med";
    if (score != null) { if (score < 34) return "low"; if (score < 67) return "med"; return "high"; }
    return "none";
  }
  function labelToPercent(s) {
    s = (s || "").toLowerCase();
    if (/high|strong|very/.test(s)) return 90;
    if (/medium|moderate|mid/.test(s)) return 65;
    if (/low|weak/.test(s)) return 35;
    return null;
  }

  /* ---------------- Response normalization ---------------- */
  function normalizeResponse(raw) {
    var root = asObject(raw) || {};
    var analysis = asObject(root.analysis) || {};
    var risk = asObject(root.risk) || {};
    var metadata = asObject(root.metadata) || asObject(root.meta) || {};
    var scopes = [analysis, risk, root, asObject(root.result) || {}, asObject(root.data) || {}];

    /* Risk score */
    var scoreRaw = num(pick(risk, ["score", "risk_score", "value", "overall", "overall_score", "points", "rating", "risk"]));
    if (scoreRaw == null) scoreRaw = num(pickAcross([root, analysis], ["risk_score", "riskScore", "score", "overall_risk"]));
    var riskScore = scoreRaw == null ? null : to100(scoreRaw);

    /* Risk level */
    var riskLevel = pickStr([risk, root, analysis], ["level", "risk_level", "label", "category", "rating", "severity", "verdict", "classification", "risk_label"]);
    if (!riskLevel && riskScore != null) riskLevel = deriveLevel(riskScore);
    var lvlKey = levelClass(riskLevel, riskScore);

    /* Confidence */
    var confRaw = pickAcross(scopes, ["confidence", "confidence_score", "certainty", "confidence_level", "conf"]);
    var confidence = null, confidenceLabel = null;
    if (typeof confRaw === "number") {
      confidence = to100(confRaw);
    } else if (typeof confRaw === "string") {
      if (/\d/.test(confRaw)) {
        confidence = to100(num(confRaw));
      } else {
        confidenceLabel = titleCase(confRaw);
        confidence = labelToPercent(confRaw);
      }
    }

    /* Summary */
    var summary = pickStr(scopes, ["summary", "analysis_summary", "explanation", "reasoning", "overview", "assessment", "analysis_text", "description", "verdict_summary", "conclusion", "detail", "details", "text"]);

    /* Lists */
    var claims = listFrom(scopes, ["claims", "extracted_claims", "key_claims", "main_claims", "statements", "claims_list"]);
    var warnings = listFrom(scopes, ["warning_signals", "warnings", "red_flags", "red_flag", "risk_signals", "negative_signals", "concerns", "issues", "warning"]);
    var credibility = listFrom(scopes, ["credibility_signals", "credible_signals", "positive_signals", "green_flags", "strengths", "supporting_signals", "trust_signals", "credibility"]);
    var suggestions = listFrom(scopes, ["verification_suggestions", "suggestions", "recommendations", "verification_steps", "next_steps", "how_to_verify", "tips", "actions", "checklist", "verify"]);

    /* Factors */
    var factors = normalizeFactors(scopes);

    /* Evidence summary, supporting sources, entities — consumed from the
       backend when present; otherwise rendered as elegant placeholders (#16). */
    var evidence = normalizeEvidence(scopes);
    var sources = normalizeSources(scopes);
    var entities = normalizeEntities(scopes);

    /* Metadata for chips */
    var meta = {
      model: pickStr([metadata, root, analysis], ["model", "engine", "model_name", "provider", "llm"]),
      timeStr: pickStr([metadata, root], ["processing_time", "time", "latency", "duration", "elapsed", "took"]),
      timeMs: num(pickAcross([metadata, root], ["processing_time_ms", "time_ms", "latency_ms", "elapsed_ms", "duration_ms"])),
      chars: num(pickAcross([metadata, root, analysis], ["length", "char_count", "characters", "chars", "text_length"])),
      words: num(pickAcross([metadata, root, analysis], ["word_count", "words", "num_words"])),
      tokens: num(pickAcross([metadata, root], ["tokens", "token_count", "total_tokens"])),
      lang: pickStr([metadata, root, analysis], ["language", "lang", "detected_language"])
    };

    return {
      riskScore: riskScore,
      riskLevel: riskLevel || (riskScore != null ? deriveLevel(riskScore) : "Unrated"),
      levelKey: lvlKey,
      confidence: confidence,
      confidenceLabel: confidenceLabel,
      summary: summary,
      claims: claims,
      warnings: warnings,
      credibility: credibility,
      suggestions: suggestions,
      factors: factors,
      evidence: evidence,
      sources: sources,
      entities: entities,
      meta: meta
    };
  }

  function normalizeFactors(scopes) {
    var container = pickAcross(scopes, ["factors", "factor_breakdown", "breakdown", "risk_factors", "components", "signals_breakdown", "factor_scores", "scores"]);
    if (!container) return [];

    var entries = [];
    if (Array.isArray(container)) {
      container.forEach(function (it) {
        if (it == null) return;
        var name = pick(it, ["name", "key", "factor", "label", "id", "type", "title"]) || "";
        entries.push({ name: String(name), data: it });
      });
    } else if (typeof container === "object") {
      for (var k in container) {
        if (Object.prototype.hasOwnProperty.call(container, k)) entries.push({ name: k, data: container[k] });
      }
    } else {
      return [];
    }

    function readMetrics(data) {
      if (data == null) return null;
      if (typeof data === "number") return { score: data, weight: null, contribution: null };
      if (typeof data === "object") {
        return {
          score: num(pick(data, ["score", "value", "raw_score", "intensity", "level", "presence", "amount", "rating"])),
          weight: num(pick(data, ["weight", "importance", "w", "factor_weight"])),
          contribution: num(pick(data, ["contribution", "contrib", "impact", "weighted_score", "points", "effect", "weighted", "contribution_score"]))
        };
      }
      return null;
    }

    function buildFactor(label, m) {
      var contribution = m.contribution;
      if (contribution == null && m.score != null && m.weight != null) contribution = to01(m.score) * to01(m.weight);
      return {
        label: label,
        score: m.score == null ? null : to01(m.score),
        weight: m.weight == null ? null : to01(m.weight),
        contribution: contribution == null ? null : to01(contribution),
        rawScore: m.score,
        rawWeight: m.weight,
        rawContribution: contribution
      };
    }

    function normKey(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]/g, ""); }
    function matchFactor(name, f) {
      var n = normKey(name);
      if (!n) return false;
      if (n === normKey(f.key) || n === normKey(f.label)) return true;
      return f.aliases.some(function (a) { return n.indexOf(a) !== -1 || a.indexOf(n) !== -1; });
    }

    var used = {};
    var result = [];

    /* Canonical factors first, preserving the brief's order */
    FACTORS.forEach(function (f) {
      var idx = -1;
      for (var i = 0; i < entries.length; i++) {
        if (!used[i] && matchFactor(entries[i].name, f)) { idx = i; break; }
      }
      if (idx >= 0) {
        used[idx] = true;
        var m = readMetrics(entries[idx].data) || {};
        result.push(buildFactor(f.label, m));
      }
    });
    /* Any extra factors the backend returned */
    entries.forEach(function (e, i) {
      if (used[i]) return;
      var m = readMetrics(e.data);
      if (!m) return;
      result.push(buildFactor(titleCase(e.name || "Factor"), m));
    });
    return result;
  }

  /* ---- Evidence Summary: consumes backend grounding when present (#2, #16) ---- */
  function normalizeEvidence(scopes) {
    var text = pickStr(scopes, ["evidence_summary", "evidence", "grounding", "public_information",
      "fact_context", "context_summary", "references_summary", "evidence_text", "background"]);
    if (!text) return null;
    var confRaw = pickAcross(scopes, ["evidence_confidence", "grounding_confidence"]);
    return {
      text: text,
      consistency: consistencyLabel(pickStr(scopes, ["consistency", "alignment", "evidence_verdict", "grounding_verdict", "stance"])),
      confidence: typeof confRaw === "number" ? to100(confRaw) : null
    };
  }
  function consistencyLabel(s) {
    s = (s || "").toLowerCase();
    if (/incons|conflict|contradict|disagree|mismatch/.test(s)) return "inconsistent";
    if (/inconclus|unclear|unknown|insufficient|mixed/.test(s)) return "inconclusive";
    if (/consis|align|match|support|agree/.test(s)) return "consistent";
    return "";
  }

  /* ---- Supporting Sources: consumes backend citations when present (#3, #16) ---- */
  function normalizeSources(scopes) {
    var v = pickAcross(scopes, ["sources", "supporting_sources", "references", "citations", "links"]);
    if (!v) return [];
    var arr = Array.isArray(v) ? v : (typeof v === "object" ? Object.keys(v).map(function (k) { return v[k]; }) : []);
    var out = [];
    arr.forEach(function (it) {
      if (it == null) return;
      if (typeof it === "string") { out.push({ name: hostFromUrl(it) || clean(it), url: isUrl(it) ? it : "" }); return; }
      if (typeof it === "object") {
        var url = pick(it, ["url", "link", "href", "source_url"]) || "";
        var name = pick(it, ["name", "title", "source", "publisher", "site", "label"]) || hostFromUrl(url) || "Source";
        out.push({ name: clean(String(name)), url: String(url || "") });
      }
    });
    return out;
  }
  function isUrl(s) { return /^https?:\/\//i.test(String(s)); }
  function hostFromUrl(u) { try { return u && isUrl(u) ? new URL(u).hostname.replace(/^www\./, "") : ""; } catch (e) { return ""; } }

  /* ---- Entities: backend-provided when present, else heuristic at render (#9) ---- */
  function normalizeEntities(scopes) {
    var v = pickAcross(scopes, ["entities", "detected_entities", "named_entities", "key_entities"]);
    if (!v) return [];
    var arr = Array.isArray(v) ? v : (typeof v === "object" ? entObjToArr(v) : []);
    var out = [];
    arr.forEach(function (it) {
      if (it == null) return;
      if (typeof it === "string") { out.push({ type: "Entity", value: clean(it) }); return; }
      if (typeof it === "object") {
        var val = pick(it, ["value", "name", "text", "entity", "mention"]);
        if (val != null) out.push({ type: titleCase(String(pick(it, ["type", "label", "category", "kind"]) || "Entity")), value: clean(String(val)) });
      }
    });
    return out;
  }
  function entObjToArr(o) {
    var out = [];
    for (var k in o) {
      var v = o[k];
      if (Array.isArray(v)) v.forEach(function (x) { out.push({ type: k, value: x }); });
      else out.push({ type: k, value: v });
    }
    return out;
  }
  /* Lightweight, dependency-free entity guesser from a single claim. */
  function detectEntities(text) {
    if (!text) return [];
    var out = [], seen = {};
    function add(type, value) {
      value = String(value).trim();
      var key = value.toLowerCase();
      if (!value || seen[key]) return;
      seen[key] = 1; out.push({ type: type, value: value });
    }
    var quoted = text.match(/[\u201c\u201d"']([^\u201c\u201d"']{2,60})[\u201c\u201d"']/g);
    if (quoted) quoted.forEach(function (m) { add("Title", m.replace(/[\u201c\u201d"']/g, "")); });
    var quant = text.match(/\b\d+(?:[.,]\d+)?\s?(?:\u00b0[CF]|%)/g);
    if (quant) quant.forEach(function (m) { add("Quantity", m); });
    var re = /([A-Z][a-z0-9]+(?:\s+(?:of|the|de|la|von|van|el)\s+[A-Z][a-z0-9]+|\s+[A-Z][a-z0-9]+)*)/g;
    var m;
    while ((m = re.exec(text)) !== null) {
      var phrase = m[1].trim();
      var words = phrase.split(/\s+/);
      var atStart = m.index === 0 || /[.!?]\s*$/.test(text.slice(0, m.index));
      if (words.length === 1 && atStart) continue; // skip sentence-initial single capital (likely sentence case)
      var titleish = /^The\s/.test(phrase) || words.length >= 3 || /\b(?:of|the|in|de|la)\b/i.test(phrase);
      add(titleish ? "Title" : "Entity", phrase);
      if (out.length >= 6) break;
    }
    return out.slice(0, 6);
  }
  function fmtMetric(raw) {
    if (raw == null) return "\u2014";
    var n = Number(raw);
    if (!isFinite(n)) return "\u2014";
    return Math.abs(n) <= 1 ? n.toFixed(2) : String(Math.round(n));
  }
  function fmtSigned(raw) {
    if (raw == null) return "\u2014";
    var n = Number(raw);
    if (!isFinite(n)) return "\u2014";
    var s = Math.abs(n) <= 1 ? n.toFixed(2) : String(Math.round(n));
    return (n > 0 ? "+" : "") + s;
  }

  /* ---------------- Element references ---------------- */
  var elInput, elError, elCharCount, elAnalyzeBtn, elDash, elMeta;
  var lastResult = null;     // { data, input }
  var analyzing = false;

  /* ---------------- Analysis flow ---------------- */
  function AppError(message) { this.name = "AppError"; this.message = message; }
  AppError.prototype = Object.create(Error.prototype);

  function runAnalysis() {
    if (analyzing) return;
    var text = elInput.value.trim();
    if (text.length < MIN_CHARS) {
      showError("Add a bit more to analyze \u2014 paste at least a full sentence.");
      elInput.focus();
      return;
    }
    hideError();
    analyzing = true;
    setBtnLoading(true);
    startLoading();

    fetch("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ text: text })
    })
      .then(function (res) {
        if (!res.ok) {
          return res.json().catch(function () { return {}; }).then(function (body) {
            var detail = body && (body.error || body.message || body.detail);
            if (res.status === 400 || res.status === 422) throw new AppError(detail || "That text couldn't be analyzed. Try rephrasing or adding more context.");
            if (res.status === 429) throw new AppError(detail || "Too many requests right now. Wait a moment and try again.");
            if (res.status >= 500) throw new AppError(detail || "The analysis service ran into an error. Please try again shortly.");
            throw new AppError(detail || ("Request failed (" + res.status + ")."));
          });
        }
        return res.json();
      })
      .then(function (data) {
        var normalized = normalizeResponse(data);
        return finishLoading().then(function () {
          lastResult = { data: normalized, input: text };
          renderResults(normalized, text);
          saveRecent(text, normalized);
          show("#resultsSection");
          show("#finalCta");
          scrollToEl("#resultsSection");
        });
      })
      .catch(function (err) {
        stopLoading();
        hide("#loadingSection");
        var msg;
        if (err instanceof AppError) {
          msg = err.message;
        } else if (err && err.name === "TypeError") {
          msg = "Couldn't reach the server. Check your connection and try again.";
        } else if (err && err.message) {
          msg = "Something went wrong while analyzing. Please try again.";
        } else {
          msg = "Something went wrong. Please try again.";
        }
        showError(msg);
        toast(msg, "error");
        elInput.focus();
      })
      .then(function () {
        analyzing = false;
        setBtnLoading(false);
      });
  }

  function setBtnLoading(on) {
    elAnalyzeBtn.classList.toggle("is-loading", on);
    elAnalyzeBtn.disabled = on;
    elAnalyzeBtn.setAttribute("aria-busy", String(on));
  }

  /* ---------------- Loading controller ---------------- */
  var loadTimer = null, loadStep = 0;
  function startLoading() {
    hide("#resultsSection");
    hide("#emptyState");
    hide("#finalCta");
    show("#loadingSection");
    var msgEl = $("#loadingMsg");
    var fill = $("#loadingBarFill");
    loadStep = 0;
    msgEl.textContent = LOADING_MESSAGES[0];
    fill.style.width = "0%";
    requestAnimationFrame(function () { fill.style.width = "14%"; });

    loadTimer = setInterval(function () {
      loadStep++;
      var i = loadStep % LOADING_MESSAGES.length;
      msgEl.classList.add("is-fading");
      setTimeout(function () {
        msgEl.textContent = LOADING_MESSAGES[i];
        msgEl.classList.remove("is-fading");
      }, 220);
      var pct = Math.min(88, 14 + loadStep * 18);
      fill.style.width = pct + "%";
    }, 1100);
  }
  function stopLoading() {
    if (loadTimer) { clearInterval(loadTimer); loadTimer = null; }
  }
  function finishLoading() {
    return new Promise(function (resolve) {
      stopLoading();
      var fill = $("#loadingBarFill");
      fill.style.width = "100%";
      setTimeout(function () {
        hide("#loadingSection");
        fill.style.width = "0%";
        resolve();
      }, 420);
    });
  }

  /* ---------------- Rendering ---------------- */

  /* Accessible info tooltip: focusable, announces its text, shows a bubble on hover/focus. */
  function infoTip(text) {
    return '<span class="info-tip" tabindex="0" role="img" aria-label="' + esc(text) + '">' +
      IC.info + '<span class="info-bubble" role="tooltip">' + esc(text) + "</span></span>";
  }

  /* Shareability guidance derived purely from the risk level (frontend-only). */
  function shareInfo(lvl) {
    if (lvl === "high") return { cls: "high", icon: "bad", rec: "Avoid sharing until verified",
      reason: "This claim shows multiple credibility concerns. Confirm it through trusted primary sources before sharing." };
    if (lvl === "med") return { cls: "med", icon: "warn", rec: "Verify before sharing",
      reason: "Some credibility signals need a closer look. Do a quick independent check before passing it on." };
    if (lvl === "low") return { cls: "low", icon: "good", rec: "Low manipulation signals detected",
      reason: "Few credibility concerns were detected. Verification is still recommended for important claims before sharing." };
    return { cls: "neutral", icon: "", rec: "Verify before sharing",
      reason: "There wasn't enough signal to gauge this confidently. Treat it with healthy skepticism and verify." };
  }

  function buildShareabilityCard(d) {
    var s = shareInfo(d.levelKey);
    var card = el("section", "share-card share-" + s.cls);
    card.innerHTML =
      '<div class="d-head"><div class="d-icon ' + s.icon + '">' + IC.share + "</div>" +
        '<div><div class="d-title">Should you share this? ' +
          infoTip("FactLens evaluates credibility signals\u2014not factual truth.") +
        '</div><div class="d-sub">Guidance based on the detected signals</div></div></div>' +
      '<div class="share-rec"><span class="share-flag ' + s.cls + '" aria-hidden="true"></span>' +
        '<span class="share-verdict">' + esc(s.rec) + "</span></div>" +
      '<p class="share-reason">' + esc(s.reason) + "</p>";
    return card;
  }

  /* Positive / warning phrasing per factor for the "Why this score?" card. */
  var FACTOR_PHRASES = {
    "Fear Language":        { ok: "Calm, non-fear-based language",      bad: "Fear-based language detected" },
    "Sensational Language": { ok: "Measured, non-sensational tone",     bad: "Sensational wording detected" },
    "Missing Evidence":     { ok: "Supporting evidence appears present", bad: "Missing supporting evidence" },
    "Anonymous Sources":    { ok: "Named or identifiable sources",       bad: "Relies on anonymous sources" },
    "Conspiracy Framing":   { ok: "No conspiracy-style framing",         bad: "Conspiracy-style framing" },
    "Extraordinary Claims": { ok: "Claim appears plausible",            bad: "Extraordinary claim requires verification" }
  };

  /* Educational tooltip copy for each credibility factor (#12). */
  var FACTOR_INFO = {
    "Fear Language":        "Measures emotionally manipulative or alarmist wording designed to provoke a reaction.",
    "Sensational Language": "Measures hype, clickbait and exaggerated phrasing that overstates the claim.",
    "Missing Evidence":     "Measures how much supporting information \u2014 data, studies, named sources \u2014 accompanies the claim.",
    "Anonymous Sources":    "Measures reliance on unnamed or unverifiable sources rather than identifiable ones.",
    "Conspiracy Framing":   "Measures narrative framing that implies hidden plots or coordinated cover-ups.",
    "Extraordinary Claims": "Measures how far the claim departs from established knowledge, demanding stronger proof."
  };

  function buildWhyScoreCard(d, entities) {
    var rows = [], bad = [], good = [];
    if (entities && entities.length) {
      rows.push({ ok: true, text: "Specific entities identified" });
    }
    (d.factors || []).forEach(function (f) {
      if (f.score == null) return;
      var ph = FACTOR_PHRASES[f.label];
      var isBad = f.score >= 0.5;
      var text = ph ? (isBad ? ph.bad : ph.ok)
                    : (isBad ? f.label + " detected" : "No " + f.label.toLowerCase());
      rows.push({ ok: !isBad, text: text });
      (isBad ? bad : good).push(f.label);
    });
    /* Fall back to the signal lists if the backend sent no factor scores. */
    if (!bad.length && !good.length) {
      (d.warnings || []).forEach(function (w) { rows.push({ ok: false, text: w }); });
      (d.credibility || []).forEach(function (c) { rows.push({ ok: true, text: c }); });
    }
    if (!rows.length) return null;

    var lis = rows.map(function (r) {
      return '<li class="why-item ' + (r.ok ? "ok" : "warn") + '">' +
        (r.ok ? IC.check : IC.alert) + "<span>" + esc(r.text) + "</span></li>";
    }).join("");

    var card = el("section", "");
    card.innerHTML =
      '<div class="d-head"><div class="d-icon">' + IC.help + "</div>" +
        '<div><div class="d-title">Why this score?</div><div class="d-sub">The signals behind the number</div></div></div>' +
      '<ul class="why-list">' + lis + "</ul>" +
      '<div class="why-assessment"><span class="why-assessment-label">Overall assessment</span>' +
        "<p>" + esc(whyAssessment(d, bad, good)) + "</p></div>";
    return card;
  }
  function whyAssessment(d, bad, good) {
    var level = capitalize(d.riskLevel || "Unrated");
    if (!bad.length && good.length) return level + " risk \u2014 no major manipulation signals stood out across the checks.";
    if (bad.length) {
      var top = bad.slice(0, 2).map(function (l) { return l.toLowerCase(); }).join(" and ");
      var calm = good.indexOf("Fear Language") >= 0 && good.indexOf("Sensational Language") >= 0;
      return level + " risk \u2014 driven mainly by " + top + (calm ? ", despite otherwise calm language." : ".");
    }
    return level + " risk \u2014 review the signals above before deciding.";
  }

  function buildDisclaimerCard() {
    var card = el("section", "disclaimer-card");
    card.innerHTML =
      '<div class="disclaimer-inner">' + IC.info +
        "<div><div class=\"disclaimer-title\">About this report</div>" +
        "<p>FactLens evaluates credibility <em>signals</em> using artificial intelligence. It does not determine whether a statement is true or false. Always verify important information using trusted primary sources before making decisions or sharing content.</p></div></div>";
    return card;
  }

  /* ---- Evidence Summary card (#2). Renders grounded data when the backend
     provides it; otherwise an elegant placeholder. Never uses true/false. ---- */
  function buildEvidenceCard(d) {
    var card = el("section", "evidence-card");
    var head = '<div class="d-head"><div class="d-icon">' + IC.evidence + "</div>" +
      '<div><div class="d-title">Evidence Summary ' +
        infoTip("Context from publicly available information. FactLens reports how the claim compares to references \u2014 not whether it is true or false.") +
      '</div><div class="d-sub">How the claim compares to public information</div></div></div>';

    if (d.evidence && d.evidence.text) {
      var c = d.evidence.consistency;
      var label = c === "consistent" ? "Appears consistent with public information"
                : c === "inconsistent" ? "Appears inconsistent with public information"
                : c === "inconclusive" ? "Evidence is currently inconclusive" : "";
      var pillCls = c === "consistent" ? "good" : c === "inconsistent" ? "bad" : "muted";
      var icon = c === "consistent" ? IC.check : c === "inconsistent" ? IC.alert : IC.info;
      card.innerHTML = head +
        (label ? '<div class="evidence-verdict ' + pillCls + '">' + icon + "<span>" + esc(label) + "</span></div>" : "") +
        '<p class="evidence-text">' + esc(d.evidence.text) + "</p>" +
        (d.evidence.confidence != null
          ? '<div class="evidence-conf"><span>Confidence</span><b class="' + confClass(d.evidence.confidence) + '">' + confWord(d.evidence.confidence) + "</b></div>"
          : "");
    } else {
      /* BACKEND INTEGRATION (future): populate from `evidence_summary`,
         `consistency` and `evidence_confidence` once /api/analyze returns them. */
      card.innerHTML = head +
        '<div class="evidence-placeholder">' + IC.search +
          "<div><p class=\"evidence-text\">Evidence grounding is coming soon. A future version will compare this claim against trusted public references \u2014 encyclopedias, official sites and major news \u2014 and summarise whether it <em>appears consistent</em> or <em>inconsistent</em> with available information.</p>" +
          "<p class=\"evidence-note\">Until then, use the Verification Guide below to check it yourself.</p></div></div>";
    }
    return card;
  }
  function confWord(p) { if (p == null) return "\u2014"; if (p >= 80) return "High"; if (p >= 55) return "Medium"; return "Low"; }
  function confClass(p) { if (p == null) return "muted"; if (p >= 80) return "good"; if (p >= 55) return "med"; return "muted"; }

  /* Reference sources FactLens will link once grounding ships (#3). */
  var SOURCE_PRESETS = [
    { name: "Wikipedia" }, { name: "Britannica" }, { name: "Reuters" }, { name: "IMDb" },
    { name: "NASA" }, { name: "WHO" }, { name: "Government sources" }, { name: "Official publisher" }
  ];
  function buildSourcesCard(d) {
    var card = el("section", "sources-card");
    var head = '<div class="d-head"><div class="d-icon">' + IC.link + "</div>" +
      '<div><div class="d-title">Supporting Sources</div><div class="d-sub">Where to corroborate this claim</div></div></div>';
    var hasReal = d.sources && d.sources.length;
    var items = hasReal ? d.sources : SOURCE_PRESETS;
    var cells = items.map(function (s) {
      var name = s.name || hostFromUrl(s.url) || "Source";
      var letter = (name.replace(/[^A-Za-z0-9]/g, "").charAt(0) || "S").toUpperCase();
      if (hasReal && s.url) {
        return '<a class="source-card" href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer">' +
          '<span class="source-badge">' + esc(letter) + "</span>" +
          '<span class="source-body"><span class="source-name">' + esc(name) + "</span>" +
          '<span class="source-host">' + esc(hostFromUrl(s.url) || "open source") + "</span></span>" + IC.ext + "</a>";
      }
      /* BACKEND INTEGRATION (future): replace placeholders with grounded
         citations (name + url) returned under `sources` from /api/analyze. */
      return '<div class="source-card is-soon" aria-disabled="true">' +
        '<span class="source-badge">' + esc(letter) + "</span>" +
        '<span class="source-body"><span class="source-name">' + esc(name) + "</span>" +
        '<span class="source-soon">Available soon</span></span></div>';
    }).join("");
    card.innerHTML = head + '<div class="sources-grid">' + cells + "</div>" +
      (hasReal ? "" : '<p class="sources-note">Source grounding is in development \u2014 these are the kinds of references FactLens will link directly in a future version.</p>');
    return card;
  }

  /* Per-report reasoning trail shown above the dashboard (#7). */
  function renderReportPipeline() {
    var wrap = $("#reportPipeline");
    if (!wrap) return;
    var steps = ["Original input", "Extracted claim", "Evidence summary", "Credibility assessment"];
    wrap.innerHTML = steps.map(function (s, i) {
      return '<span class="rp-step">' + esc(s) + "</span>" +
        (i < steps.length - 1 ? '<span class="rp-sep" aria-hidden="true">' + IC.chevron + "</span>" : "");
    }).join("");
  }

  /* Default verification guidance when the backend returns none (#8). */
  var DEFAULT_VERIFICATION = [
    "Check official organisation or primary-source websites.",
    "Compare coverage across multiple trusted news outlets.",
    "Review peer-reviewed publications where applicable.",
    "Trace the claim back to its original primary source."
  ];

  function renderResults(d, inputText) {
    elDash.innerHTML = "";

    /* Resolve entities once (backend-provided, else heuristic) and stash on the
       data so the text report can reuse them. */
    var entities = (d.entities && d.entities.length) ? d.entities : detectEntities((d.claims && d.claims[0]) || inputText);
    d._entities = entities;

    renderReportPipeline();

    var i = 0;
    function add(node, span) {
      if (!node) return;
      node.classList.add("d-card", span);
      node.style.setProperty("--i", i++);
      elDash.appendChild(node);
    }

    add(buildRiskCard(d), "col-2");
    add(buildWhyScoreCard(d, entities), "col-4");
    add(buildShareabilityCard(d), "col-6");
    add(buildEvidenceCard(d), "col-6");
    add(buildSourcesCard(d), "col-6");
    add(buildConfidenceCard(d), "col-3");
    add(buildSummaryCard(d), "col-3");
    add(buildClaimsCard(d.claims, entities), "col-3");
    add(buildChecklistCard(d.suggestions), "col-3");
    add(buildSignalCard("Warning signals", "warn", d.warnings, signalSub(d.warnings.length, "potential red flag")), "col-3");
    add(buildSignalCard("Credibility signals", "good", d.credibility, signalSub(d.credibility.length, "positive indicator")), "col-3");
    add(buildFactorsCard(d.factors), "col-6");
    add(buildDisclaimerCard(), "col-6");

    renderMetaChips(d.meta, inputText);
    requestAnimationFrame(function () { animateResults(d); });
  }

  function signalSub(n, word) {
    return n + " " + word + (n === 1 ? "" : "s") + " found";
  }

  function buildRiskCard(d) {
    var lvl = d.levelKey || "none";
    var iconCls = lvl === "high" ? "bad" : lvl === "med" ? "warn" : lvl === "low" ? "good" : "";
    var score = d.riskScore;
    var levelText = capitalize(d.riskLevel || "Unrated");
    var levelLabel = /risk/i.test(levelText) ? levelText : levelText + " risk";

    var card = el("section", "gauge-card");
    card.innerHTML =
      '<div class="d-head"><div class="d-icon ' + iconCls + '">' + IC.gauge + '</div>' +
        '<div><div class="d-title">Credibility Assessment</div><div class="d-sub">Composite credibility-risk score</div></div></div>' +
      '<div class="gauge-wrap">' +
        '<svg class="gauge" viewBox="0 0 200 200" role="img" aria-label="Risk score ' + (score == null ? "unavailable" : score + " out of 100") + '">' +
          '<circle class="gauge-ticks" cx="100" cy="100" r="74"></circle>' +
          '<circle class="gauge-track" cx="100" cy="100" r="84"></circle>' +
          '<circle class="gauge-arc ' + lvl + '" cx="100" cy="100" r="84"></circle>' +
        '</svg>' +
        '<div class="gauge-center"><div class="gauge-score ' + lvl + '">' +
          (score == null ? "\u2014" : '<span class="num">' + score + "</span>") +
          '<span class="of">' + (score == null ? "" : "/100") + "</span></div></div>" +
      "</div>" +
      '<div class="risk-level ' + lvl + '">' + esc(levelLabel) + "</div>" +
      '<p class="risk-blurb">' + esc(riskBlurb(lvl)) + "</p>";
    return card;
  }
  function riskBlurb(lvl) {
    if (lvl === "low") return "Few manipulation signals detected \u2014 but a quick check is still smart before sharing.";
    if (lvl === "med") return "This claim deserves additional verification before sharing.";
    if (lvl === "high") return "Multiple credibility concerns \u2014 verify through trusted sources before sharing.";
    return "Not enough signal to score confidently. Review the breakdown below before deciding.";
  }

  function buildConfidenceCard(d) {
    var hasNum = typeof d.confidence === "number";
    if (!hasNum && !d.confidenceLabel) return null;
    var bigHtml = d.confidenceLabel
      ? '<span style="font-size:2.1rem;letter-spacing:-.02em">' + esc(titleCase(d.confidenceLabel)) + "</span>"
      : (hasNum ? '<span class="num">' + d.confidence + '</span><span class="pct">%</span>' : "\u2014");
    var target = hasNum ? d.confidence : 0;

    var card = el("section", "confidence-card");
    card.innerHTML =
      '<div class="d-head"><div class="d-icon">' + IC.target + "</div>" +
        '<div><div class="d-title">Confidence ' +
          infoTip("Confidence indicates how certain the AI is about its assessment. It does NOT represent the probability that the claim is true.") +
        '</div><div class="d-sub">How sure the AI is about this read</div></div></div>' +
      '<div><div class="conf-big">' + bigHtml + "</div>" +
      '<p class="conf-desc">' + esc(confDesc(hasNum ? d.confidence : null)) + "</p></div>" +
      '<div class="bar"><span class="bar-fill" data-target="' + target + '"></span></div>';
    return card;
  }
  function confDesc(pct) {
    if (pct == null) return "Model self-reported certainty.";
    if (pct >= 80) return "High certainty in this assessment.";
    if (pct >= 55) return "Moderate certainty \u2014 corroborate where you can.";
    return "Lower certainty \u2014 treat this read as tentative.";
  }

  function buildSummaryCard(d) {
    if (!d.summary) return null;
    var card = el("section", "");
    card.innerHTML =
      '<div class="d-head"><div class="d-icon">' + IC.doc + "</div>" +
        '<div><div class="d-title">Analysis summary</div><div class="d-sub">What the signals add up to</div></div></div>' +
      '<p class="summary-text">' + esc(d.summary) + "</p>";
    return card;
  }

  function buildClaimsCard(items, entities) {
    var hasItems = items && items.length;
    if (!hasItems && (!entities || !entities.length)) return null;
    var primary = (hasItems && items[0]) || "";
    var rest = hasItems ? items.slice(1) : [];

    var primaryHtml = primary
      ? '<div class="primary-claim"><div class="primary-label">Primary claim</div><p>' + esc(primary) + "</p></div>"
      : "";

    var entHtml = "";
    if (entities && entities.length) {
      entHtml = '<div class="entities"><div class="entities-label">Detected entities</div><div class="entity-chips">' +
        entities.map(function (e) {
          return '<span class="entity-chip"><span class="entity-type">' + esc(e.type) + "</span>" + esc(e.value) + "</span>";
        }).join("") + "</div></div>";
    }

    var restHtml = rest.length
      ? '<ul class="claim-list secondary-claims">' + rest.map(function (t, idx) {
          var n = String(idx + 2); if (n.length < 2) n = "0" + n;
          return '<li class="claim-item"><span class="claim-index">' + n + '</span><span class="claim-text">' + esc(t) + "</span></li>";
        }).join("") + "</ul>"
      : "";

    var count = hasItems ? items.length : 0;
    var sub = count ? count + " statement" + (count === 1 ? "" : "s") + " detected" : "Entities detected";
    var card = el("section", "");
    card.innerHTML =
      '<div class="d-head"><div class="d-icon">' + IC.list + "</div>" +
        '<div><div class="d-title">Key Claims Identified</div><div class="d-sub">' + sub + "</div></div></div>" +
      primaryHtml + entHtml + restHtml;
    return card;
  }

  function buildSignalCard(title, type, items, sub) {
    if (!items || !items.length) return null;
    var iconCls = type === "warn" ? "bad" : "good";
    var rowIcon = type === "warn" ? IC.alert : IC.check;
    var lis = items.map(function (t) {
      return '<li class="signal-item ' + type + '">' + rowIcon + "<span>" + esc(t) + "</span></li>";
    }).join("");
    var card = el("section", "");
    card.innerHTML =
      '<div class="d-head"><div class="d-icon ' + iconCls + '">' + rowIcon + "</div>" +
        '<div><div class="d-title">' + esc(title) + '</div><div class="d-sub">' + esc(sub) + "</div></div></div>" +
      '<ul class="signal-list">' + lis + "</ul>";
    return card;
  }

  function buildChecklistCard(items) {
    var list = (items && items.length) ? items : DEFAULT_VERIFICATION;
    var lis = list.map(function (t) {
      return '<li><button class="check-item" type="button" aria-pressed="false">' +
        '<span class="check-box">' + IC.check + "</span>" +
        '<span class="check-text">' + esc(t) + "</span></button></li>";
    }).join("");
    var card = el("section", "");
    card.innerHTML =
      '<div class="d-head"><div class="d-icon">' + IC.shield + "</div>" +
        '<div><div class="d-title">Verification Guide</div><div class="d-sub">Tick each step as you complete it</div></div></div>' +
      '<ul class="checklist">' + lis + "</ul>";
    card.addEventListener("click", function (e) {
      var btn = e.target.closest(".check-item");
      if (!btn) return;
      btn.setAttribute("aria-pressed", String(btn.getAttribute("aria-pressed") !== "true"));
    });
    return card;
  }

  function buildFactorsCard(factors) {
    if (!factors || !factors.length) return null;
    var maxContrib = 0.0001;
    factors.forEach(function (f) { if (f.contribution != null && f.contribution > maxContrib) maxContrib = f.contribution; });

    var rows = factors.map(function (f) {
      var rel = f.contribution == null ? null : (f.contribution / maxContrib);
      var cl = rel == null ? "neutral" : (rel >= 0.7 ? "high" : rel >= 0.4 ? "med" : "neutral");
      var scorePct = f.score == null ? 0 : Math.round(f.score * 100);
      var weightPct = f.weight == null ? 0 : Math.round(f.weight * 100);
      var contribPct = rel == null ? 0 : Math.round(rel * 100);
      return '<div class="factor">' +
        '<div class="factor-top"><span class="factor-name">' + esc(f.label) +
          (FACTOR_INFO[f.label] ? infoTip(FACTOR_INFO[f.label]) : "") + "</span>" +
          '<span class="factor-contrib ' + cl + '">' + fmtSigned(f.rawContribution) + "</span></div>" +
        metricRow("Score", "score", scorePct, fmtMetric(f.rawScore)) +
        metricRow("Weight", "weight", weightPct, fmtMetric(f.rawWeight)) +
        metricRow("Contribution", "contrib", contribPct, fmtMetric(f.rawContribution)) +
        "</div>";
    }).join("");

    var card = el("section", "");
    card.innerHTML =
      '<div class="d-head"><div class="d-icon">' + IC.layers + "</div>" +
        '<div><div class="d-title">Factor breakdown</div><div class="d-sub">How each signal feeds the overall score</div></div></div>' +
      '<div class="factor-grid">' + rows + "</div>";
    return card;
  }
  function metricRow(label, cls, pct, val) {
    return '<div class="metric"><span class="metric-label">' + label + "</span>" +
      '<div class="mini-bar ' + cls + '"><span data-target="' + pct + '"></span></div>' +
      '<span class="metric-val">' + esc(val) + "</span></div>";
  }

  function renderMetaChips(meta, inputText) {
    elMeta.innerHTML = "";
    var chips = [];
    if (meta.model) chips.push([IC.cpu, "Analyzed with", titleCase(meta.model)]);
    var chars = meta.chars != null ? meta.chars : inputText.length;
    chips.push([IC.text, "", chars + " chars"]);
    if (meta.words != null) chips.push([IC.text, "", meta.words + " words"]);
    if (meta.timeMs != null) chips.push([IC.clock, "", Math.round(meta.timeMs) + " ms"]);
    else if (meta.timeStr) chips.push([IC.clock, "", meta.timeStr]);
    if (meta.tokens != null) chips.push([IC.cpu, "", meta.tokens + " tokens"]);
    if (meta.lang) chips.push([IC.globe, "", meta.lang.toUpperCase()]);
    var now = new Date();
    chips.push([IC.clock, "", "Generated " + now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })]);

    chips.forEach(function (c) {
      var html = c[0] + (c[1] ? "<span>" + esc(c[1]) + "</span> " : "") + "<b>" + esc(c[2]) + "</b>";
      elMeta.appendChild(el("span", "meta-chip", html));
    });
  }

  function animateResults(d) {
    var arc = $("#dashboard .gauge-arc");
    if (arc) {
      var r = 84;
      var C = 2 * Math.PI * r;
      arc.style.strokeDasharray = C + " " + C;
      arc.style.strokeDashoffset = String(C);
      arc.getBoundingClientRect(); // force reflow so the transition runs
      var score = d.riskScore == null ? 0 : d.riskScore;
      requestAnimationFrame(function () { arc.style.strokeDashoffset = String(C * (1 - score / 100)); });
    }
    var cbar = $("#dashboard .confidence-card .bar-fill");
    if (cbar) {
      var ct = cbar.getAttribute("data-target") || "0";
      requestAnimationFrame(function () { cbar.style.width = ct + "%"; });
    }
    $all("#dashboard .mini-bar span").forEach(function (s) {
      var t = s.getAttribute("data-target") || "0";
      requestAnimationFrame(function () { s.style.width = t + "%"; });
    });
  }

  /* ---------------- Recent searches (localStorage) ---------------- */
  function loadRecent() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || []; }
    catch (e) { return []; }
  }
  function saveRecent(text, d) {
    var list = loadRecent().filter(function (it) { return it.text !== text; });
    list.unshift({ text: text, score: d.riskScore, level: d.levelKey, ts: Date.now() });
    if (list.length > MAX_RECENT) list = list.slice(0, MAX_RECENT);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(list)); } catch (e) { /* storage may be unavailable */ }
    renderRecent();
  }
  function renderRecent() {
    var list = loadRecent();
    var section = $("#recentSection");
    var wrap = $("#recentList");
    if (!list.length) { section.hidden = true; wrap.innerHTML = ""; return; }
    section.hidden = false;
    wrap.innerHTML = "";
    list.forEach(function (it) {
      var lvl = it.level || "none";
      var badge = it.score == null ? "\u2013" : it.score;
      var btn = el("button", "recent-item");
      btn.type = "button";
      btn.innerHTML =
        '<span class="recent-badge ' + lvl + '">' + esc(String(badge)) + "</span>" +
        '<span class="recent-body"><span class="recent-text">' + esc(it.text) + "</span>" +
        '<span class="recent-time">' + esc(timeAgo(it.ts)) + "</span></span>";
      btn.addEventListener("click", function () {
        elInput.value = it.text;
        elInput.dispatchEvent(new Event("input"));
        scrollToEl("#analyze");
        setTimeout(function () { elInput.focus(); }, 350);
      });
      wrap.appendChild(btn);
    });
  }
  function timeAgo(ts) {
    if (!ts) return "";
    var s = Math.floor((Date.now() - ts) / 1000);
    if (s < 60) return "just now";
    var m = Math.floor(s / 60); if (m < 60) return m + "m ago";
    var h = Math.floor(m / 60); if (h < 24) return h + "h ago";
    var dd = Math.floor(h / 24); return dd + "d ago";
  }

  /* ---------------- Report (copy / download) ---------------- */
  function buildReport() {
    if (!lastResult) return "";
    var d = lastResult.data, input = lastResult.input;
    var L = [];
    var rule = new Array(57).join("=");
    L.push("FACTLENS \u2014 Credibility Analysis Report");
    L.push("Analyze before you trust");
    L.push("Generated: " + new Date().toLocaleString());
    L.push(rule);
    L.push("");
    L.push("INPUT");
    L.push(wrapText(input));
    L.push("");
    L.push("RISK");
    L.push("  Level: " + capitalize(d.riskLevel || "Unrated"));
    L.push("  Score: " + (d.riskScore == null ? "\u2014" : d.riskScore + "/100"));
    if (typeof d.confidence === "number" || d.confidenceLabel) {
      L.push("  Confidence: " + (d.confidenceLabel ? titleCase(d.confidenceLabel) : d.confidence + "%"));
    }
    L.push("");
    (function () {
      var sh = shareInfo(d.levelKey);
      L.push("SHAREABILITY");
      L.push("  " + sh.rec);
      L.push("  " + sh.reason);
      L.push("");
    })();
    if (d.evidence && d.evidence.text) {
      L.push("EVIDENCE SUMMARY");
      var c = d.evidence.consistency;
      var lbl = c === "consistent" ? "Appears consistent with public information"
              : c === "inconsistent" ? "Appears inconsistent with public information"
              : c === "inconclusive" ? "Evidence is currently inconclusive" : "";
      if (lbl) L.push("  " + lbl);
      L.push(wrapText(d.evidence.text));
      if (d.evidence.confidence != null) L.push("  Confidence: " + confWord(d.evidence.confidence));
      L.push("");
    }
    if (d.summary) { L.push("SUMMARY"); L.push(wrapText(d.summary)); L.push(""); }
    if (d.claims.length) { L.push("KEY CLAIMS IDENTIFIED"); d.claims.forEach(function (c, i) { L.push("  " + (i + 1) + ". " + c); }); L.push(""); }
    if (d._entities && d._entities.length) {
      L.push("DETECTED ENTITIES");
      d._entities.forEach(function (e) { L.push("  - " + e.type + ": " + e.value); });
      L.push("");
    }
    if (d.warnings.length) { L.push("WARNING SIGNALS"); d.warnings.forEach(function (c) { L.push("  ! " + c); }); L.push(""); }
    if (d.credibility.length) { L.push("CREDIBILITY SIGNALS"); d.credibility.forEach(function (c) { L.push("  + " + c); }); L.push(""); }
    (function () {
      var verify = (d.suggestions && d.suggestions.length) ? d.suggestions : DEFAULT_VERIFICATION;
      L.push("VERIFICATION GUIDE");
      verify.forEach(function (c) { L.push("  [ ] " + c); });
      L.push("");
    })();
    if (d.factors.length) {
      L.push("FACTOR BREAKDOWN");
      d.factors.forEach(function (f) {
        L.push("  - " + f.label);
        L.push("      score: " + fmtMetric(f.rawScore) + "   weight: " + fmtMetric(f.rawWeight) + "   contribution: " + fmtMetric(f.rawContribution));
      });
      L.push("");
    }
    L.push(rule);
    L.push("Note: FactLens analyzes credibility signals and is not a fact-checker.");
    L.push("Always verify independently before trusting or sharing.");
    return L.join("\n");
  }
  function wrapText(s, width) {
    width = width || 72;
    var words = String(s).split(/\s+/);
    var lines = [];
    var line = "";
    words.forEach(function (w) {
      if (!line) { line = w; }
      else if ((line + " " + w).length > width) { lines.push(line); line = w; }
      else { line += " " + w; }
    });
    if (line) lines.push(line);
    return lines.map(function (l) { return "  " + l; }).join("\n");
  }

  function copyReport() {
    var txt = buildReport();
    if (!txt) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt)
        .then(function () { toast("Report copied to clipboard"); })
        .catch(function () { fallbackCopy(txt); });
    } else {
      fallbackCopy(txt);
    }
  }
  function fallbackCopy(txt) {
    var ta = document.createElement("textarea");
    ta.value = txt;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); toast("Report copied to clipboard"); }
    catch (e) { toast("Couldn't copy the report", "error"); }
    document.body.removeChild(ta);
  }
  function downloadReport() {
    var txt = buildReport();
    if (!txt) return;
    var blob = new Blob([txt], { type: "text/plain;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "factlens-report.txt";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    toast("Report downloaded");
  }

  /* ---------------- Misc UI ---------------- */
  function show(sel) { $(sel).hidden = false; }
  function hide(sel) { $(sel).hidden = true; }
  function scrollToEl(sel) {
    var node = $(sel);
    if (node) node.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function showError(msg) { elError.textContent = msg; elError.hidden = false; }
  function hideError() { elError.hidden = true; elError.textContent = ""; }

  var toastTimer = null;
  function toast(msg, type) {
    var t = $("#toast");
    t.innerHTML = (type === "error" ? IC.alert : IC.check) + "<span>" + esc(msg) + "</span>";
    var ic = t.querySelector(".ic");
    if (ic) ic.style.color = type === "error" ? "var(--danger)" : "var(--success)";
    t.hidden = false;
    requestAnimationFrame(function () { t.classList.add("show"); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      t.classList.remove("show");
      setTimeout(function () { t.hidden = true; }, 280);
    }, 2600);
  }

  /* ---------------- Initializers ---------------- */
  function initNav() {
    var nav = $("#navbar");
    function onScroll() { nav.classList.toggle("scrolled", window.scrollY > 8); }
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });

    var toggle = $("#navToggle");
    var menu = $("#navMenu");
    toggle.addEventListener("click", function () {
      var open = menu.classList.toggle("open");
      toggle.setAttribute("aria-expanded", String(open));
    });
    $all(".nav-menu a").forEach(function (a) {
      a.addEventListener("click", function () {
        menu.classList.remove("open");
        toggle.setAttribute("aria-expanded", "false");
      });
    });
  }

  function initTabs() {
    var tabs = $all(".tab");
    function select(tab) {
      tabs.forEach(function (t) {
        var active = t === tab;
        t.classList.toggle("is-active", active);
        t.setAttribute("aria-selected", String(active));
        var panel = document.getElementById(t.getAttribute("aria-controls"));
        if (panel) { panel.hidden = !active; panel.classList.toggle("is-active", active); }
      });
    }
    tabs.forEach(function (tab) {
      tab.addEventListener("click", function () { select(tab); });
      tab.addEventListener("keydown", function (e) {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        e.preventDefault();
        var idx = tabs.indexOf(tab);
        var dir = e.key === "ArrowRight" ? 1 : -1;
        var next = tabs[(idx + dir + tabs.length) % tabs.length];
        next.focus();
        select(next);
      });
    });
  }

  function initTextarea() {
    var countBox = $("#charCount");
    var b = countBox.querySelector("b");
    function update() {
      var n = elInput.value.length;
      b.textContent = n;
      countBox.classList.toggle("is-warn", n > MAX_CHARS * 0.9 && n < MAX_CHARS);
      countBox.classList.toggle("is-max", n >= MAX_CHARS);
    }
    elInput.addEventListener("input", function () { update(); hideError(); });
    elInput.addEventListener("keydown", function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); runAnalysis(); }
    });
    update();
  }

  function initReveal() {
    var els = $all(".reveal");
    if (!("IntersectionObserver" in window)) {
      els.forEach(function (e) { e.classList.add("is-visible"); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add("is-visible"); io.unobserve(en.target); }
      });
    }, { threshold: 0.12 });
    els.forEach(function (e) { io.observe(e); });
  }

  function initRipple() {
    document.addEventListener("click", function (e) {
      var btn = e.target.closest(".ripple");
      if (!btn || btn.disabled) return;
      var rect = btn.getBoundingClientRect();
      var size = Math.max(rect.width, rect.height);
      var span = el("span", "ripple-circle");
      span.style.width = span.style.height = size + "px";
      span.style.left = (e.clientX - rect.left - size / 2) + "px";
      span.style.top = (e.clientY - rect.top - size / 2) + "px";
      btn.appendChild(span);
      setTimeout(function () { span.remove(); }, 650);
    });
  }

  function goToAnalyzer() {
    scrollToEl("#analyze");
    setTimeout(function () { elInput.focus({ preventScroll: true }); }, 450);
  }

  function resetAnalyzer() {
    hide("#resultsSection");
    hide("#finalCta");
    var rp = $("#reportPipeline");
    if (rp) rp.innerHTML = "";
    show("#emptyState");
    elInput.value = "";
    elInput.dispatchEvent(new Event("input"));
    scrollToEl("#analyze");
    setTimeout(function () { elInput.focus(); }, 400);
  }

  function init() {
    elInput = $("#claimInput");
    elError = $("#inputError");
    elCharCount = $("#charCount");
    elAnalyzeBtn = $("#analyzeBtn");
    elDash = $("#dashboard");
    elMeta = $("#metaChips");

    initNav();
    initTabs();
    initTextarea();
    initReveal();
    initRipple();

    elAnalyzeBtn.addEventListener("click", runAnalysis);
    $("#heroCta").addEventListener("click", goToAnalyzer);
    $("#copyBtn").addEventListener("click", copyReport);
    $("#downloadBtn").addEventListener("click", downloadReport);
    $("#resetBtn").addEventListener("click", resetAnalyzer);

    var ctaReset = $("#ctaReset");
    if (ctaReset) ctaReset.addEventListener("click", resetAnalyzer);

    // Example claims (analyzer + empty state): one delegated listener (#9, #10)
    document.addEventListener("click", function (e) {
      var chip = e.target.closest(".example-chip");
      if (!chip) return;
      elInput.value = chip.getAttribute("data-claim") || chip.textContent.trim();
      elInput.dispatchEvent(new Event("input"));
      hideError();
      scrollToEl("#analyze");
      setTimeout(function () { elInput.focus(); }, 350);
    });

    $("#clearRecent").addEventListener("click", function () {
      try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
      renderRecent();
      toast("Recent searches cleared");
    });

    var yearEl = $("#year");
    if (yearEl) yearEl.textContent = String(new Date().getFullYear());

    renderRecent();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
