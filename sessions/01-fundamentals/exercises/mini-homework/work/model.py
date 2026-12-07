"""Weekly staffing: integer starts per day, 5-on/2-off wrapping shifts, minimise headcount (HiGHS)."""

import csv
import json
from pathlib import Path

import highspy

HERE = Path(__file__).resolve().parent.parent
rows = list(csv.DictReader(open(HERE / "data" / "demand.csv", encoding="utf-8")))
days = [r["day"] for r in rows]
demand = [float(r["demand"]) for r in rows]
n = len(days)

h = highspy.Highs()
h.setOptionValue("output_flag", False)
x = [h.addIntegral(lb=0, obj=1, name=f"start_{d}") for d in days]
for i in range(n):
    # On duty on day i: anyone who started on day i or the 4 days before it (wrapping).
    h.addConstr(sum(x[(i - k) % n] for k in range(5)) >= demand[i])
h.setMinimize()
h.run()
assert h.getModelStatus() == highspy.HighsModelStatus.kOptimal, h.getModelStatus()

start = {d: round(h.val(v)) for d, v in zip(days, x)}
solution = {"objective": sum(start.values()), "start": start}
(HERE / "solution.json").write_text(json.dumps(solution, indent=1), encoding="utf-8")
print(solution)
