"""P01 model: EV linehaul scheduling and charging, as a MILP on HiGHS through highspy.

Each truck's day is a path of arcs: home -> leg -> ... -> leg -> home, or the empty arc (stay home).
Arcs are pre-filtered for timing (deadhead arrives by the next start, home by 24:00) and maintenance,
so only battery, chargers and cost are left to the solver. Each arc fixes the wait that precedes its
head (where and when the truck idles), which is where charging can happen. Charge variables live
per (truck, depot, slot, charger type): a truck's waits never overlap, so at most one used arc
covers any given slot.

Run from sessions/01-fundamentals: `uv run python exercises/homework-p01/p01_model.py`, then prove it
with `uv run python exercises/homework-p01/p01_checker.py`.
"""

import csv
import json
import time
from pathlib import Path

import highspy

DATA_DIR = Path(__file__).parent / "data"
DAY = 24 * 60
SLOT = 30
HOME = None  # arc endpoint meaning "the truck's home depot" (source or sink)


def contract_status(model_status, has_solution):
    """Translate a HiGHS model status into 'optimal', 'feasible' or 'no_solution'.

    A proven optimum is 'optimal'. A stop on the time limit with an incumbent is
    'feasible', never 'optimal'. No primal solution is 'no_solution', whatever the status.
    """
    if not has_solution:
        return "no_solution"
    if model_status == highspy.HighsModelStatus.kOptimal:
        return "optimal"
    return "feasible"


def _minutes(value):
    hours, minutes = value.split(":")
    return int(hours) * 60 + int(minutes)


def _rows(data_dir, name):
    with open(Path(data_dir) / name, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def _load(data_dir):
    trips = {
        r["trip_id"]: {
            "origin": r["origin_depot"],
            "dest": r["destination_depot"],
            "start": _minutes(r["start_time"]),
            "end": _minutes(r["end_time"]),
            "energy": float(r["energy_kwh"]),
            "penalty": float(r["cancel_penalty"]),
        }
        for r in _rows(data_dir, "trips.csv")
    }
    vehicles = {
        r["vehicle_id"]: {
            "home": r["home_depot"],
            "min": float(r["min_soc_kwh"]),
            "init": float(r["initial_soc_kwh"]),
            "max": float(r["max_soc_kwh"]),
            "kw": float(r["max_charge_kw"]),
            "maint": (_minutes(r["maintenance_start"]), _minutes(r["maintenance_end"]))
            if r["maintenance_start"]
            else None,
        }
        for r in _rows(data_dir, "vehicles.csv")
    }
    depots = {
        r["depot"]: {
            "count": {"slow": int(r["chargers_slow"]), "fast": int(r["chargers_fast"])},
            "kw": {"slow": float(r["slow_kw"]), "fast": float(r["fast_kw"])},
        }
        for r in _rows(data_dir, "depots.csv")
    }
    deadhead = {
        (r["from_depot"], r["to_depot"]): (float(r["minutes"]), float(r["energy_kwh"]))
        for r in _rows(data_dir, "deadhead_minutes.csv")
    }
    tariffs = [
        (_minutes(r["start_time"]), _minutes(r["end_time"]), float(r["price_per_kwh"]))
        for r in _rows(data_dir, "tariff_blocks.csv")
    ]
    params = {r["parameter"]: float(r["value"]) for r in _rows(data_dir, "parameters.csv")}
    return trips, vehicles, depots, deadhead, tariffs, params


def _overlaps(window, start, end):
    """A drive or charge [start, end) overlaps a maintenance window (same test as the checker)."""
    return window is not None and end > start and start < window[1] and end > window[0]


def _arcs(vehicle, trips, deadhead):
    """Feasible arcs (tail, head) for one truck, each with its deadhead and the wait before head.

    tail/head are trip ids or HOME. The wait is (from, until, depot); the empty day is (HOME, HOME).
    """
    home, maint = vehicle["home"], vehicle["maint"]
    ok_trips = [t for t, trip in trips.items() if not _overlaps(maint, trip["start"], trip["end"])]
    arcs = {}

    def add(tail, head, depart, src, dst, until):
        minutes, kwh = deadhead[src, dst]
        arrive = depart + minutes
        if arrive > until or _overlaps(maint, depart, arrive):
            return
        arcs[tail, head] = {"minutes": minutes, "kwh": kwh, "wait": (arrive, until, dst)}

    for j in ok_trips:
        add(HOME, j, 0, home, trips[j]["origin"], trips[j]["start"])
        add(j, HOME, trips[j]["end"], trips[j]["dest"], home, DAY)
        for i in ok_trips:
            if i != j and (trips[i]["start"], i) < (trips[j]["start"], j):
                add(i, j, trips[i]["end"], trips[i]["dest"], trips[j]["origin"], trips[j]["start"])
    arcs[HOME, HOME] = {"minutes": 0.0, "kwh": 0.0, "wait": (0, DAY, home)}
    return arcs


def solve(data_dir=DATA_DIR, time_limit=120.0):
    """Solve the instance in data_dir and return a JSON-serialisable solution dict.

    The dict has status, objective, assign, cancel and charge (see README.md), and
    optionally solve_seconds.
    """
    trips, vehicles, depots, deadhead, tariffs, params = _load(data_dir)
    rate, wear = params["deadhead_cost_per_minute"], params["degradation_cost_per_kwh"]

    def price(minute):
        return next(p for a, b, p in tariffs if a <= minute < b)

    h = highspy.Highs()
    h.setOptionValue("output_flag", False)
    h.setOptionValue("time_limit", float(time_limit))
    h.setOptionValue("mip_rel_gap", 0.0)

    cancel = {t: h.addBinary(obj=trip["penalty"]) for t, trip in trips.items()}
    y, q, z = {}, {}, {}  # y[v, arc]; q, z[v, depot, slot, kind]
    covered_by = {}  # (v, depot, slot) -> arcs of v whose wait covers that slot there
    arcs_of = {}

    for v, veh in vehicles.items():
        arcs = arcs_of[v] = _arcs(veh, trips, deadhead)
        for arc, info in arcs.items():
            y[v, arc] = h.addBinary(obj=info["minutes"] * rate)
            a, b, depot = info["wait"]
            info["slots"] = [
                s for s in range(0, DAY, SLOT) if a <= s and s + SLOT <= b and not _overlaps(veh["maint"], s, s + SLOT)
            ]
            for s in info["slots"]:
                covered_by.setdefault((v, depot, s), []).append(arc)
        for depot, s in [(d, s) for (vv, d, s) in covered_by if vv == v]:
            for kind in ("slow", "fast"):
                if depots[depot]["count"][kind] == 0:
                    continue
                limit = min(veh["kw"], depots[depot]["kw"][kind]) * SLOT / 60
                z[v, depot, s, kind] = h.addBinary()
                q[v, depot, s, kind] = h.addVariable(lb=0, ub=limit, obj=price(s) + wear)
                h.addConstr(q[v, depot, s, kind] <= limit * z[v, depot, s, kind])
            # Charging needs a used arc whose wait covers this slot at this depot.
            kinds = [z[v, depot, s, k] for k in ("slow", "fast") if (v, depot, s, k) in z]
            if kinds:
                h.addConstr(sum(kinds) <= sum(y[v, arc] for arc in covered_by[v, depot, s]))

    # At most one charger per truck per slot (across depots and kinds).
    per_slot = {}
    for (v, depot, s, kind), var in z.items():
        per_slot.setdefault((v, s), []).append(var)
    for vars_ in per_slot.values():
        if len(vars_) > 1:
            h.addConstr(sum(vars_) <= 1)

    # Charger capacity per depot, slot and kind.
    per_charger = {}
    for (v, depot, s, kind), var in z.items():
        per_charger.setdefault((depot, s, kind), []).append(var)
    for (depot, s, kind), vars_ in per_charger.items():
        if len(vars_) > depots[depot]["count"][kind]:
            h.addConstr(sum(vars_) <= depots[depot]["count"][kind])

    for v, veh in vehicles.items():
        arcs = arcs_of[v]
        lo, hi, init = veh["min"], veh["max"], veh["init"]
        # One path per truck: leave home once (possibly on the empty arc), flow through each leg.
        h.addConstr(sum(y[v, arc] for arc in arcs if arc[0] is HOME) == 1)
        for t in trips:
            into = [y[v, arc] for arc in arcs if arc[1] == t]
            out = [y[v, arc] for arc in arcs if arc[0] == t]
            if into or out:
                h.addConstr(sum(into) - sum(out) == 0)

        # SoC at every slot boundary b, with no big-M. The checker drops a drive's kWh when the drive
        # ends and adds a charge when its slot ends. A truck cannot charge in a slot it drives in, so
        # within a slot the SoC only falls: the boundaries are its lowest and highest points.
        drops = []  # (minute the drive ends, kWh, decision variable)
        for (tail, head), info in arcs.items():
            if (tail, head) == (HOME, HOME):
                continue
            depart = 0 if tail is HOME else trips[tail]["end"]
            drops.append((depart + info["minutes"], info["kwh"], y[v, (tail, head)]))
            if tail is not HOME:
                drops.append((trips[tail]["end"], trips[tail]["energy"], y[v, (tail, head)]))
        charges = [(s + SLOT, var) for (vv, _, s, _), var in q.items() if vv == v]
        for b in range(SLOT, DAY + 1, SLOT):
            level = (
                init
                + sum(var for end, var in charges if end <= b)
                - sum(kwh * var for end, kwh, var in drops if end <= b and kwh)
            )
            h.addConstr(level >= lo)
            h.addConstr(level <= hi)
            if b == DAY:
                h.addConstr(level >= init)  # end the day with at least the initial SoC

    # Coverage: each leg once, by exactly one truck, or cancelled.
    for t in trips:
        into = [y[v, arc] for v in vehicles for arc in arcs_of[v] if arc[1] == t]
        h.addConstr(sum(into) + cancel[t] == 1)

    h.setMinimize()
    began = time.perf_counter()
    h.run()
    seconds = time.perf_counter() - began

    has_solution = h.getInfo().primal_solution_status == highspy.SolutionStatus.kSolutionStatusFeasible
    status = contract_status(h.getModelStatus(), has_solution)
    if status == "no_solution":
        return {"status": status, "objective": None, "assign": {}, "cancel": {}, "charge": {}, "solve_seconds": seconds}

    # Raw solver values, unrounded, as README.md asks; a missing entry means 0.
    assign = {
        v: {t: sum(h.val(y[v, arc]) for arc in arcs_of[v] if arc[1] == t) for t in trips} for v in vehicles
    }
    charge = {}
    for (v, depot, s, kind), var in sorted(q.items()):
        kwh = h.val(var)
        if kwh > 1e-9:
            charge.setdefault(v, []).append({"slot": f"{s // 60:02d}:{s % 60:02d}", "charger": kind, "kwh": kwh})
    return {
        "status": status,
        "objective": h.getInfo().objective_function_value,
        "assign": assign,
        "cancel": {t: h.val(var) for t, var in cancel.items()},
        "charge": charge,
        "solve_seconds": seconds,
    }


if __name__ == "__main__":
    solution = solve()
    Path(__file__).with_name("solution.json").write_text(json.dumps(solution, indent=1), encoding="utf-8")
    print(f"status {solution['status']}, objective {solution['objective']}; wrote solution.json")
