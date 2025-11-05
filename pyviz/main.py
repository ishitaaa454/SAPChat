from fastapi import FastAPI, Response
from pydantic import BaseModel
from typing import List, Dict, Optional
from fastapi.middleware.cors import CORSMiddleware
import io
import matplotlib
matplotlib.use("Agg")  # headless
import matplotlib.pyplot as plt

app = FastAPI(title="Plot Service")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],   # tighten in prod
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class Filter(BaseModel):
    column: str
    op: str
    value: str

class VizSpec(BaseModel):
    chart_type: str  # line | bar | area | scatter | pie
    x: str
    y: str
    title: Optional[str] = None
    filters: Optional[List[Filter]] = None
    notes: Optional[str] = None

class PlotPayload(BaseModel):
    viz_spec: VizSpec
    data: List[Dict]

@app.get("/health")
def health():
    return {"ok": True}

@app.post("/plot")
def plot(payload: PlotPayload):
    spec = payload.viz_spec
    rows = payload.data
    if not rows:
        return Response(content=b"", media_type="image/png", headers={"X-Error":"No data"})

    x_vals = [r.get(spec.x) for r in rows]
    y_vals = [r.get(spec.y) for r in rows]

    fig, ax = plt.subplots()
    ct = (spec.chart_type or "line").lower()
    if ct == "line":
        ax.plot(x_vals, y_vals)
    elif ct == "bar":
        ax.bar(x_vals, y_vals)
    elif ct == "area":
        ax.plot(x_vals, y_vals)
        ax.fill_between(range(len(y_vals)), y_vals, step=None, alpha=0.3)
    elif ct == "scatter":
        ax.scatter(x_vals, y_vals)
    elif ct == "pie":
        ax.pie(y_vals, labels=x_vals, autopct="%1.1f%%")
    else:
        ax.plot(x_vals, y_vals)

    ax.set_xlabel(spec.x)
    if ct != "pie":
        ax.set_ylabel(spec.y)
    if spec.title:
        ax.set_title(spec.title)
    plt.tight_layout()

    buf = io.BytesIO()
    plt.savefig(buf, format="png", dpi=144)
    plt.close(fig)
    buf.seek(0)
    return Response(content=buf.getvalue(), media_type="image/png")
