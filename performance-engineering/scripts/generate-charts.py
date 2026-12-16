#!/usr/bin/env python3
"""
Pure-Python SVG Chart Generator for Coin Manager Performance Engineering Reports.
Reads exact measured JSON/CSV/TXT artifacts from performance-engineering/results/
and outputs crisp, publication-grade SVG charts to performance-engineering/reports/charts/.
"""
import json
import os
import html

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RES = os.path.join(ROOT, "results")
OUT = os.path.join(ROOT, "reports", "charts")
os.makedirs(OUT, exist_ok=True)

BG = "#0f172a"
PANEL = "#1e293b"
GRID = "#334155"
TEXT = "#f8fafc"
MUTED = "#94a3b8"
BLUE = "#38bdf8"
GREEN = "#4ade80"
AMBER = "#fbbf24"
RED = "#f87171"
PURPLE = "#c084fc"
CYAN = "#22d3ee"

def svg_header(w, h, title, subtitle=""):
    return [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" style="font-family:Inter,system-ui,-apple-system,sans-serif;background:{BG};border-radius:10px">',
        f'  <rect width="{w}" height="{h}" fill="{BG}" rx="10"/>',
        f'  <text x="28" y="34" fill="{TEXT}" font-size="18" font-weight="700">{html.escape(title)}</text>',
        f'  <text x="28" y="54" fill="{MUTED}" font-size="12">{html.escape(subtitle)}</text>',
    ]

def save_svg(name, lines):
    lines.append("</svg>")
    path = os.path.join(OUT, name)
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))
    print(f"Generated {path}")

def chart_stage1_ramp():
    d = json.load(open(os.path.join(RES, "stage1", "baseline_clean_ramp.json")))["metrics"]
    tiers = [5, 10, 25, 50, 100, 150, 200]
    rps = [d[f"clean_vu{t}_reqs"]["count"] / 10.0 for t in tiers]
    p50 = [d[f"clean_vu{t}_ms"]["med"] for t in tiers]
    p95 = [d[f"clean_vu{t}_ms"]["p(95)"] for t in tiers]
    p99 = [d[f"clean_vu{t}_ms"]["p(99)"] for t in tiers]

    w, h = 880, 420
    lines = svg_header(w, h, "Etapa 1 — Throughput (RPS) vs Latencia por VUs (Baseline Limpo)",
                       "Ponto de inflexao em 10 VUs: throughput satura em ~438-464 RPS enquanto latencia cresce linearmente (Lei de Little)")

    # Plot area
    px, py, pw, ph = 75, 80, 725, 275
    lines.append(f'  <rect x="{px}" y="{py}" width="{pw}" height="{ph}" fill="{PANEL}" rx="6"/>')

    # Horizontal grid (left axis: Latency 0..550ms, right axis: RPS 0..550)
    max_val = 550.0
    for i in range(6):
        val = i * 110
        y = py + ph - (val / max_val) * ph
        lines.append(f'  <line x1="{px}" y1="{y:.1f}" x2="{px+pw}" y2="{y:.1f}" stroke="{GRID}" stroke-dasharray="4,4"/>')
        lines.append(f'  <text x="{px-10}" y="{y+4:.1f}" fill="{MUTED}" font-size="11" text-anchor="end">{val} ms</text>')
        lines.append(f'  <text x="{px+pw+10}" y="{y+4:.1f}" fill="{BLUE}" font-size="11" text-anchor="start">{val} RPS</text>')

    xs = [px + 45 + i * (pw - 90) / (len(tiers) - 1) for i in range(len(tiers))]

    # Inflection highlight at 10 VUs (index 1)
    lines.append(f'  <line x1="{xs[1]:.1f}" y1="{py}" x2="{xs[1]:.1f}" y2="{py+ph}" stroke="{AMBER}" stroke-width="1.5" stroke-dasharray="6,4"/>')
    lines.append(f'  <text x="{xs[1]+6:.1f}" y="{py+18}" fill="{AMBER}" font-size="11" font-weight="600">Inflexao: 10 VUs (~438 RPS)</text>')

    # RPS bars (subtle)
    for x, r, t in zip(xs, rps, tiers):
        bh = (r / max_val) * ph
        lines.append(f'  <rect x="{x-16:.1f}" y="{py+ph-bh:.1f}" width="32" height="{bh:.1f}" fill="{BLUE}" opacity="0.28" rx="3"/>')
        lines.append(f'  <text x="{x:.1f}" y="{py+ph-bh-6:.1f}" fill="{BLUE}" font-size="10" font-weight="600" text-anchor="middle">{r:.0f}</text>')
        lines.append(f'  <text x="{x:.1f}" y="{py+ph+20}" fill="{TEXT}" font-size="11" text-anchor="middle">{t} VUs</text>')

    def polyline(vals, color, label_pts=False):
        pts = " ".join(f"{x:.1f},{py + ph - (v / max_val) * ph:.1f}" for x, v in zip(xs, vals))
        lines.append(f'  <polyline fill="none" stroke="{color}" stroke-width="2.6" points="{pts}"/>')
        for x, v in zip(xs, vals):
            y = py + ph - (v / max_val) * ph
            lines.append(f'  <circle cx="{x:.1f}" cy="{y:.1f}" r="4" fill="{color}"/>')
            if label_pts:
                lines.append(f'  <text x="{x:.1f}" y="{y-8:.1f}" fill="{color}" font-size="10" text-anchor="middle">{v:.0f}ms</text>')

    polyline(p50, GREEN)
    polyline(p95, AMBER)
    polyline(p99, RED, label_pts=True)

    # Legend
    ly = h - 22
    legend = [(BLUE, "Throughput (RPS)"), (GREEN, "Latencia p50 (ms)"), (AMBER, "Latencia p95 (ms)"), (RED, "Latencia p99 (ms)")]
    lx = 150
    for col, lbl in legend:
        lines.append(f'  <rect x="{lx}" y="{ly-9}" width="12" height="12" fill="{col}" rx="2"/>')
        lines.append(f'  <text x="{lx+18}" y="{ly+1}" fill="{TEXT}" font-size="12">{lbl}</text>')
        lx += 160

    save_svg("stage1_throughput_latency.svg", lines)

def chart_stage1_endpoints():
    d = json.load(open(os.path.join(RES, "stage1", "endpoint_profile.json")))["metrics"]
    eps = [
        ("POST /auth/sign-in", "ep_signin_ms"),
        ("POST /debts/payment/:id", "ep_debt_pay_ms"),
        ("POST /transactions/store", "ep_store_tx_ms"),
        ("GET /credits", "ep_credits_ms"),
        ("GET /transactions/historic", "ep_historic_ms"),
        ("GET /credits/all", "ep_credits_all_ms"),
        ("GET /debts", "ep_debts_ms"),
        ("GET /debts/all", "ep_debts_all_ms"),
        ("GET /health", "ep_health_ms"),
    ]
    w, h = 880, 440
    lines = svg_header(w, h, "Etapa 1 — Latencia por Endpoint (p50, p95 e p99)",
                       "Perfil isolado (30 VUs; 20 VUs em sign-in): bcrypt (custo 12) e 6 queries em debt/payment lideram p95/p99")
    px, py, pw, ph = 200, 80, 620, 300
    lines.append(f'  <rect x="{px}" y="{py}" width="{pw}" height="{ph}" fill="{PANEL}" rx="6"/>')

    max_ms = 1200.0
    for v in range(0, 1201, 200):
        x = px + (v / max_ms) * pw
        lines.append(f'  <line x1="{x:.1f}" y1="{py}" x2="{x:.1f}" y2="{py+ph}" stroke="{GRID}" stroke-dasharray="4,4"/>')
        lines.append(f'  <text x="{x:.1f}" y="{py+ph+18}" fill="{MUTED}" font-size="11" text-anchor="middle">{v} ms</text>')

    row_h = ph / len(eps)
    for i, (label, key) in enumerate(eps):
        m = d[key]
        y0 = py + i * row_h + 6
        lines.append(f'  <text x="{px-12}" y="{y0+15:.1f}" fill="{TEXT}" font-size="12" text-anchor="end">{label}</text>')
        for off, col, val in [(0, GREEN, m["med"]), (7, AMBER, m["p(95)"]), (14, RED, m["p(99)"])]:
            bw = max(2.0, (val / max_ms) * pw)
            lines.append(f'  <rect x="{px}" y="{y0+off:.1f}" width="{bw:.1f}" height="6" fill="{col}" rx="2"/>')
        lines.append(f'  <text x="{px + (m["p(99)"]/max_ms)*pw + 8:.1f}" y="{y0+18:.1f}" fill="{RED}" font-size="10.5" font-weight="600">p99={m["p(99)"]:.0f}ms</text>')

    ly = h - 18
    for idx, (col, lbl) in enumerate([(GREEN, "p50 (mediana)"), (AMBER, "p95"), (RED, "p99")]):
        lx = 260 + idx * 160
        lines.append(f'  <rect x="{lx}" y="{ly-9}" width="12" height="10" fill="{col}" rx="2"/>')
        lines.append(f'  <text x="{lx+18}" y="{ly}" fill="{TEXT}" font-size="12">{lbl}</text>')

    save_svg("stage1_endpoint_latency.svg", lines)

def chart_stage2_db():
    # Left panel: pg_stat_statements mean execution time before vs after indexes
    # Right panel: pool sweep RPS & p99
    pools = [2, 5, 13, 25, 50]
    pool_rps, pool_p99 = [], []
    for p in pools:
        m = json.load(open(os.path.join(RES, "stage2", f"pool_{p}.json")))["metrics"]
        pool_rps.append(m["http_reqs"]["rate"])
        pool_p99.append(m["http_req_duration"]["p(99)"])

    queries = [
        ("Session (token)", 4.473, 0.033),
        ("Transaction (userId)", 9.201, 0.226),
        ("Credit (userId,paid)", 5.047, 0.038),
        ("Debt (userId,paid)", 4.993, 0.037),
        ("Debt All (userId)", 3.594, 0.044),
    ]

    w, h = 920, 420
    lines = svg_header(w, h, "Etapa 2 — Impacto de Indices (71.4x menos tempo de DB) e Dimensionamento do Pool",
                       "Dataset realista (50k sessoes, 100k transacoes, 40k dividas, 40k creditos)")

    # Left panel
    lx, ly, lw, lh = 160, 82, 290, 265
    lines.append(f'  <rect x="{lx}" y="{ly}" width="{lw}" height="{lh}" fill="{PANEL}" rx="6"/>')
    lines.append(f'  <text x="{lx+lw/2:.0f}" y="{ly-10}" fill="{TEXT}" font-size="13" font-weight="600" text-anchor="middle">Tempo Medio SQL (ms) — Sem vs Com Indice</text>')
    max_q = 10.0
    rh = lh / len(queries)
    for i, (qname, before, after) in enumerate(queries):
        y = ly + i * rh + 12
        lines.append(f'  <text x="{lx-10}" y="{y+15:.1f}" fill="{TEXT}" font-size="11" text-anchor="end">{qname}</text>')
        bw1 = (before / max_q) * (lw - 60)
        bw2 = max(3.0, (after / max_q) * (lw - 60))
        lines.append(f'  <rect x="{lx+4}" y="{y:.1f}" width="{bw1:.1f}" height="12" fill="{RED}" rx="2"/>')
        lines.append(f'  <text x="{lx+bw1+9:.1f}" y="{y+10:.1f}" fill="{RED}" font-size="10">{before:.2f}ms</text>')
        lines.append(f'  <rect x="{lx+4}" y="{y+15:.1f}" width="{bw2:.1f}" height="12" fill="{GREEN}" rx="2"/>')
        lines.append(f'  <text x="{lx+bw2+9:.1f}" y="{y+25:.1f}" fill="{GREEN}" font-size="10" font-weight="600">{after:.3f}ms ({before/after:.0f}x)</text>')

    # Right panel: Pool size vs RPS & p99
    rx, ry, rw, rh2 = 520, 82, 360, 265
    lines.append(f'  <rect x="{rx}" y="{ry}" width="{rw}" height="{rh2}" fill="{PANEL}" rx="6"/>')
    lines.append(f'  <text x="{rx+rw/2:.0f}" y="{ry-10}" fill="{TEXT}" font-size="13" font-weight="600" text-anchor="middle">Prisma connection_limit (100 VUs): RPS vs p99</text>')
    max_r = 360.0
    max_p99 = 5500.0
    xs = [rx + 38 + i * (rw - 76) / (len(pools) - 1) for i in range(len(pools))]
    for x, p, r_val in zip(xs, pools, pool_rps):
        bh = (r_val / max_r) * (rh2 - 30)
        lines.append(f'  <rect x="{x-18:.1f}" y="{ry+rh2-bh:.1f}" width="36" height="{bh:.1f}" fill="{BLUE}" opacity="0.65" rx="3"/>')
        lines.append(f'  <text x="{x:.1f}" y="{ry+rh2-bh-6:.1f}" fill="{BLUE}" font-size="10" font-weight="600" text-anchor="middle">{r_val:.0f}</text>')
        lines.append(f'  <text x="{x:.1f}" y="{ry+rh2+18}" fill="{TEXT}" font-size="11" text-anchor="middle">pool={p}</text>')
    pts = " ".join(f"{x:.1f},{ry + rh2 - (v / max_p99) * (rh2 - 30):.1f}" for x, v in zip(xs, pool_p99))
    lines.append(f'  <polyline fill="none" stroke="{RED}" stroke-width="2.5" points="{pts}"/>')
    for x, v in zip(xs, pool_p99):
        y = ry + rh2 - (v / max_p99) * (rh2 - 30)
        lines.append(f'  <circle cx="{x:.1f}" cy="{y:.1f}" r="4.5" fill="{RED}"/>')
        lines.append(f'  <text x="{x:.1f}" y="{y-9:.1f}" fill="{RED}" font-size="9.5" text-anchor="middle">{v/1000:.2f}s</text>')

    ly_leg = h - 22
    for idx, (col, lbl) in enumerate([(RED, "Sem Indice / p99 (s)"), (GREEN, "Com Indice (ms)"), (BLUE, "Throughput Pool (RPS)")]):
        x0 = 180 + idx * 210
        lines.append(f'  <rect x="{x0}" y="{ly_leg-9}" width="12" height="12" fill="{col}" rx="2"/>')
        lines.append(f'  <text x="{x0+18}" y="{ly_leg+1}" fill="{TEXT}" font-size="12">{lbl}</text>')

    save_svg("stage2_indexes_and_pool.svg", lines)

def chart_stage3_node():
    uv4 = json.load(open(os.path.join(RES, "stage3", "auth_uv4.json")))["metrics"]
    uv12 = json.load(open(os.path.join(RES, "stage3", "auth_uv12.json")))["metrics"]

    w, h = 900, 400
    lines = svg_header(w, h, "Etapa 3 — V8 CPU Hotspots e Impacto de UV_THREADPOOL_SIZE no bcrypt",
                       "jsonwebtoken@9 createPublicKey consome 64% da CPU ativa da main thread; UV=12 dobra RPS de login (+113.5%)")

    # Left: Active V8 CPU hotspots
    lx, ly, lw, lh = 190, 85, 290, 240
    lines.append(f'  <rect x="{lx}" y="{ly}" width="{lw}" height="{lh}" fill="{PANEL}" rx="6"/>')
    lines.append(f'  <text x="{lx+lw/2:.0f}" y="{ly-10}" fill="{TEXT}" font-size="13" font-weight="600" text-anchor="middle">Hotspots de CPU Ativa (V8 --cpu-prof)</text>')
    hotspots = [
        ("jwt createPublicKey", 64.0, RED),
        ("JSON.stringify", 5.6, AMBER),
        ("Prisma Engine IPC", 5.2, PURPLE),
        ("Network writev", 1.4, BLUE),
        ("Garbage Collector", 1.0, CYAN),
        ("Outros (Express/JS)", 22.8, MUTED),
    ]
    rh = lh / len(hotspots)
    for i, (name, pct, col) in enumerate(hotspots):
        y = ly + i * rh + 12
        bw = (pct / 75.0) * (lw - 65)
        lines.append(f'  <text x="{lx-10}" y="{y+12:.1f}" fill="{TEXT}" font-size="11" text-anchor="end">{name}</text>')
        lines.append(f'  <rect x="{lx+6}" y="{y:.1f}" width="{bw:.1f}" height="16" fill="{col}" rx="3"/>')
        lines.append(f'  <text x="{lx+bw+12:.1f}" y="{y+12:.1f}" fill="{col}" font-size="11" font-weight="600">{pct:.1f}%</text>')

    # Right: UV_THREADPOOL_SIZE 4 vs 12 on /auth/sign-in
    rx, ry, rw, rh2 = 540, 85, 320, 240
    lines.append(f'  <rect x="{rx}" y="{ry}" width="{rw}" height="{rh2}" fill="{PANEL}" rx="6"/>')
    lines.append(f'  <text x="{rx+rw/2:.0f}" y="{ry-10}" fill="{TEXT}" font-size="13" font-weight="600" text-anchor="middle">POST /auth/sign-in (20 VUs): UV=4 vs UV=12</text>')

    bars = [
        ("RPS (UV=4)", uv4["http_reqs"]["rate"], 45.0, RED, f'{uv4["http_reqs"]["rate"]:.1f} RPS'),
        ("RPS (UV=12)", uv12["http_reqs"]["rate"], 45.0, GREEN, f'{uv12["http_reqs"]["rate"]:.1f} RPS (+114%)'),
        ("Med ms (UV=4)", uv4["http_req_duration"]["med"], 1200.0, AMBER, f'{uv4["http_req_duration"]["med"]:.0f} ms'),
        ("Med ms (UV=12)", uv12["http_req_duration"]["med"], 1200.0, BLUE, f'{uv12["http_req_duration"]["med"]:.0f} ms (-55%)'),
    ]
    for i, (lbl, val, mx, col, txt) in enumerate(bars):
        y = ry + 20 + i * 52
        bw = (val / mx) * (rw - 125)
        lines.append(f'  <text x="{rx+10}" y="{y+15}" fill="{MUTED}" font-size="11">{lbl}</text>')
        lines.append(f'  <rect x="{rx+105}" y="{y+2}" width="{bw:.1f}" height="18" fill="{col}" rx="3"/>')
        lines.append(f'  <text x="{rx+112+bw:.1f}" y="{y+15}" fill="{col}" font-size="11" font-weight="600">{txt}</text>')

    save_svg("stage3_cpu_hotspots_and_uv.svg", lines)

def chart_stage4_cache():
    nocache = json.load(open(os.path.join(RES, "stage4", "nocache_reads.json")))["metrics"]
    mixed = json.load(open(os.path.join(RES, "stage4", "cache_mixed_invalidation.json")))["metrics"]
    warm = json.load(open(os.path.join(RES, "stage4", "cache_aside_warm.json")))["metrics"]
    st_un = json.load(open(os.path.join(RES, "stage4", "stampede_unlocked.json")))["metrics"]
    st_lk = json.load(open(os.path.join(RES, "stage4", "stampede_locked.json")))["metrics"]

    w, h = 920, 410
    lines = svg_header(w, h, "Etapa 4 — Redis Cache-Aside, Invalidacao e Protecao contra Cache Stampede",
                       "Cache-Aside escala throughput 23.1x (5,707 RPS); Single-Flight reduz latencia p95 em stampede 31.8x")

    # Left: Throughput comparison
    lx, ly, lw, lh = 65, 85, 390, 260
    lines.append(f'  <rect x="{lx}" y="{ly}" width="{lw}" height="{lh}" fill="{PANEL}" rx="6"/>')
    lines.append(f'  <text x="{lx+lw/2:.0f}" y="{ly-10}" fill="{TEXT}" font-size="13" font-weight="600" text-anchor="middle">Throughput (RPS) &amp; p95 (ms) — 50 VUs</text>')
    items = [
        ("Sem Cache", nocache["http_reqs"]["rate"], nocache["http_req_duration"]["p(95)"], RED),
        ("Mix 90/10+Inval", mixed["http_reqs"]["rate"], mixed["http_req_duration"]["p(95)"], AMBER),
        ("Cache Warm", warm["http_reqs"]["rate"], warm["http_req_duration"]["p(95)"], GREEN),
    ]
    max_rps = 6200.0
    for i, (lbl, r_val, p95_val, col) in enumerate(items):
        cx = lx + 70 + i * 125
        bh = max(8.0, (r_val / max_rps) * (lh - 45))
        lines.append(f'  <rect x="{cx-32}" y="{ly+lh-bh:.1f}" width="64" height="{bh:.1f}" fill="{col}" rx="4"/>')
        lines.append(f'  <text x="{cx}" y="{ly+lh-bh-16:.1f}" fill="{col}" font-size="12" font-weight="700" text-anchor="middle">{r_val:.0f} RPS</text>')
        lines.append(f'  <text x="{cx}" y="{ly+lh-bh-3:.1f}" fill="{MUTED}" font-size="10" text-anchor="middle">p95={p95_val:.1f}ms</text>')
        lines.append(f'  <text x="{cx}" y="{ly+lh+18}" fill="{TEXT}" font-size="11" text-anchor="middle">{lbl}</text>')

    # Right: Stampede 80 VUs
    rx, ry, rw, rh2 = 500, 85, 390, 260
    lines.append(f'  <rect x="{rx}" y="{ry}" width="{rw}" height="{rh2}" fill="{PANEL}" rx="6"/>')
    lines.append(f'  <text x="{rx+rw/2:.0f}" y="{ry-10}" fill="{TEXT}" font-size="13" font-weight="600" text-anchor="middle">Cache Stampede (80 VUs simultaneos em chave fria)</text>')
    st_items = [
        ("Sem Lock (80 misses)", st_un["http_req_duration"]["p(95)"], RED, "191 queries DB / 304ms DB"),
        ("Single-Flight (1 miss)", st_lk["http_req_duration"]["p(95)"], GREEN, "21 queries DB / 2.4ms DB"),
    ]
    max_st = 4000.0
    for i, (lbl, p95_val, col, sub) in enumerate(st_items):
        cx = rx + 105 + i * 180
        bh = max(10.0, (p95_val / max_st) * (rh2 - 55))
        lines.append(f'  <rect x="{cx-42}" y="{ry+rh2-bh:.1f}" width="84" height="{bh:.1f}" fill="{col}" rx="4"/>')
        lines.append(f'  <text x="{cx}" y="{ry+rh2-bh-18:.1f}" fill="{col}" font-size="12" font-weight="700" text-anchor="middle">p95={p95_val:.0f}ms</text>')
        lines.append(f'  <text x="{cx}" y="{ry+rh2-bh-4:.1f}" fill="{MUTED}" font-size="9.5" text-anchor="middle">{sub}</text>')
        lines.append(f'  <text x="{cx}" y="{ry+rh2+18}" fill="{TEXT}" font-size="11" text-anchor="middle">{lbl}</text>')

    save_svg("stage4_redis_cache_impact.svg", lines)

def chart_stage8_final():
    bf_path = os.path.join(RES, "stage8", "before_original.json")
    af_path = os.path.join(RES, "stage8", "after_optimized.json")
    if not (os.path.exists(bf_path) and os.path.exists(af_path)):
        print("Stage 8 JSON not ready yet, skipping stage8 chart.")
        return
    bf = json.load(open(bf_path))["metrics"]
    af = json.load(open(af_path))["metrics"]

    w, h = 920, 420
    lines = svg_header(w, h, "Etapa 8 — Benchmark Final: Arquitetura Original vs Otimizada (Sem Alterar Codigo)",
                       "Mesmo dataset de escala e carga mista (85% leitura / 15% escrita, 50 e 150 VUs)")

    # Left: Throughput RPS
    lx, ly, lw, lh = 60, 85, 360, 260
    lines.append(f'  <rect x="{lx}" y="{ly}" width="{lw}" height="{lh}" fill="{PANEL}" rx="6"/>')
    lines.append(f'  <text x="{lx+lw/2:.0f}" y="{ly-10}" fill="{TEXT}" font-size="13" font-weight="600" text-anchor="middle">Throughput Agregado (RPS)</text>')
    r_bf = bf["http_reqs"]["rate"]
    r_af = af["http_reqs"]["rate"]
    max_r = max(r_bf, r_af) * 1.2
    for i, (lbl, val, col) in enumerate([("Original", r_bf, RED), ("Otimizada", r_af, GREEN)]):
        cx = lx + 100 + i * 160
        bh = max(10.0, (val / max_r) * (lh - 45))
        lines.append(f'  <rect x="{cx-40}" y="{ly+lh-bh:.1f}" width="80" height="{bh:.1f}" fill="{col}" rx="4"/>')
        gain = f" ({r_af/max(r_bf,0.1):.1f}x)" if i == 1 else ""
        lines.append(f'  <text x="{cx}" y="{ly+lh-bh-10:.1f}" fill="{col}" font-size="13" font-weight="700" text-anchor="middle">{val:.0f} RPS{gain}</text>')
        lines.append(f'  <text x="{cx}" y="{ly+lh+20}" fill="{TEXT}" font-size="12" text-anchor="middle">{lbl}</text>')

    # Right: Latency p50, p95, p99
    rx, ry, rw, rh2 = 460, 85, 420, 260
    lines.append(f'  <rect x="{rx}" y="{ry}" width="{rw}" height="{rh2}" fill="{PANEL}" rx="6"/>')
    lines.append(f'  <text x="{rx+rw/2:.0f}" y="{ry-10}" fill="{TEXT}" font-size="13" font-weight="600" text-anchor="middle">Latencia HTTP (ms): p50, p95 e p99 (menor e melhor)</text>')
    stats = [
        ("p50", bf["http_req_duration"]["med"], af["http_req_duration"]["med"]),
        ("p95", bf["http_req_duration"]["p(95)"], af["http_req_duration"]["p(95)"]),
        ("p99", bf["http_req_duration"]["p(99)"], af["http_req_duration"]["p(99)"]),
    ]
    max_l = max(max(a, b) for _, a, b in stats) * 1.2
    for i, (lbl, v_bf, v_af) in enumerate(stats):
        gx = rx + 75 + i * 130
        h1 = max(6.0, (v_bf / max_l) * (rh2 - 45))
        h2 = max(6.0, (v_af / max_l) * (rh2 - 45))
        lines.append(f'  <rect x="{gx-34}" y="{ry+rh2-h1:.1f}" width="30" height="{h1:.1f}" fill="{RED}" rx="3"/>')
        lines.append(f'  <text x="{gx-19}" y="{ry+rh2-h1-6:.1f}" fill="{RED}" font-size="10" font-weight="600" text-anchor="middle">{v_bf:.0f}ms</text>')
        lines.append(f'  <rect x="{gx+4}" y="{ry+rh2-h2:.1f}" width="30" height="{h2:.1f}" fill="{GREEN}" rx="3"/>')
        lines.append(f'  <text x="{gx+19}" y="{ry+rh2-h2-6:.1f}" fill="{GREEN}" font-size="10" font-weight="600" text-anchor="middle">{v_af:.0f}ms</text>')
        lines.append(f'  <text x="{gx}" y="{ry+rh2+20}" fill="{TEXT}" font-size="12" text-anchor="middle">{lbl}</text>')

    ly_leg = h - 20
    for idx, (col, lbl) in enumerate([(RED, "Arquitetura Original"), (GREEN, "Arquitetura Otimizada (Nao-Invasiva)")]):
        x0 = 230 + idx * 240
        lines.append(f'  <rect x="{x0}" y="{ly_leg-9}" width="12" height="12" fill="{col}" rx="2"/>')
        lines.append(f'  <text x="{x0+18}" y="{ly_leg+1}" fill="{TEXT}" font-size="12">{lbl}</text>')

    save_svg("stage8_before_vs_after.svg", lines)

if __name__ == "__main__":
    chart_stage1_ramp()
    chart_stage1_endpoints()
    chart_stage2_db()
    chart_stage3_node()
    chart_stage4_cache()
    chart_stage8_final()
