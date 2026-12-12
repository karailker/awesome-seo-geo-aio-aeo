1	# Competitive plan: awesome-seo against claude-seo (2026-12-11)
2	
3	Source: comparison of `karailker/awesome-seo-geo-aio-aeo` at `0f3d689` with `AgriciDaniel/claude-seo` 2.7.1, plus
4	`docs/research/2026-12-05-claude-seo-gap-analysis.md`, `2026-12-08-full-test-matrix.md` and
5	`2026-12-09-claude-seo-gap-plan.md`. On 2026-12-11 all tests passed on a clean clone: core 381, google 36, yandex 20,
6	bing 10, performance 24, crawl 94.
7	
8	## Strategy
9	
10	Do not chase feature parity with 29 skills and 20 agents. Win the niche that claude-seo serves badly:
11	**an evidence-backed audit that uses the site owner's own data**. That niche means findings that cite observations,
12	measured precision and recall, cross-checks across GSC, Bing, Yandex, GA4, Metrica, Merchant and CrUX, and writes
13	that need approval. Close only the gaps that block adoption (first run, visibility, trust) and the gaps that can be
14	measured without paid services.
15	
16	Every item keeps the hard rules in `CLAUDE.md`. Each finding needs evidence. Missing data is reported as missing.
17	Scores are never presented as ranking factors. Limits carry `VERIFY:`. Tests make no network calls. Writes go through
18	approval. A new top-level dependency needs the owner's approval first.
19	
20	## Phase overview
21	
22	| Phase | Goal | Size | Exit gate |
23	|---|---|---|---|
24	| 0 | Hygiene and trust (done 2026-12-12) | 2–3 days | CI green on every push; no operational data in the public repo |
25	| 1 | Zero-config first run (done 2026-12-12; Yandex and performance cold starts not timed) | 1 week | Fresh machine: install, then `/site-check <url>` gives a report in under 5 minutes with no env vars |
26	| 2 | Positioning and showcase | 1 week | README is a product page with a demo, a sample report and a published benchmark |
27	| 3 | Measurable coverage gaps | 3–4 weeks | G2, G5, G6, G7, G8, G9 and G10-lite shipped, each with golden cases at precision and recall 1.00 |
28	| 4 | Scale and continuity | 3 weeks | Multi-si
... [truncated]