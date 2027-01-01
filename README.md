# k6-test

Performance test of the [fakestoreapi.com](https://fakestoreapi.com) shopper journey, written with k6: one script, five load profiles. CI runs it against a small local stub of the same four endpoints, because the public API blocks GitHub's runners (see [CI](#ci)).

[![k6](https://github.com/MrMeowdyRowdy/k6-test/actions/workflows/k6.yml/badge.svg)](https://github.com/MrMeowdyRowdy/k6-test/actions/workflows/k6.yml)
[Latest report](https://mrmeowdyrowdy.github.io/k6-test/)

## What it tests

One iteration is one shopper, each step in its own `group` so latency is reported per step:

| Group | Request | Checks |
|---|---|---|
| setup, once | `POST /auth/login` with a wrong password | status 401 |
| `login` | `POST /auth/login`, taking the users of `data/users.csv` in turn | status 201, token in body |
| `products` | `GET /products` | status 200, non-empty array |
| `product_detail` | `GET /products/{id}` for a random product | status 200, `id` matches, `title` string, `price` number |
| `cart` | `GET /carts/user/{id}`, id read from the token's `sub` | status 200, every cart's `userId` matches |

If login fails or the product list comes back empty, the iteration stops. Think time between steps is 0.2 to 0.3 s.

Profiles, picked with `PROFILE` (default `smoke`):

| Profile | Executor | Shape | Duration | Where it may run |
|---|---|---|---|---|
| `smoke` | `per-vu-iterations` | 1 VU, one journey per user in the CSV | 5 to 10 s | anywhere |
| `ci` | `constant-arrival-rate` | 20 journeys/s = 80 req/s | 10 s | the local stub (this is what CI runs) |
| `load` | `constant-arrival-rate` | 5 journeys/s = 20 req/s (`RATE` overrides), 20 VUs pre-allocated, max 60 | 1 min | fakestoreapi.com once in a while |
| `stress` | `ramping-arrival-rate` | ramps 10 → 20 → 40 → 80 → 120 iterations/s, 20 s per stage | 80 s | a target you own |
| `spike` | `ramping-arrival-rate` | 5 for 15 s, jump to 150 in 5 s, hold 20 s, drop to 5, recover 15 s | 60 s | a target you own |

fakestoreapi.com is a free public API. Everyday runs against it use smoke only. `stress` and `spike` were never run against it; they were only checked with `k6 inspect` and are meant for a service you control.

## Design choices

- **Arrival rate, not VUs.** With a VU model the request rate falls when the server slows down, which hides the problem. Arrival-rate executors start iterations at a fixed rate whatever the latency, so a slow server shows up as latency, `dropped_iterations` and timeouts. It also fixes the offered load: each journey makes 4 requests, so the default 5 journeys/s is 20 req/s, the original 20 TPS target.
- **Thresholds in the script**, so a miss gives a non-zero exit code. `smoke` and `ci` judge correctness: every check must pass and no request may fail. `load`, `stress` and `spike` allow 3 % (`http_req_failed`, `checks`, `login_failed`). Latency: p95 < 1.5 s for login, product detail and cart, p95 < 2.5 s for `products` (full catalogue payload); `P95_MS` replaces all of them for a target whose normal latency is known. Per-group limits use tags, for example `http_req_duration{group:::login}`. `smoke` has no latency limit, because a p95 over five iterations of a free third-party API is noise. `ci` also fails on any dropped iteration, so the 80 req/s are really offered.
- **Custom metrics**: `login_duration` (Trend), `login_failed` (Rate), `products_viewed` (Counter, successful detail views).
- **No remote imports.** The old version imported `k6-reporter` from the unpinned `main` branch of a GitHub repo, which is a supply-chain risk. Reports now come from k6's built-in web dashboard export, with `--summary-export` for the JSON.
- **Credentials in a CSV** read once through `SharedArray`; the file holds the public demo users of the API.
- **A stub with real behaviour** (`stub/server.js`, Node built-ins only): login answers 201 with a JWT whose `sub` is the user id, 401 on bad credentials, and carts are filtered by user. It keeps its own copy of the demo users, so a wrong CSV fails. Break any of these and the run goes red.

```
data/users.csv               # demo users (user,passwd)
scripts/store-journey.js     # the k6 script, all profiles
stub/server.js               # local target with the same four endpoints
docs/findings.md             # results and analysis
docs/results-report-es.pdf   # original 2025 results report (Spanish, PDF)
results/                     # generated, not committed
```

## Run it

Prerequisite: [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) (tested with v2.4.0); Node 18 or newer for the stub. From the repository root:

```bash
mkdir -p results
node stub/server.js &                                                                   # local target, port 8787 (PORT overrides)
export K6_WEB_DASHBOARD=true K6_WEB_DASHBOARD_PERIOD=1s K6_WEB_DASHBOARD_EXPORT=results/report.html
BASE_URL=http://127.0.0.1:8787 PROFILE=ci P95_MS=100 k6 run scripts/store-journey.js    # what CI runs
k6 run --summary-export results/summary.json scripts/store-journey.js                 # smoke, public API
PROFILE=load k6 run --summary-export results/summary.json scripts/store-journey.js    # load, public API
k6 inspect -e PROFILE=stress scripts/store-journey.js                                  # check a profile parses
```

Open `results/report.html` in a browser. `BASE_URL` points the script at another target (default `https://fakestoreapi.com`). Without `K6_WEB_DASHBOARD_PERIOD=1s` the dashboard skips the report on a 10 s run. To see the latency limits fail, start the stub with `STUB_LATENCY_MS=150`.

## CI

`.github/workflows/k6.yml` runs on push and pull request to `main`, nightly at 05:00 UTC, and on demand. It starts `stub/server.js`, runs the `ci` profile against it (about 200 journeys in 10 s) and publishes the report from `main` to GitHub Pages: [mrmeowdyrowdy.github.io/k6-test](https://mrmeowdyrowdy.github.io/k6-test/). The report says on top that its target is the stub.

What a green run proves: the script, its checks and its thresholds work, and the arrival-rate executor holds 80 req/s. What it does not prove: anything about fakestoreapi.com's speed or availability.

CI does not call the public API at all. Cloudflare answers every login from GitHub's runners with a 403 challenge page, so a job against it could only ever fail. The public API stays the script's default target: run the smoke profile from your own machine to check that the stub still matches it.

## Findings

Full analysis in [docs/findings.md](docs/findings.md). Original 2025 report: [Spanish, PDF](docs/results-report-es.pdf).

- **2027-01-01, CI:** the nightly has been red since 2026-11-13, 49 nights in a row, because Cloudflare refuses GitHub's runners (`403 Just a moment...` on login). From a home connection the same script passes 41 of 41 checks. CI now tests against a local stub.
- **2026-10-20, smoke (2 runs):** green, 0 % failures, all checks passed. `GET /products` is the slowest step (p95 about 1.1 to 1.8 s) because it returns the whole catalogue.
- **2026-10-20, load (1 run, 20 iterations/s):** the API could not follow. 0.51 iterations/s achieved, 1,098 iterations dropped, 10.4 % request failures (60 s timeouts), p95 login 11.9 s and 60 s for the other steps. 20 iterations/s is about 80 req/s here, which this free service does not sustain; login never failed, it only slowed down. The default is now 5 journeys/s (20 req/s, the original target); it was not re-run against the free API.
- **2025, login only, 20 VUs:** 1,784 requests at about 35 req/s, p95 381.8 ms, 0 % HTTP failures, but every `status is 200` check failed. That was blamed on a Cloudflare challenge; in October 2026 the endpoint answered **201**, so the status check was the likely cause. The new script asserts 201 and the token.
