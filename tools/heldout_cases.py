"""Independent fictional test design supplied before looking at classifier output."""

def cases():
    from copy import deepcopy
    from random import Random

    rng = Random(80427)
    result = []
    faults = ("missing", "extra", "duplicate", "deferred", "revision",
              "quote", "quantity", "slot", "offer", "padding", "swap", "combined")
    for i in range(300):
        q = f"Q{i:05}"
        r = f"{1+i%9:03}"
        positions, builds = [], []
        for j in range(3+i%4):
            pos = f"{j+1:03}"
            items = [dict(slot="L", part="0007", qty=i%7+1),
                     dict(slot="R", part="7", qty=i%7+1),
                     dict(slot="C", part="0007", qty=j+2)]
            offer = [dict(slot="T", part=f"ALT-{i%17}", qty=2)]
            ok = j != 2
            positions.append(dict(position=pos, decision="accepted" if ok else "deferred",
                                  included=items, offered=offer))
            if ok:
                builds.append(dict(quote=q, revision=r, position=pos, items=deepcopy(items)))
        docs = [f"{q}-{k}" for k in range(1+i%4)]
        packet = dict(quote=dict(id=q, revision=r, documents=docs, positions=positions),
                      builds=builds)
        bad = deepcopy(packet)
        bs = bad["builds"]
        first = bs[0]
        lines = first["items"]
        fault = faults[i % len(faults)]
        if fault == "missing":
            bs.pop()
        elif fault in ("extra", "deferred", "duplicate"):
            copy = deepcopy(first)
            copy["position"] = {"extra":"099", "deferred":"003", "duplicate":"001"}[fault]
            if fault == "deferred":
                copy["items"] = deepcopy(positions[2]["included"])
            bs.append(copy)
        elif fault == "revision":
            first["revision"] = str(int(r))
        elif fault == "quote":
            first["quote"] = q + "0"
        elif fault == "quantity":
            lines[2]["qty"] += 1
        elif fault == "slot":
            lines[2]["slot"] = "C0"
        elif fault == "offer":
            lines.extend(deepcopy(positions[0]["offered"]))
        elif fault == "padding":
            lines[0]["part"] = "7"
        elif fault == "swap":
            lines[0]["part"], lines[1]["part"] = "7", "0007"
        else:
            first["revision"] = "099"
            lines.pop()
            bs.append(deepcopy(bs[1]))
        for obj, status, category in ((packet,"match","valid"), (bad,"review",fault)):
            rng.shuffle(obj["quote"]["documents"])
            rng.shuffle(obj["quote"]["positions"])
            rng.shuffle(obj["builds"])
            for row in obj["builds"]:
                rng.shuffle(row["items"])
            result.append((obj, status, category))
    rng.shuffle(result)
    return result
