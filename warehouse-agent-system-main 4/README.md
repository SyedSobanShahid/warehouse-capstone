# Warehouse Agent System

**Agentic AI for Inbound Scheduling + Task Prioritization**
IDS 560 Capstone | Group 7 | Tredence Analytics

---

## What This Is

A two-agent AI system that predicts and optimizes warehouse dock scheduling and task prioritization.

- **Agent 1 (Dock Scheduler):** Predicts dock congestion from carrier reliability patterns, recommends rescheduling
- **Agent 2 (Task Prioritizer):** Reorders task queues across zones, isolates exceptions, balances workload
- **Orchestrator:** Runs Agent 1, passes predictions to Agent 2, combines KPIs
- **Predictive Dashboard:** Input tomorrow's schedule (CSV or manual), get predictions and recommendations in real time

Both agents operate in **advisory mode**. Humans approve all recommendations.

---

## Quick Start

### 1. Install dependencies
```bash
pip install pandas numpy plotly streamlit
```

### 2. Generate synthetic data
```bash
python run.py generate
```

### 3. Run the agent pipeline (no API key needed)
```bash
python run.py run --date 2024-10-10
```

### 4. Launch the Streamlit dashboard
```bash
python run.py dashboard
```

### 5. Run the React predictive dashboard
```bash
npm create vite@latest dashboard-app -- --template react
cd dashboard-app
npm install
```
Copy `dashboard/WarehouseDashboard_Predictive.jsx` into `src/App.jsx`, empty `src/index.css` and `src/App.css`, then:
```bash
npm run dev
```

---

## Project Structure

```
├── config.py                          All constants (dock doors, zones, weights, thresholds)
├── run.py                             Single entry point for everything
├── requirements.txt                   Python dependencies
│
├── data/
│   └── generate_synthetic_data.py     Creates 6 months of realistic warehouse data
│
├── tools/
│   ├── dock_tools.py                  6 functions: schedule, carriers, congestion, predictions, reschedule
│   ├── task_tools.py                  6 functions: queue, balance, scoring, exceptions, reprioritization
│   └── kpi_engine.py                  3 functions: daily KPIs, agent impact, period summary
│
├── agents/
│   ├── dock_scheduler.py              Agent 1: 6-step dock scheduling pipeline
│   ├── task_prioritizer.py            Agent 2: 7-step task prioritization pipeline
│   └── orchestrator.py                Agent 1 into Agent 2 pipeline with combined KPIs
│
├── dashboard/
│   ├── app.py                         Streamlit dashboard (3 tabs)
│   └── WarehouseDashboard_Predictive.jsx   React predictive dashboard (upload CSV / manual entry)
│
└── docs/
    ├── System_Architecture_Blueprint.docx     Full architecture document
    ├── Architecture_Walkthrough_QA_Prep.docx  Plain-English explainer with Q&A prep
    ├── Process_Storyline_Diagram.pdf          Visual process flow diagram
    └── Process_Storyline_Diagram.html         Interactive version of the diagram
```

---

## Tested Results

| Metric | Before | After | Improvement |
|--------|--------|-------|-------------|
| Carrier Wait Time | 14.7 min | 7.8 min | -47% |
| Inbound to Putaway Cycle | 62.5 min | 38.8 min | -38% |
| Zone Balance (CV) | 0.841 | 0.336 | -60% |
| Exception Resolution | 216 min | 86.4 min | -60% |

---

## Key Design Decisions

1. **90% of intelligence is in tool functions, not the LLM.** 12 Python functions do all the math. The LLM adds explanation. System works without it.

2. **Two agents, not one.** Enables cascade prevention: Agent 1 predicts a dock surge, Agent 2 pre-clears the impacted zone before it hits.

3. **Synthetic data now, real data later.** When Tredence provides operational data, swap CSV files. Zero code changes.

4. **Advisory mode.** All recommendations require human approval. Designed for operational safety.

---

## Team

Group 7 | IDS 560 Business Analytics Capstone | UIC | Spring 2026
