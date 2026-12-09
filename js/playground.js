import { escapeHtml } from "./utils.js";

const SELECTOR = ".playground";

const SAMPLING_PRESETS = {
  factual: {
    label: 'Prompt: "The capital of France is"',
    candidates: [
      { token: " Paris", logit: 6.4 },
      { token: " paris", logit: 4.1 },
      { token: " Lyon", logit: 3.1 },
      { token: " France", logit: 2.3 },
      { token: " located", logit: 1.8 },
      { token: " banana", logit: 0.2 },
    ],
  },
  creative: {
    label: 'Prompt: "A bug in production feels like"',
    candidates: [
      { token: " a", logit: 5.1 },
      { token: " silent", logit: 4.9 },
      { token: " chasing", logit: 4.6 },
      { token: " midnight", logit: 4.3 },
      { token: " stepping", logit: 3.8 },
      { token: " jazz", logit: 2.9 },
    ],
  },
};

const KV_MODELS = {
  "8b": {
    name: "8B (Llama-style GQA)",
    weightsFp16Gb: 16.0,
    layers: 32,
    kvHeads: 8,
    headDim: 128,
  },
  "32b": {
    name: "32B (Qwen-style GQA)",
    weightsFp16Gb: 64.0,
    layers: 64,
    kvHeads: 8,
    headDim: 128,
  },
  "70b": {
    name: "70B (Llama-style GQA)",
    weightsFp16Gb: 140.0,
    layers: 80,
    kvHeads: 8,
    headDim: 128,
  },
};

const QUANT_FORMATS = {
  fp16: {
    label: "FP16 / BF16 (16-bit)",
    bytesPerParam: 2.0,
    qualityNote: "Reference baseline — zero quantization loss, largest VRAM footprint.",
  },
  fp8: {
    label: "FP8 (8-bit float)",
    bytesPerParam: 1.0,
    qualityNote: "Near-lossless on H100/Ada GPUs; ~2x memory reduction with strong throughput.",
  },
  int8: {
    label: "INT8 (W8A8)",
    bytesPerParam: 1.0,
    qualityNote: "Very small perplexity bump (<0.2%); needs outlier handling like SmoothQuant.",
  },
  int4: {
    label: "INT4 (AWQ / GPTQ / Q4_K_M)",
    bytesPerParam: 0.56,
    qualityNote: "~4x smaller weights (~0.56 B/param incl. scales); sweet spot for local & single-GPU serving.",
  },
};

function parseConfig(raw) {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{")) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return { type: "sampling" };
    }
  }
  const cfg = {};
  for (const line of trimmed.split("\n")) {
    const match = line.match(/^\s*([a-zA-Z0-9_-]+)\s*:\s*(.+?)\s*$/);
    if (match) cfg[match[1].toLowerCase()] = match[2];
  }
  return cfg;
}

function softmaxTemperature(logits, temperature) {
  if (temperature <= 0.01) {
    const maxVal = Math.max(...logits);
    return logits.map((val) => (val === maxVal ? 1 : 0));
  }
  const scaled = logits.map((z) => z / temperature);
  const maxVal = Math.max(...scaled);
  const exps = scaled.map((z) => Math.exp(z - maxVal));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((e) => e / sum);
}

function gpuRecommendation(totalGb) {
  if (totalGb <= 7.2) return "Fits 8 GB laptop / consumer GPU";
  if (totalGb <= 15.0) return "Fits 16 GB GPU / 24 GB unified memory";
  if (totalGb <= 22.5) return "Fits single 24 GB GPU (e.g. RTX 4090)";
  if (totalGb <= 45.0) return "Fits single 48 GB GPU (L40S / A6000)";
  if (totalGb <= 76.0) return "Fits single 80 GB GPU (A100 / H100)";
  const gpus = Math.ceil(totalGb / 76.0);
  return `Requires multi-GPU tensor parallel (~${gpus}x 80 GB GPUs)`;
}

function mountSampling(root) {
  let presetKey = "factual";
  let lastPicked = null;

  root.innerHTML = `
    <div class="pg-head">
      <span class="pg-kicker">Interactive explorer</span>
      <h4 class="pg-title">Temperature &amp; Top-p Sampling</h4>
    </div>
    <div class="pg-controls">
      <div class="pg-field">
        <label class="pg-label">Context
          <select class="pg-select" data-role="preset">
            <option value="factual">Factual: "The capital of France is"</option>
            <option value="creative">Creative: "A bug in production feels like"</option>
          </select>
        </label>
      </div>
      <div class="pg-field">
        <label class="pg-label">Temperature <strong data-role="temp-val">0.7</strong>
          <input type="range" class="pg-range" data-role="temp" min="0" max="2" step="0.1" value="0.7" />
        </label>
      </div>
      <div class="pg-field">
        <label class="pg-label">Top-p (nucleus) <strong data-role="topp-val">0.90</strong>
          <input type="range" class="pg-range" data-role="topp" min="0.1" max="1" step="0.05" value="0.9" />
        </label>
      </div>
    </div>
    <div class="pg-bars" data-role="bars"></div>
    <div class="pg-footer">
      <button type="button" class="pg-btn" data-role="sample">Sample 1 token</button>
      <span class="pg-result" data-role="picked">Adjust sliders or sample a token from the active nucleus.</span>
    </div>
  `;

  const presetEl = root.querySelector('[data-role="preset"]');
  const tempEl = root.querySelector('[data-role="temp"]');
  const toppEl = root.querySelector('[data-role="topp"]');
  const tempValEl = root.querySelector('[data-role="temp-val"]');
  const toppValEl = root.querySelector('[data-role="topp-val"]');
  const barsEl = root.querySelector('[data-role="bars"]');
  const sampleBtn = root.querySelector('[data-role="sample"]');
  const pickedEl = root.querySelector('[data-role="picked"]');

  let currentNucleus = [];

  const update = () => {
    const temp = Number(tempEl.value);
    const topp = Number(toppEl.value);
    tempValEl.textContent = temp === 0 ? "0.0 (greedy)" : temp.toFixed(1);
    toppValEl.textContent = topp.toFixed(2);

    const preset = SAMPLING_PRESETS[presetKey];
    const probs = softmaxTemperature(
      preset.candidates.map((c) => c.logit),
      temp
    );

    const ranked = preset.candidates
      .map((c, idx) => ({ ...c, prob: probs[idx] }))
      .sort((a, b) => b.prob - a.prob);

    let cumulative = 0;
    const rows = ranked.map((item, i) => {
      const included = i === 0 || cumulative < topp;
      cumulative += item.prob;
      return { ...item, included };
    });

    const keptSum = rows.filter((r) => r.included).reduce((acc, r) => acc + r.prob, 0) || 1;
    currentNucleus = rows
      .filter((r) => r.included)
      .map((r) => ({ token: r.token, prob: r.prob / keptSum }));

    barsEl.innerHTML = rows
      .map((r) => {
        const pct = (r.prob * 100).toFixed(1);
        const renorm = r.included ? ((r.prob / keptSum) * 100).toFixed(1) : "0.0";
        const isPicked = lastPicked === r.token;
        return `
          <div class="pg-bar-row${r.included ? "" : " is-pruned"}${isPicked ? " is-picked" : ""}">
            <code class="pg-tok">${escapeHtml(JSON.stringify(r.token))}</code>
            <div class="pg-bar-track">
              <div class="pg-bar-fill" style="width:${Math.max(r.prob * 100, r.prob > 0 ? 1.5 : 0)}%"></div>
            </div>
            <span class="pg-bar-meta">${pct}% ${r.included ? `<em>(${renorm}% active)</em>` : "<em>pruned</em>"}</span>
          </div>
        `;
      })
      .join("");
  };

  presetEl.addEventListener("change", () => {
    presetKey = presetEl.value;
    lastPicked = null;
    pickedEl.textContent = "Switched prompt distribution.";
    update();
  });
  tempEl.addEventListener("input", () => {
    lastPicked = null;
    update();
  });
  toppEl.addEventListener("input", () => {
    lastPicked = null;
    update();
  });
  sampleBtn.addEventListener("click", () => {
    let r = Math.random();
    let chosen = currentNucleus[0];
    for (const item of currentNucleus) {
      r -= item.prob;
      if (r <= 0) {
        chosen = item;
        break;
      }
    }
    lastPicked = chosen.token;
    pickedEl.innerHTML = `Sampled: <code>${escapeHtml(JSON.stringify(chosen.token))}</code> (${(chosen.prob * 100).toFixed(1)}% chance inside Top-p)`;
    update();
  });

  update();
}

function mountKvCache(root) {
  root.innerHTML = `
    <div class="pg-head">
      <span class="pg-kicker">Interactive calculator</span>
      <h4 class="pg-title">KV Cache VRAM Sizing (GQA)</h4>
    </div>
    <div class="pg-controls">
      <div class="pg-field">
        <label class="pg-label">Model (weights at FP16)
          <select class="pg-select" data-role="model">
            <option value="8b">8B (32L, 8 KV heads)</option>
            <option value="32b">32B (64L, 8 KV heads)</option>
            <option value="70b">70B (80L, 8 KV heads)</option>
          </select>
        </label>
      </div>
      <div class="pg-field">
        <label class="pg-label">Sequence length <strong data-role="seq-val">8,192</strong>
          <input type="range" class="pg-range" data-role="seq" min="1024" max="131072" step="1024" value="8192" />
        </label>
      </div>
      <div class="pg-field">
        <label class="pg-label">Batch size <strong data-role="batch-val">8</strong>
          <input type="range" class="pg-range" data-role="batch" min="1" max="64" step="1" value="8" />
        </label>
      </div>
      <div class="pg-field">
        <label class="pg-label">KV Cache precision
          <select class="pg-select" data-role="prec">
            <option value="2">FP16 / BF16 (2 bytes)</option>
            <option value="1">FP8 / INT8 (1 byte)</option>
            <option value="0.5">INT4 (0.5 bytes)</option>
          </select>
        </label>
      </div>
    </div>
    <div class="pg-stats" data-role="stats"></div>
    <p class="pg-note" data-role="note"></p>
  `;

  const modelEl = root.querySelector('[data-role="model"]');
  const seqEl = root.querySelector('[data-role="seq"]');
  const batchEl = root.querySelector('[data-role="batch"]');
  const precEl = root.querySelector('[data-role="prec"]');
  const seqValEl = root.querySelector('[data-role="seq-val"]');
  const batchValEl = root.querySelector('[data-role="batch-val"]');
  const statsEl = root.querySelector('[data-role="stats"]');
  const noteEl = root.querySelector('[data-role="note"]');

  const update = () => {
    const m = KV_MODELS[modelEl.value];
    const seq = Number(seqEl.value);
    const batch = Number(batchEl.value);
    const bytes = Number(precEl.value);

    seqValEl.textContent = seq.toLocaleString();
    batchValEl.textContent = String(batch);

    const bytesPerToken = 2 * m.layers * m.kvHeads * m.headDim * bytes;
    const kvPerReqMb = (bytesPerToken * seq) / (1024 * 1024);
    const totalKvGb = (bytesPerToken * seq * batch) / (1024 ** 3);
    const totalGb = m.weightsFp16Gb + totalKvGb;

    statsEl.innerHTML = `
      <div class="pg-stat"><span>Weights (FP16)</span><strong>${m.weightsFp16Gb.toFixed(1)} GB</strong></div>
      <div class="pg-stat"><span>KV / request</span><strong>${kvPerReqMb.toFixed(0)} MB</strong></div>
      <div class="pg-stat is-accent"><span>Total KV (${batch} reqs)</span><strong>${totalKvGb.toFixed(2)} GB</strong></div>
      <div class="pg-stat"><span>Total VRAM</span><strong>${totalGb.toFixed(1)} GB</strong></div>
    `;
    noteEl.textContent = `Formula: 2 × ${m.layers}L × ${m.kvHeads} KV heads × ${m.headDim}d × ${seq.toLocaleString()} tok × ${batch} batch × ${bytes}B. ${gpuRecommendation(totalGb)}.`;
  };

  [modelEl, seqEl, batchEl, precEl].forEach((el) => {
    el.addEventListener("input", update);
    el.addEventListener("change", update);
  });
  update();
}

function mountPricing(root) {
  root.innerHTML = `
    <div class="pg-head">
      <span class="pg-kicker">Interactive calculator</span>
      <h4 class="pg-title">Token Pricing &amp; Cache ROI Estimator</h4>
    </div>
    <div class="pg-controls">
      <div class="pg-field">
        <label class="pg-label">Shared prefix (tokens) <strong data-role="pfx-val">8,000</strong>
          <input type="range" class="pg-range" data-role="pfx" min="1000" max="32000" step="500" value="8000" />
        </label>
      </div>
      <div class="pg-field">
        <label class="pg-label">Fresh input / req <strong data-role="in-val">300</strong>
          <input type="range" class="pg-range" data-role="in" min="50" max="4000" step="50" value="300" />
        </label>
      </div>
      <div class="pg-field">
        <label class="pg-label">Output / req <strong data-role="out-val">400</strong>
          <input type="range" class="pg-range" data-role="out" min="50" max="4000" step="50" value="400" />
        </label>
      </div>
      <div class="pg-field">
        <label class="pg-label">Requests <strong data-role="req-val">10,000</strong>
          <input type="range" class="pg-range" data-role="req" min="100" max="50000" step="100" value="10000" />
        </label>
      </div>
      <div class="pg-field">
        <label class="pg-label">Cache hit rate <strong data-role="hit-val">85%</strong>
          <input type="range" class="pg-range" data-role="hit" min="0" max="98" step="2" value="85" />
        </label>
      </div>
      <div class="pg-field">
        <label class="pg-label">Base price ($ / 1M input; output = 4×)
          <select class="pg-select" data-role="tier">
            <option value="0.25">$0.25 in / $1.00 out (Fast tier)</option>
            <option value="2.00" selected>$2.00 in / $8.00 out (Mid tier)</option>
            <option value="5.00">$5.00 in / $20.00 out (Frontier)</option>
          </select>
        </label>
      </div>
    </div>
    <div class="pg-stats" data-role="stats"></div>
    <p class="pg-note" data-role="note"></p>
  `;

  const pfxEl = root.querySelector('[data-role="pfx"]');
  const inEl = root.querySelector('[data-role="in"]');
  const outEl = root.querySelector('[data-role="out"]');
  const reqEl = root.querySelector('[data-role="req"]');
  const hitEl = root.querySelector('[data-role="hit"]');
  const tierEl = root.querySelector('[data-role="tier"]');
  const statsEl = root.querySelector('[data-role="stats"]');
  const noteEl = root.querySelector('[data-role="note"]');

  const update = () => {
    const pfx = Number(pfxEl.value);
    const freshIn = Number(inEl.value);
    const out = Number(outEl.value);
    const reqs = Number(reqEl.value);
    const hitRate = Number(hitEl.value) / 100;
    const inRate = Number(tierEl.value) / 1_000_000;
    const outRate = inRate * 4;

    root.querySelector('[data-role="pfx-val"]').textContent = pfx.toLocaleString();
    root.querySelector('[data-role="in-val"]').textContent = freshIn.toLocaleString();
    root.querySelector('[data-role="out-val"]').textContent = out.toLocaleString();
    root.querySelector('[data-role="req-val"]').textContent = reqs.toLocaleString();
    root.querySelector('[data-role="hit-val"]').textContent = `${Math.round(hitRate * 100)}%`;

    const uncachedInputCost = reqs * (pfx + freshIn) * inRate;
    const outputCost = reqs * out * outRate;
    const uncachedTotal = uncachedInputCost + outputCost;

    const hitReqs = reqs * hitRate;
    const missReqs = reqs - hitReqs;
    const cachedPrefixCost = (missReqs * pfx * 1.25 + hitReqs * pfx * 0.1 + reqs * freshIn) * inRate;
    const cachedTotal = cachedPrefixCost + outputCost;
    const batchTotal = cachedTotal * 0.5;
    const savingsPct = uncachedTotal > 0 ? ((1 - cachedTotal / uncachedTotal) * 100) : 0;
    const outputSharePct = cachedTotal > 0 ? (outputCost / cachedTotal) * 100 : 0;

    statsEl.innerHTML = `
      <div class="pg-stat"><span>Uncached Total</span><strong>$${uncachedTotal.toFixed(2)}</strong></div>
      <div class="pg-stat is-accent"><span>With Prompt Cache</span><strong>$${cachedTotal.toFixed(2)}</strong></div>
      <div class="pg-stat"><span>Cache + Batch (50%)</span><strong>$${batchTotal.toFixed(2)}</strong></div>
      <div class="pg-stat"><span>Output share (cached)</span><strong>${outputSharePct.toFixed(0)}%</strong></div>
    `;
    noteEl.textContent = `Caching saves ${savingsPct.toFixed(1)}% vs uncached (assuming 1.25× write / 0.1× read). Notice how output tokens become ${outputSharePct.toFixed(0)}% of the bill once input prefixes are cached.`;
  };

  [pfxEl, inEl, outEl, reqEl, hitEl, tierEl].forEach((el) => {
    el.addEventListener("input", update);
    el.addEventListener("change", update);
  });
  update();
}

function mountQuantization(root) {
  root.innerHTML = `
    <div class="pg-head">
      <span class="pg-kicker">Interactive explorer</span>
      <h4 class="pg-title">Model Quantization &amp; GPU Fit</h4>
    </div>
    <div class="pg-controls">
      <div class="pg-field">
        <label class="pg-label">Model size (parameters)
          <select class="pg-select" data-role="params">
            <option value="3">3B parameters</option>
            <option value="8" selected>8B parameters</option>
            <option value="14">14B parameters</option>
            <option value="32">32B parameters</option>
            <option value="70">70B parameters</option>
          </select>
        </label>
      </div>
      <div class="pg-field">
        <label class="pg-label">Weight format
          <select class="pg-select" data-role="fmt">
            <option value="fp16">FP16 / BF16 (2.0 B/param)</option>
            <option value="fp8">FP8 (1.0 B/param)</option>
            <option value="int8">INT8 (1.0 B/param)</option>
            <option value="int4" selected>INT4 AWQ / GGUF Q4 (~0.56 B/param)</option>
          </select>
        </label>
      </div>
      <div class="pg-field">
        <label class="pg-label">Working KV + activation buffer
          <select class="pg-select" data-role="ctx">
            <option value="1.5">4K context (~1.5 GB)</option>
            <option value="4.0" selected>16K context (~4.0 GB)</option>
            <option value="8.0">32K+ context (~8.0 GB)</option>
          </select>
        </label>
      </div>
    </div>
    <div class="pg-stats" data-role="stats"></div>
    <p class="pg-note" data-role="note"></p>
  `;

  const paramsEl = root.querySelector('[data-role="params"]');
  const fmtEl = root.querySelector('[data-role="fmt"]');
  const ctxEl = root.querySelector('[data-role="ctx"]');
  const statsEl = root.querySelector('[data-role="stats"]');
  const noteEl = root.querySelector('[data-role="note"]');

  const update = () => {
    const paramsB = Number(paramsEl.value);
    const fmt = QUANT_FORMATS[fmtEl.value];
    const overheadGb = Number(ctxEl.value);
    const fp16Gb = paramsB * 2.0;
    const weightsGb = paramsB * fmt.bytesPerParam;
    const totalGb = weightsGb + overheadGb;
    const reduction = fp16Gb / weightsGb;

    statsEl.innerHTML = `
      <div class="pg-stat"><span>FP16 baseline</span><strong>${fp16Gb.toFixed(1)} GB</strong></div>
      <div class="pg-stat is-accent"><span>Quantized weights</span><strong>${weightsGb.toFixed(1)} GB</strong></div>
      <div class="pg-stat"><span>Weights + KV/runtime</span><strong>${totalGb.toFixed(1)} GB</strong></div>
      <div class="pg-stat"><span>Compression vs FP16</span><strong>${reduction.toFixed(1)}×</strong></div>
    `;
    noteEl.textContent = `${fmt.qualityNote} ${gpuRecommendation(totalGb)}.`;
  };

  [paramsEl, fmtEl, ctxEl].forEach((el) => el.addEventListener("change", update));
  update();
}

function mountEvalPower(root) {
  root.innerHTML = `
    <div class="pg-head">
      <span class="pg-kicker">Interactive calculator</span>
      <h4 class="pg-title">Eval Sample Size &amp; Signal vs. Noise</h4>
    </div>
    <div class="pg-controls">
      <div class="pg-field">
        <label class="pg-label">Baseline pass rate <strong data-role="p1-val">80%</strong>
          <input type="range" class="pg-range" data-role="p1" min="50" max="95" step="1" value="80" />
        </label>
      </div>
      <div class="pg-field">
        <label class="pg-label">Candidate pass rate <strong data-role="p2-val">85%</strong>
          <input type="range" class="pg-range" data-role="p2" min="50" max="98" step="1" value="85" />
        </label>
      </div>
      <div class="pg-field">
        <label class="pg-label">Golden dataset cases (N) <strong data-role="n-val">100</strong>
          <input type="range" class="pg-range" data-role="n" min="25" max="1000" step="25" value="100" />
        </label>
      </div>
    </div>
    <div class="pg-stats" data-role="stats"></div>
    <p class="pg-note" data-role="note"></p>
  `;

  const p1El = root.querySelector('[data-role="p1"]');
  const p2El = root.querySelector('[data-role="p2"]');
  const nEl = root.querySelector('[data-role="n"]');
  const statsEl = root.querySelector('[data-role="stats"]');
  const noteEl = root.querySelector('[data-role="note"]');

  const update = () => {
    const p1 = Number(p1El.value) / 100;
    const p2 = Number(p2El.value) / 100;
    const n = Number(nEl.value);

    root.querySelector('[data-role="p1-val"]').textContent = `${Math.round(p1 * 100)}%`;
    root.querySelector('[data-role="p2-val"]').textContent = `${Math.round(p2 * 100)}%`;
    root.querySelector('[data-role="n-val"]').textContent = String(n);

    const delta = p2 - p1;
    const se = Math.sqrt((p1 * (1 - p1)) / n + (p2 * (1 - p2)) / n);
    const margin = 1.96 * se;
    const ciLow = (delta - margin) * 100;
    const ciHigh = (delta + margin) * 100;
    const significant = delta !== 0 && (ciLow > 0 || ciHigh < 0);

    const pBar = (p1 + p2) / 2;
    const needed =
      Math.abs(delta) < 0.005
        ? Infinity
        : Math.ceil(
            (1.96 * Math.sqrt(2 * pBar * (1 - pBar)) +
              0.84 * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2))) **
              2 /
              delta ** 2
          );

    statsEl.innerHTML = `
      <div class="pg-stat"><span>Observed delta</span><strong>${delta >= 0 ? "+" : ""}${(delta * 100).toFixed(1)}%</strong></div>
      <div class="pg-stat"><span>95% CI on delta</span><strong>[${ciLow.toFixed(1)}%, ${ciHigh.toFixed(1)}%]</strong></div>
      <div class="pg-stat${significant ? " is-accent" : ""}"><span>Verdict (95%)</span><strong>${significant ? "Real signal" : "Could be noise"}</strong></div>
      <div class="pg-stat"><span>Min N (80% power)</span><strong>${Number.isFinite(needed) ? needed.toLocaleString() : "—"}</strong></div>
    `;
    noteEl.textContent = significant
      ? `At N=${n}, the 95% confidence interval excludes 0% — this improvement is unlikely to be random luck.`
      : `At N=${n}, the 95% confidence interval crosses 0% — you need roughly ${Number.isFinite(needed) ? needed.toLocaleString() : "infinite"} golden cases to tell a ${(Math.abs(delta) * 100).toFixed(0)}% difference from noise.`;
  };

  [p1El, p2El, nEl].forEach((el) => el.addEventListener("input", update));
  update();
}

function mountGuardrail(root) {
  root.innerHTML = `
    <div class="pg-head">
      <span class="pg-kicker">Interactive simulator</span>
      <h4 class="pg-title">Guardrail Latency vs. False-Positive Trade-off</h4>
    </div>
    <div class="pg-controls">
      <div class="pg-field">
        <label class="pg-label">Execution topology
          <select class="pg-select" data-role="mode">
            <option value="serial">Serial (run each rail sequentially)</option>
            <option value="parallel" selected>Parallel (async input rails + fast regex)</option>
          </select>
        </label>
      </div>
      <div class="pg-field">
        <label class="pg-label">Guardrail depth
          <select class="pg-select" data-role="layers">
            <option value="fast">1. Fast Regex + PII scrub only</option>
            <option value="in" selected>2. + Input Injection/Topic Classifier</option>
            <option value="full">3. + Buffered Output Faithfulness Check</option>
          </select>
        </label>
      </div>
      <div class="pg-field">
        <label class="pg-label">Classifier strictness <strong data-role="strict-val">0.60</strong>
          <input type="range" class="pg-range" data-role="strict" min="0.2" max="0.95" step="0.05" value="0.6" />
        </label>
      </div>
    </div>
    <div class="pg-stats" data-role="stats"></div>
    <p class="pg-note" data-role="note"></p>
  `;

  const modeEl = root.querySelector('[data-role="mode"]');
  const layersEl = root.querySelector('[data-role="layers"]');
  const strictEl = root.querySelector('[data-role="strict"]');
  const statsEl = root.querySelector('[data-role="stats"]');
  const noteEl = root.querySelector('[data-role="note"]');

  const update = () => {
    const mode = modeEl.value;
    const layers = layersEl.value;
    const strict = Number(strictEl.value);
    root.querySelector('[data-role="strict-val"]').textContent = strict.toFixed(2);

    const inputMs = layers === "fast" ? 5 : mode === "parallel" ? 90 : 5 + 90 + 45;
    const outputMs = layers === "full" ? (mode === "parallel" ? 140 : 240) : 0;
    const totalAddedMs = inputMs + outputMs;

    const baseRecall = layers === "fast" ? 42 : layers === "in" ? 76 : 90;
    const recall = Math.min(99, Math.round(baseRecall + (strict - 0.5) * 20));
    const fpRate = Math.max(0.2, Number(((layers === "fast" ? 0.3 : 0.8) + Math.max(0, strict - 0.5) ** 1.7 * 28).toFixed(1)));

    statsEl.innerHTML = `
      <div class="pg-stat"><span>Added TTFT latency</span><strong>+${totalAddedMs} ms</strong></div>
      <div class="pg-stat is-accent"><span>Attack block recall</span><strong>${recall}%</strong></div>
      <div class="pg-stat"><span>Benign false-positive</span><strong>${fpRate}%</strong></div>
      <div class="pg-stat"><span>Streaming UX</span><strong>${layers === "full" ? "Buffered chunks" : "Immediate SSE"}</strong></div>
    `;
    noteEl.textContent =
      fpRate >= 4
        ? `Warning: at strictness ${strict.toFixed(2)}, roughly ${fpRate}% of benign user prompts get falsely blocked—test on a harmless lookalike suite before shipping.`
        : mode === "serial" && layers !== "fast"
        ? `Running input rails serially adds ${inputMs} ms before the LLM even starts prefill. Run input classifiers in parallel to hide latency.`
        : `Balanced posture: low false-positive friction (${fpRate}%) with ${totalAddedMs} ms total guardrail latency overhead.`;
  };

  [modeEl, layersEl, strictEl].forEach((el) => {
    el.addEventListener("input", update);
    el.addEventListener("change", update);
  });
  update();
}

const MOUNTS = {
  sampling: mountSampling,
  "kv-cache": mountKvCache,
  pricing: mountPricing,
  quantization: mountQuantization,
  "eval-power": mountEvalPower,
  guardrail: mountGuardrail,
};

export function initPlaygrounds(container = document) {
  const targets = [...container.querySelectorAll(`${SELECTOR}:not([data-playground-ready])`)];

  for (const element of targets) {
    const raw = element.dataset.playgroundSrc;
    if (raw) {
      const cfg = parseConfig(decodeURIComponent(raw));
      const mount = MOUNTS[cfg.type];
      if (mount) mount(element, cfg);
      else element.textContent = `Unknown playground type: ${cfg.type || "missing"}`;
      element.removeAttribute("data-playground-src");
    }
    element.setAttribute("data-playground-ready", "");
  }

  return targets.length;
}
